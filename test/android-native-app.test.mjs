import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const manifest = readFileSync(new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
const activity = readFileSync(new URL("../android/app/src/main/java/com/nafaesaldar/loyalty/MainActivity.java", import.meta.url), "utf8");
const gradle = readFileSync(new URL("../android/app/build.gradle", import.meta.url), "utf8");
const logoPath = new URL("../android/app/src/main/res/drawable/ic_launcher.xml", import.meta.url);

test("Android launcher uses the real Nafais Al Dar shop logo", () => {
  assert.match(manifest, /android:icon="@mipmap\/ic_launcher"/);
  assert.match(manifest, /android:roundIcon="@mipmap\/ic_launcher"/);
  assert.equal(existsSync(logoPath), true);
  const icon = readFileSync(logoPath);
  assert.ok(icon.length > 10000, "launcher should use the original shop artwork, not a placeholder icon");
});

test("Android launcher uses the refreshed Nafais Al Dar brand vector", () => {
  assert.match(manifest, /android:icon="@drawable\/ic_launcher"/);
  assert.match(manifest, /android:roundIcon="@drawable\/ic_launcher"/);
  assert.equal(existsSync(logoPath), true);
  const icon = readFileSync(logoPath, "utf8");
  assert.match(icon, /#251A12/);
  assert.match(icon, /#C7A56A/);
  assert.match(icon, /pathData/);
});

test("native manager downloads support CSV, XLSX and PDF without a print bridge", () => {
  assert.match(activity, /class NativeDownloadBridge/);
  assert.match(activity, /public boolean saveBase64File/);
  assert.match(activity, /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  assert.match(activity, /application\/pdf/);
  assert.match(activity, /reportMimeType\(String fileName\)/);
  assert.match(activity, /MediaStore\.Downloads\.MIME_TYPE, reportMimeType\(fileName\)/);
  assert.doesNotMatch(activity, /printCurrentPage|PrintManager|PrintDocumentAdapter|printCurrentWebPage/);
});

test("native app update installs only after SHA-256 verification", () => {
  assert.match(activity, /public boolean downloadAndInstall\(String expectedSha256, String versionName\)/);
  assert.match(activity, /matchesSha256\(Uri uri, String expectedSha256\)/);
  assert.match(activity, /MessageDigest\.getInstance\("SHA-256"\)/);
  assert.match(activity, /ACTION_MANAGE_UNKNOWN_APP_SOURCES/);
  assert.match(activity, /Intent\.ACTION_INSTALL_PACKAGE/);
  assert.match(manifest, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
});

test("Android releases share a stable signing configuration and selectable version numbers", () => {
  assert.match(gradle, /versionCode = \(project\.findProperty\("appVersionCode"\)/);
  assert.match(gradle, /signingConfig signingConfigs\.release/);
  assert.match(gradle, /buildConfig true/);
  assert.match(gradle, /ANDROID_KEYSTORE_FILE/);
});
