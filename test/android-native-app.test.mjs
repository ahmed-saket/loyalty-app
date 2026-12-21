import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const manifest = readFileSync(new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
const activity = readFileSync(new URL("../android/app/src/main/java/com/nafaesaldar/loyalty/MainActivity.java", import.meta.url), "utf8");
const gradle = readFileSync(new URL("../android/app/build.gradle", import.meta.url), "utf8");
const legacyIconPath = new URL("../android/app/src/main/res/mipmap-anydpi/ic_launcher.xml", import.meta.url);
const adaptiveIconPath = new URL("../android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml", import.meta.url);
const foregroundPath = new URL("../android/app/src/main/res/drawable/ic_launcher_foreground.xml", import.meta.url);
const colorsPath = new URL("../android/app/src/main/res/values/colors.xml", import.meta.url);

test("Android launcher uses a full-size legacy icon and a branded adaptive icon", () => {
  assert.match(manifest, /android:icon="@mipmap\\/ic_launcher"/);
  assert.match(manifest, /android:roundIcon="@mipmap\\/ic_launcher"/);
  for (const path of [legacyIconPath, adaptiveIconPath, foregroundPath, colorsPath]) {
    assert.equal(existsSync(path), true);
  }
  const legacy = readFileSync(legacyIconPath, "utf8");
  const adaptive = readFileSync(adaptiveIconPath, "utf8");
  const foreground = readFileSync(foregroundPath, "utf8");
  const colors = readFileSync(colorsPath, "utf8");
  assert.match(legacy, /#251A12/);
  assert.match(legacy, /#C7A56A/);
  assert.match(adaptive, /<adaptive-icon/);
  assert.match(adaptive, /@color\\/ic_launcher_background/);
  assert.match(adaptive, /@drawable\\/ic_launcher_foreground/);
  assert.match(foreground, /#C7A56A/);
  assert.match(foreground, /pathData/);
  assert.match(colors, /#251A12/);
});

test("native manager downloads stream CSV, XLSX and PDF in bounded chunks without a print bridge", () => {
  assert.match(activity, /class NativeDownloadBridge/);
  assert.match(activity, /public String beginReportTransfer/);
  assert.match(activity, /public boolean appendReportTransferChunk/);
  assert.match(activity, /public boolean finishReportTransfer/);
  assert.match(activity, /MAX_REPORT_BYTES = 100L \\* 1024L \\* 1024L/);
  assert.match(activity, /MAX_REPORT_CHUNK_BASE64_CHARS = 64 \\* 1024/);
  assert.match(activity, /application\\/vnd\\.openxmlformats-officedocument\\.spreadsheetml\\.sheet/);
  assert.match(activity, /application\\/pdf/);
  assert.match(activity, /Base64\\.decode\\(base64Chunk, Base64\\.NO_WRAP\\)/);
  assert.match(activity, /writeReportWithMediaStore/);
  assert.match(activity, /copyReportStream/);
  assert.doesNotMatch(activity, /saveBase64File|PrintManager|PrintDocumentAdapter|printCurrentWebPage/);
});

test("native app update installs only after SHA-256 verification", () => {
  assert.match(activity, /public boolean downloadAndInstall\\(String expectedSha256, String versionName\\)/);
  assert.match(activity, /matchesSha256\\(Uri uri, String expectedSha256\\)/);
  assert.match(activity, /MessageDigest\\.getInstance\\("SHA-256"\\)/);
  assert.match(activity, /ACTION_MANAGE_UNKNOWN_APP_SOURCES/);
  assert.match(activity, /Intent\\.ACTION_INSTALL_PACKAGE/);
  assert.match(manifest, /android\\.permission\\.REQUEST_INSTALL_PACKAGES/);
});

test("Android releases share a stable signing configuration and selectable version numbers", () => {
  assert.match(gradle, /versionCode = \\(project\\.findProperty\\("appVersionCode"\\)/);
  assert.match(gradle, /signingConfig signingConfigs\\.release/);
  assert.match(gradle, /buildConfig true/);
  assert.match(gradle, /ANDROID_KEYSTORE_FILE/);
});
