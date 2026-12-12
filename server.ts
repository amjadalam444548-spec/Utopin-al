import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { createTwoFilesPatch } from 'diff';
import { createServer as createViteServer } from 'vite';
import {
  decryptSecret,
  encryptSecret,
  sha256Hex,
} from './server/crypto.ts';
import { db, DEFAULT_USER_PREFERENCES, UserPreferences } from './server/db.ts';
import { AiFileOperation, runAiDevelopmentTurn } from './server/gemini.ts';
import {
  downloadArtifactZip,
  listRepoBranches,
  listRepoCommits,
  listRepoContents,
  listRunArtifacts,
  listUserRepos,
  listWorkflowRuns,
  pushIncrementalCommit,
  triggerWorkflowDispatch,
  verifyGitHubToken,
} from './server/github.ts';
import {
  buildCleanProjectZip,
  inspectAndroidProject,
  isPathExcludedFromExport,
  verifyGooglePlayPackageAccess,
} from './server/androidRelease.ts';
import {
  buildUtopianAndroidZip,
  validateUtopianAndroidProject,
} from './server/utopianProjectExport.ts';
import { buildStarterAndroidFiles, detectLanguage, sanitizePackageId } from './server/templates.ts';

interface StudioRequest extends Request {
  user?: { uid: string; email: string };
}

function nowIso(): string {
  return new Date().toISOString();
}

function addNotification(
  userId: string,
  projectId: string | null,
  type: 'success' | 'warning' | 'error' | 'info',
  title: string,
  message: string
): void {
  db.prepare(
    `INSERT INTO notifications (id, user_id, project_id, type, title, message, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(crypto.randomUUID(), userId, projectId, type, title, message, nowIso());
}

function getUserPreferences(userId: string): UserPreferences {
  const row = db.prepare('SELECT preferences_json FROM users WHERE id = ?').get(userId) as
    | { preferences_json: string }
    | undefined;
  if (!row) return { ...DEFAULT_USER_PREFERENCES };
  try {
    return { ...DEFAULT_USER_PREFERENCES, ...JSON.parse(row.preferences_json) };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

function createProjectSnapshot(
  projectId: string,
  label: string,
  triggerType: string
): string {
  const files = db
    .prepare('SELECT path, content, language FROM project_files WHERE project_id = ? ORDER BY path ASC')
    .all(projectId) as { path: string; content: string; language: string }[];
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown> | undefined;
  const snapshotId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO project_snapshots (id, project_id, label, trigger_type, files_json, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    snapshotId,
    projectId,
    label,
    triggerType,
    JSON.stringify(files),
    JSON.stringify({
      versionName: project?.version_name,
      versionCode: project?.version_code,
      packageId: project?.package_id,
      screensJson: project?.screens_json,
    }),
    nowIso()
  );
  return snapshotId;
}

const AUTHORIZED_OWNER_EMAIL = (
  process.env.UTOPIAN_OWNER_EMAIL || 'amjidattari565@gmail.com'
)
  .trim()
  .toLowerCase();

interface UserRow {
  id: string;
  email: string;
  name: string;
  preferences_json: string;
}

function getOrCreatePersonalOwner(): UserRow {
  let owner = db
    .prepare('SELECT id, email, name, preferences_json FROM users WHERE lower(email) = ?')
    .get(AUTHORIZED_OWNER_EMAIL) as UserRow | undefined;

  if (!owner) {
    owner = db
      .prepare('SELECT id, email, name, preferences_json FROM users ORDER BY created_at ASC LIMIT 1')
      .get() as UserRow | undefined;
  }

  if (!owner) {
    const uid = crypto.randomUUID();
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, preferences_json, created_at)
       VALUES (?, ?, ?, ?, 'owner', ?, ?)`
    ).run(
      uid,
      AUTHORIZED_OWNER_EMAIL,
      'Amjid',
      'personal-direct-mode',
      JSON.stringify(DEFAULT_USER_PREFERENCES),
      createdAt
    );
    addNotification(
      uid,
      null,
      'info',
      'Personal Studio Ready',
      'Utopian AI opened directly in private personal mode on local storage.'
    );
    owner = {
      id: uid,
      email: AUTHORIZED_OWNER_EMAIL,
      name: 'Amjid',
      preferences_json: JSON.stringify(DEFAULT_USER_PREFERENCES),
    };
  }

  return owner;
}

function attachPersonalOwner(req: StudioRequest, _res: Response, next: NextFunction): void {
  const owner = getOrCreatePersonalOwner();
  req.user = { uid: owner.id, email: owner.email };
  next();
}

function getOwnedProject(projectId: string, userId: string) {
  return db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(projectId, userId) as Record<string, unknown> | undefined;
}

function formatProjectSummary(project: Record<string, unknown>) {
  const ghLink = db
    .prepare(
      'SELECT repo_id, repo_owner, repo_name, branch, last_commit_sha, last_synced_at FROM project_github_links WHERE project_id = ?'
    )
    .get(project.id) as Record<string, unknown> | undefined;
  let screens: string[] = ['Home'];
  try {
    screens = JSON.parse(String(project.screens_json || '["Home"]'));
  } catch {
    screens = ['Home'];
  }

  return {
    id: project.id,
    name: project.name,
    packageId: project.package_id,
    description: project.description,
    status: project.status,
    iconColor: project.icon_color,
    iconLetter: project.icon_letter,
    versionName: project.version_name,
    versionCode: project.version_code,
    minSdk: project.min_sdk,
    targetSdk: project.target_sdk,
    hasUnsavedPreviewChanges: Boolean(project.has_unsaved_preview_changes),
    screens,
    createdAt: project.created_at,
    updatedAt: project.updated_at,
    lastPushedAt: project.last_pushed_at,
    latestReleaseVersion: project.latest_release_version,
    githubConnection: ghLink
      ? {
          repoId: ghLink.repo_id,
          repoOwner: ghLink.repo_owner,
          repoName: ghLink.repo_name,
          branch: ghLink.branch,
          lastCommitSha: ghLink.last_commit_sha,
          lastSyncedAt: ghLink.last_synced_at,
        }
      : null,
  };
}

