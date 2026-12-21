import test from "node:test";
import assert from "node:assert/strict";
import { handleAppUpdate } from "../src/app-update.js";

const base = "https://github.com/ahmed-saket/loyalty-app/releases/download/v1.2.0";
const manifest = {
  version_code: 2,
  version_name: "1.2.0",
  sha256: "a".repeat(64),
  release_notes: "تحسينات وإصلاحات.",
};
const release = {
  draft: false,
  prerelease: false,
  tag_name: "v1.2.0",
  assets: [
    { name: "nafaes-aldaar-release.apk", browser_download_url: base + "/nafaes-aldaar-release.apk" },
    { name: "app-update.json", browser_download_url: base + "/app-update.json" },
  ],
};

function mockFetch({ releaseValue = release, manifestValue = manifest } = {}) {
  const calls = [];
  const fetchImpl = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/releases/latest")) {
      return releaseValue === null
        ? new Response("not found", { status: 404 })
        : new Response(JSON.stringify(releaseValue), { status: 200 });
    }
    if (url.endsWith("/app-update.json")) {
      return new Response(JSON.stringify(manifestValue), { status: 200 });
    }
    if (url.endsWith("/nafaes-aldaar-release.apk")) {
      return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
    }
    throw new Error("Unexpected URL: " + url);
  };
  return { fetchImpl, calls };
}

test("public app update endpoint returns a validated version, hash and in-app download route", async () => {
  const { fetchImpl } = mockFetch();
  const response = await handleAppUpdate(new Request("https://app.test/api/app-update"), fetchImpl);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    available: true,
    version_code: 2,
    version_name: "1.2.0",
    sha256: "a".repeat(64),
    release_notes: "تحسينات وإصلاحات.",
    download_path: "/api/app-update/download",
  });
});

test("app update endpoint reports no update before the first signed release exists", async () => {
  const { fetchImpl } = mockFetch({ releaseValue: null });
  const response = await handleAppUpdate(new Request("https://app.test/api/app-update"), fetchImpl);
  assert.deepEqual(await response.json(), { available: false });
});

test("APK download endpoint streams only the fixed, validated release APK", async () => {
  const { fetchImpl, calls } = mockFetch();
  const response = await handleAppUpdate(new Request("https://app.test/api/app-update/download"), fetchImpl);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/vnd.android.package-archive");
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 3, 4]);
  assert.ok(calls.some((url) => url.endsWith("/nafaes-aldaar-release.apk")));
});

test("invalid release hashes are rejected before an APK can be downloaded", async () => {
  const { fetchImpl, calls } = mockFetch({ manifestValue: { ...manifest, sha256: "invalid" } });
  const response = await handleAppUpdate(new Request("https://app.test/api/app-update/download"), fetchImpl);
  assert.equal(response.status, 502);
  assert.equal(calls.some((url) => url.endsWith("/nafaes-aldaar-release.apk")), false);
});

test("app update endpoints reject non-GET requests", async () => {
  const response = await handleAppUpdate(new Request("https://app.test/api/app-update", { method: "POST" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET");
});

test("unrelated Worker routes are not handled by the app update module", async () => {
  assert.equal(await handleAppUpdate(new Request("https://app.test/api/login")), null);
});

test("release tag and manifest version must match exactly", async () => {
  const mismatchedRelease = { ...release, tag_name: "v1.1.0" };
  const { fetchImpl, calls } = mockFetch({ releaseValue: mismatchedRelease });
  const response = await handleAppUpdate(new Request("https://app.test/api/app-update/download"), fetchImpl);
  assert.equal(response.status, 502);
  assert.equal(calls.some((url) => url.endsWith("/nafaes-aldaar-release.apk")), false);
});
