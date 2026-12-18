import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createCustomerSessionToken,
  createDeviceId,
  verifyCustomerSessionToken,
  haversineMeters,
  sanitizeEngagementSettings,
  safeCampaignInput,
  runScheduledEngagement,
  isValidVapidSubject,
  isPushDeliveryReady,
  enqueueLoyaltyNotification,
  recordCashierVisit,
  recordDeviceLocation,
} from "../src/engagement.js";
import { readFileSync } from "node:fs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const env = { CUSTOMER_SESSION_SECRET: "customer-session-test-secret-".padEnd(48, "x") };
const validSettings = {
  business_time_zone: "Africa/Tripoli",
  shop_latitude: 32.8872,
  shop_longitude: 13.1913,
  nearby_radius_m: 500,
  location_accuracy_m: 150,
  nearby_cooldown_minutes: 720,
  visit_cooldown_minutes: 1440,
  visit_dedupe_minutes: 30,
  inactivity_days: 30,
  birthday_enabled: true,
  nearby_enabled: true,
  campaigns_enabled: true,
  loyalty_enabled: true,
  inactivity_enabled: true,
  visit_enabled: true,
};

test("VAPID delivery requires keys and a real monitored contact URI", () => {
  const keys = { VAPID_PUBLIC_KEY: "public-key", VAPID_PRIVATE_KEY: "private-key" };
  assert.equal(isValidVapidSubject("mailto:notifications@your-domain.example"), false);
  assert.equal(isValidVapidSubject("mailto:preview@example.invalid"), false);
  assert.equal(isValidVapidSubject("https://example.invalid/contact"), false);
  assert.equal(isValidVapidSubject("mailto:notifications@https://nafaes-aldaar.ahmedsaket200.workers.dev/"), false,
    "the malformed production subject must never enable push delivery");
  assert.equal(isPushDeliveryReady({
    VAPID_PUBLIC_KEY: "public-key",
    VAPID_PRIVATE_KEY: "private-key",
    VAPID_SUBJECT: "mailto:notifications@https://nafaes-aldaar.ahmedsaket200.workers.dev/",
  }), false, "a malformed mailto URI must not make push delivery ready");
  assert.equal(isValidVapidSubject("mailto:alerts@my-shop.com/path"), false,
    "mailto addresses must not accept URL paths");
  assert.equal(isValidVapidSubject("mailto:alerts@my-shop.com"), true);
  assert.equal(isValidVapidSubject("mailto:alerts@my-shop.com"), true);
  assert.equal(isValidVapidSubject("https://my-shop.com/contact"), true);
  assert.equal(isPushDeliveryReady(keys), false);
  assert.equal(isPushDeliveryReady({ ...keys, VAPID_SUBJECT: "mailto:notifications@your-domain.example" }), false);
  assert.equal(isPushDeliveryReady({ ...keys, VAPID_SUBJECT: "mailto:alerts@my-shop.com" }), true);
});

test("device identifiers are random URL-safe values accepted by the database constraint", () => {
  const first = createDeviceId();
  const second = createDeviceId();
  assert.match(first, /^[A-Za-z0-9_-]{20,100}$/);
  assert.notEqual(first, second);
});

test("customer session signatures bind the customer and device and expire", async () => {
  const deviceId = createDeviceId();
  const token = await createCustomerSessionToken(42, deviceId, env, 1_800_000_000_000);
  assert.deepEqual(await verifyCustomerSessionToken(token, env, 1_800_000_000_000), {
    customerId: 42,
    deviceId,
    expiresAt: 1_800_000_000 + 30 * 24 * 60 * 60,
  });
  assert.equal(await verifyCustomerSessionToken(token, env, 1_800_000_000_000 + 31 * 86400000), null);
  assert.equal(await verifyCustomerSessionToken(token + "x", env, 1_800_000_000_000), null);
  assert.equal(await verifyCustomerSessionToken(token, { CUSTOMER_SESSION_SECRET: "different-secret-".padEnd(48, "y") }, 1_800_000_000_000), null);
});

