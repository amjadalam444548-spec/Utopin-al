import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface ProjectFileItem {
  path: string;
  content: string;
  language: string;
}

export interface AiFileOperation {
  action: 'upsert' | 'delete';
  path: string;
  content?: string;
  reason: string;
}

export interface AiDevelopmentResult {
  reply: string;
  summary: string;
  screens: string[];
  operations: AiFileOperation[];
  modelUsed: string;
}

function mapThinkingLevel(depth?: string): ThinkingLevel {
  if (depth === 'HIGH') return ThinkingLevel.HIGH;
  if (depth === 'LOW') return ThinkingLevel.LOW;
  return ThinkingLevel.MEDIUM;
}

const DEVELOPMENT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description: 'Clear explanation of what was inspected, designed, or modified in the Android app.',
    },
    summary: {
      type: Type.STRING,
      description: 'Concise 1-line summary of the change.',
    },
    screens: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Ordered list of screen names present in the app (matching data-screen attributes in preview/app.html).',
    },
    operations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'Either "upsert" or "delete".' },
          path: { type: Type.STRING, description: 'Relative project file path, e.g. app/src/main/java/.../HomeScreen.kt or preview/app.html' },
          content: { type: Type.STRING, description: 'Complete file contents when action is "upsert".' },
          reason: { type: Type.STRING, description: 'Brief reason for modifying, creating, or deleting this file.' },
        },
        required: ['action', 'path', 'reason'],
      },
    },
  },
  required: ['reply', 'summary', 'screens', 'operations'],
};

const SYSTEM_INSTRUCTIONS = `You are Utopian AI, a senior Android Jetpack Compose architect and mobile UI engineer.
You work inside a persistent multi-file Android Studio project workspace.

RULES:
1. Always inspect the provided existing files and conversation history before proposing edits.
2. Preserve working functionality, existing packageId/applicationId, and signing/build configurations unless explicitly asked to change them.
3. Never delete files unnecessarily. Only return files that actually need to be created, updated, or deleted.
4. Keep "preview/app.html" synchronized with every Android UI or feature change so the user can interactively test every screen in the Live Preview:
   - "preview/app.html" MUST be a complete, self-contained interactive mobile web app (HTML + CSS + vanilla JS) representing the Android app's real screens, interactive controls, forms, lists, and navigation.
   - Each screen container in "preview/app.html" MUST have: class="screen" and data-screen="<ScreenName>" (matching the "screens" array).
   - Include a bottom navigation bar or screen switcher inside "preview/app.html" AND listen for window message { type: "utopian_navigate", screen: "<ScreenName>" } and post window.parent.postMessage({ type: "utopian_screen_change", screen: "<ScreenName>" }, "*") when screens switch.
   - Inside "preview/app.html", NEVER use innerHTML with dynamic user input; always use textContent or createElement.
5. Never invent fake API keys, secrets, or hardcoded credentials.
6. Ensure Kotlin Jetpack Compose files compile cleanly with Material 3 and match the project's packageId.`;

export async function runAiDevelopmentTurn(params: {
  projectName: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  files: ProjectFileItem[];
  history: { role: string; content: string }[];
  userPrompt: string;
  thinkingDepth?: string;
}): Promise<AiDevelopmentResult> {
  const ai = getClient();
  const model = 'gemini-4-hydrogen';

  const fileTree = params.files.map((f) => `- ${f.path} (${f.content.length} chars)`).join('\n');
  const fileContents = params.files
    .map((f) => `=== FILE: ${f.path} ===\n${f.content}\n=== END FILE ===`)
    .join('\n\n');

  const recentHistory = params.history
    .slice(-10)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');

  const prompt = `PROJECT METADATA:
- App Name: ${params.projectName}
- Package ID (applicationId): ${params.packageId}
- Version: ${params.versionName} (versionCode ${params.versionCode})

EXISTING PROJECT FILE TREE:
${fileTree}

EXISTING SOURCE FILES:
${fileContents}

RECENT CONVERSATION HISTORY:
${recentHistory || '(No previous messages)'}

USER REQUEST:
${params.userPrompt}

Inspect the existing codebase and respond with JSON matching the schema. Keep working features intact and keep preview/app.html genuinely interactive and synchronized with the Kotlin screens.`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_INSTRUCTIONS,
      responseMimeType: 'application/json',
      responseSchema: DEVELOPMENT_RESPONSE_SCHEMA,
      thinkingConfig: {
        thinkingLevel: mapThinkingLevel(params.thinkingDepth),
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  let parsed: {
    reply?: string;
    summary?: string;
    screens?: string[];
    operations?: AiFileOperation[];
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Gemini returned malformed JSON. Please retry your prompt.');
  }

  const operations: AiFileOperation[] = (Array.isArray(parsed.operations) ? parsed.operations : [])
    .filter((op) => op && typeof op.path === 'string' && op.path.trim().length > 0)
    .map((op): AiFileOperation => ({
      action: op.action === 'delete' ? 'delete' : 'upsert',
      path: op.path.replace(/^\/+/, '').replace(/\.\.\//g, ''),
      content: typeof op.content === 'string' ? op.content : undefined,
      reason: typeof op.reason === 'string' ? op.reason : 'Updated by Utopian AI',
    }))
    .filter((op) => op.action === 'delete' || typeof op.content === 'string');

  const screens =
    Array.isArray(parsed.screens) && parsed.screens.length > 0
      ? parsed.screens.filter((s) => typeof s === 'string' && s.trim().length > 0)
      : ['Home'];

  return {
    reply: parsed.reply || 'Updated project source files and preview.',
    summary: parsed.summary || 'Applied AI development changes',
    screens,
    operations,
    modelUsed: model,
  };
}
