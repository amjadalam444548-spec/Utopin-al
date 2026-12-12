import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';

export interface ProjectFileRow {
  path: string;
  content: string;
}

export interface ValidationCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface AndroidInspectionReport {
  packageId: string | null;
  namespace: string | null;
  versionName: string | null;
  versionCode: number | null;
  minSdk: number | null;
  targetSdk: number | null;
  compileSdk: number | null;
  minifyEnabled: boolean;
  shrinkResources: boolean;
  permissions: string[];
  hasGradleConfig: boolean;
  hasManifest: boolean;
  hasMainActivity: boolean;
  hasProguardRules: boolean;
  hasSigningConfig: boolean;
  signingKeyAlias: string | null;
  identityPreserved: boolean;
  versionCodeMonotonic: boolean;
  missingRequiredFiles: string[];
  validationChecks: ValidationCheckItem[];
  isBuildReady: boolean;
  errors: string[];
  warnings: string[];
  passedChecks: number;
  totalChecks: number;
  environment: {
    javaAvailable: boolean;
    gradleAvailable: boolean;
    keytoolAvailable: boolean;
    androidSdkConfigured: boolean;
    canCompileAabLocally: boolean;
  };
}

export const REQUIRED_ANDROID_FILES = [
  'README.md',
  '.gitignore',
  'gradle.properties',
  'build.gradle.kts',
  'settings.gradle.kts',
  'gradle/libs.versions.toml',
  'gradle/wrapper/gradle-wrapper.properties',
  'gradlew',
  'gradlew.bat',
  'app/build.gradle.kts',
  'app/proguard-rules.pro',
  'app/src/main/AndroidManifest.xml',
  'app/src/main/res/values/strings.xml',
  'app/src/main/res/values/themes.xml',
  'app/src/main/res/drawable/ic_launcher_foreground.xml',
  'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
  '.github/workflows/android-build.yml',
];

const EXCLUDED_EXPORT_PATTERNS = [
  /\.jks$/i,
  /\.keystore$/i,
  /^keystore\.properties$/i,
  /^local\.properties$/i,
  /^\.env($|\.)/i,
  /^(\.gradle|build|app\/build|node_modules)\//i,
];

export function isPathExcludedFromExport(filePath: string): boolean {
  const clean = filePath.replace(/^\/+/, '');
  return EXCLUDED_EXPORT_PATTERNS.some((rx) => rx.test(clean));
}