test("customer session creation rejects an invalid device or customer identity", async () => {
  await assert.rejects(() => createCustomerSessionToken(0, createDeviceId(), env), TypeError);
  await assert.rejects(() => createCustomerSessionToken(1, "bad-device", env), TypeError);
});

test("haversine distance is measured in metres and handles invalid coordinates", () => {
  const distance = haversineMeters(0, 0, 0.01, 0);
  assert.ok(distance > 1100 && distance < 1120);
  assert.equal(haversineMeters(91, 0, 0, 0), Infinity);
});

test("loyalty transaction events enter the notification outbox when enabled", async () => {
  const calls = [];
  const sql = async (statement, params = []) => {
    calls.push({ query: String(statement), params });
    if (String(statement).includes("SELECT loyalty_enabled")) return [{ loyalty_enabled: true }];
    return [];
  };
  await enqueueLoyaltyNotification(sql, {
    id: "901",
    customer_id: 42,
    tx_type: "EARN",
  });
  const queued = calls.find((call) => call.query.includes("INSERT INTO customer_notification_events"));
  assert.ok(queued, "loyalty activity should be idempotently recorded and queued");
  assert.equal(queued.params[1], "LOYALTY");
  assert.equal(queued.params[2], "loyalty:transaction:901");
  assert.equal(queued.params[0], 42);
});

test("cashier visits refresh inactivity tracking and queue a visit reminder when enabled", async () => {
  const calls = [];
  const sql = async (statement, params = []) => {
    calls.push({ query: String(statement), params });
    if (String(statement).includes("SELECT visit_enabled")) {
      return [{ visit_enabled: true, visit_cooldown_minutes: 1440, visit_dedupe_minutes: 30 }];
    }
    return [];
  };
  await recordCashierVisit(sql, 42, 901);
  assert.ok(calls.some((call) => call.query.includes("UPDATE customers SET last_visit_at=NOW()")),
    "a cashier visit must reset the customer's inactivity clock");
  const queued = calls.find((call) => call.query.includes("INSERT INTO customer_notification_events"));
  assert.ok(queued, "a visit event should enter the outbox");
  assert.equal(queued.params[1], "VISIT");
  assert.match(queued.params[2], /^visit:42:/);
});

test("nearby geofence entry queues one event using the registration-granted device location", async () => {
  const calls = [];
  const sql = async (statement, params = []) => {
    const query = String(statement);
    calls.push({ query, params });
    if (query.includes("SELECT shop_latitude")) {
      return [{
        shop_latitude: 32.8872,
        shop_longitude: 13.1913,
        nearby_radius_m: 500,
        location_accuracy_m: 150,
        nearby_cooldown_minutes: 720,
        nearby_enabled: true,
      }];
    }
    if (query.includes("SELECT geofence_initialized")) {
      return [{ geofence_initialized: false, geofence_inside: false, last_geofence_event_at: null }];
    }
    return [];
  };
  const result = await recordDeviceLocation(sql, {
    customerId: 42,
    deviceId: "device_identifier_1234567890",
  }, {
    latitude: 32.8872,
    longitude: 13.1913,
    accuracy: 10,
  });
  assert.deepEqual(result, { ok: true, nearby: true });
  assert.ok(calls.some((call) => call.query.includes("UPDATE customer_devices SET geofence_initialized=TRUE")));
  const queued = calls.find((call) => call.query.includes("INSERT INTO customer_notification_events"));
  assert.ok(queued, "a newly entered geofence should create a deduplicated nearby event");
  assert.equal(queued.params[1], "NEARBY");
  assert.match(queued.params[2], /^nearby:42:/);
});

test("manager engagement settings validate coordinate pairs, timezone and supported inactivity windows", () => {
  const valid = sanitizeEngagementSettings(validSettings);
  assert.equal(valid.error, undefined);
  assert.equal(valid.inactivity_days, 30);
  assert.equal(valid.business_time_zone, "Africa/Tripoli");

  assert.match(sanitizeEngagementSettings({ ...validSettings, shop_latitude: null }).error, /إحداثيي/);
  assert.match(sanitizeEngagementSettings({ ...validSettings, business_time_zone: "Not/AZone" }).error, /المنطقة الزمنية/);
  assert.match(sanitizeEngagementSettings({ ...validSettings, inactivity_days: 31 }).error, /30 أو 45 أو 60 أو 90/);
  const clamped = sanitizeEngagementSettings({ ...validSettings, nearby_radius_m: 90000 });
  assert.equal(clamped.nearby_radius_m, 5000);
});

