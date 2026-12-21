# Nafais Al Dar Android App

The Android app is a native WebView shell for the existing HTTPS website. Customer records, staff authentication, manager functions, and transactions remain on the Worker and PostgreSQL backend.

## App details

- Display name: نفائس الدار
- Application ID: `com.nafaesaldar.loyalty`
- Minimum Android: Android 6.0 (API 23)
- Target Android: Android 16 (API 36)
- Website origin: `https://nafaes-aldaar.ahmedsaket200.workers.dev`
- Launcher icon: Android adaptive icon with a full-bleed dark-brown background and a centered gold/ivory Nafais Al Dar mark.

## Report downloads

Manager CSV, Excel (XLSX), and PDF exports are saved directly to the Android Downloads collection. The WebView transfers each report in bounded 48 KB pieces instead of passing an entire Base64 file through one JavaScript bridge call. Android streams the pieces to a temporary file, verifies that the received byte count matches the original report, then publishes the complete file to Downloads. The current native transfer limit is 100 MB.

On Android 10 and newer, the app publishes reports with the MediaStore Downloads collection and does not request broad storage permission. On Android 6–9, the website first asks the native bridge to request storage permission; the export starts only after the user grants it. A denied permission produces an error and the user can retry. The native bridge reports success only after the file has actually been written and published.

The website checks that a native APK exposes the complete permission-aware chunked bridge before using it. It retains the older `saveBase64File` compatibility path when that method exists. When an installed native APK exposes neither supported path, the manager page shows an update-required message instead of treating a browser Blob download as a successful native save. This is deliberate: the website can update independently, but it cannot add Java bridge methods to an already installed APK. Install a compatible APK to enable the native transfer path.

In ordinary browsers, exports continue to use the browser's download behavior.

## Web/PWA updates

Website changes are delivered by the Cloudflare Worker. They do not require downloading a new APK. Installed PWAs receive a visible `تحديث الآن` prompt when a new service worker is waiting; pressing it activates the updated shell and reloads the page.

## One-tap Android APK updates

The native app checks `GET /api/app-update` when it opens. When a newer signed release exists, a banner appears inside the app with an **تحديث الآن** button. The button downloads the APK through the shop's Worker endpoint, checks its SHA-256 digest, then opens the Android package installer. Android always asks the user to confirm installation; the app cannot silently replace itself. On Android 8 and later, Android may ask once for permission to install updates from this app.

The Worker reads the latest public GitHub Release and only serves the fixed `nafaes-aldaar-release.apk` asset after validating the paired `app-update.json` manifest. The APK's SHA-256 value is checked again on the device before the installer is opened.

The release workflow also requires its source commit to be the current `main` head at both build and publish time, rejects an already-used release tag, and requires a versionCode greater than the latest published manifest. It rejects Android Debug certificates, verifies the built APK's application ID, versionCode, and versionName, and checks its signer against the configured keystore. From the second signed release onward, it also verifies that the signer certificate matches the actual APK in the previous published release, so replacing the configured keystore cannot silently break in-place upgrades. The first permanent signed release establishes that signer identity. The checksum is calculated from the final release APK copy and validated against the generated manifest. A failed check stops publication.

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
- The APK wrapper uses native report downloads and a verified in-app updater; website-only releases continue to arrive through the Worker.
