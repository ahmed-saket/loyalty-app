(() => {
  "use strict";

  const DEVICE_KEY = "nafaes_device_id";
  const GEO_PERMISSION_KEY = "nafaes_geo_permission";
  let activeWatchId = null;
  let monitoring = false;
  let lastLocationSentAt = 0;

  function getDeviceId() {
    let value = "";
    try { value = localStorage.getItem(DEVICE_KEY) || ""; } catch {}
    if (/^[A-Za-z0-9_-]{20,100}$/.test(value)) return value;
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    value = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    try { localStorage.setItem(DEVICE_KEY, value); } catch {}
    return value;
  }

  function requestRegistrationPermissions() {
    // Both browser permission APIs are invoked synchronously from the registration click.
    const notification = (() => {
      if (!("Notification" in window)) return Promise.resolve("unsupported");
      try {
        return Promise.resolve(Notification.requestPermission()).catch(() => "default");
      } catch {
        return Promise.resolve("default");
      }
    })();

    const location = new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve({ permission: "unsupported", position: null });
        return;
      }
      try {
        navigator.geolocation.getCurrentPosition(
          (position) => resolve({ permission: "granted", position }),
          (error) => resolve({
            permission: error && error.code === 1 ? "denied" : "unknown",
            position: null
          }),
          { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 }
        );
      } catch {
        resolve({ permission: "unknown", position: null });
      }
    });

    return Promise.all([notification, location]).then(([notificationPermission, locationResult]) => ({
      notification_permission: notificationPermission || "default",
      geolocation_permission: locationResult.permission,
      position: locationResult.position
    }));
  }

  async function postJson(path, body) {
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error("Engagement request failed (" + response.status + ").");
    return response.json().catch(() => ({}));
  }

  function encodeApplicationServerKey(value) {
    const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
    return Uint8Array.from(raw, (character) => character.charCodeAt(0));
  }

  async function syncPushSubscription() {
    if (!("Notification" in window)) return;
    if (Notification.permission !== "granted") {
      if (Notification.permission === "denied") {
        try { await postJson("/api/engagement/unsubscribe", {}); } catch {}
      }
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    const configResponse = await fetch("/api/engagement/config", { credentials: "same-origin", cache: "no-store" });
    if (!configResponse.ok) return;
    const config = await configResponse.json();
    if (!config.vapid_public_key) return;
    const registration = await navigator.serviceWorker.ready;
    if (!registration.pushManager) return;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: encodeApplicationServerKey(config.vapid_public_key)
      });
    }
    await postJson("/api/engagement/subscription", {
      subscription: subscription.toJSON(),
      notification_permission: Notification.permission,
      geolocation_permission: safeGeoPermission()
    });
  }

  function safeGeoPermission() {
    try { return localStorage.getItem(GEO_PERMISSION_KEY) || "unknown"; } catch { return "unknown"; }
  }

  async function sendLocation(position) {
    if (!position || !position.coords) return;
    const now = Date.now();
    if (now - lastLocationSentAt < 90000) return;
    lastLocationSentAt = now;
    try {
      await postJson("/api/engagement/location", {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy
      });
    } catch {
      // Location is best-effort and must never block customer-facing activity.
      lastLocationSentAt = Math.max(0, Date.now() - 60000);
    }
  }

  function stopLocationMonitoring() {
    if (activeWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(activeWatchId); } catch {}
    }
    activeWatchId = null;
    monitoring = false;
  }

  async function startLocationMonitoring() {
    if (monitoring || document.hidden || !navigator.geolocation || safeGeoPermission() !== "granted") return;
    monitoring = true;
    try {
      if (navigator.permissions && typeof navigator.permissions.query === "function") {
        try {
          const permission = await navigator.permissions.query({ name: "geolocation" });
          if (permission.state === "denied") {
            monitoring = false;
            try { localStorage.setItem(GEO_PERMISSION_KEY, "denied"); } catch {}
            postJson("/api/engagement/permissions", {
              notification_permission: ("Notification" in window ? Notification.permission : "unsupported"),
              geolocation_permission: "denied"
            }).catch(() => {});
            return;
          }
          if (permission.state !== "granted" || document.hidden) {
            monitoring = false;
            return;
          }
        } catch {
          // Some browsers reject the Permissions API descriptor. The stored grant came
          // from the registration click; watchPosition remains the authoritative check.
        }
      }
      if (document.hidden) {
        monitoring = false;
        return;
      }
      activeWatchId = navigator.geolocation.watchPosition(
        sendLocation,
        (error) => {
          if (error && error.code === 1) {
            try { localStorage.setItem(GEO_PERMISSION_KEY, "denied"); } catch {}
            postJson("/api/engagement/permissions", {
              notification_permission: ("Notification" in window ? Notification.permission : "unsupported"),
              geolocation_permission: "denied"
            }).catch(() => {});
            stopLocationMonitoring();
          }
        },
        { enableHighAccuracy: false, maximumAge: 120000, timeout: 12000 }
      );
    } catch {
      monitoring = false;
    }
  }

  async function finishRegistration(permissionPromise, serverDeviceId) {
    const deviceId = /^[A-Za-z0-9_-]{20,100}$/.test(String(serverDeviceId || "")) ? serverDeviceId : getDeviceId();
    try { localStorage.setItem(DEVICE_KEY, deviceId); } catch {}
    let state = {
      notification_permission: "default",
      geolocation_permission: "unknown",
      position: null
    };
    try {
      if (permissionPromise) state = await permissionPromise;
    } catch {}
    try {
      if (state.notification_permission === "granted" || state.notification_permission === "denied" ||
          state.notification_permission === "default" || state.notification_permission === "unsupported") {
        await postJson("/api/engagement/permissions", {
          notification_permission: state.notification_permission,
          geolocation_permission: state.geolocation_permission
        });
      }
    } catch {}
    try {
      localStorage.setItem(GEO_PERMISSION_KEY, state.geolocation_permission || "unknown");
    } catch {}
    if (state.position) await sendLocation(state.position);
    try { await syncPushSubscription(); } catch {}
    startLocationMonitoring();
  }

  async function resume() {
    // This method never calls requestPermission() or triggers a location prompt.
    try { await syncPushSubscription(); } catch {}
    startLocationMonitoring();
  }

  window.NafaesEngagement = {
    getDeviceId,
    requestRegistrationPermissions,
    finishRegistration,
    resume
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLocationMonitoring();
    else resume();
  });
  window.addEventListener("pageshow", resume);
  window.addEventListener("online", resume);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", resume, { once: true });
  } else {
    resume();
  }
})();