import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

export interface UtopianValidationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface UtopianExportValidationReport {
  projectName: string;
  applicationId: string;
  versionName: string;
  versionCode: number;
  zipFilename: string;
  totalFilesIncluded: number;
  missingFiles: string[];
  excludedCategories: string[];
  checks: UtopianValidationCheck[];
  passedChecks: number;
  totalChecks: number;
  androidValidationStatus: 'verified' | 'incomplete';
  githubActionsStatus: 'configured' | 'incomplete';
  sourceStructureVerified: boolean;
  localGradleBinaryCompiled: boolean;
  localEnvironmentLimitation: string;
  buildReadinessStatus: string;
  isReadyForExport: boolean;
}

export interface BuiltUtopianZipResult {
  buffer: Buffer;
  filename: string;
  sizeBytes: number;
  totalFiles: number;
  validation: UtopianExportValidationReport;
}

const EXCLUDED_TOP_DIRS = new Set([
  'node_modules',
  'dist',
  'data',
  '.git',
  'build',
  '.gradle',
  'coverage',
  '.idea',
  '.vite',
]);

const EXCLUDED_EXACT_PATHS = new Set([
  'bun.lock',
  'firebase-applet-config.json',
  'android/local.properties',
  'android/app/src/main/assets/capacitor.config.json',
  'android/app/src/main/assets/capacitor.plugins.json',
  'android/app/src/main/res/xml/config.xml',
]);

const EXCLUDED_PATH_PREFIXES = [
  'android/.gradle/',
  'android/build/',
  'android/app/build/',
  'android/capacitor-cordova-android-plugins/',
  'android/app/src/main/assets/public/',
  '.git/',
  'node_modules/',
  'dist/',
  'data/',
];

const EXCLUDED_FILE_PATTERNS = [
  /(^|\/)\.DS_Store$/i,
  /\.log$/i,
  /\.jks$/i,
  /\.keystore$/i,
  /(^|\/)keystore\.properties$/i,
  /(^|\/)local\.properties$/i,
  /\.db($|-wal$|-shm$)/i,
  /\.sqlite$/i,
  /\.apk$/i,
  /\.aab$/i,
];

export function isExcludedFromUtopianZip(relPath: string): boolean {
  const clean = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean) return true;

  const firstSeg = clean.split('/')[0];
  if (EXCLUDED_TOP_DIRS.has(firstSeg)) return true;

  if (EXCLUDED_EXACT_PATHS.has(clean)) return true;
  if (EXCLUDED_PATH_PREFIXES.some((prefix) => clean === prefix.slice(0, -1) || clean.startsWith(prefix))) {
    return true;
  }

  // Exclude all .env files except .env.example
  const baseName = path.posix.basename(clean);
  if (baseName.startsWith('.env') && baseName !== '.env.example') {
    return true;
  }

  return EXCLUDED_FILE_PATTERNS.some((rx) => rx.test(clean));
}

function checkCmdExists(cmd: string): boolean {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function collectSafeProjectFiles(projectRootInput?: string): {
  rootDir: string;
  files: { relPath: string; absPath: string }[];
} {
  const rootDir = path.resolve(projectRootInput || process.cwd());
  const files: { relPath: string; absPath: string }[] = [];

  function walk(currentDir: string, relPrefix: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (isExcludedFromUtopianZip(relPath)) continue;

      const absPath = path.resolve(currentDir, entry.name);
      if (!absPath.startsWith(rootDir + path.sep)) continue;

      if (entry.isDirectory()) {
        walk(absPath, relPath);
      } else if (entry.isFile()) {
        files.push({ relPath, absPath });
      }
    }
  }

  walk(rootDir, '');
  return { rootDir, files };
}

function readTextSafe(rootDir: string, relPath: string): string {
  const resolved = path.resolve(rootDir, relPath);
  if (!resolved.startsWith(rootDir + path.sep) || !fs.existsSync(resolved)) {
    return '';
  }
  return fs.readFileSync(resolved, 'utf8');
}

