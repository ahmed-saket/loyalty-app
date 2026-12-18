# Nafais Al Dar Android APK

This Android app is a native WebView shell for the existing HTTPS website. It does not copy application data into the APK or create a second backend. Customer records, staff authentication, manager functions, and transactions continue to use the existing website and its APIs.

## App details

- Display name: نفائس الدار
- Android application ID: com.nafaesaldar.loyalty (debug test build: com.nafaesaldar.loyalty.debug)
- Minimum Android version: Android 6.0 (API 23)
- Target Android version: Android 16 (API 36)
- Launch route: /internal/card (the all-in-one interface with customer cards, registration, cashier, and manager navigation)
- Website origin: https://nafaes-aldaar.ahmedsaket200.workers.dev

The wrapper keeps navigation on the Nafais Al Dar origin inside the app. Other HTTP/HTTPS links open in the device browser. The Android back button follows the website's page history. File selection supports web upload controls, and downloadable files use Android's Download Manager.

## Build locally

Requirements: JDK 17, Android SDK Platform 36, Android Build Tools 36.0.0, and Gradle 9.6.0.

From the repository root:

    sdkmanager "platforms;android-36" "build-tools;36.0.0"
    gradle --no-daemon -p android assembleDebug

The installable debug APK is written to:

android/app/build/outputs/apk/debug/app-debug.apk

## Build with GitHub Actions

The Build Android APK workflow runs for pull requests and pushes that modify the Android wrapper, this document, or the workflow itself. It can also be started manually from the repository's Actions tab.

Download the nafaes-aldaar-android-debug-apk artifact from the successful workflow run. The debug APK is signed with the Android debug certificate and can be installed for testing after allowing installation from the browser or file manager used to open it.

## Release signing

The debug APK is suitable for internal testing. Before publishing through Google Play or distributing an update to an existing signed Android app, configure a private release keystore and a separate release-signing workflow. Never commit a keystore, passwords, or signing keys to this repository. The applicationId should be treated as permanent once an app is published.

## Operational notes

- An internet connection is required because the app loads the live website over HTTPS.
- Website and backend changes remain server-side; they do not require a new APK unless the native wrapper itself changes.
- The Android WebView container does not add Firebase Cloud Messaging. Native push delivery would need a separate Android/FCM implementation and appropriate server integration.
- The APK does not change Cloudflare or Neon configuration or migrate any database data.
