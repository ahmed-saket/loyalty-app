import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const manifest = readFileSync(new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
const activity = readFileSync(new URL("../android/app/src/main/java/com/nafaesaldar/loyalty/MainActivity.java", import.meta.url), "utf8");
const gradle = readFileSync(new URL("../android/app/build.gradle", import.meta.url), "utf8");
const releaseWorkflow = readFileSync(new URL("../.github/workflows/release-android.yml", import.meta.url), "utf8");
const legacyIconPath = new URL("../android/app/src/main/res/mipmap-anydpi/ic_launcher.xml", import.meta.url);
const roundLegacyIconPath = new URL("../android/app/src/main/res/mipmap-anydpi/ic_launcher_round.xml", import.meta.url);
const adaptiveIconPath = new URL("../android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml", import.meta.url);
const roundAdaptiveIconPath = new URL("../android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml", import.meta.url);
const foregroundPath = new URL("../android/app/src/main/res/drawable/ic_launcher_foreground.xml", import.meta.url);
const oldVectorPath = new URL("../android/app/src/main/res/drawable/ic_launcher.xml", import.meta.url);
const logoAssetPath = new URL("../android/app/src/main/res/mipmap-nodpi/ic_launcher_logo.jpg", import.meta.url);
const officialLogoPath = new URL("../static/logo.jpg", import.meta.url);
const colorsPath = new URL("../android/app/src/main/res/values/colors.xml", import.meta.url);

test("Android launcher uses the exact official shop logo for legacy, round and adaptive icons", () => {
  assert.ok(manifest.includes('android:icon="@mipmap/ic_launcher"'));
  assert.ok(manifest.includes('android:roundIcon="@mipmap/ic_launcher_round"'));
  for (const path of [
    legacyIconPath,
    roundLegacyIconPath,
    adaptiveIconPath,
    roundAdaptiveIconPath,
    foregroundPath,
    logoAssetPath
  ]) {
    assert.equal(existsSync(path), true);
  }
  assert.equal(existsSync(oldVectorPath), false);

  const officialLogo = readFileSync(officialLogoPath);
  const launcherLogo = readFileSync(logoAssetPath);
  assert.deepEqual(launcherLogo, officialLogo, "Android icon source must be byte-identical to static/logo.jpg");

  const legacy = readFileSync(legacyIconPath, "utf8");
  const roundLegacy = readFileSync(roundLegacyIconPath, "utf8");
  assert.ok(legacy.includes("<bitmap"));
  assert.ok(legacy.includes('@mipmap/ic_launcher_logo'));
  assert.ok(roundLegacy.includes("<layer-list"));
  assert.ok(roundLegacy.includes("@color/ic_launcher_background"));
  assert.ok(roundLegacy.includes('@mipmap/ic_launcher_logo'));
  for (const edge of ["left", "top", "right", "bottom"]) {
    assert.ok(roundLegacy.includes(`android:${edge}="10dp"`));
  }

  for (const path of [adaptiveIconPath, roundAdaptiveIconPath]) {
    const adaptive = readFileSync(path, "utf8");
    assert.ok(adaptive.includes("<adaptive-icon"));
    assert.ok(adaptive.includes("@color/ic_launcher_background"));
    assert.ok(adaptive.includes("@drawable/ic_launcher_foreground"));
    assert.equal(adaptive.includes("<monochrome"), false);
  }

  const foreground = readFileSync(foregroundPath, "utf8");
  const colors = readFileSync(colorsPath, "utf8");
  assert.ok(foreground.includes("<inset"));
  assert.ok(foreground.includes('@mipmap/ic_launcher_logo'));
  for (const edge of ["Left", "Top", "Right", "Bottom"]) {
    assert.ok(foreground.includes(`android:inset${edge}="10dp"`));
  }
  assert.ok(colors.includes("#1B1B1D"));
});

test("native manager downloads stream CSV, XLSX and PDF in bounded chunks without a print bridge", () => {
  assert.ok(activity.includes("class NativeDownloadBridge"));
  assert.ok(activity.includes("public boolean ensureReportStoragePermission()"));
  assert.ok(activity.includes("notifyReportStoragePermissionResult(granted)"));
  assert.ok(activity.includes("reportStoragePermissionRequestPending"));
  assert.equal(activity.includes("pendingLegacyReportFile"), false);
  assert.ok(activity.includes("public String beginReportTransfer"));
  assert.ok(activity.includes("public boolean appendReportTransferChunk"));
  assert.ok(activity.includes("public boolean finishReportTransfer"));
  assert.ok(activity.includes("showReportOpenShareDialog"));
  assert.ok(activity.includes("openSavedReport"));
  assert.ok(activity.includes("shareSavedReport"));
  assert.ok(activity.includes("Intent.ACTION_VIEW"));
  assert.ok(activity.includes("Intent.ACTION_SEND"));
  assert.ok(activity.includes("Intent.EXTRA_STREAM"));
  assert.ok(activity.includes("Intent.FLAG_GRANT_READ_URI_PERMISSION"));
  assert.ok(activity.includes("MAX_REPORT_BYTES = 100L * 1024L * 1024L"));
  assert.ok(activity.includes("MAX_REPORT_CHUNK_BASE64_CHARS = 64 * 1024"));
  assert.ok(activity.includes("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
  assert.ok(activity.includes("application/pdf"));
  assert.ok(activity.includes("Base64.decode(base64Chunk, Base64.NO_WRAP)"));
  assert.ok(activity.includes("writeReportWithMediaStore"));
  assert.ok(activity.includes("copyReportStream"));
  assert.match(activity, /if \(Build\.VERSION\.SDK_INT < Build\.VERSION_CODES\.Q[\s\S]*?sourceFile\.delete\(\);[\s\S]*?return false;/);
  assert.equal(activity.includes("saveBase64File"), false);
  assert.doesNotMatch(activity, /PrintManager|PrintDocumentAdapter|printCurrentWebPage/);
});

test("native app update installs only after SHA-256 verification", () => {
  assert.ok(activity.includes("public boolean downloadAndInstall(String expectedSha256, String versionName)"));
  assert.ok(activity.includes("matchesSha256(Uri uri, String expectedSha256)"));
  assert.ok(activity.includes('MessageDigest.getInstance("SHA-256")'));
  assert.ok(activity.includes("ACTION_MANAGE_UNKNOWN_APP_SOURCES"));
  assert.ok(activity.includes("Intent.ACTION_INSTALL_PACKAGE"));
  assert.ok(manifest.includes("android.permission.REQUEST_INSTALL_PACKAGES"));
});

test("Android releases share a stable signing configuration and selectable version numbers", () => {
  assert.ok(gradle.includes('versionCode = (project.findProperty("appVersionCode")'));
  assert.ok(gradle.includes("signingConfig signingConfigs.release"));
  assert.ok(gradle.includes("buildConfig true"));
  assert.ok(gradle.includes("ANDROID_KEYSTORE_FILE"));
});

test("production Android release fails closed and verifies stable package and signing identity", () => {
  for (const secret of [
    "ANDROID_KEYSTORE_BASE64",
    "ANDROID_KEYSTORE_PASSWORD",
    "ANDROID_KEY_ALIAS",
    "ANDROID_KEY_PASSWORD"
  ]) assert.ok(releaseWorkflow.includes("secrets." + secret));
  assert.ok(releaseWorkflow.includes("git fetch --no-tags origin main"));
  assert.ok(releaseWorkflow.includes("CURRENT_MAIN_SHA"));
  assert.ok(releaseWorkflow.includes("LATEST_VERSION_CODE"));
  assert.ok(releaseWorkflow.includes("LATEST_SIGNING_CERT_SHA256"));
  assert.ok(releaseWorkflow.includes("Configured release key differs from the signer of the latest published APK"));
  assert.ok(releaseWorkflow.includes("keytool -exportcert"));
  assert.ok(releaseWorkflow.includes("CN=Android Debug"));
  assert.ok(releaseWorkflow.includes('verify --print-certs'));
  assert.ok(releaseWorkflow.includes('aapt" dump badging'));
  assert.ok(releaseWorkflow.includes("com.nafaesaldar.loyalty"));
  assert.ok(releaseWorkflow.includes("release/app-update.json"));
  assert.ok(releaseWorkflow.includes("sha256sum --check"));
  assert.ok(releaseWorkflow.includes("nafaes-release-cert.der"));
});