test("campaign input rejects empty content and prevents external notification-click redirects", () => {
  assert.ok(safeCampaignInput({ title: "", body: "x" }).error);
  const valid = safeCampaignInput({
    title: "خصم خاص",
    body: "زورونا اليوم",
    click_url: "https://evil.example/path",
    scheduled_at: "2026-12-18T12:30",
  }, "Africa/Tripoli");
  assert.equal(valid.click_url, "/");
  assert.equal(valid.title, "خصم خاص");
  assert.equal(valid.scheduled_at.toISOString(), "2026-12-18T10:30:00.000Z");
});

test("birthday scheduling supports DATE and TEXT date_of_birth columns", async () => {
  const queries = [];
  const sql = async (statement) => {
    const query = String(statement);
    queries.push(query);
    if (query.includes("SELECT * FROM notification_settings")) {
      return [{
        birthday_enabled: true,
        inactivity_enabled: false,
        campaigns_enabled: false,
      }];
    }
    if (query.includes("SELECT c.id FROM customers c")) return [];
    if (query.includes("SELECT TO_CHAR(NOW() AT TIME ZONE")) return [{ year: "2026" }];
    return [];
  };

  const result = await runScheduledEngagement(sql, {});
  assert.deepEqual(result, { scheduled: 0, delivered: 0 });
  const birthdayQuery = queries.find((query) => query.includes("SELECT c.id FROM customers c"));
  assert.ok(birthdayQuery, "birthday selection query should execute");
  assert.ok(birthdayQuery.includes("c.date_of_birth::text ~ $2"));
  assert.ok(birthdayQuery.includes("RIGHT(c.date_of_birth::text,5)"));
  assert.ok(queries.some((query) => query.includes("SELECT c.id FROM customers c")));
});

test("scheduled campaigns remain queued when the VAPID contact is a placeholder", async () => {
  const calls = [];
  const sql = async (statement) => {
    const query = String(statement);
    calls.push(query);
    if (query.includes("SELECT * FROM notification_settings")) {
      return [{ birthday_enabled: false, inactivity_enabled: false, campaigns_enabled: false }];
    }
    return [];
  };
  const result = await runScheduledEngagement(sql, {
    VAPID_PUBLIC_KEY: "public-key",
    VAPID_PRIVATE_KEY: "private-key",
    VAPID_SUBJECT: "mailto:notifications@your-domain.example",
  });
  assert.deepEqual(result, { scheduled: 0, delivered: 0 });
  assert.equal(calls.some((query) => query.includes("WITH picked AS")), false);
});

test("scheduled engagement errors identify the failing cron stage", async () => {
  const sql = async (statement) => {
    const query = String(statement);
    if (query.includes("SELECT * FROM notification_settings")) {
      return [{ birthday_enabled: false, inactivity_enabled: false, campaigns_enabled: true }];
    }
    if (query.includes("UPDATE notification_campaigns SET status='PROCESSING'")) {
      throw new Error("simulated bigint parameter failure");
    }
    return [];
  };
  await assert.rejects(
    () => runScheduledEngagement(sql, {}),
    (error) => error.engagementStage === "campaigns" &&
      error.message === "simulated bigint parameter failure"
  );
});

