# Utopian AI — Personal Android App Development Studio

Utopian AI packaged as a GitHub-ready **Capacitor Android** project (`com.utopian.studio`) with automated GitHub Actions workflows for compiling **Debug APK**, **Release APK**, and **Android App Bundle (AAB)** artifacts.

---

## 1. Extract the Downloaded ZIP

1. Locate `Utopian-AI-android-project.zip` in your **Downloads** folder.
2. Extract the archive. You will get a single `Utopian-AI/` folder containing:
   - `android/` — Complete Gradle & Capacitor Android native project (`app/build.gradle`, `AndroidManifest.xml`, adaptive launcher icons, splash resources, and `gradle/wrapper/`)
   - `src/`, `server/`, `server.ts`, `public/` — Utopian AI React + TypeScript + Express source code
   - `.github/workflows/build-apk.yml` — Automated Debug & Release APK workflow
   - `.github/workflows/build-aab.yml` — Automated Release AAB workflow
   - `capacitor.config.json`, `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`

> **Security Note:** This ZIP intentionally excludes `node_modules/`, local SQLite databases (`data/`), `.env` secrets, GitHub tokens, and private keystores (`*.jks`, `*.keystore`, `keystore.properties`).

---

## 2. Create or Select a GitHub Repository

1. Sign in to [GitHub](https://github.com).
2. Either open your existing repository or click **New repository** (choose **Private** recommended for personal use).
3. Keep note of your repository URL, e.g. `https://github.com/<your-username>/<your-repo>.git`.

---

## 3. Upload the Extracted Project to GitHub

From a terminal inside the extracted `Utopian-AI/` folder:

```bash
cd Utopian-AI
git init
git add .
git commit -m "Upload Utopian AI Android Capacitor project"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

> **If uploading through the GitHub web interface:** make sure hidden folders such as `.github/workflows/` and `.gitignore` are included in the upload so GitHub Actions workflows are detected.

---

## 4. Run GitHub Actions to Build Your APK / AAB

1. Open your repository on GitHub and click the **Actions** tab.
2. Pushing to `main` automatically starts **Build Android APK (Utopian AI)**.
3. You can also trigger either workflow manually at any time:
   - Select **Build Android APK (Utopian AI)** -> **Run workflow** -> **Run workflow** (builds both Debug APK and Release APK).
   - Select **Build Android App Bundle (AAB)** -> **Run workflow** -> **Run workflow** (builds Release AAB).

---

## 5. Download the Generated APK

1. Click on the completed workflow run (green checkmark) under **Actions**.
2. Scroll down to the **Artifacts** section at the bottom of the run summary.
3. Click **`utopian-ai-debug-apk`** (ready to install directly on your Android phone for personal use) or **`utopian-ai-release-apk`**.
4. Extract the downloaded artifact ZIP and install the `.apk` file on your Android device.

---

## 6. Configure Signing Secrets for Signed Release Builds (Optional)

By default, **Build Android APK** produces an installable Debug APK and an unsigned Release APK. To sign Release APKs and AABs automatically during GitHub Actions runs without storing passwords or keystores in your repository:

1. Generate or locate your `.jks` keystore locally and encode it to base64:
   ```bash
   base64 -w 0 release-keystore.jks
   ```
2. On GitHub, open **Repository Settings -> Secrets and variables -> Actions -> New repository secret**.
3. Add these four secrets:
   - `ANDROID_KEYSTORE_BASE64` — Base64 string of your `.jks` keystore
   - `ANDROID_KEYSTORE_PASSWORD` — Keystore password
   - `ANDROID_KEY_ALIAS` — Key alias name
   - `ANDROID_KEY_PASSWORD` — Key password
4. Re-run **Build Android APK (Utopian AI)** or **Build Android App Bundle (AAB)**; Gradle automatically signs the release artifacts during the build.

---

## GitHub & API Key Separation

- Never commit your `GEMINI_API_KEY` or GitHub Personal Access Token into the repository.
- GitHub authentication in Utopian AI remains completely separate from app startup and is stored only when you choose to connect inside the app.