function checkCommandExists(cmd: string): boolean {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function inspectAndroidProject(params: {
  files: ProjectFileRow[];
  expectedPackageId: string;
  latestReleasedVersionCode: number | null;
  hasVaultSigningConfig: boolean;
  signingKeyAlias: string | null;
}): AndroidInspectionReport {
  const fileMap = new Map(params.files.map((f) => [f.path, f.content]));
  const gradleContent =
    fileMap.get('app/build.gradle.kts') ?? fileMap.get('app/build.gradle') ?? '';
  const rootGradleContent =
    fileMap.get('build.gradle.kts') ?? fileMap.get('build.gradle') ?? '';
  const settingsContent =
    fileMap.get('settings.gradle.kts') ?? fileMap.get('settings.gradle') ?? '';
  const manifestContent = fileMap.get('app/src/main/AndroidManifest.xml') ?? '';
  const stringsContent = fileMap.get('app/src/main/res/values/strings.xml') ?? '';
  const themesContent = fileMap.get('app/src/main/res/values/themes.xml') ?? '';
  const workflowContent = fileMap.get('.github/workflows/android-build.yml') ?? '';
  const proguardContent = fileMap.get('app/proguard-rules.pro') ?? '';
  const hasMainActivity = params.files.some(
    (f) => f.path.endsWith('MainActivity.kt') || f.path.endsWith('MainActivity.java')
  );

  const missingRequiredFiles = REQUIRED_ANDROID_FILES.filter((req) => !fileMap.has(req));

  const appIdMatch = gradleContent.match(/applicationId\s*=?\s*["']([^"']+)["']/);
  const namespaceMatch = gradleContent.match(/namespace\s*=?\s*["']([^"']+)["']/);
  const versionNameMatch = gradleContent.match(/versionName\s*=?\s*["']([^"']+)["']/);
  const versionCodeMatch = gradleContent.match(/versionCode\s*=?\s*(\d+)/);
  const minSdkMatch = gradleContent.match(/minSdk\s*=?\s*(\d+)/);
  const targetSdkMatch = gradleContent.match(/targetSdk\s*=?\s*(\d+)/);
  const compileSdkMatch = gradleContent.match(/compileSdk\s*=?\s*(\d+)/);

  const packageId = appIdMatch ? appIdMatch[1] : null;
  const namespace = namespaceMatch ? namespaceMatch[1] : null;
  const versionName = versionNameMatch ? versionNameMatch[1] : null;
  const versionCode = versionCodeMatch ? parseInt(versionCodeMatch[1], 10) : null;
  const minSdk = minSdkMatch ? parseInt(minSdkMatch[1], 10) : null;
  const targetSdk = targetSdkMatch ? parseInt(targetSdkMatch[1], 10) : null;
  const compileSdk = compileSdkMatch ? parseInt(compileSdkMatch[1], 10) : null;

  const minifyEnabled = /isMinifyEnabled\s*=\s*true|minifyEnabled\s+true/.test(gradleContent);
  const shrinkResources = /isShrinkResources\s*=\s*true|shrinkResources\s+true/.test(gradleContent);

  const permissions: string[] = [];
  const permRegex = /<uses-permission[^>]*android:name\s*=\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = permRegex.exec(manifestContent)) !== null) {
    permissions.push(match[1]);
  }

  const hasGradleConfig = gradleContent.length > 0 && rootGradleContent.length > 0 && settingsContent.includes(':app');
  const hasManifest =
    manifestContent.includes('<manifest') &&
    manifestContent.includes('<application') &&
    manifestContent.includes('android.intent.action.MAIN');
  const hasResources =
    stringsContent.includes('app_name') &&
    themesContent.includes('Theme.App') &&
    fileMap.has('app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml');
  const hasWorkflow =
    workflowContent.includes('assembleRelease') &&
    workflowContent.includes('bundleRelease') &&
    workflowContent.includes('upload-artifact');
  const hasProguardRules = proguardContent.length > 0;
  const hasSigningInGradle = /signingConfigs\s*\{/.test(gradleContent);
  const hasSigningConfig = params.hasVaultSigningConfig || hasSigningInGradle;

  const identityPreserved = Boolean(packageId && packageId === params.expectedPackageId);
  const versionCodeMonotonic =
    versionCode !== null &&
    (params.latestReleasedVersionCode === null || versionCode > params.latestReleasedVersionCode);

  const validationChecks: ValidationCheckItem[] = [
    {
      id: 'structure',
      label: 'Required Project Files & Gradle Wrapper',
      passed: missingRequiredFiles.length === 0,
      detail:
        missingRequiredFiles.length === 0
          ? `All ${REQUIRED_ANDROID_FILES.length} required files present`
          : `Missing: ${missingRequiredFiles.slice(0, 3).join(', ')}${missingRequiredFiles.length > 3 ? ` (+${missingRequiredFiles.length - 3} more)` : ''}`,
    },
    {
      id: 'gradle',
      label: 'Gradle & Dependency Configuration',
      passed: hasGradleConfig && Boolean(versionName) && versionCode !== null,
      detail: hasGradleConfig
        ? `AGP + Kotlin DSL configured (v${versionName || '?'}, code ${versionCode ?? '?'})`
        : 'Missing root build.gradle.kts, settings.gradle.kts, or app/build.gradle.kts',
    },
    {
      id: 'package',
      label: 'Package Identity & MainActivity',
      passed: identityPreserved && hasMainActivity,
      detail: identityPreserved
        ? `${packageId} verified with MainActivity`
        : `Package mismatch or missing MainActivity`,
    },
    {
      id: 'manifest',
      label: 'AndroidManifest.xml & Launcher Activity',
      passed: hasManifest,
      detail: hasManifest ? 'Manifest and MAIN/LAUNCHER intent valid' : 'Invalid or missing AndroidManifest.xml',
    },
    {
      id: 'resources',
      label: 'Android Resources & Adaptive Icons',
      passed: hasResources,
      detail: hasResources ? 'strings.xml, themes.xml, and adaptive launcher icon present' : 'Missing required res/ values or launcher icon',
    },
    {
      id: 'workflow',
      label: 'GitHub Actions APK & AAB Workflow',
      passed: hasWorkflow,
      detail: hasWorkflow ? '.github/workflows/android-build.yml ready for APK + AAB' : 'Missing or incomplete CI workflow YAML',
    },
  ];

  const isBuildReady = validationChecks.every((c) => c.passed);

  const errors: string[] = [];
  const warnings: string[] = [];

  if (!hasGradleConfig) errors.push('Incomplete Gradle configuration (check build.gradle.kts, settings.gradle.kts, app/build.gradle.kts).');
  if (!hasManifest) errors.push('Missing or invalid app/src/main/AndroidManifest.xml.');
  if (!hasMainActivity) errors.push('Missing MainActivity entry point.');
  if (!packageId) errors.push('applicationId is missing in app/build.gradle.kts.');
  if (packageId && !identityPreserved) {
    errors.push(
      `applicationId mismatch: found "${packageId}", expected "${params.expectedPackageId}". Preserve original application identity.`
    );
  }
  if (!versionName) errors.push('versionName is missing in app/build.gradle.kts.');
  if (versionCode === null) errors.push('versionCode is missing in app/build.gradle.kts.');
  if (params.latestReleasedVersionCode !== null && versionCode !== null && versionCode <= params.latestReleasedVersionCode) {
    errors.push(
      `versionCode (${versionCode}) must be strictly greater than latest release versionCode (${params.latestReleasedVersionCode}).`
    );
  }
  if (missingRequiredFiles.length > 0) {
    warnings.push(`Missing ${missingRequiredFiles.length} standard scaffolding file(s): ${missingRequiredFiles.join(', ')}. Use Auto-Repair before pushing.`);
  }
  if (targetSdk !== null && targetSdk < 34) {
    warnings.push(`targetSdk ${targetSdk} is below modern Android 14+ target requirements.`);
  }
  if (!minifyEnabled) warnings.push('Release R8/ProGuard minification (isMinifyEnabled = true) is disabled.');
  if (!hasProguardRules) warnings.push('Missing app/proguard-rules.pro file.');
  if (!hasSigningConfig) warnings.push('Personal release signing keystore not configured yet (unsigned/debug builds still work).');

  const javaAvailable = checkCommandExists('java');
  const gradleAvailable = checkCommandExists('gradle');
  const keytoolAvailable = checkCommandExists('keytool');
  const androidSdkConfigured = Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT);
  const canCompileAabLocally = javaAvailable && gradleAvailable && androidSdkConfigured;

  const passedChecks = validationChecks.filter((c) => c.passed).length;

  return {
    packageId,
    namespace,
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    compileSdk,
    minifyEnabled,
    shrinkResources,
    permissions,
    hasGradleConfig,
    hasManifest,
    hasMainActivity,
    hasProguardRules,
    hasSigningConfig,
    signingKeyAlias: params.signingKeyAlias,
    identityPreserved,
    versionCodeMonotonic,
    missingRequiredFiles,
    validationChecks,
    isBuildReady,
    errors,
    warnings,
    passedChecks,
    totalChecks: validationChecks.length,
    environment: {
      javaAvailable,
      gradleAvailable,
      keytoolAvailable,
      androidSdkConfigured,
      canCompileAabLocally,
    },
  };
}

