import * as WebPush from "@portable/web-push";

const CUSTOMER_COOKIE = "nafaes_customer";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{20,100}$/;
const NOTIFICATION_PERMISSIONS = new Set(["granted", "denied", "default", "unsupported", "unknown"]);
const GEOLOCATION_PERMISSIONS = new Set(["granted", "denied", "prompt", "unsupported", "unknown"]);
const CATEGORIES = new Set(["BIRTHDAY", "NEARBY", "PROMOTION", "LOYALTY", "INACTIVITY", "VISIT"]);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlToBytes(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function getCustomerSigningKey(env) {
  const secret = String(env.CUSTOMER_SESSION_SECRET || "");
  if (secret.length < 32) throw new Error("CUSTOMER_SESSION_SECRET must contain at least 32 characters.");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export function createDeviceId() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(24)));
}
export async function createCustomerSessionToken(customerId, deviceId, env, now = Date.now()) {
  const id = Number(customerId);
  if (!Number.isSafeInteger(id) || id <= 0 || !DEVICE_ID_RE.test(String(deviceId || ""))) {
    throw new TypeError("Invalid customer session identity.");
  }
  const payload = { sub: id, did: String(deviceId), exp: Math.floor(now / 1000) + SESSION_SECONDS, v: 1 };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await getCustomerSigningKey(env), encoder.encode(encoded));
  return encoded + "." + bytesToBase64Url(new Uint8Array(signature));
}
export async function verifyCustomerSessionToken(token, env, now = Date.now()) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2 || parts.some((part) => !part)) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await getCustomerSigningKey(env), base64UrlToBytes(parts[1]), encoder.encode(parts[0]));
    if (!valid) return null;
    const payload = JSON.parse(decoder.decode(base64UrlToBytes(parts[0])));
    if (payload.v !== 1 || !Number.isSafeInteger(payload.sub) || payload.sub <= 0 ||
        !DEVICE_ID_RE.test(String(payload.did || "")) || !Number.isSafeInteger(payload.exp) ||
        payload.exp <= Math.floor(now / 1000)) return null;
    return { customerId: payload.sub, deviceId: payload.did, expiresAt: payload.exp };
  } catch { return null; }
}
function readCookie(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return match ? decodeURIComponent(match[1]) : "";
}
export function customerSessionCookie(token, secure = true) {
  return CUSTOMER_COOKIE + "=" + encodeURIComponent(token) +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + SESSION_SECONDS + (secure ? "; Secure" : "");
}
export function clearCustomerSessionCookie(secure = true) {
  return CUSTOMER_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + (secure ? "; Secure" : "");
}
export async function getCustomerSession(request, env) {
  return verifyCustomerSessionToken(readCookie(request, CUSTOMER_COOKIE), env);
}
function normalizePermission(value, fallback, allowed) {
  const normalized = String(value || fallback).toLowerCase();
  return allowed.has(normalized) ? normalized : fallback;
}
export async function attachCustomerDevice(sql, customerId, candidateDeviceId, permissionState = {}, options = {}) {
  const id = Number(customerId);
  const allowCreate = options.allowCreate === true;
  const candidateIsValid = DEVICE_ID_RE.test(String(candidateDeviceId || ""));
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (!candidateIsValid && !allowCreate) return null;

  let deviceId = candidateIsValid ? String(candidateDeviceId) : createDeviceId();
  const [existing] = await sql(
    "SELECT customer_id FROM customer_devices WHERE device_id=$1",
    [deviceId]
  );
  if (existing && Number(existing.customer_id) !== id) {
    // A phone-only login cannot prove ownership of a different customer's device.
    return null;
  }
  if (!existing && !allowCreate) {
    // Do not enroll a new push device from the legacy phone-only login endpoint.
    return null;
  }

  const notificationPermission = normalizePermission(
    permissionState.notification_permission, "unknown", NOTIFICATION_PERMISSIONS
  );
  const geolocationPermission = normalizePermission(
    permissionState.geolocation_permission, "unknown", GEOLOCATION_PERMISSIONS
  );
  await sql(
    "INSERT INTO customer_devices (device_id,customer_id,notification_permission,geolocation_permission,last_seen_at,updated_at) " +
    "VALUES ($1,$2,$3,$4,NOW(),NOW()) ON CONFLICT (device_id) DO UPDATE SET " +
    "notification_permission=CASE WHEN EXCLUDED.notification_permission='unknown' THEN customer_devices.notification_permission ELSE EXCLUDED.notification_permission END," +
    "geolocation_permission=CASE WHEN EXCLUDED.geolocation_permission='unknown' THEN customer_devices.geolocation_permission ELSE EXCLUDED.geolocation_permission END," +
    "last_seen_at=NOW(),updated_at=NOW() WHERE customer_devices.customer_id=EXCLUDED.customer_id",
    [deviceId, id, notificationPermission, geolocationPermission]
  );
  return deviceId;
}
export async function enqueueCustomerEvent(sql, {
  customerId, category, eventKey, title, body, clickUrl = "/", relatedTransactionId = null, campaignId = null,
}) {
  if (!CATEGORIES.has(category) || !String(eventKey || "").trim()) return false;
  const inserted = await sql(
    "WITH event AS (" +
    " INSERT INTO customer_notification_events (customer_id,category,event_key,metadata) " +
    " VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (event_key) DO NOTHING RETURNING customer_id" +
    ") INSERT INTO notification_outbox (customer_id,subscription_id,category,title,body,click_url,campaign_id,related_transaction_id,idempotency_key) " +
    "SELECT ps.customer_id,ps.id,$2,$5,$6,$7,$8,$9,$3 || ':' || ps.id " +
    "FROM event e JOIN push_subscriptions ps ON ps.customer_id=e.customer_id AND ps.status='ACTIVE' " +
    "ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    [Number(customerId), category, eventKey, JSON.stringify({ related_transaction_id: relatedTransactionId }),
      String(title).slice(0, 120), String(body).slice(0, 2000), clickUrl, campaignId, relatedTransactionId]
  );
  return true;
}
export async function recordCashierVisit(sql, customerId, transactionId = null) {
  const [settings] = await sql("SELECT visit_enabled,visit_cooldown_minutes,visit_dedupe_minutes FROM notification_settings WHERE id=1", []);
  const dedupeMinutes = Math.max(5, Math.min(240, Number(settings?.visit_dedupe_minutes || 30)));
  const bucket = Math.floor(Date.now() / (dedupeMinutes * 60000));
  await sql(
    "INSERT INTO customer_visits (customer_id,visit_source,related_transaction_id,deduplication_key) " +
    "VALUES ($1,'CASHIER',$2,$3) ON CONFLICT (deduplication_key) DO NOTHING",
    [Number(customerId), transactionId, "cashier:" + Number(customerId) + ":" + bucket]
  );
  await sql("UPDATE customers SET last_visit_at=NOW() WHERE id=$1", [Number(customerId)]);
  if (!settings || !settings.visit_enabled) return;
  const cooldown = Math.max(15, Math.min(10080, Number(settings.visit_cooldown_minutes || 1440)));
  const eventBucket = Math.floor(Date.now() / (cooldown * 60000));
  await enqueueCustomerEvent(sql, {
    customerId, category: "VISIT", eventKey: "visit:" + Number(customerId) + ":" + eventBucket,
    title: "أهلاً بعودتك!", body: "سعدنا بزيارتك لمتجر نفائس الدار.", clickUrl: "/", relatedTransactionId: transactionId,
  });
}
export async function enqueueLoyaltyNotification(sql, transaction) {
  if (!transaction || !transaction.id || !transaction.customer_id) return;
  const [settings] = await sql("SELECT loyalty_enabled FROM notification_settings WHERE id=1", []);
  if (!settings || !settings.loyalty_enabled) return;
  const type = String(transaction.tx_type || "");
  const content = type === "EARN"
    ? { title: "تمت إضافة نقاط إلى رصيدك", body: "تم تسجيل مشترياتك وإضافة النقاط إلى بطاقة الولاء." }
    : type === "REDEEM"
      ? { title: "تم استخدام نقاط من رصيدك", body: "تم تنفيذ عملية استبدال النقاط بنجاح." }
      : { title: "تم تحديث رصيد الولاء", body: "تم تسجيل تعديل على عملية سابقة في بطاقة الولاء." };
  await enqueueCustomerEvent(sql, {
    customerId: transaction.customer_id, category: "LOYALTY",
    eventKey: "loyalty:transaction:" + transaction.id, title: content.title, body: content.body,
    relatedTransactionId: transaction.id, clickUrl: "/",
  });
}
export function haversineMeters(lat1, lon1, lat2, lon2) {
  const values = [lat1, lon1, lat2, lon2].map(Number);
  if (!values.every(Number.isFinite)) return Infinity;
  const [aLat, aLon, bLat, bLon] = values;
  if (aLat < -90 || aLat > 90 || bLat < -90 || bLat > 90 ||
      aLon < -180 || aLon > 180 || bLon < -180 || bLon > 180) return Infinity;
  const radians = (degrees) => degrees * Math.PI / 180;
  const dLat = radians(bLat - aLat);
  const dLon = radians(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(aLat)) * Math.cos(radians(bLat)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export async function recordDeviceLocation(sql, session, input) {
  const latitude = Number(input.latitude), longitude = Number(input.longitude), accuracy = Number(input.accuracy);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 1000) {
    return { ok: false, status: 400, error: "Invalid location sample." };
  }
  const [settings] = await sql(
    "SELECT shop_latitude,shop_longitude,nearby_radius_m,location_accuracy_m,nearby_cooldown_minutes,nearby_enabled " +
    "FROM notification_settings WHERE id=1", []
  );
  await sql(
    "UPDATE customer_devices SET geolocation_permission='granted',last_seen_at=NOW(),updated_at=NOW() " +
    "WHERE device_id=$1 AND customer_id=$2", [session.deviceId, session.customerId]
  );
  if (!settings || !settings.nearby_enabled || settings.shop_latitude == null ||
      settings.shop_longitude == null || accuracy > Number(settings.location_accuracy_m || 150)) {
    return { ok: true, nearby: false, reason: "not_configured_or_low_accuracy" };
  }
  const inside = haversineMeters(latitude, longitude, settings.shop_latitude, settings.shop_longitude) <= Number(settings.nearby_radius_m || 500);
  const [device] = await sql(
    "SELECT geofence_initialized,geofence_inside,last_geofence_event_at FROM customer_devices " +
    "WHERE device_id=$1 AND customer_id=$2", [session.deviceId, session.customerId]
  );
  const entered = inside && (!device?.geofence_initialized || !device?.geofence_inside);
  await sql(
    "UPDATE customer_devices SET geofence_initialized=TRUE,geofence_inside=$1,last_seen_at=NOW(),updated_at=NOW() " +
    "WHERE device_id=$2 AND customer_id=$3", [inside, session.deviceId, session.customerId]
  );
  if (!entered) return { ok: true, nearby: false };
  const cooldown = Math.max(15, Math.min(10080, Number(settings.nearby_cooldown_minutes || 720)));
  const lastEvent = device?.last_geofence_event_at ? new Date(device.last_geofence_event_at).getTime() : 0;
  if (lastEvent && Date.now() - lastEvent < cooldown * 60000) return { ok: true, nearby: false, reason: "cooldown" };
  await sql("UPDATE customer_devices SET last_geofence_event_at=NOW() WHERE device_id=$1 AND customer_id=$2", [session.deviceId, session.customerId]);
  const eventBucket = Math.floor(Date.now() / (cooldown * 60000));
  await enqueueCustomerEvent(sql, {
    customerId: session.customerId, category: "NEARBY",
    eventKey: "nearby:" + session.customerId + ":" + eventBucket,
    title: "أنت بالقرب من نفائس الدار", body: "يسعدنا استقبال زيارتك. اكتشف أحدث العروض داخل المتجر.", clickUrl: "/",
  });
  return { ok: true, nearby: true };
}
function safeClickUrl(value) {
  const path = String(value || "/").trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\r") || path.includes("\n")) return "/";
  return path.slice(0, 300);
}
async function scheduleBirthdays(sql, timeZone) {
  const rows = await sql(
    "SELECT c.id FROM customers c WHERE c.date_of_birth IS NOT NULL " +
    "AND c.date_of_birth::text ~ $2 " +
    "AND RIGHT(c.date_of_birth::text,5)=TO_CHAR((NOW() AT TIME ZONE $1)::date,'MM-DD') " +
    "AND NOT EXISTS (SELECT 1 FROM customer_notification_events e WHERE e.event_key=" +
    "'birthday:' || c.id || ':' || TO_CHAR(NOW() AT TIME ZONE $1,'YYYY')) ORDER BY c.id LIMIT 250",
    [timeZone, "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$"]
  );
  const yearRows = await sql("SELECT TO_CHAR(NOW() AT TIME ZONE $1,'YYYY') AS year", [timeZone]);
  const year = yearRows[0]?.year || new Date().getUTCFullYear();
  for (const row of rows) await enqueueCustomerEvent(sql, {
    customerId: row.id, category: "BIRTHDAY", eventKey: "birthday:" + row.id + ":" + year,
    title: "كل عام وأنت بخير!", body: "نتمنى لك عاماً سعيداً من فريق نفائس الدار.", clickUrl: "/",
  });
  return rows.length;
}
async function scheduleInactivity(sql, settings) {
  const days = Math.max(7, Math.min(365, Number(settings.inactivity_days || 30)));
  const rows = await sql(
    "SELECT c.id,c.last_visit_at FROM customers c WHERE c.last_visit_at IS NOT NULL " +
    "AND c.last_visit_at <= NOW()-make_interval(days=>$1::int) " +
    "AND NOT EXISTS (SELECT 1 FROM customer_notification_events e WHERE e.event_key=" +
    "'inactive:' || c.id || ':' || TO_CHAR(c.last_visit_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')) " +
    "ORDER BY c.last_visit_at,c.id LIMIT 250", [days]
  );
  for (const row of rows) {
    const visitAt = new Date(row.last_visit_at).toISOString();
    const eventKey = "inactive:" + row.id + ":" + visitAt;
    await sql(
      "WITH event AS (" +
      " INSERT INTO customer_notification_events (customer_id,category,event_key,metadata) " +
      " VALUES ($1,'INACTIVITY',$2,$3::jsonb) ON CONFLICT(event_key) DO NOTHING RETURNING customer_id" +
      ") INSERT INTO notification_outbox (customer_id,subscription_id,category,title,body,click_url,idempotency_key) " +
      "SELECT ps.customer_id,ps.id,'INACTIVITY','اشتقنا لزيارتك'," +
      "'مر وقت على آخر زيارة لك. يسعدنا أن نراك مجدداً في نفائس الدار.','/'," +
      "$2 || ':' || ps.id FROM event e JOIN push_subscriptions ps " +
      "ON ps.customer_id=e.customer_id AND ps.status='ACTIVE' ON CONFLICT(idempotency_key) DO NOTHING",
      [row.id, eventKey, JSON.stringify({ visit_at: row.last_visit_at, threshold_days: days })]
    );
  }
  return rows.length;
}
async function processCampaignBatch(sql) {
  const claimToken = crypto.randomUUID();
  const [campaign] = await sql(
    "UPDATE notification_campaigns SET status='PROCESSING',started_at=COALESCE(started_at,NOW()),claimed_at=NOW(),claim_token=$1 " +
    "WHERE id=(SELECT id FROM notification_campaigns WHERE scheduled_at<=NOW() " +
    "AND (status='SCHEDULED' OR (status='PROCESSING' AND (claimed_at IS NULL OR claimed_at<NOW()-INTERVAL '10 minutes'))) " +
    "ORDER BY scheduled_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *", [claimToken]
  );
  if (!campaign) return 0;
  const customers = await sql(
    "SELECT c.id FROM customers c WHERE c.id>$1 " +
    "AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.customer_id=c.id AND ps.status='ACTIVE') " +
    "ORDER BY c.id LIMIT 100", [campaign.last_customer_id]
  );
  if (!customers.length) {
    await sql(
      "UPDATE notification_campaigns SET status='COMPLETED',completed_at=NOW(),claimed_at=NULL,claim_token=NULL " +
      "WHERE id=$1 AND status='PROCESSING' AND claim_token=$2",
      [campaign.id, claimToken]
    );
    return 0;
  }
  const ids = customers.map((row) => Number(row.id));
  await sql(
    "INSERT INTO notification_outbox (customer_id,subscription_id,category,title,body,click_url,campaign_id,idempotency_key) " +
    "SELECT ps.customer_id,ps.id,'PROMOTION',$2,$3,$4,$5," +
    "'campaign:' || $5 || ':customer:' || ps.customer_id || ':subscription:' || ps.id " +
    "FROM notification_campaigns c JOIN push_subscriptions ps ON ps.customer_id=ANY($1::int[]) AND ps.status='ACTIVE' " +
    "WHERE c.id=$5 AND c.status='PROCESSING' AND c.claim_token=$6 " +
    "ON CONFLICT(idempotency_key) DO NOTHING",
    [ids, campaign.title, campaign.body, safeClickUrl(campaign.click_url), campaign.id, claimToken]
  );
  await sql(
    "UPDATE notification_campaigns SET last_customer_id=$2,recipient_count=recipient_count+$3," +
    "status=CASE WHEN $3<100 THEN 'COMPLETED' ELSE 'PROCESSING' END," +
    "completed_at=CASE WHEN $3<100 THEN NOW() ELSE completed_at END,claimed_at=NULL,claim_token=NULL " +
    "WHERE id=$1 AND status='PROCESSING' AND claim_token=$4",
    [campaign.id, Math.max(...ids), ids.length, claimToken]
  );
  return ids.length;
}
async function deliverOutbox(sql, env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return 0;
  const rows = await sql(
    "WITH picked AS (SELECT id FROM notification_outbox WHERE (status='PENDING' AND next_attempt_at<=NOW()) " +
    "OR (status='SENDING' AND claimed_at<NOW()-INTERVAL '10 minutes') " +
    "ORDER BY next_attempt_at,id LIMIT 25 FOR UPDATE SKIP LOCKED) " +
    "UPDATE notification_outbox o SET status='SENDING',attempt_count=o.attempt_count+1,claimed_at=NOW() " +
    "FROM picked WHERE o.id=picked.id RETURNING o.id,o.customer_id,o.subscription_id,o.category,o.title,o.body,o.click_url,o.attempt_count", []
  );
  const vapid = {
    subject: String(env.VAPID_SUBJECT || "mailto:notifications@nafaes.example"),
    publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY,
  };
  let processed = 0;
  for (const row of rows) {
    const [subscription] = await sql(
      "SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE id=$1 AND customer_id=$2 AND status='ACTIVE'",
      [row.subscription_id, row.customer_id]
    );
    if (!subscription) {
      await sql("UPDATE notification_outbox SET status='CANCELLED',claimed_at=NULL WHERE id=$1", [row.id]);
      continue;
    }
    let statusCode = 201, errorCategory = null, gone = false;
    try {
      const result = await WebPush.send({
        subscription: { endpoint: subscription.endpoint, expirationTime: null, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        payload: JSON.stringify({ id: row.id, title: row.title, body: row.body, url: safeClickUrl(row.click_url), category: row.category }),
        vapid, ttl: 3600, urgency: row.category === "PROMOTION" ? "low" : "normal",
      });
      gone = result?.kind === "gone";
    } catch (error) {
      statusCode = Number(error?.status || error?.statusCode || 0) || null;
      gone = statusCode === 404 || statusCode === 410;
      errorCategory = statusCode === 429 ? "RATE_LIMIT" :
        statusCode >= 500 ? "PUSH_SERVICE_5XX" :
        statusCode >= 400 ? "PUSH_SERVICE_4XX" : "NETWORK_OR_ENCRYPTION";
    }
    await sql(
      "INSERT INTO notification_delivery_attempts (outbox_id,subscription_id,attempt_number,push_response_status,error_category) " +
      "VALUES ($1,$2,$3,$4,$5) ON CONFLICT(outbox_id,attempt_number) DO NOTHING",
      [row.id, row.subscription_id, row.attempt_count, gone ? 410 : statusCode, gone ? "SUBSCRIPTION_GONE" : errorCategory]
    );
    if (gone) {
      await sql("UPDATE push_subscriptions SET status='EXPIRED',revoked_at=NOW(),updated_at=NOW() WHERE id=$1", [row.subscription_id]);
      await sql("UPDATE notification_outbox SET status='FAILED',last_error_category='SUBSCRIPTION_GONE',claimed_at=NULL WHERE id=$1", [row.id]);
    } else if (!errorCategory) {
      await sql("UPDATE notification_outbox SET status='ACCEPTED',accepted_at=NOW(),sent_at=NOW(),claimed_at=NULL,last_error_category=NULL WHERE id=$1", [row.id]);
      await sql("UPDATE push_subscriptions SET last_delivery_at=NOW(),updated_at=NOW() WHERE id=$1", [row.subscription_id]);
    } else {
      const retry = (!statusCode || statusCode === 429 || statusCode >= 500) && Number(row.attempt_count) < 5;
      const delay = Math.min(21600, 30 * (2 ** Math.max(0, Number(row.attempt_count) - 1)));
      await sql(
        "UPDATE notification_outbox SET status=$2,next_attempt_at=CASE WHEN $2='PENDING' THEN NOW()+make_interval(secs=>$3::int) ELSE next_attempt_at END," +
        "last_error_category=$4,claimed_at=NULL WHERE id=$1",
        [row.id, retry ? "PENDING" : "FAILED", delay, errorCategory]
      );
    }
    processed++;
  }
  return processed;
}
export async function runScheduledEngagement(sql, env) {
  const [settings] = await sql("SELECT * FROM notification_settings WHERE id=1", []);
  if (!settings) return { scheduled: 0, delivered: 0 };
  let scheduled = 0;
  if (settings.birthday_enabled) scheduled += await scheduleBirthdays(sql, settings.business_time_zone || "Africa/Tripoli");
  if (settings.inactivity_enabled) scheduled += await scheduleInactivity(sql, settings);
  if (settings.campaigns_enabled) scheduled += await processCampaignBatch(sql);
  const delivered = await deliverOutbox(sql, env);
  await sql("UPDATE push_subscriptions SET status='EXPIRED',updated_at=NOW() WHERE status='ACTIVE' AND expiration_time IS NOT NULL AND expiration_time<NOW()", []);
  return { scheduled, delivered };
}
export function sanitizeEngagementSettings(input) {
  const number = (value, fallback, min, max) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.round(parsed))) : fallback;
  };
  const latitude = input.shop_latitude === "" || input.shop_latitude == null ? null : Number(input.shop_latitude);
  const longitude = input.shop_longitude === "" || input.shop_longitude == null ? null : Number(input.shop_longitude);
  if ((latitude === null) !== (longitude === null) ||
      (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    return { error: "يجب إدخال إحداثيي المتجر معاً بصيغة صحيحة." };
  }
  const timeZone = String(input.business_time_zone || "Africa/Tripoli").trim();
  const inactivityDays = Number(input.inactivity_days);
  if (![30, 45, 60, 90].includes(inactivityDays)) {
    return { error: "اختر مدة عدم النشاط 30 أو 45 أو 60 أو 90 يوماً." };
  }
  try { new Intl.DateTimeFormat("en", { timeZone }).format(new Date()); }
  catch { return { error: "المنطقة الزمنية غير صالحة." }; }
  return {
    business_time_zone: timeZone, shop_latitude: latitude, shop_longitude: longitude,
    nearby_radius_m: number(input.nearby_radius_m, 500, 25, 5000),
    location_accuracy_m: number(input.location_accuracy_m, 150, 25, 1000),
    nearby_cooldown_minutes: number(input.nearby_cooldown_minutes, 720, 15, 10080),
    visit_cooldown_minutes: number(input.visit_cooldown_minutes, 1440, 15, 10080),
    visit_dedupe_minutes: number(input.visit_dedupe_minutes, 30, 5, 240),
    inactivity_days: inactivityDays,
    birthday_enabled: Boolean(input.birthday_enabled), nearby_enabled: Boolean(input.nearby_enabled),
    campaigns_enabled: Boolean(input.campaigns_enabled), loyalty_enabled: Boolean(input.loyalty_enabled),
    inactivity_enabled: Boolean(input.inactivity_enabled), visit_enabled: Boolean(input.visit_enabled),
  };
}
function campaignDateInTimeZone(value, timeZone) {
  if (!value) return new Date();
  const raw = String(value).trim();
  if (/[zZ]$|[+-][0-9]{2}:[0-9]{2}$/.test(raw)) return new Date(raw);
  const match = raw.match(/^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2}))?$/);
  if (!match) return new Date(NaN);
  const parts = match.slice(1).map((part) => Number(part || 0));
  const [year, month, day, hour, minute, second = 0] = parts;
  if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31 ||
      hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return new Date(NaN);
  }
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const calendar = new Date(target);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 ||
      calendar.getUTCDate() !== day) return new Date(NaN);
  let instant = target;
  const formatter = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23",
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    const values = Object.fromEntries(formatter.formatToParts(new Date(instant))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]));
    const represented = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
    const difference = target - represented;
    if (!difference) break;
    instant += difference;
  }
  const finalParts = Object.fromEntries(formatter.formatToParts(new Date(instant))
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, Number(part.value)]));
  if (finalParts.year !== year || finalParts.month !== month || finalParts.day !== day ||
      finalParts.hour !== hour || finalParts.minute !== minute || finalParts.second !== second) {
    return new Date(NaN);
  }
  return new Date(instant);
}
export function safeCampaignInput(input, timeZone = "Africa/Tripoli") {
  const title = String(input.title || "").trim(), body = String(input.body || "").trim();
  if (!title || title.length > 120 || !body || body.length > 2000) {
    return { error: "عنوان الإشعار ومحتواه مطلوبان، وبحد أقصى 120 و2000 حرف." };
  }
  return {
    title, body, click_url: safeClickUrl(input.click_url),
    scheduled_at: campaignDateInTimeZone(input.scheduled_at, timeZone),
  };
}
 " +
    "AND RIGHT(c.date_of_birth::text,5)=TO_CHAR((NOW() AT TIME ZONE $1)::date,'MM-DD') " +
    "AND NOT EXISTS (SELECT 1 FROM customer_notification_events e WHERE e.event_key=" +
    "'birthday:' || c.id || ':' || TO_CHAR(NOW() AT TIME ZONE $1,'YYYY')) ORDER BY c.id LIMIT 250",
    [timeZone]
  );
  const yearRows = await sql("SELECT TO_CHAR(NOW() AT TIME ZONE $1,'YYYY') AS year", [timeZone]);
  const year = yearRows[0]?.year || new Date().getUTCFullYear();
  for (const row of rows) await enqueueCustomerEvent(sql, {
    customerId: row.id, category: "BIRTHDAY", eventKey: "birthday:" + row.id + ":" + year,
    title: "كل عام وأنت بخير!", body: "نتمنى لك عاماً سعيداً من فريق نفائس الدار.", clickUrl: "/",
  });
  return rows.length;
}
async function scheduleInactivity(sql, settings) {
  const days = Math.max(7, Math.min(365, Number(settings.inactivity_days || 30)));
  const rows = await sql(
    "SELECT c.id,c.last_visit_at FROM customers c WHERE c.last_visit_at IS NOT NULL " +
    "AND c.last_visit_at <= NOW()-make_interval(days=>$1::int) " +
    "AND NOT EXISTS (SELECT 1 FROM customer_notification_events e WHERE e.event_key=" +
    "'inactive:' || c.id || ':' || TO_CHAR(c.last_visit_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')) " +
    "ORDER BY c.last_visit_at,c.id LIMIT 250", [days]
  );
  for (const row of rows) {
    const visitAt = new Date(row.last_visit_at).toISOString();
    const eventKey = "inactive:" + row.id + ":" + visitAt;
    await sql(
      "WITH event AS (" +
      " INSERT INTO customer_notification_events (customer_id,category,event_key,metadata) " +
      " VALUES ($1,'INACTIVITY',$2,$3::jsonb) ON CONFLICT(event_key) DO NOTHING RETURNING customer_id" +
      ") INSERT INTO notification_outbox (customer_id,subscription_id,category,title,body,click_url,idempotency_key) " +
      "SELECT ps.customer_id,ps.id,'INACTIVITY','اشتقنا لزيارتك'," +
      "'مر وقت على آخر زيارة لك. يسعدنا أن نراك مجدداً في نفائس الدار.','/'," +
      "$2 || ':' || ps.id FROM event e JOIN push_subscriptions ps " +
      "ON ps.customer_id=e.customer_id AND ps.status='ACTIVE' ON CONFLICT(idempotency_key) DO NOTHING",
      [row.id, eventKey, JSON.stringify({ visit_at: row.last_visit_at, threshold_days: days })]
    );
  }
  return rows.length;
}
async function processCampaignBatch(sql) {
  const claimToken = crypto.randomUUID();
  const [campaign] = await sql(
    "UPDATE notification_campaigns SET status='PROCESSING',started_at=COALESCE(started_at,NOW()),claimed_at=NOW(),claim_token=$1 " +
    "WHERE id=(SELECT id FROM notification_campaigns WHERE scheduled_at<=NOW() " +
    "AND (status='SCHEDULED' OR (status='PROCESSING' AND (claimed_at IS NULL OR claimed_at<NOW()-INTERVAL '10 minutes'))) " +
    "ORDER BY scheduled_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *", [claimToken]
  );
  if (!campaign) return 0;
  const customers = await sql(
    "SELECT c.id FROM customers c WHERE c.id>$1 " +
    "AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.customer_id=c.id AND ps.status='ACTIVE') " +
    "ORDER BY c.id LIMIT 100", [campaign.last_customer_id]
  );
  if (!customers.length) {
    await sql(
      "UPDATE notification_campaigns SET status='COMPLETED',completed_at=NOW(),claimed_at=NULL,claim_token=NULL " +
      "WHERE id=$1 AND status='PROCESSING' AND claim_token=$2",
      [campaign.id, claimToken]
    );
    return 0;
  }
  const ids = customers.map((row) => Number(row.id));
  await sql(
    "INSERT INTO notification_outbox (customer_id,subscription_id,category,title,body,click_url,campaign_id,idempotency_key) " +
    "SELECT ps.customer_id,ps.id,'PROMOTION',$2,$3,$4,$5," +
    "'campaign:' || $5 || ':customer:' || ps.customer_id || ':subscription:' || ps.id " +
    "FROM notification_campaigns c JOIN push_subscriptions ps ON ps.customer_id=ANY($1::int[]) AND ps.status='ACTIVE' " +
    "WHERE c.id=$5 AND c.status='PROCESSING' AND c.claim_token=$6 " +
    "ON CONFLICT(idempotency_key) DO NOTHING",
    [ids, campaign.title, campaign.body, safeClickUrl(campaign.click_url), campaign.id, claimToken]
  );
  await sql(
    "UPDATE notification_campaigns SET last_customer_id=$2,recipient_count=recipient_count+$3," +
    "status=CASE WHEN $3<100 THEN 'COMPLETED' ELSE 'PROCESSING' END," +
    "completed_at=CASE WHEN $3<100 THEN NOW() ELSE completed_at END,claimed_at=NULL,claim_token=NULL " +
    "WHERE id=$1 AND status='PROCESSING' AND claim_token=$4",
    [campaign.id, Math.max(...ids), ids.length, claimToken]
  );
  return ids.length;
}
async function deliverOutbox(sql, env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return 0;
  const rows = await sql(
    "WITH picked AS (SELECT id FROM notification_outbox WHERE (status='PENDING' AND next_attempt_at<=NOW()) " +
    "OR (status='SENDING' AND claimed_at<NOW()-INTERVAL '10 minutes') " +
    "ORDER BY next_attempt_at,id LIMIT 25 FOR UPDATE SKIP LOCKED) " +
    "UPDATE notification_outbox o SET status='SENDING',attempt_count=o.attempt_count+1,claimed_at=NOW() " +
    "FROM picked WHERE o.id=picked.id RETURNING o.id,o.customer_id,o.subscription_id,o.category,o.title,o.body,o.click_url,o.attempt_count", []
  );
  const vapid = {
    subject: String(env.VAPID_SUBJECT || "mailto:notifications@nafaes.example"),
    publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY,
  };
  let processed = 0;
  for (const row of rows) {
    const [subscription] = await sql(
      "SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE id=$1 AND customer_id=$2 AND status='ACTIVE'",
      [row.subscription_id, row.customer_id]
    );
    if (!subscription) {
      await sql("UPDATE notification_outbox SET status='CANCELLED',claimed_at=NULL WHERE id=$1", [row.id]);
      continue;
    }
    let statusCode = 201, errorCategory = null, gone = false;
    try {
      const result = await WebPush.send({
        subscription: { endpoint: subscription.endpoint, expirationTime: null, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        payload: JSON.stringify({ id: row.id, title: row.title, body: row.body, url: safeClickUrl(row.click_url), category: row.category }),
        vapid, ttl: 3600, urgency: row.category === "PROMOTION" ? "low" : "normal",
      });
      gone = result?.kind === "gone";
    } catch (error) {
      statusCode = Number(error?.status || error?.statusCode || 0) || null;
      gone = statusCode === 404 || statusCode === 410;
      errorCategory = statusCode === 429 ? "RATE_LIMIT" :
        statusCode >= 500 ? "PUSH_SERVICE_5XX" :
        statusCode >= 400 ? "PUSH_SERVICE_4XX" : "NETWORK_OR_ENCRYPTION";
    }
    await sql(
      "INSERT INTO notification_delivery_attempts (outbox_id,subscription_id,attempt_number,push_response_status,error_category) " +
      "VALUES ($1,$2,$3,$4,$5) ON CONFLICT(outbox_id,attempt_number) DO NOTHING",
      [row.id, row.subscription_id, row.attempt_count, gone ? 410 : statusCode, gone ? "SUBSCRIPTION_GONE" : errorCategory]
    );
    if (gone) {
      await sql("UPDATE push_subscriptions SET status='EXPIRED',revoked_at=NOW(),updated_at=NOW() WHERE id=$1", [row.subscription_id]);
      await sql("UPDATE notification_outbox SET status='FAILED',last_error_category='SUBSCRIPTION_GONE',claimed_at=NULL WHERE id=$1", [row.id]);
    } else if (!errorCategory) {
      await sql("UPDATE notification_outbox SET status='ACCEPTED',accepted_at=NOW(),sent_at=NOW(),claimed_at=NULL,last_error_category=NULL WHERE id=$1", [row.id]);
      await sql("UPDATE push_subscriptions SET last_delivery_at=NOW(),updated_at=NOW() WHERE id=$1", [row.subscription_id]);
    } else {
      const retry = (!statusCode || statusCode === 429 || statusCode >= 500) && Number(row.attempt_count) < 5;
      const delay = Math.min(21600, 30 * (2 ** Math.max(0, Number(row.attempt_count) - 1)));
      await sql(
        "UPDATE notification_outbox SET status=$2,next_attempt_at=CASE WHEN $2='PENDING' THEN NOW()+make_interval(secs=>$3::int) ELSE next_attempt_at END," +
        "last_error_category=$4,claimed_at=NULL WHERE id=$1",
        [row.id, retry ? "PENDING" : "FAILED", delay, errorCategory]
      );
    }
    processed++;
  }
  return processed;
}
export async function runScheduledEngagement(sql, env) {
  const [settings] = await sql("SELECT * FROM notification_settings WHERE id=1", []);
  if (!settings) return { scheduled: 0, delivered: 0 };
  let scheduled = 0;
  if (settings.birthday_enabled) scheduled += await scheduleBirthdays(sql, settings.business_time_zone || "Africa/Tripoli");
  if (settings.inactivity_enabled) scheduled += await scheduleInactivity(sql, settings);
  if (settings.campaigns_enabled) scheduled += await processCampaignBatch(sql);
  const delivered = await deliverOutbox(sql, env);
  await sql("UPDATE push_subscriptions SET status='EXPIRED',updated_at=NOW() WHERE status='ACTIVE' AND expiration_time IS NOT NULL AND expiration_time<NOW()", []);
  return { scheduled, delivered };
}
export function sanitizeEngagementSettings(input) {
  const number = (value, fallback, min, max) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.round(parsed))) : fallback;
  };
  const latitude = input.shop_latitude === "" || input.shop_latitude == null ? null : Number(input.shop_latitude);
  const longitude = input.shop_longitude === "" || input.shop_longitude == null ? null : Number(input.shop_longitude);
  if ((latitude === null) !== (longitude === null) ||
      (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
    return { error: "يجب إدخال إحداثيي المتجر معاً بصيغة صحيحة." };
  }
  const timeZone = String(input.business_time_zone || "Africa/Tripoli").trim();
  const inactivityDays = Number(input.inactivity_days);
  if (![30, 45, 60, 90].includes(inactivityDays)) {
    return { error: "اختر مدة عدم النشاط 30 أو 45 أو 60 أو 90 يوماً." };
  }
  try { new Intl.DateTimeFormat("en", { timeZone }).format(new Date()); }
  catch { return { error: "المنطقة الزمنية غير صالحة." }; }
  return {
    business_time_zone: timeZone, shop_latitude: latitude, shop_longitude: longitude,
    nearby_radius_m: number(input.nearby_radius_m, 500, 25, 5000),
    location_accuracy_m: number(input.location_accuracy_m, 150, 25, 1000),
    nearby_cooldown_minutes: number(input.nearby_cooldown_minutes, 720, 15, 10080),
    visit_cooldown_minutes: number(input.visit_cooldown_minutes, 1440, 15, 10080),
    visit_dedupe_minutes: number(input.visit_dedupe_minutes, 30, 5, 240),
    inactivity_days: inactivityDays,
    birthday_enabled: Boolean(input.birthday_enabled), nearby_enabled: Boolean(input.nearby_enabled),
    campaigns_enabled: Boolean(input.campaigns_enabled), loyalty_enabled: Boolean(input.loyalty_enabled),
    inactivity_enabled: Boolean(input.inactivity_enabled), visit_enabled: Boolean(input.visit_enabled),
  };
}
function campaignDateInTimeZone(value, timeZone) {
  if (!value) return new Date();
  const raw = String(value).trim();
  if (/[zZ]$|[+-][0-9]{2}:[0-9]{2}$/.test(raw)) return new Date(raw);
  const match = raw.match(/^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2}))?$/);
  if (!match) return new Date(NaN);
  const parts = match.slice(1).map((part) => Number(part || 0));
  const [year, month, day, hour, minute, second = 0] = parts;
  if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31 ||
      hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return new Date(NaN);
  }
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const calendar = new Date(target);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 ||
      calendar.getUTCDate() !== day) return new Date(NaN);
  let instant = target;
  const formatter = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23",
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    const values = Object.fromEntries(formatter.formatToParts(new Date(instant))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]));
    const represented = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second);
    const difference = target - represented;
    if (!difference) break;
    instant += difference;
  }
  const finalParts = Object.fromEntries(formatter.formatToParts(new Date(instant))
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, Number(part.value)]));
  if (finalParts.year !== year || finalParts.month !== month || finalParts.day !== day ||
      finalParts.hour !== hour || finalParts.minute !== minute || finalParts.second !== second) {
    return new Date(NaN);
  }
  return new Date(instant);
}
export function safeCampaignInput(input, timeZone = "Africa/Tripoli") {
  const title = String(input.title || "").trim(), body = String(input.body || "").trim();
  if (!title || title.length > 120 || !body || body.length > 2000) {
    return { error: "عنوان الإشعار ومحتواه مطلوبان، وبحد أقصى 120 و2000 حرف." };
  }
  return {
    title, body, click_url: safeClickUrl(input.click_url),
    scheduled_at: campaignDateInTimeZone(input.scheduled_at, timeZone),
  };
}
