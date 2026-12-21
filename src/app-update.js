const RELEASE_API_URL = "https://api.github.com/repos/ahmed-saket/loyalty-app/releases/latest";
const RELEASE_OWNER = "ahmed-saket";
const RELEASE_REPOSITORY = "loyalty-app";
const APK_ASSET_NAME = "nafaes-aldaar-release.apk";
const MANIFEST_ASSET_NAME = "app-update.json";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}

async function latestRelease(fetchImpl) {
  const response = await fetchImpl(RELEASE_API_URL, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "nafaes-aldaar-app-updater",
    },
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("The latest app release could not be read.");

  const release = await response.json();
  if (!release || release.draft || release.prerelease || !String(release.tag_name || "").startsWith("v")) {
    return null;
  }

  const apk = Array.isArray(release.assets)
    ? release.assets.find((asset) => asset.name === APK_ASSET_NAME)
    : null;
  const manifestAsset = Array.isArray(release.assets)
    ? release.assets.find((asset) => asset.name === MANIFEST_ASSET_NAME)
    : null;
  if (!apk || !manifestAsset) return null;

  const apkUrl = new URL(apk.browser_download_url || "");
  const expectedPathPrefix = `/${RELEASE_OWNER}/${RELEASE_REPOSITORY}/releases/download/`;
  if (apkUrl.protocol !== "https:" || apkUrl.hostname !== "github.com" ||
      !apkUrl.pathname.startsWith(expectedPathPrefix)) {
    throw new Error("The release APK URL is not trusted.");
  }

  const manifestUrl = new URL(manifestAsset.browser_download_url || "");
  if (manifestUrl.protocol !== "https:" || manifestUrl.hostname !== "github.com" ||
      !manifestUrl.pathname.startsWith(expectedPathPrefix)) {
    throw new Error("The release manifest URL is not trusted.");
  }

  const manifestResponse = await fetchImpl(manifestUrl.toString(), {
    headers: { Accept: "application/json", "User-Agent": "nafaes-aldaar-app-updater" },
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!manifestResponse.ok) throw new Error("The app update manifest could not be read.");
  const manifest = await manifestResponse.json();

  const versionCode = Number(manifest?.version_code);
  const versionName = String(manifest?.version_name || "").trim();
  const sha256 = String(manifest?.sha256 || "").toLowerCase();
  if (!Number.isSafeInteger(versionCode) || versionCode < 2 ||
      !versionName || versionName.length > 40 ||
      release.tag_name !== "v" + versionName ||
      !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Error("The app update manifest is invalid.");
  }

  return {
    version_code: versionCode,
    version_name: versionName,
    sha256,
    release_notes: String(manifest.release_notes || "").slice(0, 2000),
    apk_url: apkUrl.toString(),
  };
}

export async function handleAppUpdate(request, fetchImpl = fetch) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/app-update" && url.pathname !== "/api/app-update/download") {
    return null;
  }
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, { Allow: "GET" });

  try {
    const release = await latestRelease(fetchImpl);
    if (!release) return json({ available: false });

    if (url.pathname === "/api/app-update") {
      return json({
        available: true,
        version_code: release.version_code,
        version_name: release.version_name,
        sha256: release.sha256,
        release_notes: release.release_notes,
        download_path: "/api/app-update/download",
      });
    }

    const apkResponse = await fetchImpl(release.apk_url, {
      headers: { "User-Agent": "nafaes-aldaar-app-updater" },
      redirect: "follow",
    });
    if (!apkResponse.ok || !apkResponse.body) {
      return json({ error: "The app update file could not be downloaded." }, 502);
    }

    return new Response(apkResponse.body, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Disposition": 'attachment; filename="nafaes-aldaar-update.apk"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return json({
      error: error instanceof Error ? error.message : "App update check failed.",
    }, 502);
  }
}
