# Nafais Al Dar Android App

The Android app is a native WebView shell for the existing HTTPS website. Customer records, staff authentication, manager functions, and transactions remain on the Worker and PostgreSQL backend.

## App details

- Display name: نفائس الدار
- Application ID: `com.nafaesaldar.loyalty`
- Minimum Android: Android 6.0 (API 23)
- Target Android: Android 16 (API 36)
- Website origin: `https://nafaes-aldaar.ahmedsaket200.workers.dev`
- Launcher icon: generated from `static/logo.jpg`, the shop's original logo.

## Printing

Customer-card, registration-card and manager print buttons call Android's native `PrintManager` bridge inside the APK. In ordinary browsers they continue to use the browser print dialog. Android displays the system print screen, where the user can choose a printer or save as PDF.

## Web/PWA updates

Website changes are delivered by the Cloudflare Worker. They do not require downloading a new APK. Installed PWAs receive a visible `تحديث الآن` prompt when a new service worker is waiting; pressing it activates the updated shell and reloads the page.

## One-tap Android APK updates

The native app checks `GET /api/app-update` when it opens. When a newer signed release exists, a banner appears inside the app with an **تحديث الآن** button. The button downloads the APK through the shop's Worker endpoint, checks its SHA-256 digest, then opens the Android package installer. Android always asks the user to confirm installation; the app cannot silently replace itself. On Android 8 and later, Android may ask once for permission to install updates from this app.

The Worker reads the latest public GitHub Release and only serves the fixed `nafaes-aldaar-release.apk` asset after validating the paired `app-update.json` manifest. The APK's SHA-256 value is checked again on the device before the installer is opened.

### Required signing setup (one time)

Android only accepts an in-place update when the new APK is signed with the same private release key as the installed release. Keep this keystore safe and back it up offline; loss of the key prevents future in-place updates.

1. Generate a release keystore on a trusted computer (do not commit it or send it in chat):

   ```bash
   keytool -genkeypair -v -keystore nafaes-release.jks -storetype JKS \
     -alias nafaes-release -keyalg RSA -keysize 4096 -validity 10000
   ```

2. In GitHub, open **Settings → Secrets and variables → Actions** and create these repository secrets:

   - `ANDROID_KEYSTORE_BASE64`: the keystore file encoded as one Base64 line.
   - `ANDROID_KEYSTORE_PASSWORD`: the keystore password.
   - `ANDROID_KEY_ALIAS`: the alias (for the command above, `nafaes-release`).
   - `ANDROID_KEY_PASSWORD`: the private-key password.

   Linux/macOS Base64 encoding: `base64 -w 0 nafaes-release.jks` (on macOS, use `base64 nafaes-release.jks | tr -d '\\n'`). On PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("nafaes-release.jks"))`.

3. Keep the keystore and passwords in a secure password manager and offline backup. Never add them to Git, issue comments, Worker variables, or build logs.

### First installation and subsequent updates

The existing debug APK was created by GitHub Actions with an ephemeral debug certificate. It cannot be updated in place by a separately signed release APK. **Before the first signed release, uninstall that debug APK and install the first signed release once.** This clears local WebView cookies and preferences, so staff/manager may need to sign in again and customers may need to enter their phone number again; customer and transaction records remain on the server.

After the first signed release is installed, all later signed releases use the same keystore and can be downloaded from the in-app update banner without visiting GitHub or downloading a file manually.

To publish a release, push a version tag such as `v1.1.0`, or run **Actions → Release Nafais Al Dar Android App → Run workflow** and enter a version such as `1.1.0`. The workflow signs the APK, generates the update manifest, and publishes both as release assets. It will fail safely when any signing secret is missing.

## Build for internal testing

The separate **Build Android APK** workflow creates a debug APK for testing. It is not the release/update channel and must not be used to update an already installed signed release.

Local build requirements: JDK 17, Android SDK Platform 36, Android Build Tools 36.0.0, and Gradle 9.6.0.

```bash
sdkmanager "platforms;android-36" "build-tools;36.0.0"
gradle --no-daemon -p android assembleDebug
```

The debug APK is written to:

`android/app/build/outputs/apk/debug/app-debug.apk`

## Operational notes

- An internet connection is required because the app loads the live website and checks for releases over HTTPS.
- APK updates do not change or migrate Neon database data.
- The APK wrapper uses Android native printing and a verified in-app updater; website-only releases continue to arrive through the Worker.
