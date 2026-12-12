export interface GeneratedFile {
  path: string;
  content: string;
  language: string;
}

export function detectLanguage(filePath: string): string {
  if (filePath.endsWith('.kt')) return 'kotlin';
  if (filePath.endsWith('.kts')) return 'kotlin';
  if (filePath.endsWith('.xml')) return 'xml';
  if (filePath.endsWith('.html')) return 'html';
  if (filePath.endsWith('.toml')) return 'toml';
  if (filePath.endsWith('.properties')) return 'properties';
  if (filePath.endsWith('.pro')) return 'proguard';
  if (filePath.endsWith('.json')) return 'json';
  if (filePath.endsWith('.yml') || filePath.endsWith('.yaml')) return 'yaml';
  if (filePath.endsWith('.md')) return 'markdown';
  if (filePath.endsWith('gradlew') || filePath.endsWith('gradlew.bat')) return 'shell';
  return 'text';
}

export function sanitizePackageId(raw: string, fallbackName: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.|\.$/g, '');
  if (/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,4}$/.test(cleaned)) {
    return cleaned;
  }
  const slug =
    fallbackName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 18) || 'app';
  return `com.utopian.${slug}`;
}

export function buildGitHubActionsWorkflow(appName: string, packageId: string): string {
  const safeName = appName.replace(/["`]/g, '');
  return `name: Android CI Build (APK & AAB)

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  android-build:
    name: Build ${safeName} (${packageId})
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Set up Node.js (when web/Capacitor assets exist)
        if: hashFiles('package.json') != ''
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Install web dependencies & run checks
        if: hashFiles('package.json') != ''
        run: |
          npm ci || npm install
          if npm run | grep -q "lint"; then npm run lint; fi
          if npm run | grep -q "build"; then npm run build; fi

      - name: Set up Gradle 8.10.2
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.10.2'

      - name: Run unit tests & lint checks
        run: gradle testDebugUnitTest --no-daemon

      - name: Build Debug & Release APK
        run: |
          gradle assembleDebug --no-daemon
          gradle assembleRelease --no-daemon

      - name: Build Android App Bundle (AAB)
        run: gradle bundleRelease --no-daemon

      - name: Upload APK Artifacts
        if: success()
        uses: actions/upload-artifact@v4
        with:
          name: android-apk-artifacts
          path: app/build/outputs/apk/**/*.apk
          if-no-files-found: error

      - name: Upload AAB Artifacts
        if: success()
        uses: actions/upload-artifact@v4
        with:
          name: android-aab-artifacts
          path: app/build/outputs/bundle/**/*.aab
          if-no-files-found: error
`;
}

export function buildStarterAndroidFiles(params: {
  appName: string;
  packageId: string;
  description: string;
  versionName?: string;
  versionCode?: number;
  minSdk?: number;
  targetSdk?: number;
}): GeneratedFile[] {
  const {
    appName,
    packageId,
    description,
    versionName = '1.0.0',
    versionCode = 1,
    minSdk = 24,
    targetSdk = 35,
  } = params;
  const pkgPath = packageId.replace(/\./g, '/');
  const safeAppName = appName.replace(/"/g, '');

  return [
    {
      path: 'README.md',
      language: 'markdown',
      content: `# ${safeAppName}

Android Jetpack Compose project generated and managed in **Utopian AI**.

- **Application ID:** \`${packageId}\`
- **Version:** \`${versionName}\` (versionCode \`${versionCode}\`)
- **SDK:** \`minSdk ${minSdk}\` · \`targetSdk ${targetSdk}\`
- **Toolchain:** JDK 17 · Gradle 8.10.2 · Android Gradle Plugin 8.7.3 · Kotlin 2.1.0

## Build Locally

\`\`\`bash
# Build Debug APK
./gradlew assembleDebug

# Build Release APK & Signed/Unsigned AAB
./gradlew assembleRelease bundleRelease
\`\`\`

## Automated GitHub Actions Build

Pushing to GitHub runs \`.github/workflows/android-build.yml\`, which compiles the project, runs unit checks, builds both APK and AAB artifacts, and uploads them as downloadable workflow artifacts.

> **Security Note:** Private keystores (\`*.jks\`, \`*.keystore\`), \`keystore.properties\`, \`local.properties\`, and API/GitHub tokens are excluded from ZIP exports and version control.
`,
    },
    {
      path: '.gitignore',
      language: 'text',
      content: `*.iml
.gradle/
/local.properties
/.idea/
.DS_Store
/build/
/app/build/
/captures/
.externalNativeBuild/
.cxx/
*.jks
*.keystore
keystore.properties
.env
.env.*
`,
    },
    {
      path: 'gradle.properties',
      language: 'properties',
      content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
    },
    {
      path: 'build.gradle.kts',
      language: 'kotlin',
      content: `plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
}
`,
    },
    {
      path: 'settings.gradle.kts',
      language: 'kotlin',
      content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "${safeAppName}"
include(":app")
`,
    },
    {
      path: 'gradle/wrapper/gradle-wrapper.properties',
      language: 'properties',
      content: `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.10.2-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`,
    },
    {
      path: 'gradlew',
      language: 'shell',
      content: `#!/bin/sh
# Utopian AI Gradle wrapper launcher (requires gradle or gradle-wrapper.jar)
if command -v gradle >/dev/null 2>&1; then
  exec gradle "$@"
fi
exec java -Xmx64m -Xms64m -classpath "$PWD/gradle/wrapper/gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain "$@"
`,
    },
    {
      path: 'gradlew.bat',
      language: 'shell',
      content: `@echo off
where gradle >nul 2>nul
if %ERRORLEVEL%==0 (
  gradle %*
) else (
  java -Xmx64m -Xms64m -classpath "%~dp0gradle\\wrapper\\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain %*
)
`,
    },
    {
      path: 'gradle/libs.versions.toml',
      language: 'toml',
      content: `[versions]
agp = "8.7.3"
kotlin = "2.1.0"
coreKtx = "1.15.0"
lifecycleRuntimeKtx = "2.8.7"
activityCompose = "1.9.3"
composeBom = "2024.12.01"

[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "coreKtx" }
androidx-lifecycle-runtime-ktx = { group = "androidx.lifecycle", name = "lifecycle-runtime-ktx", version.ref = "lifecycleRuntimeKtx" }
androidx-activity-compose = { group = "androidx.activity", name = "activity-compose", version.ref = "activityCompose" }
androidx-compose-bom = { group = "androidx.compose", name = "compose-bom", version.ref = "composeBom" }
androidx-ui = { group = "androidx.compose.ui", name = "ui" }
androidx-ui-tooling-preview = { group = "androidx.compose.ui", name = "ui-tooling-preview" }
androidx-material3 = { group = "androidx.compose.material3", name = "material3" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
`,
    },
    {
      path: 'app/build.gradle.kts',
      language: 'kotlin',
      content: `import java.util.Properties
import java.io.FileInputStream

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties()
if (keystorePropsFile.exists()) {
    keystoreProps.load(FileInputStream(keystorePropsFile))
}

android {
    namespace = "${packageId}"
    compileSdk = ${targetSdk}

    defaultConfig {
        applicationId = "${packageId}"
        minSdk = ${minSdk}
        targetSdk = ${targetSdk}
        versionCode = ${versionCode}
        versionName = "${versionName}"
    }

    signingConfigs {
        if (keystorePropsFile.exists()) {
            create("release") {
                storeFile = file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (keystorePropsFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
}
`,
    },
    {
      path: 'app/proguard-rules.pro',
      language: 'proguard',
      content: `# Utopian AI Release ProGuard Rules
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
`,
    },
    {
      path: 'app/src/main/AndroidManifest.xml',
      language: 'xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.App">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
    },
    {
      path: 'app/src/main/res/values/strings.xml',
      language: 'xml',
      content: `<resources>
    <string name="app_name">${safeAppName.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</string>
</resources>
`,
    },
    {
      path: 'app/src/main/res/values/themes.xml',
      language: 'xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.App" parent="android:Theme.Material.Light.NoActionBar" />
</resources>
`,
    },
    {
      path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
      language: 'xml',
      content: `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M34,34h40v40h-40z" />
</vector>
`,
    },
    {
      path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
      language: 'xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@android:color/holo_green_dark" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`,
    },
    {
      path: `app/src/main/java/${pkgPath}/ui/theme/Theme.kt`,
      language: 'kotlin',
      content: `package ${packageId}.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColors = lightColorScheme(
    primary = Color(0xFF16A34A),
    onPrimary = Color.White,
    surface = Color(0xFFFFFFFF),
    background = Color(0xFFF8FAFC),
    onSurface = Color(0xFF0F172A),
)

@Composable
fun AppTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LightColors,
        content = content
    )
}
`,
    },
    {
      path: `app/src/main/java/${pkgPath}/ui/screens/HomeScreen.kt`,
      language: 'kotlin',
      content: `package ${packageId}.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun HomeScreen(appName: String, onOpenDetails: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(text = appName, style = MaterialTheme.typography.headlineMedium)
        Text(
            text = "${description.replace(/"/g, '')}",
            style = MaterialTheme.typography.bodyMedium
        )
        Button(onClick = onOpenDetails) {
            Text("Explore Workspace")
        }
    }
}
`,
    },
    {
      path: `app/src/main/java/${pkgPath}/MainActivity.kt`,
      language: 'kotlin',
      content: `package ${packageId}

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import ${packageId}.ui.screens.HomeScreen
import ${packageId}.ui.theme.AppTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            AppTheme {
                var activeTab by remember { mutableStateOf("Home") }
                Scaffold { innerPadding ->
                    Box(modifier = Modifier.padding(innerPadding)) {
                        HomeScreen(
                            appName = "${safeAppName}",
                            onOpenDetails = { activeTab = "Activity" }
                        )
                    }
                }
            }
        }
    }
}
`,
    },
    {
      path: '.github/workflows/android-build.yml',
      language: 'yaml',
      content: buildGitHubActionsWorkflow(safeAppName, packageId),
    },
    {
      path: 'preview/app.html',
      language: 'html',
      content: buildDefaultPreviewHtml(appName, description, packageId),
    },
  ];
}

export function buildDefaultPreviewHtml(appName: string, description: string, packageId: string): string {
  const safeName = appName.replace(/[<>&"]/g, '');
  const safeDesc = (description || 'Android Jetpack Compose application ready for customization.').replace(/[<>&"]/g, '');
  const safePkg = packageId.replace(/[<>&"]/g, '');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; height: 100vh; display: flex; flex-direction: column; }
  header { background: #ffffff; border-bottom: 1px solid #e2e8f0; padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; }
  header h1 { font-size: 16px; font-weight: 700; color: #0f172a; }
  .pkg { font-size: 11px; color: #64748b; }
  main { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
  .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px; }
  .card h2 { font-size: 15px; font-weight: 600; margin-bottom: 6px; }
  .card p { font-size: 13px; color: #475569; line-height: 1.5; }
  .btn { margin-top: 12px; background: #16a34a; color: #ffffff; border: none; border-radius: 10px; padding: 10px 14px; font-size: 13px; font-weight: 600; cursor: pointer; width: 100%; }
  .btn:active { background: #15803d; }
  .item { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; }
  .item:last-child { border-bottom: none; }
  nav { background: #ffffff; border-top: 1px solid #e2e8f0; display: grid; grid-template-columns: repeat(3, 1fr); padding: 8px 6px; }
  nav button { background: none; border: none; padding: 8px 4px; font-size: 12px; font-weight: 600; color: #64748b; border-radius: 8px; cursor: pointer; }
  nav button.active { color: #16a34a; background: #f0fdf4; }
  .screen { display: none; flex-direction: column; gap: 12px; }
  .screen.active { display: flex; }
</style>
</head>
<body>
  <header>
    <div>
      <h1>${safeName}</h1>
      <div class="pkg">${safePkg}</div>
    </div>
    <span id="screen-label" style="font-size:12px;color:#16a34a;font-weight:600;">Home</span>
  </header>
  <main>
    <section id="screen-Home" class="screen active" data-screen="Home">
      <div class="card">
        <h2>Welcome to ${safeName}</h2>
        <p>${safeDesc}</p>
        <button class="btn" id="explore-btn">Open Quick Action</button>
      </div>
      <div class="card">
        <h2>Recent Activity</h2>
        <div class="item"><span>Material 3 Theme</span><span style="color:#16a34a;">Ready</span></div>
        <div class="item"><span>Navigation Host</span><span style="color:#64748b;">3 Screens</span></div>
      </div>
    </section>
    <section id="screen-Explore" class="screen" data-screen="Explore">
      <div class="card">
        <h2>Interactive Actions</h2>
        <p id="action-status">Tap below to test state updates inside the Android preview.</p>
        <button class="btn" id="counter-btn">Tap Counter: 0</button>
      </div>
    </section>
    <section id="screen-Settings" class="screen" data-screen="Settings">
      <div class="card">
        <h2>App Info</h2>
        <div class="item"><span>Package</span><span>${safePkg}</span></div>
        <div class="item"><span>Architecture</span><span>Jetpack Compose</span></div>
      </div>
    </section>
  </main>
  <nav>
    <button class="active" data-nav="Home">Home</button>
    <button data-nav="Explore">Explore</button>
    <button data-nav="Settings">Settings</button>
  </nav>
  <script>
    (function() {
      var count = 0;
      function showScreen(name) {
        document.querySelectorAll('.screen').forEach(function(el) {
          el.classList.toggle('active', el.getAttribute('data-screen') === name);
        });
        document.querySelectorAll('nav button').forEach(function(btn) {
          btn.classList.toggle('active', btn.getAttribute('data-nav') === name);
        });
        var lbl = document.getElementById('screen-label');
        if (lbl) lbl.textContent = name;
        window.parent.postMessage({ type: 'utopian_screen_change', screen: name }, '*');
      }
      document.querySelectorAll('nav button').forEach(function(btn) {
        btn.addEventListener('click', function() { showScreen(btn.getAttribute('data-nav')); });
      });
      var exploreBtn = document.getElementById('explore-btn');
      if (exploreBtn) exploreBtn.addEventListener('click', function() { showScreen('Explore'); });
      var counterBtn = document.getElementById('counter-btn');
      if (counterBtn) counterBtn.addEventListener('click', function() {
        count += 1;
        counterBtn.textContent = 'Tap Counter: ' + count;
        var st = document.getElementById('action-status');
        if (st) st.textContent = 'Interactive state updated (' + count + ' taps).';
      });
      window.addEventListener('message', function(ev) {
        if (ev.data && ev.data.type === 'utopian_navigate' && ev.data.screen) {
          showScreen(ev.data.screen);
        }
      });
    })();
  </script>
</body>
</html>`;
}