export async function buildCleanProjectZip(params: {
  projectName: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  files: ProjectFileRow[];
  inspection?: AndroidInspectionReport;
}): Promise<Buffer> {
  const zip = new JSZip();
  for (const file of params.files) {
    if (!isPathExcludedFromExport(file.path)) {
      zip.file(file.path, file.content);
    }
  }

  if (!params.files.some((f) => f.path === 'README.md')) {
    zip.file(
      'README.md',
      `# ${params.projectName}\n\nPackage ID: ${params.packageId}\nVersion: ${params.versionName} (${params.versionCode})\n\nRun \`./gradlew assembleRelease bundleRelease\` with JDK 17 and Android SDK.\n`
    );
  }

  if (params.inspection) {
    zip.file(
      'release-inspection-report.json',
      JSON.stringify(
        {
          projectName: params.projectName,
          packageId: params.packageId,
          versionName: params.versionName,
          versionCode: params.versionCode,
          inspectedAt: new Date().toISOString(),
          inspection: params.inspection,
        },
        null,
        2
      )
    );
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

interface ServiceAccountJson {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

async function getGooglePlayAccessToken(sa: ServiceAccountJson): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  ).toString('base64url');

  const signInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signInput);
  const signature = signer.sign(sa.private_key, 'base64url');
  const assertion = `${signInput}.${signature}`;

  const tokenRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${errText}`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('Google OAuth did not return an access_token.');
  }
  return tokenData.access_token;
}

export async function verifyGooglePlayPackageAccess(params: {
  serviceAccountJsonRaw: string;
  packageId: string;
}): Promise<{ editId: string; packageId: string; expiryTimeSeconds: string }> {
  const sa = JSON.parse(params.serviceAccountJsonRaw) as ServiceAccountJson;
  if (!sa.client_email || !sa.private_key) {
    throw new Error('Invalid Google Play service account JSON (missing client_email or private_key).');
  }
  const token = await getGooglePlayAccessToken(sa);

  const editRes = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(params.packageId)}/edits`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }
  );

  if (!editRes.ok) {
    const errText = await editRes.text();
    throw new Error(`Google Play API rejected edit creation (${editRes.status}): ${errText}`);
  }

  const editData = (await editRes.json()) as { id: string; expiryTimeSeconds: string };
  await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(params.packageId)}/edits/${encodeURIComponent(editData.id)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  ).catch(() => undefined);

  return {
    editId: editData.id,
    packageId: params.packageId,
    expiryTimeSeconds: editData.expiryTimeSeconds,
  };
}