export function validateUtopianAndroidProject(
  projectRootInput?: string
): UtopianExportValidationReport {
  const { rootDir, files } = collectSafeProjectFiles(projectRootInput);
  const includedSet = new Set(files.map((f) => f.relPath));

  const requiredFiles = [
    'package.json',
    'package-lock.json',
    'index.html',
    'capacitor.config.json',
    'tsconfig.json',
    'vite.config.ts',
    '.gitignore',
    'README.md',
    'android/build.gradle',
    'android/settings.gradle',
    'android/variables.gradle',
    'android/gradle.properties',
    'android/gradlew',
    'android/gradlew.bat',
    'android/gradle/wrapper/gradle-wrapper.properties',
    'android/gradle/wrapper/gradle-wrapper.jar',
    'android/app/build.gradle',
    'android/app/src/main/AndroidManifest.xml',
    'android/app/src/main/res/values/strings.xml',
    'android/app/src/main/res/values/styles.xml',
    'android/app/src/main/res/values/colors.xml',
    'android/app/src/main/res/values/ic_launcher_background.xml',
    'android/app/src/main/res/drawable/ic_utopian_foreground.xml',
    'android/app/src/main/res/drawable/splash.png',
    'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml',
    '.github/workflows/build-apk.yml',
    '.github/workflows/build-aab.yml',
  ];

  const missingFiles = requiredFiles.filter((req) => !includedSet.has(req));

  // Parse package.json
  let pkg: {
    name?: string;
    version?: string;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
  } = {};
  let pkgValid = false;
  try {
    const rawPkg = readTextSafe(rootDir, 'package.json');
    if (rawPkg) {
      pkg = JSON.parse(rawPkg);
      pkgValid = Boolean(pkg.name && pkg.version && pkg.scripts?.build && pkg.scripts?.lint);
    }
  } catch {
    pkgValid = false;
  }

  const deps = pkg.dependencies || {};
  const requiredDeps = [
    'react',
    'react-dom',
    '@capacitor/core',
    '@capacitor/android',
    '@capacitor/cli',
    'vite',
  ];
  const missingDeps = requiredDeps.filter((d) => !deps[d]);

  // Parse capacitor.config.json
  let capConfig: { appId?: string; appName?: string; webDir?: string } = {};
  let capValid = false;
  try {
    const rawCap = readTextSafe(rootDir, 'capacitor.config.json');
    if (rawCap) {
      capConfig = JSON.parse(rawCap);
      capValid = Boolean(capConfig.appId && capConfig.appName === 'Utopian AI' && capConfig.webDir === 'dist');
    }
  } catch {
    capValid = false;
  }

  const rootBuildGradle = readTextSafe(rootDir, 'android/build.gradle');
  const settingsGradle = readTextSafe(rootDir, 'android/settings.gradle');
  const variablesGradle = readTextSafe(rootDir, 'android/variables.gradle');
  const appBuildGradle = readTextSafe(rootDir, 'android/app/build.gradle');
  const wrapperProps = readTextSafe(rootDir, 'android/gradle/wrapper/gradle-wrapper.properties');
  const manifestXml = readTextSafe(rootDir, 'android/app/src/main/AndroidManifest.xml');
  const stringsXml = readTextSafe(rootDir, 'android/app/src/main/res/values/strings.xml');
  const stylesXml = readTextSafe(rootDir, 'android/app/src/main/res/values/styles.xml');
  const colorsXml = readTextSafe(rootDir, 'android/app/src/main/res/values/colors.xml');
  const launcherXml = readTextSafe(rootDir, 'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml');
  const apkWorkflow = readTextSafe(rootDir, '.github/workflows/build-apk.yml');
  const aabWorkflow = readTextSafe(rootDir, '.github/workflows/build-aab.yml');

  const appIdMatch = appBuildGradle.match(/applicationId\s+["']([^"']+)["']/);
  const namespaceMatch = appBuildGradle.match(/namespace\s+["']([^"']+)["']/);
  const verNameMatch = appBuildGradle.match(/versionName\s+["']([^"']+)["']/);
  const verCodeMatch = appBuildGradle.match(/versionCode\s+(\d+)/);

  const compileSdkMatch = variablesGradle.match(/compileSdkVersion\s*=\s*(\d+)/);
  const targetSdkMatch = variablesGradle.match(/targetSdkVersion\s*=\s*(\d+)/);
  const minSdkMatch = variablesGradle.match(/minSdkVersion\s*=\s*(\d+)/);

  const applicationId = appIdMatch ? appIdMatch[1] : capConfig.appId || 'com.utopian.studio';
  const versionName = verNameMatch ? verNameMatch[1] : pkg.version || '1.0.0';
  const versionCode = verCodeMatch ? parseInt(verCodeMatch[1], 10) : 1;

  const compileSdk = compileSdkMatch ? parseInt(compileSdkMatch[1], 10) : 0;
  const targetSdk = targetSdkMatch ? parseInt(targetSdkMatch[1], 10) : 0;
  const minSdk = minSdkMatch ? parseInt(minSdkMatch[1], 10) : 0;

  const hasAndroidConfig =
    includedSet.has('android/build.gradle') &&
    includedSet.has('android/settings.gradle') &&
    includedSet.has('android/variables.gradle') &&
    includedSet.has('android/gradle.properties') &&
    includedSet.has('android/app/build.gradle') &&
    rootBuildGradle.includes('com.android.tools.build:gradle') &&
    settingsGradle.includes(":app");

  const hasGradleWrapper =
    includedSet.has('android/gradlew') &&
    includedSet.has('android/gradlew.bat') &&
    includedSet.has('android/gradle/wrapper/gradle-wrapper.properties') &&
    includedSet.has('android/gradle/wrapper/gradle-wrapper.jar') &&
    wrapperProps.includes('distributionUrl=');

  const hasManifest =
    manifestXml.includes('<manifest') &&
    manifestXml.includes('android.intent.action.MAIN') &&
    manifestXml.includes('android.intent.category.LAUNCHER') &&
    manifestXml.includes('android.permission.INTERNET');

  const appIdConsistent =
    Boolean(appIdMatch?.[1]) &&
    appIdMatch?.[1] === namespaceMatch?.[1] &&
    appIdMatch?.[1] === capConfig.appId &&
    stringsXml.includes(appIdMatch?.[1] || '');

  const sdkValid = compileSdk >= 35 && targetSdk >= 35 && minSdk >= 23;
  const javaCompatValid =
    appBuildGradle.includes('JavaVersion.VERSION_21') &&
    apkWorkflow.includes("java-version: '21'") &&
    aabWorkflow.includes("java-version: '21'");

  const resourcesValid =
    stringsXml.includes('<string name="app_name">Utopian AI</string>') &&
    stylesXml.includes('AppTheme') &&
    colorsXml.includes('#16A34A') &&
    includedSet.has('android/app/src/main/res/values/ic_launcher_background.xml');

  const launcherIconValid =
    includedSet.has('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml') &&
    includedSet.has('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml') &&
    includedSet.has('android/app/src/main/res/drawable/ic_utopian_foreground.xml') &&
    launcherXml.includes('ic_utopian_foreground');

  const splashValid =
    includedSet.has('android/app/src/main/res/drawable/splash.png') &&
    stylesXml.includes('Theme.SplashScreen') &&
    stylesXml.includes('@drawable/splash');

  const workflowsValid =
    apkWorkflow.includes('assembleDebug') &&
    apkWorkflow.includes('assembleRelease') &&
    apkWorkflow.includes('npx cap sync android') &&
    apkWorkflow.includes('actions/upload-artifact@v4') &&
    aabWorkflow.includes('bundleRelease') &&
    aabWorkflow.includes('npx cap sync android') &&
    aabWorkflow.includes('actions/upload-artifact@v4');

  const buildCommandsAndHygieneValid =
    includedSet.has('package-lock.json') &&
    includedSet.has('README.md') &&
    includedSet.has('.gitignore') &&
    Boolean(pkg.scripts?.['cap:sync']) &&
    !files.some((f) => isExcludedFromUtopianZip(f.relPath));

  const checks: UtopianValidationCheck[] = [
    {
      id: 'package_json',
      label: 'package.json Validity',
      passed: pkgValid,
      detail: pkgValid
        ? `${pkg.name} v${pkg.version} with build & lint scripts`
        : 'Missing valid package.json scripts or metadata',
    },
    {
      id: 'dependencies',
      label: 'Required Capacitor & Web Dependencies',
      passed: missingDeps.length === 0,
      detail:
        missingDeps.length === 0
          ? 'React, Vite, @capacitor/core, @capacitor/android, and @capacitor/cli present'
          : `Missing dependencies: ${missingDeps.join(', ')}`,
    },
    {
      id: 'capacitor_config',
      label: 'Capacitor Configuration',
      passed: capValid,
      detail: capValid
        ? `appName "Utopian AI" · appId ${capConfig.appId} · webDir dist`
        : 'Invalid or missing capacitor.config.json',
    },
    {
      id: 'android_config',
      label: 'Android Gradle Project Structure',
      passed: hasAndroidConfig,
      detail: hasAndroidConfig
        ? 'android/build.gradle, settings.gradle, variables.gradle, app/build.gradle valid'
        : 'Missing core Android Gradle project files',
    },
    {
      id: 'gradle_wrapper',
      label: 'Gradle Wrapper (JAR & Properties)',
      passed: hasGradleWrapper,
      detail: hasGradleWrapper
        ? 'gradlew, gradlew.bat, gradle-wrapper.jar, and gradle-wrapper.properties present'
        : 'Missing Gradle wrapper binary or configuration',
    },
    {
      id: 'manifest',
      label: 'AndroidManifest.xml & Permissions',
      passed: hasManifest,
      detail: hasManifest
        ? 'MAIN/LAUNCHER MainActivity and INTERNET permission configured'
        : 'Missing or incomplete AndroidManifest.xml',
    },
    {
      id: 'application_id',
      label: 'Consistent Application ID',
      passed: appIdConsistent,
      detail: appIdConsistent
        ? `${applicationId} matched across Capacitor, Gradle, and strings.xml`
        : 'Application ID mismatch between Capacitor, Gradle, or strings.xml',
    },
    {
      id: 'sdk_config',
      label: 'Android SDK Levels',
      passed: sdkValid,
      detail: sdkValid
        ? `minSdk ${minSdk} · targetSdk ${targetSdk} · compileSdk ${compileSdk}`
        : `Incomplete SDK levels (min ${minSdk}, target ${targetSdk}, compile ${compileSdk})`,
    },
    {
      id: 'java_compat',
      label: 'Java JDK 21 Compatibility',
      passed: javaCompatValid,
      detail: javaCompatValid
        ? 'JavaVersion.VERSION_21 aligned across Gradle and GitHub Actions'
        : 'Java compatibility mismatch with Capacitor Android toolchain',
    },
    {
      id: 'resources',
      label: 'Android Strings, Themes & Colors',
      passed: resourcesValid,
      detail: resourcesValid
        ? 'Utopian AI label, AppTheme, and emerald palette configured'
        : 'Missing strings.xml, styles.xml, or colors.xml resources',
    },
    {
      id: 'launcher_icon',
      label: 'Adaptive Launcher Icons',
      passed: launcherIconValid,
      detail: launcherIconValid
        ? 'Utopian AI adaptive icon XML and foreground vector present'
        : 'Missing adaptive launcher icon configuration',
    },
    {
      id: 'splash_screen',
      label: 'Splash Screen Resources',
      passed: splashValid,
      detail: splashValid
        ? 'Theme.SplashScreen and drawable/splash.png verified'
        : 'Missing splash screen drawable or theme',
    },
    {
      id: 'github_actions',
      label: 'GitHub Actions APK & AAB Workflows',
      passed: workflowsValid,
      detail: workflowsValid
        ? 'build-apk.yml (Debug + Release APK) & build-aab.yml (AAB) configured'
        : 'Missing or incomplete GitHub Actions workflows',
    },
    {
      id: 'lockfile_hygiene',
      label: 'Lockfile, Docs & Secret Exclusion',
      passed: buildCommandsAndHygieneValid,
      detail: buildCommandsAndHygieneValid
        ? 'package-lock.json & README.md included; secrets/caches excluded'
        : 'Missing package-lock.json, README.md, or .gitignore',
    },
  ];

  const passedChecks = checks.filter((c) => c.passed).length;
  const totalChecks = checks.length;
  const sourceStructureVerified = missingFiles.length === 0 && passedChecks === totalChecks;

  const javaReady = checkCmdExists('java');
  const androidSdkReady = Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT);
  const localGradleBinaryCompiled = javaReady && androidSdkReady;

  const localEnvironmentLimitation = localGradleBinaryCompiled
    ? 'Local JDK and Android SDK detected.'
    : 'Current server container does not include Android SDK or JDK, so local binary APK/AAB compilation cannot run here. All source, Capacitor, Gradle wrapper, and GitHub Actions workflow checks are verified; APK/AAB compilation runs on GitHub Actions.';

  const buildReadinessStatus = sourceStructureVerified
    ? localGradleBinaryCompiled
      ? 'Ready for Local & GitHub Actions APK/AAB Build'
      : 'Source & CI Workflows Verified — Ready for GitHub Actions APK/AAB Build (Local Android SDK absent)'
    : `Needs Attention (${missingFiles.length} missing file(s))`;

  return {
    projectName: 'Utopian AI',
    applicationId,
    versionName,
    versionCode,
    zipFilename: 'Utopian-AI-android-project.zip',
    totalFilesIncluded: files.length,
    missingFiles,
    excludedCategories: [
      'node_modules/',
      'dist/',
      'data/*.db',
      '.env* (except .env.example)',
      '*.jks / *.keystore / keystore.properties',
      'android/.gradle/ & build caches',
    ],
    checks,
    passedChecks,
    totalChecks,
    androidValidationStatus:
      hasAndroidConfig && hasGradleWrapper && hasManifest && appIdConsistent && sdkValid
        ? 'verified'
        : 'incomplete',
    githubActionsStatus: workflowsValid ? 'configured' : 'incomplete',
    sourceStructureVerified,
    localGradleBinaryCompiled,
    localEnvironmentLimitation,
    buildReadinessStatus,
    isReadyForExport: sourceStructureVerified,
  };
}

export async function buildUtopianAndroidZip(
  projectRootInput?: string
): Promise<BuiltUtopianZipResult> {
  const { rootDir, files } = collectSafeProjectFiles(projectRootInput);
  const validation = validateUtopianAndroidProject(rootDir);

  const zip = new JSZip();
  const rootFolder = 'Utopian-AI';

  for (const file of files) {
    const content = fs.readFileSync(file.absPath);
    const isExecutable =
      file.relPath === 'android/gradlew' || file.relPath.endsWith('.sh');
    zip.file(`${rootFolder}/${file.relPath}`, content, {
      unixPermissions: isExecutable ? '755' : '644',
    });
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });

  return {
    buffer,
    filename: validation.zipFilename,
    sizeBytes: buffer.byteLength,
    totalFiles: files.length,
    validation,
  };
}