test("scheduled campaigns are queued even when VAPID delivery keys are not configured", async () => {
  const calls = [];
  const sql = async (statement) => {
    const query = String(statement);
    calls.push(query);
    if (query.includes("SELECT * FROM notification_settings")) {
      return [{
        birthday_enabled: false,
        inactivity_enabled: false,
        campaigns_enabled: true,
      }];
    }
    if (query.includes("UPDATE notification_campaigns SET status='PROCESSING'")) {
      return [{ id: 88, last_customer_id: 0, title: "Test campaign", body: "Test", click_url: "/" }];
    }
    if (query.includes("SELECT c.id FROM customers c")) return [{ id: 7 }];
    return [];
  };

  const result = await runScheduledEngagement(sql, {});
  assert.deepEqual(result, { scheduled: 1, delivered: 0 });
  assert.ok(calls.some((query) => query.includes("UPDATE notification_campaigns SET status='PROCESSING'")));
  assert.ok(calls.some((query) => query.includes("INSERT INTO notification_outbox")));
  assert.ok(calls.some((query) =>
    query.includes("UPDATE notification_campaigns SET last_customer_id") &&
    query.includes("THEN 'COMPLETED'")
  ), "campaign should be completed when its final recipient batch is below 100");
  assert.equal(calls.some((query) => query.includes("WITH picked AS")), false,
    "delivery stays paused until both VAPID keys are configured");
});

test("Wrangler Preview configuration supplies isolated non-secret variables only", () => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.ok(config.previews?.vars, "Wrangler Preview vars must be configured");
  assert.equal(config.vars.VAPID_SUBJECT, "https://nafaes-aldaar.ahmedsaket200.workers.dev/",
    "production must use the HTTPS contact URI supplied for VAPID");
  assert.equal(isValidVapidSubject(config.vars.VAPID_SUBJECT), true,
    "the supplied production HTTPS subject must pass strict validation");
  assert.equal(isValidVapidSubject(config.previews.vars.VAPID_SUBJECT), false,
    "Preview delivery must remain fail-closed without a monitored contact URI");
  for (const key of [
    "BRAND_NAME",
    "CURRENCY",
    "POINTS_PER_LYD",
    "LYD_PER_POINT",
    "SESSION_TTL_SECONDS",
    "VAPID_SUBJECT",
  ]) {
    assert.ok(Object.hasOwn(config.previews.vars, key), `Preview must define ${key}`);
  }
  assert.equal(config.previews.vars.DATABASE_URL, undefined);
  assert.equal(config.previews.vars.CUSTOMER_SESSION_SECRET, undefined);
  assert.equal(config.previews.vars.VAPID_PUBLIC_KEY, undefined);
  assert.equal(config.previews.vars.VAPID_PRIVATE_KEY, undefined);
});

test("scheduled handler is not gated on VAPID secrets", () => {
  const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const start = source.indexOf("async scheduled(controller, env, ctx)");
  assert.notEqual(start, -1);
  const end = source.indexOf("\n  },\n};", start);
  assert.notEqual(end, -1, "scheduled handler closing boundary should be found");
  const scheduled = source.slice(start, end);
  assert.match(scheduled, /if \(!env\.DATABASE_URL\)/);
  assert.doesNotMatch(scheduled, /!env\.VAPID_PUBLIC_KEY|!env\.VAPID_PRIVATE_KEY/);
});

test("registration engagement client requests permissions only through the registration action and monitors location in foreground", () => {
  const script = readFileSync(new URL("../static/engagement.js", import.meta.url), "utf8");
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /requestRegistrationPermissions/);
  assert.match(script, /Notification\.requestPermission\(\)/);
  assert.match(script, /getCurrentPosition/);
  assert.match(script, /watchPosition/);
  assert.match(script, /document\.hidden/);
  assert.match(script, /clearWatch/);
  assert.match(script, /finishRegistration/);
  assert.match(script, /postJson\("\/api\/engagement\/unsubscribe"/);
  assert.match(script, /Some browsers reject the Permissions API descriptor/);
  const resumeBlock = script.slice(script.indexOf("async function resume()"), script.indexOf("window.NafaesEngagement"));
  assert.equal(resumeBlock.includes("Notification.requestPermission("), false);
});

test("registration explains that permission denial does not block membership creation", () => {
  const registration = readFileSync(new URL("../src/ui/registration.js", import.meta.url), "utf8");
  assert.match(registration, /رفض أي إذن لا يمنع إتمام العضوية/);
  assert.match(registration, /requestRegistrationPermissions/);
  assert.match(registration, /finishRegistration/);
});