function applyFileOperations(
  projectId: string,
  operations: AiFileOperation[],
  screens: string[]
): { added: string[]; modified: string[]; deleted: string[] } {
  const existingRows = db
    .prepare('SELECT path FROM project_files WHERE project_id = ?')
    .all(projectId) as { path: string }[];
  const existingSet = new Set(existingRows.map((r) => r.path));
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  const timestamp = nowIso();

  const upsertStmt = db.prepare(
    `INSERT INTO project_files (id, project_id, path, content, language, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id, path) DO UPDATE SET
       content = excluded.content,
       language = excluded.language,
       updated_at = excluded.updated_at`
  );
  const deleteStmt = db.prepare('DELETE FROM project_files WHERE project_id = ? AND path = ?');

  const tx = db.transaction(() => {
    for (const op of operations) {
      if (op.action === 'delete') {
        if (existingSet.has(op.path)) {
          deleteStmt.run(projectId, op.path);
          deleted.push(op.path);
        }
      } else if (typeof op.content === 'string') {
        const lang = detectLanguage(op.path);
        upsertStmt.run(crypto.randomUUID(), projectId, op.path, op.content, lang, timestamp);
        if (existingSet.has(op.path)) {
          modified.push(op.path);
        } else {
          added.push(op.path);
        }
      }
    }

    db.prepare(
      `UPDATE projects
       SET updated_at = ?, has_unsaved_preview_changes = 1, screens_json = ?,
           status = CASE WHEN status = 'draft' THEN 'active' ELSE status END
       WHERE id = ?`
    ).run(timestamp, JSON.stringify(screens), projectId);
  });

  tx();
  return { added, modified, deleted };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'Utopian AI', personalMode: true, time: nowIso() });
  });

  // --- PERSONAL STUDIO DIRECT BOOTSTRAP (NO MANDATORY APP LOGIN) ---
  app.get('/api/studio/bootstrap', attachPersonalOwner, (req: StudioRequest, res) => {
    const owner = getOrCreatePersonalOwner();
    const uid = req.user!.uid;
    const projects = db
      .prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC')
      .all(uid) as Record<string, unknown>[];
    const notifications = db
      .prepare(
        `SELECT id, project_id, type, title, message, is_read, created_at
         FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`
      )
      .all(uid);

    res.json({
      user: {
        id: owner.id,
        email: owner.email,
        name: owner.name,
        preferences: getUserPreferences(uid),
      },
      projects: projects.map(formatProjectSummary),
      notifications,
    });
  });

  app.patch('/api/auth/profile', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const { name } = req.body as { name?: string };
    const cleanName = (name || '').trim();
    if (!cleanName || cleanName.length > 80) {
      res.status(400).json({ error: 'Display name must be between 1 and 80 characters.' });
      return;
    }
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(cleanName, uid);
    res.json({ ok: true, name: cleanName });
  });

  // --- PREFERENCES & NOTIFICATIONS ---
  app.put('/api/preferences', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const current = getUserPreferences(uid);
    const body = req.body as Partial<UserPreferences>;
    const merged: UserPreferences = {
      aiModel: body.aiModel === 'gemini-4-hydrogen' ? 'gemini-4-hydrogen' : current.aiModel,
      thinkingDepth:
        body.thinkingDepth === 'LOW' || body.thinkingDepth === 'MEDIUM' || body.thinkingDepth === 'HIGH'
          ? body.thinkingDepth
          : current.thinkingDepth,
      defaultMinSdk:
        typeof body.defaultMinSdk === 'number' && body.defaultMinSdk >= 21 && body.defaultMinSdk <= 35
          ? body.defaultMinSdk
          : current.defaultMinSdk,
      defaultTargetSdk:
        typeof body.defaultTargetSdk === 'number' && body.defaultTargetSdk >= 33 && body.defaultTargetSdk <= 36
          ? body.defaultTargetSdk
          : current.defaultTargetSdk,
      autoBackupBeforeEdit:
        typeof body.autoBackupBeforeEdit === 'boolean'
          ? body.autoBackupBeforeEdit
          : current.autoBackupBeforeEdit,
      defaultPreviewDevice:
        body.defaultPreviewDevice === 'compact' ||
        body.defaultPreviewDevice === 'standard' ||
        body.defaultPreviewDevice === 'tablet'
          ? body.defaultPreviewDevice
          : current.defaultPreviewDevice,
      notifyOnPush: typeof body.notifyOnPush === 'boolean' ? body.notifyOnPush : current.notifyOnPush,
      notifyOnRelease:
        typeof body.notifyOnRelease === 'boolean' ? body.notifyOnRelease : current.notifyOnRelease,
    };
    db.prepare('UPDATE users SET preferences_json = ? WHERE id = ?').run(JSON.stringify(merged), uid);
    res.json({ preferences: merged });
  });

  app.get('/api/notifications', attachPersonalOwner, (req: StudioRequest, res) => {
    const rows = db
      .prepare(
        `SELECT id, project_id, type, title, message, is_read, created_at
         FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`
      )
      .all(req.user!.uid);
    res.json({ notifications: rows });
  });

  app.post('/api/notifications/read', attachPersonalOwner, (req: StudioRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.uid);
    res.json({ ok: true });
  });

  // --- PROJECTS (MY APPS & BUILD NEW APP) ---
  app.get('/api/projects', attachPersonalOwner, (req: StudioRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC')
      .all(req.user!.uid) as Record<string, unknown>[];
    res.json({ projects: rows.map(formatProjectSummary) });
  });

  app.post('/api/projects', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const { name, packageId, initialPrompt, iconColor } = req.body as {
      name?: string;
      packageId?: string;
      initialPrompt?: string;
      iconColor?: string;
    };

    const appName = (name || '').trim();
    if (!appName || appName.length > 60) {
      res.status(400).json({ error: 'Application name must be between 1 and 60 characters.' });
      return;
    }

    const prefs = getUserPreferences(uid);
    const cleanPackageId = sanitizePackageId(packageId || '', appName);
    const projectId = crypto.randomUUID();
    const createdAt = nowIso();
    const palette = ['#16A34A', '#0D9488', '#0284C7', '#4F46E5', '#D97706', '#059669'];
    const chosenColor =
      iconColor && /^#[0-9A-Fa-f]{6}$/.test(iconColor)
        ? iconColor
        : palette[Math.floor(Math.random() * palette.length)];
    const iconLetter = appName.charAt(0).toUpperCase() || 'A';

    const starterFiles = buildStarterAndroidFiles({
      appName,
      packageId: cleanPackageId,
      description: initialPrompt?.trim() || `${appName} Android application`,
      minSdk: prefs.defaultMinSdk,
      targetSdk: prefs.defaultTargetSdk,
    });

    const insertTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO projects (
          id, user_id, name, package_id, description, status, icon_color, icon_letter,
          version_name, version_code, min_sdk, target_sdk, has_unsaved_preview_changes,
          screens_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, '1.0.0', 1, ?, ?, 0, ?, ?, ?)`
      ).run(
        projectId,
        uid,
        appName,
        cleanPackageId,
        (initialPrompt || '').trim().slice(0, 280),
        chosenColor,
        iconLetter,
        prefs.defaultMinSdk,
        prefs.defaultTargetSdk,
        JSON.stringify(['Home', 'Explore', 'Settings']),
        createdAt,
        createdAt
      );

      const fileStmt = db.prepare(
        `INSERT INTO project_files (id, project_id, path, content, language, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const f of starterFiles) {
        fileStmt.run(crypto.randomUUID(), projectId, f.path, f.content, f.language, createdAt);
      }
    });

    insertTx();
    createProjectSnapshot(projectId, 'Initial Project Creation', 'manual_backup');

    let aiError: string | null = null;
    if (initialPrompt && initialPrompt.trim().length > 0) {
      db.prepare(
        `INSERT INTO conversations (id, project_id, role, content, created_at)
         VALUES (?, ?, 'user', ?, ?)`
      ).run(crypto.randomUUID(), projectId, initialPrompt.trim(), createdAt);

      try {
        const aiResult = await runAiDevelopmentTurn({
          projectName: appName,
          packageId: cleanPackageId,
          versionName: '1.0.0',
          versionCode: 1,
          files: starterFiles,
          history: [],
          userPrompt: `Build the initial screens, Kotlin Compose implementation, and interactive mobile preview for this Android app idea:\n\n${initialPrompt.trim()}`,
          thinkingDepth: prefs.thinkingDepth,
        });

        const diffStats = applyFileOperations(projectId, aiResult.operations, aiResult.screens);
        db.prepare(
          `INSERT INTO conversations (id, project_id, role, content, model_used, changed_files_json, created_at)
           VALUES (?, ?, 'assistant', ?, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          projectId,
          aiResult.reply,
          aiResult.modelUsed,
          JSON.stringify(diffStats),
          nowIso()
        );
      } catch (err) {
        aiError = err instanceof Error ? err.message : 'AI generation failed.';
        db.prepare(
          `INSERT INTO conversations (id, project_id, role, content, created_at)
           VALUES (?, ?, 'assistant', ?, ?)`
        ).run(
          crypto.randomUUID(),
          projectId,
          `Project created with starter Android structure. Note: AI customization encountered an issue (${aiError}). You can refine the app anytime in Chat.`,
          nowIso()
        );
      }
    }

    addNotification(
      uid,
      projectId,
      'success',
      `Created ${appName}`,
      `Isolated Android workspace (${cleanPackageId}) initialized.`
    );

    const createdProject = getOwnedProject(projectId, uid)!;
    res.status(201).json({
      project: formatProjectSummary(createdProject),
      aiWarning: aiError,
    });
  });

  app.get('/api/projects/:id', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const files = db
      .prepare('SELECT id, path, content, language, updated_at FROM project_files WHERE project_id = ? ORDER BY path ASC')
      .all(project.id);
    const messages = db
      .prepare(
        'SELECT id, role, content, model_used, changed_files_json, snapshot_id, created_at FROM conversations WHERE project_id = ? ORDER BY created_at ASC'
      )
      .all(project.id);
    const snapshots = db
      .prepare(
        'SELECT id, label, trigger_type, metadata_json, created_at FROM project_snapshots WHERE project_id = ? ORDER BY created_at DESC LIMIT 30'
      )
      .all(project.id);
    const syncHistory = db
      .prepare(
        'SELECT * FROM sync_history WHERE project_id = ? ORDER BY created_at DESC LIMIT 20'
      )
      .all(project.id);
    const releases = db
      .prepare(
        'SELECT * FROM release_records WHERE project_id = ? ORDER BY created_at DESC LIMIT 20'
      )
      .all(project.id);
    const buildRuns = db
      .prepare(
        'SELECT * FROM build_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 15'
      )
      .all(project.id);

    res.json({
      project: formatProjectSummary(project),
      files,
      messages,
      snapshots,
      syncHistory,
      releases,
      buildRuns,
    });
  });

  app.post('/api/projects/:id/save-preview', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const snapshotId = createProjectSnapshot(String(project.id), 'Saved Preview Checkpoint', 'manual_backup');
    db.prepare('UPDATE projects SET has_unsaved_preview_changes = 0, updated_at = ? WHERE id = ?').run(
      nowIso(),
      project.id
    );
    res.json({ ok: true, snapshotId, project: formatProjectSummary(getOwnedProject(String(project.id), uid)!) });
  });

  app.get('/api/projects/:id/validate', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const files = db
      .prepare('SELECT path, content FROM project_files WHERE project_id = ? ORDER BY path ASC')
      .all(project.id) as { path: string; content: string }[];
    const latestRelease = db
      .prepare(
        `SELECT version_code FROM release_records WHERE project_id = ? AND status IN ('built', 'submitted', 'validated')
         ORDER BY version_code DESC LIMIT 1`
      )
      .get(project.id) as { version_code: number } | undefined;
    const signing = db
      .prepare('SELECT key_alias FROM signing_configs WHERE project_id = ?')
      .get(project.id) as { key_alias: string } | undefined;

    const report = inspectAndroidProject({
      files,
      expectedPackageId: String(project.package_id),
      latestReleasedVersionCode: latestRelease ? latestRelease.version_code : null,
      hasVaultSigningConfig: Boolean(signing),
      signingKeyAlias: signing?.key_alias ?? null,
    });
    res.json({ report });
  });

  app.post('/api/projects/:id/repair-structure', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const existingFiles = db
      .prepare('SELECT path, content FROM project_files WHERE project_id = ? ORDER BY path ASC')
      .all(project.id) as { path: string; content: string }[];
    const existingSet = new Set(existingFiles.map((f) => f.path));
    const hasMainActivity = existingFiles.some(
      (f) => f.path.endsWith('MainActivity.kt') || f.path.endsWith('MainActivity.java')
    );

    const starterFiles = buildStarterAndroidFiles({
      appName: String(project.name),
      packageId: String(project.package_id),
      description: String(project.description || `${project.name} Android application`),
      versionName: String(project.version_name || '1.0.0'),
      versionCode: Number(project.version_code || 1),
      minSdk: Number(project.min_sdk || 24),
      targetSdk: Number(project.target_sdk || 35),
    });

    const missingToInsert = starterFiles.filter((sf) => {
      if (existingSet.has(sf.path)) return false;
      if (sf.path.endsWith('MainActivity.kt') && hasMainActivity) return false;
      return true;
    });

    const repairedPaths: string[] = [];
    if (missingToInsert.length > 0) {
      createProjectSnapshot(String(project.id), 'Before Android Structure Auto-Repair', 'pre_ai_edit');
      const ts = nowIso();
      const insertStmt = db.prepare(
        `INSERT INTO project_files (id, project_id, path, content, language, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      db.transaction(() => {
        for (const mf of missingToInsert) {
          insertStmt.run(crypto.randomUUID(), project.id, mf.path, mf.content, mf.language, ts);
          repairedPaths.push(mf.path);
        }
        db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(ts, project.id);
      })();

      addNotification(
        uid,
        String(project.id),
        'success',
        'Project Structure Repaired',
        `Added ${repairedPaths.length} missing Android build/CI file(s) without overwriting existing code.`
      );
    }

    const updatedFiles = db
      .prepare('SELECT id, path, content, language, updated_at FROM project_files WHERE project_id = ? ORDER BY path ASC')
      .all(project.id) as { id: string; path: string; content: string; language: string; updated_at: string }[];
    const latestRelease = db
      .prepare(
        `SELECT version_code FROM release_records WHERE project_id = ? AND status IN ('built', 'submitted', 'validated')
         ORDER BY version_code DESC LIMIT 1`
      )
      .get(project.id) as { version_code: number } | undefined;
    const signing = db
      .prepare('SELECT key_alias FROM signing_configs WHERE project_id = ?')
      .get(project.id) as { key_alias: string } | undefined;
    const report = inspectAndroidProject({
      files: updatedFiles,
      expectedPackageId: String(project.package_id),
      latestReleasedVersionCode: latestRelease ? latestRelease.version_code : null,
      hasVaultSigningConfig: Boolean(signing),
      signingKeyAlias: signing?.key_alias ?? null,
    });

    res.json({ ok: true, repairedPaths, files: updatedFiles, report });
  });

  app.get('/api/projects/:id/export-zip', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const files = db
      .prepare('SELECT path, content FROM project_files WHERE project_id = ? ORDER BY path ASC')
      .all(project.id) as { path: string; content: string }[];
    const buf = await buildCleanProjectZip({
      projectName: String(project.name),
      packageId: String(project.package_id),
      versionName: String(project.version_name),
      versionCode: Number(project.version_code),
      files,
    });
    const safeName = String(project.package_id || 'utopian-app').replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-project.zip"`);
    res.send(buf);
  });

  // --- AI CHAT DEVELOPMENT ---
  app.post('/api/projects/:id/chat', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const { prompt } = req.body as { prompt?: string };
    const cleanPrompt = (prompt || '').trim();
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Prompt cannot be empty.' });
      return;
    }

    const prefs = getUserPreferences(uid);
    const files = db
      .prepare('SELECT path, content, language FROM project_files WHERE project_id = ? ORDER BY path ASC')
      .all(project.id) as { path: string; content: string; language: string }[];
    const history = db
      .prepare('SELECT role, content FROM conversations WHERE project_id = ? ORDER BY created_at ASC')
      .all(project.id) as { role: string; content: string }[];

    const userMsgId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO conversations (id, project_id, role, content, created_at)
       VALUES (?, ?, 'user', ?, ?)`
    ).run(userMsgId, project.id, cleanPrompt, nowIso());

    try {
      const aiResult = await runAiDevelopmentTurn({
        projectName: String(project.name),
        packageId: String(project.package_id),
        versionName: String(project.version_name),
        versionCode: Number(project.version_code),
        files,
        history,
        userPrompt: cleanPrompt,
        thinkingDepth: prefs.thinkingDepth,
      });

      const hasDeletes = aiResult.operations.some((op) => op.action === 'delete');
      const modifiesIdentity = aiResult.operations.some(
        (op) =>
          op.action === 'upsert' &&
          op.path === 'app/build.gradle.kts' &&
          op.content &&
          !op.content.includes(`applicationId = "${project.package_id}"`)
      );

      let snapshotId: string | null = null;
      if (prefs.autoBackupBeforeEdit && aiResult.operations.length > 0) {
        snapshotId = createProjectSnapshot(
          String(project.id),
          `Auto-backup before: ${aiResult.summary.slice(0, 60)}`,
          'pre_ai_edit'
        );
      }

      if (hasDeletes || modifiesIdentity) {
        // Protect data: return pending confirmation payload instead of silently applying destructive changes
        const assistantMsgId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO conversations (id, project_id, role, content, model_used, changed_files_json, snapshot_id, created_at)
           VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`
        ).run(
          assistantMsgId,
          project.id,
          `${aiResult.reply}\n\nConfirmation required before applying destructive file deletions or package identity changes.`,
          aiResult.modelUsed,
          JSON.stringify({ pendingApproval: true, operationsCount: aiResult.operations.length }),
          snapshotId,
          nowIso()
        );

        res.json({
          requiresConfirmation: true,
          pendingOperations: aiResult.operations,
          pendingScreens: aiResult.screens,
          summary: aiResult.summary,
          snapshotId,
          messages: db
            .prepare(
              'SELECT id, role, content, model_used, changed_files_json, snapshot_id, created_at FROM conversations WHERE project_id = ? ORDER BY created_at ASC'
            )
            .all(project.id),
        });
        return;
      }

      const diffStats = applyFileOperations(String(project.id), aiResult.operations, aiResult.screens);
      const assistantMsgId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO conversations (id, project_id, role, content, model_used, changed_files_json, snapshot_id, created_at)
         VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`
      ).run(
        assistantMsgId,
        project.id,
        aiResult.reply,
        aiResult.modelUsed,
        JSON.stringify(diffStats),
        snapshotId,
        nowIso()
      );

      res.json({
        requiresConfirmation: false,
        summary: aiResult.summary,
        diffStats,
        snapshotId,
        project: formatProjectSummary(getOwnedProject(String(project.id), uid)!),
        files: db
          .prepare('SELECT id, path, content, language, updated_at FROM project_files WHERE project_id = ? ORDER BY path ASC')
          .all(project.id),
        messages: db
          .prepare(
            'SELECT id, role, content, model_used, changed_files_json, snapshot_id, created_at FROM conversations WHERE project_id = ? ORDER BY created_at ASC'
          )
          .all(project.id),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/projects/:id/chat/apply-pending', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const { operations, screens } = req.body as {
      operations?: AiFileOperation[];
      screens?: string[];
    };
    if (!Array.isArray(operations) || operations.length === 0) {
      res.status(400).json({ error: 'No operations provided.' });
      return;
    }
    const snapshotId = createProjectSnapshot(String(project.id), 'Pre-confirmed destructive change backup', 'pre_ai_edit');
    const diffStats = applyFileOperations(
      String(project.id),
      operations,
      Array.isArray(screens) && screens.length > 0 ? screens : ['Home']
    );
    res.json({
      ok: true,
      snapshotId,
      diffStats,
      project: formatProjectSummary(getOwnedProject(String(project.id), uid)!),
      files: db
        .prepare('SELECT id, path, content, language, updated_at FROM project_files WHERE project_id = ? ORDER BY path ASC')
        .all(project.id),
    });
  });

  // --- SNAPSHOTS (BACKUP & RESTORE) ---
  app.post('/api/projects/:id/snapshots', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const { label } = req.body as { label?: string };
    const snapId = createProjectSnapshot(
      String(project.id),
      (label || '').trim() || `Manual Backup (${new Date().toLocaleTimeString()})`,
      'manual_backup'
    );
    const snapshots = db
      .prepare(
        'SELECT id, label, trigger_type, metadata_json, created_at FROM project_snapshots WHERE project_id = ? ORDER BY created_at DESC LIMIT 30'
      )
      .all(project.id);
    res.status(201).json({ snapshotId: snapId, snapshots });
  });

  app.post('/api/projects/:id/snapshots/:snapshotId/restore', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const snap = db
      .prepare('SELECT * FROM project_snapshots WHERE id = ? AND project_id = ?')
      .get(req.params.snapshotId, project.id) as { files_json: string; label: string } | undefined;
    if (!snap) {
      res.status(404).json({ error: 'Snapshot not found.' });
      return;
    }

    // Create a safety backup before restoring!
    createProjectSnapshot(String(project.id), `Pre-restore safety backup`, 'pre_restore');
    const restoredFiles = JSON.parse(snap.files_json) as { path: string; content: string; language: string }[];
    const ts = nowIso();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM project_files WHERE project_id = ?').run(project.id);
      const stmt = db.prepare(
        `INSERT INTO project_files (id, project_id, path, content, language, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const f of restoredFiles) {
        stmt.run(crypto.randomUUID(), project.id, f.path, f.content, f.language || detectLanguage(f.path), ts);
      }
      db.prepare('UPDATE projects SET updated_at = ?, has_unsaved_preview_changes = 1 WHERE id = ?').run(
        ts,
        project.id
      );
    });
    tx();

    addNotification(uid, String(project.id), 'info', 'Project Restored', `Restored files from "${snap.label}".`);

    res.json({
      ok: true,
      project: formatProjectSummary(getOwnedProject(String(project.id), uid)!),
      files: db
        .prepare('SELECT id, path, content, language, updated_at FROM project_files WHERE project_id = ? ORDER BY path ASC')
        .all(project.id),
      snapshots: db
        .prepare(
          'SELECT id, label, trigger_type, metadata_json, created_at FROM project_snapshots WHERE project_id = ? ORDER BY created_at DESC LIMIT 30'
        )
        .all(project.id),
    });
  });

  // --- GITHUB INTEGRATION ---
  app.get('/api/github/account', attachPersonalOwner, (req: StudioRequest, res) => {
    const row = db
      .prepare('SELECT github_username, github_name, github_avatar_url, connected_at FROM github_accounts WHERE user_id = ?')
      .get(req.user!.uid) as
      | { github_username: string; github_name: string | null; github_avatar_url: string | null; connected_at: string }
      | undefined;
    if (!row) {
      res.json({ connected: false, account: null });
      return;
    }
    res.json({ connected: true, account: row });
  });

  app.post('/api/github/account', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const { token } = req.body as { token?: string };
    const cleanPat = (token || '').trim();
    if (!cleanPat || cleanPat.length < 10) {
      res.status(400).json({ error: 'Please enter a valid GitHub Personal Access Token.' });
      return;
    }
    try {
      const ghUser = await verifyGitHubToken(cleanPat);
      const encryptedPat = encryptSecret(cleanPat);
      const connectedAt = nowIso();
      db.prepare(
        `INSERT INTO github_accounts (id, user_id, github_username, github_name, github_avatar_url, encrypted_pat, connected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           github_username = excluded.github_username,
           github_name = excluded.github_name,
           github_avatar_url = excluded.github_avatar_url,
           encrypted_pat = excluded.encrypted_pat,
           connected_at = excluded.connected_at`
      ).run(crypto.randomUUID(), uid, ghUser.login, ghUser.name, ghUser.avatar_url, encryptedPat, connectedAt);

      addNotification(uid, null, 'success', 'GitHub Connected', `Authenticated as @${ghUser.login}.`);
      res.json({
        connected: true,
        account: {
          github_username: ghUser.login,
          github_name: ghUser.name,
          github_avatar_url: ghUser.avatar_url,
          connected_at: connectedAt,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub token verification failed.';
      res.status(401).json({ error: msg });
    }
  });

  app.delete('/api/github/account', attachPersonalOwner, (req: StudioRequest, res) => {
    db.prepare('DELETE FROM github_accounts WHERE user_id = ?').run(req.user!.uid);
    res.json({ ok: true });
  });

  function getUserGitHubPat(userId: string): string | null {
    const row = db
      .prepare('SELECT encrypted_pat FROM github_accounts WHERE user_id = ?')
      .get(userId) as { encrypted_pat: string } | undefined;
    if (!row) return null;
    return decryptSecret(row.encrypted_pat);
  }

  app.get('/api/github/repos', attachPersonalOwner, async (req: StudioRequest, res) => {
    const pat = getUserGitHubPat(req.user!.uid);
    if (!pat) {
      res.status(400).json({ error: 'No GitHub account connected.' });
      return;
    }
    try {
      const repos = await listUserRepos(pat);
      res.json({
        repos: repos.map((r) => ({
          id: r.id,
          name: r.name,
          fullName: r.full_name,
          owner: r.owner.login,
          private: r.private,
          defaultBranch: r.default_branch,
          htmlUrl: r.html_url,
          updatedAt: r.updated_at,
        })),
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to list repositories.' });
    }
  });

  app.get('/api/github/branches', attachPersonalOwner, async (req: StudioRequest, res) => {
    const pat = getUserGitHubPat(req.user!.uid);
    if (!pat) {
      res.status(400).json({ error: 'No GitHub account connected.' });
      return;
    }
    const owner = String(req.query.owner || '');
    const repo = String(req.query.repo || '');
    if (!owner || !repo) {
      res.status(400).json({ error: 'owner and repo query params are required.' });
      return;
    }
    try {
      const branches = await listRepoBranches(pat, owner, repo);
      res.json({ branches });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to fetch branches.' });
    }
  });

  app.get('/api/github/contents', attachPersonalOwner, async (req: StudioRequest, res) => {
    const pat = getUserGitHubPat(req.user!.uid);
    if (!pat) {
      res.status(400).json({ error: 'No GitHub account connected.' });
      return;
    }
    const owner = String(req.query.owner || '');
    const repo = String(req.query.repo || '');
    const branch = String(req.query.branch || 'main');
    const subPath = String(req.query.path || '');
    if (!owner || !repo) {
      res.status(400).json({ error: 'owner and repo are required.' });
      return;
    }
    try {
      const items = await listRepoContents(pat, owner, repo, branch, subPath);
      res.json({ items });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to inspect repository contents.' });
    }
  });

  app.get('/api/github/commits', attachPersonalOwner, async (req: StudioRequest, res) => {
    const pat = getUserGitHubPat(req.user!.uid);
    if (!pat) {
      res.status(400).json({ error: 'No GitHub account connected.' });
      return;
    }
    const owner = String(req.query.owner || '');
    const repo = String(req.query.repo || '');
    const branch = String(req.query.branch || 'main');
    if (!owner || !repo) {
      res.status(400).json({ error: 'owner and repo are required.' });
      return;
    }
    try {
      const commits = await listRepoCommits(pat, owner, repo, branch);
      res.json({ commits });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load commit history.' });
    }
  });

  app.get('/api/projects/:id/github/diff', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const currentFiles = (
      db
        .prepare('SELECT path, content FROM project_files WHERE project_id = ? ORDER BY path ASC')
        .all(project.id) as { path: string; content: string }[]
    ).filter((f) => !isPathExcludedFromExport(f.path));
    const link = db
      .prepare('SELECT * FROM project_github_links WHERE project_id = ?')
      .get(project.id) as { last_pushed_files_json?: string } | undefined;

    let prevHashes: Record<string, string> = {};
    if (link?.last_pushed_files_json) {
      try {
        prevHashes = JSON.parse(link.last_pushed_files_json);
      } catch {
        prevHashes = {};
      }
    }

    // Also pull the most recent pre_push snapshot if available so we can compute exact line-by-line diffs!
    const lastPushSnap = db
      .prepare(
        `SELECT files_json FROM project_snapshots
         WHERE project_id = ? AND trigger_type = 'pre_push'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(project.id) as { files_json: string } | undefined;
    const prevContentMap = new Map<string, string>();
    if (lastPushSnap) {
      try {
        const parsed = JSON.parse(lastPushSnap.files_json) as { path: string; content: string }[];
        for (const f of parsed) prevContentMap.set(f.path, f.content);
      } catch {
        // ignore
      }
    }

    const currentMap = new Map(currentFiles.map((f) => [f.path, f.content]));
    const added: { path: string; patch: string }[] = [];
    const modified: { path: string; patch: string }[] = [];
    const deleted: { path: string; patch: string }[] = [];

    for (const file of currentFiles) {
      const currentHash = sha256Hex(file.content);
      const oldHash = prevHashes[file.path];
      if (!oldHash) {
        added.push({
          path: file.path,
          patch: createTwoFilesPatch('dev/null', `b/${file.path}`, '', file.content, '', '', { context: 3 }),
        });
      } else if (oldHash !== currentHash) {
        const oldContent = prevContentMap.get(file.path) ?? '';
        modified.push({
          path: file.path,
          patch: createTwoFilesPatch(`a/${file.path}`, `b/${file.path}`, oldContent, file.content, '', '', {
            context: 3,
          }),
        });
      }
    }

    for (const oldPath of Object.keys(prevHashes)) {
      if (!currentMap.has(oldPath)) {
        const oldContent = prevContentMap.get(oldPath) ?? '';
        deleted.push({
          path: oldPath,
          patch: createTwoFilesPatch(`a/${oldPath}`, 'dev/null', oldContent, '', '', '', { context: 3 }),
        });
      }
    }

    res.json({
      isFirstPush: !link,
      added,
      modified,
      deleted,
      totalChanges: added.length + modified.length + deleted.length,
    });
  });

  app.post('/api/projects/:id/github/push', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const pat = getUserGitHubPat(uid);
    if (!pat) {
      res.status(400).json({ error: 'Connect your GitHub account before pushing.' });
      return;
    }

    const {
      repoId,
      repoOwner,
      repoName,
      branch,
      commitMessage,
      approvedUpsertPaths,
      approvedDeletePaths,
    } = req.body as {
      repoId?: number;
      repoOwner?: string;
      repoName?: string;
      branch?: string;
      commitMessage?: string;
      approvedUpsertPaths?: string[];
      approvedDeletePaths?: string[];
    };

    const existingLink = db
      .prepare('SELECT * FROM project_github_links WHERE project_id = ?')
      .get(project.id) as
      | {
          repo_id: number;
          repo_owner: string;
          repo_name: string;
          branch: string;
          last_pushed_files_json: string;
        }
      | undefined;

    // Enforce strict repository lock after first push!
    const targetRepoId = existingLink ? existingLink.repo_id : repoId;
    const targetOwner = existingLink ? existingLink.repo_owner : (repoOwner || '').trim();
    const targetRepo = existingLink ? existingLink.repo_name : (repoName || '').trim();
    const targetBranch = existingLink ? existingLink.branch : (branch || 'main').trim();

    if (!targetRepoId || !targetOwner || !targetRepo || !targetBranch) {
      res.status(400).json({ error: 'Select a target repository and branch for the initial push.' });
      return;
    }

    const currentFiles = (
      db
        .prepare('SELECT path, content FROM project_files WHERE project_id = ? ORDER BY path ASC')
        .all(project.id) as { path: string; content: string }[]
    ).filter((f) => !isPathExcludedFromExport(f.path));
    const currentFileMap = new Map(currentFiles.map((f) => [f.path, f.content]));

    const approvedUpsertSet = new Set(Array.isArray(approvedUpsertPaths) ? approvedUpsertPaths : []);
    const approvedDeleteSet = new Set(Array.isArray(approvedDeletePaths) ? approvedDeletePaths : []);

    const upserts = currentFiles.filter((f) => approvedUpsertSet.has(f.path));
    const deletes = Array.from(approvedDeleteSet).filter(
      (p) => !isPathExcludedFromExport(p) && !currentFileMap.has(p)
    );

    if (upserts.length === 0 && deletes.length === 0) {
      res.status(400).json({ error: 'Select at least one changed or new file to push.' });
      return;
    }

    const cleanMessage =
      (commitMessage || '').trim() ||
      `Sync ${project.name} (${upserts.length} updated, ${deletes.length} deleted)`;

    try {
      const result = await pushIncrementalCommit({
        pat,
        owner: targetOwner,
        repo: targetRepo,
        branch: targetBranch,
        commitMessage: cleanMessage,
        upserts,
        deletes,
        allCurrentFiles: currentFiles,
      });

      const ts = nowIso();
      createProjectSnapshot(String(project.id), `Pushed to ${targetOwner}/${targetRepo}@${targetBranch}`, 'pre_push');

      let prevHashes: Record<string, string> = {};
      if (existingLink?.last_pushed_files_json) {
        try {
          prevHashes = JSON.parse(existingLink.last_pushed_files_json);
        } catch {
          prevHashes = {};
        }
      }
      let addedCount = 0;
      let modifiedCount = 0;
      for (const u of upserts) {
        if (prevHashes[u.path]) modifiedCount += 1;
        else addedCount += 1;
      }

      db.prepare(
        `INSERT INTO project_github_links (
          id, project_id, user_id, repo_id, repo_owner, repo_name, branch,
          last_commit_sha, last_pushed_files_json, connected_at, last_synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id) DO UPDATE SET
          last_commit_sha = excluded.last_commit_sha,
          last_pushed_files_json = excluded.last_pushed_files_json,
          last_synced_at = excluded.last_synced_at`
      ).run(
        crypto.randomUUID(),
        project.id,
        uid,
        targetRepoId,
        targetOwner,
        targetRepo,
        targetBranch,
        result.commitSha,
        JSON.stringify(result.pushedFileHashes),
        ts,
        ts
      );

      db.prepare(
        `INSERT INTO sync_history (
          id, project_id, repo_owner, repo_name, branch, commit_sha, commit_message,
          files_added, files_modified, files_deleted, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'success', ?)`
      ).run(
        crypto.randomUUID(),
        project.id,
        targetOwner,
        targetRepo,
        targetBranch,
        result.commitSha,
        cleanMessage,
        addedCount,
        modifiedCount,
        deletes.length,
        ts
      );

      db.prepare(
        `UPDATE projects SET status = 'synced', last_pushed_at = ?, has_unsaved_preview_changes = 0, updated_at = ? WHERE id = ?`
      ).run(ts, ts, project.id);

      addNotification(
        uid,
        String(project.id),
        'success',
        'GitHub Push Succeeded',
        `Pushed ${upserts.length + deletes.length} file changes to ${targetOwner}/${targetRepo} (${result.commitSha.slice(0, 7)}).`
      );

      res.json({
        ok: true,
        commitSha: result.commitSha,
        commitUrl: result.commitUrl,
        project: formatProjectSummary(getOwnedProject(String(project.id), uid)!),
        syncHistory: db
          .prepare('SELECT * FROM sync_history WHERE project_id = ? ORDER BY created_at DESC LIMIT 20')
          .all(project.id),
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'GitHub push failed.';
      db.prepare(
        `INSERT INTO sync_history (
          id, project_id, repo_owner, repo_name, branch, commit_message,
          files_added, files_modified, files_deleted, status, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 'failed', ?, ?)`
      ).run(
        crypto.randomUUID(),
        project.id,
        targetOwner,
        targetRepo,
        targetBranch,
        cleanMessage,
        errorMsg,
        nowIso()
      );
      res.status(502).json({ error: errorMsg });
    }
  });

  // --- GITHUB ACTIONS CI BUILD VERIFICATION & ARTIFACT DOWNLOADS ---
  async function syncProjectWorkflowRuns(projectId: string, pat: string) {
    const link = db
      .prepare('SELECT repo_owner, repo_name, branch FROM project_github_links WHERE project_id = ?')
      .get(projectId) as { repo_owner: string; repo_name: string; branch: string } | undefined;

    if (!link) return [];

    const ghRuns = await listWorkflowRuns(pat, link.repo_owner, link.repo_name, link.branch);
    const ts = nowIso();

    for (const run of ghRuns.slice(0, 8)) {
      let artifactsJson = '[]';
      if (run.status === 'completed' && run.conclusion === 'success') {
        const artifacts = await listRunArtifacts(pat, link.repo_owner, link.repo_name, run.id);
        artifactsJson = JSON.stringify(
          artifacts.map((a) => ({
            id: a.id,
            name: a.name,
            size_in_bytes: a.size_in_bytes,
            expired: a.expired,
          }))
        );
      }

      db.prepare(
        `INSERT INTO build_runs (
          id, project_id, repo_owner, repo_name, branch, github_run_id, html_url,
          status, conclusion, commit_sha, artifacts_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, github_run_id) DO UPDATE SET
          html_url = excluded.html_url,
          status = excluded.status,
          conclusion = excluded.conclusion,
          commit_sha = excluded.commit_sha,
          artifacts_json = excluded.artifacts_json,
          updated_at = excluded.updated_at`
      ).run(
        crypto.randomUUID(),
        projectId,
        link.repo_owner,
        link.repo_name,
        link.branch,
        run.id,
        run.html_url,
        run.status,
        run.conclusion,
        run.head_sha,
        artifactsJson,
        run.created_at || ts,
        run.updated_at || ts
      );
    }

    return db
      .prepare('SELECT * FROM build_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 15')
      .all(projectId);
  }

  app.get('/api/projects/:id/github/runs', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const link = db
      .prepare('SELECT repo_owner, repo_name, branch FROM project_github_links WHERE project_id = ?')
      .get(project.id) as { repo_owner: string; repo_name: string; branch: string } | undefined;
    const pat = getUserGitHubPat(uid);

    if (!link || !pat) {
      const cached = db
        .prepare('SELECT * FROM build_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 15')
        .all(project.id);
      res.json({
        buildRuns: cached,
        githubConnected: Boolean(pat),
        repoLinked: Boolean(link),
      });
      return;
    }

    try {
      const buildRuns = await syncProjectWorkflowRuns(String(project.id), pat);
      res.json({ buildRuns, githubConnected: true, repoLinked: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch GitHub Actions runs.',
      });
    }
  });

  app.post('/api/projects/:id/github/trigger-build', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const pat = getUserGitHubPat(uid);
    if (!pat) {
      res.status(400).json({ error: 'Connect your GitHub account before triggering CI builds.' });
      return;
    }
    const link = db
      .prepare('SELECT repo_owner, repo_name, branch FROM project_github_links WHERE project_id = ?')
      .get(project.id) as { repo_owner: string; repo_name: string; branch: string } | undefined;
    if (!link) {
      res.status(400).json({ error: 'Push this project to a GitHub repository first.' });
      return;
    }

    try {
      await triggerWorkflowDispatch(
        pat,
        link.repo_owner,
        link.repo_name,
        'android-build.yml',
        link.branch
      );
      await new Promise((r) => setTimeout(r, 1200));
      const buildRuns = await syncProjectWorkflowRuns(String(project.id), pat);

      addNotification(
        uid,
        String(project.id),
        'info',
        'Android CI Build Dispatched',
        `Triggered android-build.yml on ${link.repo_owner}/${link.repo_name}@${link.branch}.`
      );

      res.json({ ok: true, buildRuns });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to trigger GitHub Actions build. Ensure .github/workflows/android-build.yml is pushed.',
      });
    }
  });

  app.get('/api/projects/:id/github/artifacts/:artifactId/download', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const artifactId = Number(req.params.artifactId);
    if (!Number.isInteger(artifactId) || artifactId <= 0) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const pat = getUserGitHubPat(uid);
    if (!pat) {
      res.status(400).json({ error: 'GitHub account is not connected.' });
      return;
    }
    const link = db
      .prepare('SELECT repo_owner, repo_name FROM project_github_links WHERE project_id = ?')
      .get(project.id) as { repo_owner: string; repo_name: string } | undefined;
    if (!link) {
      res.status(404).json({ error: 'Project is not linked to a GitHub repository.' });
      return;
    }

    try {
      const { buffer, filename } = await downloadArtifactZip(
        pat,
        link.repo_owner,
        link.repo_name,
        artifactId
      );
      let resolvedName = filename;
      const runRows = db
        .prepare('SELECT artifacts_json FROM build_runs WHERE project_id = ?')
        .all(project.id) as { artifacts_json: string }[];
      for (const r of runRows) {
        try {
          const parsed = JSON.parse(r.artifacts_json) as { id: number; name: string }[];
          const found = parsed.find((a) => a.id === artifactId);
          if (found?.name) {
            resolvedName = `${found.name.replace(/[^a-zA-Z0-9._-]/g, '_')}.zip`;
            break;
          }
        } catch {
          // ignore
        }
      }
      const safePkg = String(project.package_id || 'app').replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safePkg}-${resolvedName}"`);
      res.send(buffer);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to download GitHub Actions artifact.',
      });
    }
  });

  // --- UPDATE: GOOGLE PLAY STORE RELEASE MANAGER ---
  app.get('/api/projects/:id/release/inspect', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const files = db
      .prepare('SELECT path, content FROM project_files WHERE project_id = ?')
      .all(project.id) as { path: string; content: string }[];

    const latestRelease = db
      .prepare(
        `SELECT version_code FROM release_records WHERE project_id = ? AND status IN ('built', 'submitted', 'validated')
         ORDER BY version_code DESC LIMIT 1`
      )
      .get(project.id) as { version_code: number } | undefined;

    const signing = db
      .prepare('SELECT key_alias, keystore_filename, original_package_id, updated_at FROM signing_configs WHERE project_id = ?')
      .get(project.id) as
      | { key_alias: string; keystore_filename: string; original_package_id: string; updated_at: string }
      | undefined;

    const playCfg = db
      .prepare('SELECT service_account_email, updated_at FROM play_configs WHERE user_id = ?')
      .get(uid) as { service_account_email: string; updated_at: string } | undefined;

    const report = inspectAndroidProject({
      files,
      expectedPackageId: String(project.package_id),
      latestReleasedVersionCode: latestRelease ? latestRelease.version_code : null,
      hasVaultSigningConfig: Boolean(signing),
      signingKeyAlias: signing?.key_alias ?? null,
    });

    res.json({
      report,
      signingConfigured: Boolean(signing),
      signingMeta: signing || null,
      playConfigured: Boolean(playCfg),
      playMeta: playCfg || null,
      releases: db
        .prepare('SELECT * FROM release_records WHERE project_id = ? ORDER BY created_at DESC LIMIT 20')
        .all(project.id),
    });
  });

  app.post('/api/projects/:id/release/increment-version', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const { nextVersionName } = req.body as { nextVersionName?: string };
    const nextCode = Number(project.version_code) + 1;
    const cleanVersionName =
      (nextVersionName || '').trim() ||
      (() => {
        const parts = String(project.version_name || '1.0.0').split('.').map(Number);
        if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
          parts[2] += 1;
          return parts.join('.');
        }
        return `${project.version_name}.${nextCode}`;
      })();

    const gradleRow = db
      .prepare('SELECT id, content FROM project_files WHERE project_id = ? AND path = ?')
      .get(project.id, 'app/build.gradle.kts') as { id: string; content: string } | undefined;
    if (!gradleRow) {
      res.status(400).json({ error: 'app/build.gradle.kts not found in project.' });
      return;
    }

    createProjectSnapshot(String(project.id), `Before version bump to ${cleanVersionName} (${nextCode})`, 'pre_release');

    const updatedGradle = gradleRow.content
      .replace(/versionCode\s*=\s*\d+/, `versionCode = ${nextCode}`)
      .replace(/versionName\s*=\s*"[^"]+"/, `versionName = "${cleanVersionName}"`);

    const ts = nowIso();
    db.transaction(() => {
      db.prepare('UPDATE project_files SET content = ?, updated_at = ? WHERE id = ?').run(
        updatedGradle,
        ts,
        gradleRow.id
      );
      db.prepare('UPDATE projects SET version_code = ?, version_name = ?, updated_at = ? WHERE id = ?').run(
        nextCode,
        cleanVersionName,
        ts,
        project.id
      );
    })();

    res.json({
      ok: true,
      versionName: cleanVersionName,
      versionCode: nextCode,
      project: formatProjectSummary(getOwnedProject(String(project.id), uid)!),
    });
  });

  app.post('/api/projects/:id/release/signing', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const { keyAlias, keystoreFilename, storePassword, keyPassword, keystoreBase64 } = req.body as {
      keyAlias?: string;
      keystoreFilename?: string;
      storePassword?: string;
      keyPassword?: string;
      keystoreBase64?: string;
    };

    if (!keyAlias?.trim() || !storePassword || !keyPassword) {
      res.status(400).json({ error: 'Key alias, store password, and key password are required.' });
      return;
    }

    const existing = db
      .prepare('SELECT original_package_id FROM signing_configs WHERE project_id = ?')
      .get(project.id) as { original_package_id: string } | undefined;

    if (existing && existing.original_package_id !== project.package_id) {
      res.status(409).json({
        error: `Cannot alter signing identity: original package ID "${existing.original_package_id}" must be preserved.`,
      });
      return;
    }

    const ts = nowIso();
    db.prepare(
      `INSERT INTO signing_configs (
        id, project_id, user_id, key_alias, keystore_filename,
        encrypted_store_pass, encrypted_key_pass, encrypted_keystore_b64,
        original_package_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET
        key_alias = excluded.key_alias,
        keystore_filename = excluded.keystore_filename,
        encrypted_store_pass = excluded.encrypted_store_pass,
        encrypted_key_pass = excluded.encrypted_key_pass,
        encrypted_keystore_b64 = COALESCE(excluded.encrypted_keystore_b64, signing_configs.encrypted_keystore_b64),
        updated_at = excluded.updated_at`
    ).run(
      crypto.randomUUID(),
      project.id,
      uid,
      keyAlias.trim(),
      (keystoreFilename || 'release-upload-key.jks').trim(),
      encryptSecret(storePassword),
      encryptSecret(keyPassword),
      keystoreBase64 ? encryptSecret(keystoreBase64) : null,
      String(project.package_id),
      ts
    );

    res.json({ ok: true, keyAlias: keyAlias.trim() });
  });

  app.post('/api/projects/:id/release/prepare', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const files = db
      .prepare('SELECT path, content FROM project_files WHERE project_id = ?')
      .all(project.id) as { path: string; content: string }[];
    const signing = db
      .prepare('SELECT key_alias FROM signing_configs WHERE project_id = ?')
      .get(project.id) as { key_alias: string } | undefined;
    const latestRelease = db
      .prepare(
        `SELECT version_code FROM release_records WHERE project_id = ? AND status IN ('built', 'submitted', 'validated')
         ORDER BY version_code DESC LIMIT 1`
      )
      .get(project.id) as { version_code: number } | undefined;

    const report = inspectAndroidProject({
      files,
      expectedPackageId: String(project.package_id),
      latestReleasedVersionCode: latestRelease ? latestRelease.version_code : null,
      hasVaultSigningConfig: Boolean(signing),
      signingKeyAlias: signing?.key_alias ?? null,
    });

    const releaseId = crypto.randomUUID();
    const ts = nowIso();
    const versionName = report.versionName || String(project.version_name);
    const versionCode = report.versionCode || Number(project.version_code);

    if (report.errors.length > 0) {
      const errorLog = report.errors.join('\n');
      db.prepare(
        `INSERT INTO release_records (
          id, project_id, package_id, version_name, version_code, build_type,
          status, diagnostics_json, error_log, created_at
        ) VALUES (?, ?, ?, ?, ?, 'aab', 'failed', ?, ?, ?)`
      ).run(releaseId, project.id, String(project.package_id), versionName, versionCode, JSON.stringify(report), errorLog, ts);
      res.status(400).json({ error: 'Android release validation failed.', report, releaseId });
      return;
    }

    // Generate real validated Release Source + CI Bundle ZIP so user always has a real downloadable package
    const bundleZip = await buildCleanProjectZip({
      projectName: String(project.name),
      packageId: String(project.package_id),
      versionName,
      versionCode,
      files,
      inspection: report,
    });
    const releasesDir = path.resolve(process.cwd(), 'data', 'releases');
    if (!fs.existsSync(releasesDir)) fs.mkdirSync(releasesDir, { recursive: true });
    const artifactName = `${String(project.package_id).replace(/[^a-zA-Z0-9._-]/g, '_')}-v${versionName}-${versionCode}-release-bundle.zip`;
    fs.writeFileSync(path.join(releasesDir, `${releaseId}.zip`), bundleZip);

    const status = report.environment.canCompileAabLocally ? 'validated' : 'env_missing';
    const errorLog = report.environment.canCompileAabLocally
      ? null
      : 'Local container does not include Android SDK / Gradle / JDK toolchain to compile binary .aab directly. Validated Release Source & GitHub Actions AAB CI Bundle (.zip) generated for cloud signing.';

    db.prepare(
      `INSERT INTO release_records (
        id, project_id, package_id, version_name, version_code, build_type,
        status, diagnostics_json, error_log, artifact_name, created_at
      ) VALUES (?, ?, ?, ?, ?, 'aab', ?, ?, ?, ?, ?)`
    ).run(
      releaseId,
      project.id,
      String(project.package_id),
      versionName,
      versionCode,
      status,
      JSON.stringify(report),
      errorLog,
      artifactName,
      ts
    );

    db.prepare(
      `UPDATE projects SET latest_release_version = ?, status = 'release_ready', updated_at = ? WHERE id = ?`
    ).run(`v${versionName} (${versionCode})`, ts, project.id);

    res.json({
      releaseId,
      status,
      artifactName,
      errorLog,
      report,
      project: formatProjectSummary(getOwnedProject(String(project.id), uid)!),
      releases: db
        .prepare('SELECT * FROM release_records WHERE project_id = ? ORDER BY created_at DESC LIMIT 20')
        .all(project.id),
    });
  });

  app.get('/api/projects/:id/release/download/:releaseId', attachPersonalOwner, (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const record = db
      .prepare('SELECT * FROM release_records WHERE id = ? AND project_id = ?')
      .get(req.params.releaseId, project.id) as { artifact_name?: string } | undefined;
    if (!record || !record.artifact_name) {
      res.status(404).json({ error: 'Release artifact not found.' });
      return;
    }
    const baseDir = path.resolve(process.cwd(), 'data', 'releases');
    const resolved = path.resolve(baseDir, `${req.params.releaseId}.zip`);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Release file missing on disk.' });
      return;
    }
    res.download(resolved, record.artifact_name);
  });

  // --- GOOGLE PLAY DEVELOPER API CREDENTIALS & VERIFICATION ---
  app.get('/api/play/config', attachPersonalOwner, (req: StudioRequest, res) => {
    const row = db
      .prepare('SELECT service_account_email, updated_at FROM play_configs WHERE user_id = ?')
      .get(req.user!.uid) as { service_account_email: string; updated_at: string } | undefined;
    res.json({ configured: Boolean(row), config: row || null });
  });

  app.post('/api/play/config', attachPersonalOwner, (req: StudioRequest, res) => {
    const { serviceAccountJson } = req.body as { serviceAccountJson?: string };
    if (!serviceAccountJson?.trim()) {
      res.status(400).json({ error: 'Service Account JSON is required.' });
      return;
    }
    try {
      const parsed = JSON.parse(serviceAccountJson) as { client_email?: string; private_key?: string };
      if (!parsed.client_email || !parsed.private_key) {
        res.status(400).json({ error: 'JSON must include client_email and private_key fields.' });
        return;
      }
      const ts = nowIso();
      db.prepare(
        `INSERT INTO play_configs (id, user_id, service_account_email, encrypted_service_account_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           service_account_email = excluded.service_account_email,
           encrypted_service_account_json = excluded.encrypted_service_account_json,
           updated_at = excluded.updated_at`
      ).run(crypto.randomUUID(), req.user!.uid, parsed.client_email, encryptSecret(serviceAccountJson.trim()), ts);

      res.json({ configured: true, serviceAccountEmail: parsed.client_email });
    } catch {
      res.status(400).json({ error: 'Invalid JSON syntax.' });
    }
  });

  app.post('/api/projects/:id/release/verify-play', attachPersonalOwner, async (req: StudioRequest, res) => {
    const uid = req.user!.uid;
    const project = getOwnedProject(String(req.params.id), uid);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const { confirmedByUser } = req.body as { confirmedByUser?: boolean };
    if (!confirmedByUser) {
      res.status(400).json({ error: 'Explicit user confirmation is required before contacting Google Play Console.' });
      return;
    }
    const playCfg = db
      .prepare('SELECT encrypted_service_account_json FROM play_configs WHERE user_id = ?')
      .get(uid) as { encrypted_service_account_json: string } | undefined;
    if (!playCfg) {
      res.status(400).json({ error: 'Configure your Google Play Service Account JSON in Settings > Security first.' });
      return;
    }

    try {
      const saJson = decryptSecret(playCfg.encrypted_service_account_json);
      const result = await verifyGooglePlayPackageAccess({
        serviceAccountJsonRaw: saJson,
        packageId: String(project.package_id),
      });
      res.json({ ok: true, result });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Google Play API verification failed.' });
    }
  });

  // --- UTOPIAN AI SELF-PROJECT ANDROID ZIP EXPORT & VALIDATION ---
  const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function getSafeExportsDir(): string {
    const dir = path.resolve(process.cwd(), 'data', 'exports');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  function cleanupOldExportZips(exportsDir: string, keepLatest = 3): void {
    try {
      const entries = fs
        .readdirSync(exportsDir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.zip'))
        .map((e) => {
          const full = path.join(exportsDir, e.name);
          return { full, mtimeMs: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const stale of entries.slice(keepLatest)) {
        fs.unlinkSync(stale.full);
      }
    } catch {
      // non-fatal cleanup error
    }
  }

  app.get('/api/studio/android-export/validate', attachPersonalOwner, (_req: StudioRequest, res) => {
    try {
      const validation = validateUtopianAndroidProject();
      res.json({ validation });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to validate Utopian AI Android project.',
      });
    }
  });

  app.post('/api/studio/android-export/prepare', attachPersonalOwner, async (req: StudioRequest, res) => {
    try {
      const result = await buildUtopianAndroidZip();
      const exportsDir = getSafeExportsDir();
      cleanupOldExportZips(exportsDir, 2);

      const exportId = crypto.randomUUID();
      const targetPath = path.resolve(exportsDir, `${exportId}.zip`);
      if (!targetPath.startsWith(exportsDir + path.sep)) {
        res.status(500).json({ error: 'Invalid export path resolved.' });
        return;
      }
      fs.writeFileSync(targetPath, result.buffer);

      addNotification(
        req.user!.uid,
        null,
        result.validation.isReadyForExport ? 'success' : 'warning',
        'Android Project ZIP Prepared',
        `${result.filename} (${result.totalFiles} files, ${(result.sizeBytes / 1024).toFixed(0)} KB) ready for GitHub Actions.`
      );

      res.json({
        exportId,
        projectName: result.validation.projectName,
        zipFilename: result.filename,
        zipSizeBytes: result.sizeBytes,
        totalFilesIncluded: result.totalFiles,
        validation: result.validation,
        downloadUrl: `/api/studio/android-export/download/${exportId}`,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to generate Utopian AI Android ZIP archive.',
      });
    }
  });

  app.get('/api/studio/android-export/download/:exportId', attachPersonalOwner, (req: StudioRequest, res) => {
    const exportId = String(req.params.exportId || '');
    if (!UUID_V4_RE.test(exportId)) {
      res.status(400).json({ error: 'Invalid export ID.' });
      return;
    }
    const exportsDir = getSafeExportsDir();
    const targetPath = path.resolve(exportsDir, `${exportId}.zip`);
    if (!targetPath.startsWith(exportsDir + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Export ZIP not found or expired. Please prepare a new export.' });
      return;
    }
    const stat = fs.statSync(targetPath);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Utopian-AI-android-project.zip"');
    res.setHeader('Content-Length', String(stat.size));
    res.sendFile(targetPath);
  });

  app.get('/api/studio/android-export/download', attachPersonalOwner, async (_req: StudioRequest, res) => {
    try {
      const result = await buildUtopianAndroidZip();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('Content-Length', String(result.sizeBytes));
      res.send(result.buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to download Utopian AI Android ZIP.',
      });
    }
  });

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Utopian AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
