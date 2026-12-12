import { neon } from "@neondatabase/serverless";

const TIERS = [
  { name: "برونزية", minPoints: 0, rate: 1.0, badge: "🥉" },
  { name: "فضية", minPoints: 150, rate: 1.25, badge: "🥈" },
  { name: "ذهبية", minPoints: 400, rate: 1.5, badge: "🥇" }
];

const REWARDS = [
  { id: "r50", title: "خصم 10 د.ل على مشترياتك", cost: 50 },
  { id: "r120", title: "خصم 25 د.ل على التحف والأدوات المنزلية", cost: 120 },
  { id: "r250", title: "هدية مميزة من نفائسُ الدَّار", cost: 250 }
];

function getTier(points) {
  const safePts = Math.max(0, Number(points || 0));
  let current = TIERS[0];
  for (const t of TIERS) {
    if (safePts >= t.minPoints) {
      current = t;
    }
  }
  const next = TIERS.find((t) => t.minPoints > safePts) || null;
  let progressPct = 100;
  let remaining = 0;
  if (next) {
    const span = Math.max(1, next.minPoints - current.minPoints);
    progressPct = Math.min(100, Math.max(0, Math.round(((safePts - current.minPoints) / span) * 100)));
    remaining = Math.max(0, next.minPoints - safePts);
  }
  return { ...current, next, progressPct, remaining };
}

function normalizePhone(raw) {
  const digits = String(raw || "").replace(/\D+/g, "");
  if (digits.startsWith("00218")) return "+" + digits.slice(2);
  if (digits.startsWith("218")) return "+" + digits;
  if (digits.startsWith("09") && digits.length === 10) return "+218" + digits.slice(1);
  if (digits.startsWith("9") && digits.length === 9) return "+218" + digits;
  return digits ? "+" + digits : "";
}

function isValidLibyanPhone(phone) {
  return /^\+2189[1-6]\d{7}$/.test(phone);
}

function randomToken(len = 20) {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function ensureSchema(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY,
      public_token VARCHAR(64) UNIQUE NOT NULL,
      full_name VARCHAR(120) NOT NULL,
      phone_number VARCHAR(32) UNIQUE NOT NULL,
      points INTEGER NOT NULL DEFAULT 25,
      lifetime_spend NUMERIC(12,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS transactions (
      id SERIAL PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      tx_type VARCHAR(20) NOT NULL,
      amount_lyd NUMERIC(12,2) NOT NULL DEFAULT 0,
      points_delta INTEGER NOT NULL,
      note VARCHAR(255) DEFAULT '',
      created_at TIMESTAMP DEFAULT NOW()
    )
  `;
}

function baseLayout(title, bodyHtml) {
  return new Response(
    `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#6b4423" />
  <link rel="manifest" href="/manifest.json" />
  <title>${escapeHtml(title)} — نفائسُ الدَّار</title>
  <style>
    :root {
      --bg: #f6f2eb;
      --card: #ffffff;
      --ink: #1e1915;
      --muted: #6c6055;
      --gold: #8c5a2b;
      --gold-dark: #633d1a;
      --line: #e7dfd3;
      --ok-bg: #eaf7ee;
      --ok-ink: #166534;
      --err-bg: #fdecec;
      --err-ink: #9b1c1c;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.55;
    }
    .wrap {
      max-width: 560px;
      margin: 12px auto 32px;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 22px;
      box-shadow: 0 10px 28px rgba(43, 30, 20, 0.06);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      padding-bottom: 14px;
      margin-bottom: 18px;
      border-bottom: 1px solid var(--line);
    }
    .brand img {
      width: 52px;
      height: 52px;
      border-radius: 14px;
      object-fit: cover;
      border: 1px solid var(--line);
    }
    .brand h1, .brand h2, .brand h3 {
      margin: 0;
      font-size: 1.25rem;
      color: var(--gold-dark);
    }
    .brand small {
      color: var(--muted);
      display: block;
    }
    label {
      display: block;
      margin-top: 12px;
      font-size: 0.92rem;
      font-weight: 600;
    }
    input, select, button {
      width: 100%;
      margin-top: 6px;
      padding: 11px 13px;
      border-radius: 12px;
      border: 1px solid #d5cab9;
      font-size: 15px;
      font-family: inherit;
    }
    input:focus, select:focus {
      outline: 2px solid rgba(140, 90, 43, 0.25);
      border-color: var(--gold);
    }
    button {
      background: var(--gold);
      color: #fff;
      border: none;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    button:hover { background: var(--gold-dark); }
    button.secondary {
      background: #f1eae0;
      color: var(--ink);
      border: 1px solid #dfd4c3;
    }
    button.secondary:hover { background: #e6dccd; }
    .alert-err {
      background: var(--err-bg);
      color: var(--err-ink);
      padding: 11px 14px;
      border-radius: 12px;
      margin-bottom: 14px;
      font-weight: 600;
    }
    .alert-ok {
      background: var(--ok-bg);
      color: var(--ok-ink);
      padding: 11px 14px;
      border-radius: 12px;
      margin-bottom: 14px;
      font-weight: 600;
    }
    .member-card {
      background: linear-gradient(135deg, #24180f 0%, #6b4423 60%, #9c6836 100%);
      color: #fff;
      border-radius: 18px;
      padding: 20px;
      margin-bottom: 16px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .pill {
      background: rgba(255, 255, 255, 0.16);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.85rem;
      font-weight: 700;
    }
    .pts-big {
      font-size: 2.1rem;
      font-weight: 800;
      margin: 14px 0 6px;
    }
    .bar-bg {
      width: 100%;
      height: 10px;
      background: rgba(255, 255, 255, 0.22);
      border-radius: 999px;
      overflow: hidden;
      margin-top: 8px;
    }
    .bar-fill {
      height: 100%;
      background: #f5d08a;
      border-radius: 999px;
    }
    .qr-box {
      text-align: center;
      background: #faf7f2;
      border: 1px dashed #d5cab9;
      border-radius: 16px;
      padding: 16px;
      margin: 16px 0;
    }
    .qr-box canvas, .qr-box img {
      margin: 8px auto;
      display: block;
    }
    .tx-item {
      padding: 10px 0;
      border-bottom: 1px solid #efe8dd;
      font-size: 0.92rem;
    }
    .tx-item:last-child { border-bottom: none; }
    .muted { color: var(--muted); font-size: 0.85rem; }
    .links {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 16px;
      font-size: 0.92rem;
    }
    a { color: var(--gold-dark); text-decoration: none; font-weight: 600; }
    a:hover { text-decoration: underline; }
    hr.sep {
      border: none;
      border-top: 1px solid var(--line);
      margin: 20px 0;
    }
    #qr-reader {
      width: 100%;
      margin-top: 10px;
      border-radius: 14px;
      overflow: hidden;
    }
  </style>
</head>
<body>
  <div class="wrap">${bodyHtml}</div>
</body>
</html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

function jsonRes(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders }
  });
}

function renderJoinPage(errorMsg = "", infoMsg = "") {
  return baseLayout(
    "بطاقة الولاء",
    `
    <div class="brand">
      <img src="/static/logo.jpg" alt="شعار نفائسُ الدَّار" onerror="this.style.display='none'" />
      <div>
        <h1>نفائسُ الدَّار</h1>
        <small>مواد منزلية وتحف — برنامج ولاء العملاء (د.ل)</small>
      </div>
    </div>

    ${errorMsg ? `<div class="alert-err">${escapeHtml(errorMsg)}</div>` : ""}
    ${infoMsg ? `<div class="alert-ok">${escapeHtml(infoMsg)}</div>` : ""}

    <form method="POST" action="/join">
      <input type="hidden" name="mode" value="register" />
      <h3 style="margin:0 0 4px;">انضم واحصل على 25 نقطة ترحيب</h3>
      <label for="reg_name">الاسم الكامل</label>
      <input id="reg_name" type="text" name="full_name" required placeholder="مثال: سارة المنصوري" />

      <label for="reg_phone">رقم الهاتف الليبي</label>
      <input id="reg_phone" type="tel" name="phone_number" required placeholder="0912345678" />

      <button type="submit">إصدار بطاقتي الرقمية</button>
    </form>

    <hr class="sep" />

    <form method="POST" action="/join">
      <input type="hidden" name="mode" value="login" />
      <h3 style="margin:0 0 4px;">هل لديك بطاقة مسبقاً؟</h3>
      <label for="login_phone">أدخل رقم هاتفك المسجل</label>
      <input id="login_phone" type="tel" name="phone_number" required placeholder="0912345678" />
      <button type="submit" class="secondary">عرض بطاقتي</button>
    </form>

    <div class="links">
      <a href="/staff">بوابة الكاشير</a>
      <span class="muted">العملة المعتمدة: دينار ليبي (د.ل)</span>
    </div>
    `
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith("/static/")) {
      return env.ASSETS.fetch(request);
    }

    if (path === "/manifest.json") {
      return new Response(
        JSON.stringify({
          name: "نفائسُ الدَّار — بطاقة الولاء",
          short_name: "نفائسُ الدَّار",
          start_url: "/",
          display: "standalone",
          background_color: "#f6f2eb",
          theme_color: "#6b4423",
          dir: "rtl",
          lang: "ar",
          icons: [
            {
              src: "/static/logo.jpg",
              sizes: "512x512",
              type: "image/jpeg"
            }
          ]
        }),
        { headers: { "content-type": "application/manifest+json; charset=utf-8" } }
      );
    }

    if (!env.DATABASE_URL) {
      return baseLayout(
        "إعداد قاعدة البيانات",
        `
        <div class="brand">
          <img src="/static/logo.jpg" alt="شعار نفائسُ الدَّار" onerror="this.style.display='none'" />
          <div>
            <h2>نفائسُ الدَّار</h2>
            <small>مطلوب ربط قاعدة بيانات Neon</small>
          </div>
        </div>
        <div class="alert-err">
          لم يتم العثور على متغير البيئة <b>DATABASE_URL</b> في إعدادات Cloudflare Worker.
        </div>
        <p>أضف رابط قاعدة بيانات <b>Neon</b> في إعدادات الـ Worker تحت متغيرات البيئة (Environment Variables) باسم <b>DATABASE_URL</b> ثم أعد النشر.</p>
        `
      );
    }

    const sql = neon(env.DATABASE_URL);
    await ensureSchema(sql);

    const staffPin = String(env.STAFF_PIN || "2026");

    // الصفحة الرئيسية وتسجيل / دخول العميل
    if (path === "/" || path === "/join") {
      if (request.method === "GET") {
        return renderJoinPage();
      }

      if (request.method === "POST") {
        const form = await request.formData();
        const mode = String(form.get("mode") || "register");
        const fullName = String(form.get("full_name") || "").trim();
        const phone = normalizePhone(form.get("phone_number") || "");

        if (!isValidLibyanPhone(phone)) {
          return renderJoinPage("يرجى إدخال رقم هاتف ليبي صحيح (مثال: 0912345678 أو +218912345678).");
        }

        const existing = await sql`
          SELECT public_token FROM customers WHERE phone_number = ${phone}
        `;

        if (mode === "login") {
          if (existing.length === 0) {
            return renderJoinPage("هذا الرقم غير مسجل بعد. يمكنك إنشاء بطاقة جديدة من النموذج العلوي.");
          }
          return Response.redirect(`${url.origin}/card/${existing[0].public_token}`, 302);
        }

        if (existing.length > 0) {
          return Response.redirect(`${url.origin}/card/${existing[0].public_token}`, 302);
        }

        if (fullName.length < 2) {
          return renderJoinPage("يرجى إدخال الاسم الكامل للعميل.");
        }

        const token = randomToken(20);
        const inserted = await sql`
          INSERT INTO customers (public_token, full_name, phone_number, points, lifetime_spend)
          VALUES (${token}, ${fullName}, ${phone}, 25, 0)
          RETURNING id
        `;

        await sql`
          INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
          VALUES (${inserted[0].id}, 'welcome', 0, 25, 'مكافأة ترحيب عند الانضمام')
        `;

        return Response.redirect(`${url.origin}/card/${token}`, 302);
      }
    }

    // صفحة البطاقة الرقمية للعميل
    if (path.startsWith("/card/")) {
      const token = decodeURIComponent(path.replace("/card/", "")).trim();
      const rows = await sql`
        SELECT * FROM customers WHERE public_token = ${token} LIMIT 1
      `;
      if (rows.length === 0) {
        return baseLayout(
          "بطاقة غير موجودة",
          `<div class="alert-err">لم يتم العثور على بطاقة بهذا الرمز.</div><p><a href="/">العودة إلى الرئيسية</a></p>`
        );
      }

      const c = rows[0];
      const pts = Number(c.points || 0);
      const spend = Number(c.lifetime_spend || 0);
      const tier = getTier(pts);
      const txs = await sql`
        SELECT tx_type, amount_lyd, points_delta, note, created_at
        FROM transactions
        WHERE customer_id = ${c.id}
        ORDER BY id DESC
        LIMIT 20
      `;

      const cardUrl = `${url.origin}/card/${c.public_token}`;
      const txHtml =
        txs.length > 0
          ? txs
              .map((t) => {
                const delta = Number(t.points_delta || 0);
                const sign = delta > 0 ? `+${delta}` : `${delta}`;
                const amt = Number(t.amount_lyd || 0);
                const amtText = amt > 0 ? `${amt.toFixed(2)} د.ل — ` : "";
                const dtText = String(t.created_at || "").replace("T", " ").slice(0, 16);
                return `
                  <div class="tx-item">
                    <div class="row">
                      <b>${escapeHtml(t.note || t.tx_type)}</b>
                      <span><b>${sign}</b> نقطة</span>
                    </div>
                    <div class="muted">${amtText}${escapeHtml(dtText)}</div>
                  </div>
                `;
              })
              .join("")
          : `<p class="muted">لا توجد عمليات مسجلة حتى الآن.</p>`;

      return baseLayout(
        `بطاقة ${c.full_name}`,
        `
        <div class="brand">
          <img src="/static/logo.jpg" alt="شعار نفائسُ الدَّار" onerror="this.style.display='none'" />
          <div>
            <h2>نفائسُ الدَّار</h2>
            <small>بطاقة عضوية إلكترونية</small>
          </div>
        </div>

        <div class="member-card">
          <div class="row">
            <div>
              <div style="font-size:1.15rem;font-weight:700;">${escapeHtml(c.full_name)}</div>
              <div style="font-size:0.9rem;opacity:0.9;">${escapeHtml(c.phone_number)}</div>
            </div>
            <span class="pill">${tier.badge} فئة ${escapeHtml(tier.name)}</span>
          </div>

          <div class="pts-big">${pts} <span style="font-size:1rem;font-weight:500;">نقطة</span></div>
          <div style="font-size:0.88rem;opacity:0.92;">
            إجمالي المشتريات: <b>${spend.toFixed(2)} د.ل</b> • معدل الكسب الحالي: <b>${tier.rate}x</b>
          </div>

          <div class="bar-bg">
            <div class="bar-fill" style="width:${tier.progressPct}%;"></div>
          </div>
          <div style="font-size:0.82rem;opacity:0.9;margin-top:6px;">
            ${
              tier.next
                ? `متبقي <b>${tier.remaining}</b> نقطة للوصول إلى الفئة <b>${escapeHtml(tier.next.name)}</b>`
                : "لقد وصلت إلى أعلى فئة عضوية في نفائسُ الدَّار"
            }
          </div>
        </div>

        <div class="qr-box">
          <div style="font-weight:700;">رمز QR الخاص ببطاقتك (أبرزه للكاشير)</div>
          <div id="qrcode"></div>
          <div class="muted" style="word-break:break-all;">${escapeHtml(cardUrl)}</div>
        </div>

        <h3 style="margin:18px 0 6px;">سجل العمليات</h3>
        <div>${txHtml}</div>

        <div class="links">
          <a href="/">تسجيل أو دخول برقم آخر</a>
          <a href="/staff">بوابة الكاشير</a>
        </div>

        <script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>
        <script>
          if (window.QRCode) {
            new QRCode(document.getElementById("qrcode"), {
              text: ${JSON.stringify(cardUrl)},
              width: 168,
              height: 168
            });
          }
        </script>
        `
      );
    }

    // بوابة الكاشير — يطلب الرمز في كل فتح
    if (path === "/staff") {
      const rewardsOptions = REWARDS.map(
        (r) => `<option value="${r.cost}">${escapeHtml(r.title)} (${r.cost} نقطة)</option>`
      ).join("");

      let initialError = "";
      let unlocked = false;
      let verifiedPin = "";

      if (request.method === "POST") {
        const form = await request.formData().catch(() => null);
        const pin = String((form && form.get("pin")) || "").trim();
        if (pin.length > 0 && pin === staffPin) {
          unlocked = true;
          verifiedPin = pin;
        } else {
          initialError = "رمز الكاشير (PIN) غير صحيح.";
        }
      }

      return baseLayout(
        "بوابة الكاشير",
        `
        <div class="brand">
          <img src="/static/logo.jpg" alt="شعار نفائسُ الدَّار" onerror="this.style.display='none'" />
          <div>
            <h2>بوابة الكاشير</h2>
            <small>إدارة نقاط العملاء — نفائسُ الدَّار (د.ل)</small>
          </div>
        </div>

        ${initialError ? `<div class="alert-err">${escapeHtml(initialError)}</div>` : ""}

        <div id="pin_gate" style="${unlocked ? "display:none;" : ""}">
          <form method="POST" action="/staff" onsubmit="return handlePinSubmit(event)">
            <label for="pin">الرمز السري للكاشير (PIN)</label>
            <input id="pin" type="password" name="pin" required placeholder="أدخل الرمز السري" autocomplete="off" />
            <button type="submit">دخول إلى البوابة</button>
          </form>
          <div class="links"><a href="/">العودة لصفحة العملاء</a></div>
        </div>

        <div id="staff_workspace" style="${unlocked ? "" : "display:none;"}">
          <div class="row" style="margin-bottom:8px;">
            <span class="muted">تم التحقق من الرمز لهذا الفتح</span>
            <button type="button" class="secondary" style="width:auto;padding:6px 12px;margin:0;" onclick="lockPortal()">قفل / إدخال الرمز مجدداً</button>
          </div>

          <label for="lookup_q">بحث برقم الهاتف أو رمز البطاقة</label>
          <input id="lookup_q" type="text" placeholder="0912345678 أو رمز البطاقة" />
          <button type="button" onclick="lookupCustomer()">بحث عن العميل</button>
          <button type="button" class="secondary" onclick="toggleScanner()">مسح رمز QR بالكاميرا</button>
          <div id="qr-reader"></div>

          <div id="customer_panel" style="margin-top:16px;"></div>

          <div class="links">
            <a href="/">صفحة العملاء</a>
            <span class="muted">HTTPS نشط للكاميرا</span>
          </div>
        </div>

        <script src="https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js"></script>
        <script>
          let activeCustomer = null;
          let qrScanner = null;
          let staffPinValue = ${unlocked ? JSON.stringify(verifiedPin) : '""'};

          async function handlePinSubmit(e) {
            e.preventDefault();
            const pinInput = document.getElementById("pin");
            const entered = String(pinInput ? pinInput.value : "").trim();
            if (!entered) return false;

            const res = await fetch("/api/staff/verify", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ pin: entered })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) {
              alert(data.error || "رمز الكاشير غير صحيح.");
              return false;
            }
            staffPinValue = entered;
            if (pinInput) pinInput.value = "";
            document.getElementById("pin_gate").style.display = "none";
            document.getElementById("staff_workspace").style.display = "block";
            return false;
          }

          async function lockPortal() {
            staffPinValue = "";
            activeCustomer = null;
            await stopScannerIfRunning();
            document.getElementById("customer_panel").innerHTML = "";
            document.getElementById("staff_workspace").style.display = "none";
            document.getElementById("pin_gate").style.display = "block";
            const pinInput = document.getElementById("pin");
            if (pinInput) {
              pinInput.value = "";
              pinInput.focus();
            }
          }

          function extractTokenOrQuery(raw) {
            const trimmed = String(raw || "").trim();
            if (!trimmed) return "";
            const idx = trimmed.indexOf("/card/");
            if (idx !== -1) {
              const part = trimmed.slice(idx + 6).split(/[?#]/)[0].trim();
              try {
                return decodeURIComponent(part);
              } catch {
                return part;
              }
            }
            return trimmed;
          }

          async function lookupCustomer(overrideValue = null, rawScannedText = "") {
            const inputEl = document.getElementById("lookup_q");
            const rawVal = overrideValue !== null ? overrideValue : (inputEl ? inputEl.value : "");
            const q = extractTokenOrQuery(rawVal);
            if (inputEl && q) inputEl.value = q;

            const panel = document.getElementById("customer_panel");
            if (!panel) return;

            if (!staffPinValue) {
              await lockPortal();
              alert("يرجى إدخال رمز الكاشير أولاً.");
              return;
            }

            if (!q) {
              panel.innerHTML = '<div class="alert-err">لم يتم استخراج رمز أو رقم هاتف صالح من رمز QR.</div>';
              return;
            }

            const scanInfo = rawScannedText
              ? '<div class="muted" style="margin-bottom:8px;">النص المقروء: ' + escapeText(rawScannedText) + '</div>'
              : '';
            panel.innerHTML = scanInfo + '<div class="alert-ok">تم التقاط الرمز: <b>' + escapeText(q) + '</b> — جاري البحث...</div>';

            try {
              const res = await fetch(
                "/api/customer/lookup?q=" + encodeURIComponent(q) + "&pin=" + encodeURIComponent(staffPinValue)
              );
              const data = await res.json().catch(() => ({}));

              if (res.status === 401) {
                await lockPortal();
                alert("رمز الكاشير غير صحيح أو انتهت صلاحيته، أعد إدخال الرمز.");
                return;
              }

              if (!res.ok || !data.customer) {
                activeCustomer = null;
                panel.innerHTML = scanInfo + '<div class="alert-err">' + escapeText(data.error || "العميل غير موجود") + ' (الرمز: ' + escapeText(q) + ')</div>';
                return;
              }

              activeCustomer = data.customer;
              renderCustomerPanel();
            } catch (err) {
              activeCustomer = null;
              panel.innerHTML = scanInfo + '<div class="alert-err">خطأ في الاتصال بالخادم: ' + escapeText(err && err.message ? err.message : err) + '</div>';
            }
          }

          function renderCustomerPanel() {
            const c = activeCustomer;
            document.getElementById("customer_panel").innerHTML = \`
              <div class="alert-ok">
                <div class="row">
                  <span><b>\${escapeText(c.full_name)}</b> (\${escapeText(c.phone_number)})</span>
                  <span>الرصيد: <b>\${Number(c.points)}</b> نقطة</span>
                </div>
                <div class="muted" style="margin-top:4px;">إجمالي المشتريات: \${Number(c.lifetime_spend || 0).toFixed(2)} د.ل</div>
              </div>

              <label for="invoice_amount">قيمة الفاتورة (د.ل)</label>
              <input id="invoice_amount" type="number" step="0.01" min="0.01" placeholder="مثال: 75.00" />

              <label for="category_mult">نوع المشتريات</label>
              <select id="category_mult">
                <option value="1">مواد منزلية (1x)</option>
                <option value="2">تحف وهدايا مميزة (2x)</option>
              </select>

              <label for="tx_note">ملاحظة الفاتورة (اختياري)</label>
              <input id="tx_note" type="text" placeholder="فاتورة مشتريات" />

              <button type="button" onclick="earnPoints()">إضافة نقاط الفاتورة</button>

              <hr class="sep" />

              <label for="reward_select">استبدال نقاط بمكافأة</label>
              <select id="reward_select">
                ${rewardsOptions}
                <option value="custom">مبلغ نقاط مخصص</option>
              </select>
              <input id="custom_redeem_pts" type="number" min="1" placeholder="أدخل عدد النقاط للاستبدال" style="display:none;" />
              <button type="button" class="secondary" onclick="redeemPoints()">خصم / استبدال النقاط</button>

              <button type="button" class="secondary" onclick="openWhatsApp()">إرسال تفاصيل البطاقة عبر واتساب</button>
            \`;

            const sel = document.getElementById("reward_select");
            const customInp = document.getElementById("custom_redeem_pts");
            sel.addEventListener("change", () => {
              customInp.style.display = sel.value === "custom" ? "block" : "none";
            });
          }

          function escapeText(s) {
            return String(s ?? "")
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;");
          }

          async function earnPoints() {
            if (!activeCustomer || !staffPinValue) return;
            const amount = Number(document.getElementById("invoice_amount").value || 0);
            const mult = Number(document.getElementById("category_mult").value || 1);
            const noteInput = document.getElementById("tx_note").value.trim();
            const note = noteInput || (mult === 2 ? "فاتورة تحف وهدايا (2x)" : "فاتورة مواد منزلية");

            const res = await fetch("/api/transaction/earn", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                pin: staffPinValue,
                customer_id: activeCustomer.id,
                amount_lyd: amount,
                multiplier: mult,
                note
              })
            });
            const data = await res.json();
            if (res.status === 401) {
              await lockPortal();
              alert("يرجى إعادة إدخال رمز الكاشير.");
              return;
            }
            if (!res.ok) {
              alert(data.error || "تعذر إضافة النقاط");
              return;
            }
            activeCustomer = data.customer;
            renderCustomerPanel();
            alert("تمت إضافة +" + data.points_earned + " نقطة بنجاح.");
          }

          async function redeemPoints() {
            if (!activeCustomer || !staffPinValue) return;
            const selVal = document.getElementById("reward_select").value;
            const pts = selVal === "custom"
              ? Number(document.getElementById("custom_redeem_pts").value || 0)
              : Number(selVal || 0);

            const res = await fetch("/api/transaction/redeem", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                pin: staffPinValue,
                customer_id: activeCustomer.id,
                points: pts
              })
            });
            const data = await res.json();
            if (res.status === 401) {
              await lockPortal();
              alert("يرجى إعادة إدخال رمز الكاشير.");
              return;
            }
            if (!res.ok) {
              alert(data.error || "تعذر استبدال النقاط");
              return;
            }
            activeCustomer = data.customer;
            renderCustomerPanel();
            alert("تم خصم " + pts + " نقطة بنجاح.");
          }

          function openWhatsApp() {
            if (!activeCustomer) return;
            const cardUrl = window.location.origin + "/card/" + encodeURIComponent(activeCustomer.public_token);
            const cleanPhone = String(activeCustomer.phone_number || "").replace(/\D+/g, "");
            const text =
              "أهلاً " +
              activeCustomer.full_name +
              " في نفائسُ الدَّار! رصيد نقاطك الحالي هو " +
              activeCustomer.points +
              " نقطة. يمكنك الاطلاع على بطاقتك الرقمية عبر الرابط: " +
              cardUrl;
            const waUrl = cleanPhone
              ? "https://wa.me/" + cleanPhone + "?text=" + encodeURIComponent(text)
              : "https://wa.me/?text=" + encodeURIComponent(text);
            window.open(waUrl, "_blank", "noopener,noreferrer");
          }

          async function stopScannerIfRunning() {
            const readerDiv = document.getElementById("qr-reader");
            const inst = qrScanner;
            qrScanner = null;
            if (inst) {
              try {
                await inst.stop();
              } catch {}
              try {
                await inst.clear();
              } catch {}
            }
            if (readerDiv) readerDiv.innerHTML = "";
          }

          async function toggleScanner() {
            const readerDiv = document.getElementById("qr-reader");
            const panel = document.getElementById("customer_panel");

            if (!window.Html5Qrcode) {
              if (panel) panel.innerHTML = '<div class="alert-err">مكتبة قراءة QR غير متاحة حالياً.</div>';
              return;
            }

            if (qrScanner) {
              await stopScannerIfRunning();
              return;
            }

            if (panel) {
              panel.innerHTML = '<div class="muted">الكاميرا جاهزة — وجّهها نحو رمز QR الخاص بالبطاقة...</div>';
            }

            qrScanner = new Html5Qrcode("qr-reader");
            try {
              await qrScanner.start(
                { facingMode: "environment" },
                { fps: 10, qrbox: { width: 220, height: 220 } },
                async (decodedText) => {
                  const token = extractTokenOrQuery(decodedText);
                  await stopScannerIfRunning();
                  await lookupCustomer(token, decodedText);
                },
                () => {}
              );
            } catch (err) {
              qrScanner = null;
              if (readerDiv) readerDiv.innerHTML = "";
              if (panel) {
                panel.innerHTML = '<div class="alert-err">تعذر تشغيل الكاميرا: ' + escapeText(err && err.message ? err.message : "تأكد من منح إذن الكاميرا للمتصفح") + '</div>';
              }
            }
          }
        </script>
        `
      );
    }

    // التحقق من رمز الكاشير في كل فتح
    if (path === "/api/staff/verify" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const pin = String((body && body.pin) || "").trim();
      if (!pin || pin !== staffPin) {
        return jsonRes({ ok: false, error: "رمز الكاشير غير صحيح" }, 401);
      }
      return jsonRes({ ok: true });
    }

    // API بحث العميل
    if (path === "/api/customer/lookup" && request.method === "GET") {
      const pin = String(url.searchParams.get("pin") || "").trim();
      if (!pin || pin !== staffPin) {
        return jsonRes({ error: "غير مصرح" }, 401);
      }

      let q = (url.searchParams.get("q") || "").trim();
      try {
        q = decodeURIComponent(q).trim();
      } catch {}
      if (!q) return jsonRes({ error: "يرجى إدخال قيمة البحث" }, 400);

      const normPhone = normalizePhone(q);
      const rows = await sql`
        SELECT id, public_token, full_name, phone_number, points, lifetime_spend, created_at
        FROM customers
        WHERE public_token = ${q} OR phone_number = ${q} OR phone_number = ${normPhone}
        LIMIT 1
      `;
      if (rows.length === 0) {
        return jsonRes({ error: "العميل غير موجود" }, 404);
      }
      return jsonRes({ customer: rows[0] });
    }

    // API إضافة نقاط الفاتورة
    if (path === "/api/transaction/earn" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body) return jsonRes({ error: "بيانات الطلب غير صالحة" }, 400);

      const pin = String(body.pin || "").trim();
      if (!pin || pin !== staffPin) {
        return jsonRes({ error: "غير مصرح" }, 401);
      }

      const customerId = Number(body.customer_id);
      const amount = Number(body.amount_lyd);
      const mult = Number(body.multiplier) === 2 ? 2 : 1;
      const note = String(body.note || "فاتورة مشتريات").trim().slice(0, 200);

      if (!Number.isInteger(customerId) || customerId <= 0 || !(amount > 0)) {
        return jsonRes({ error: "يرجى إدخال قيمة فاتورة صحيحة أكبر من صفر" }, 400);
      }

      const rows = await sql`
        SELECT * FROM customers WHERE id = ${customerId} LIMIT 1
      `;
      if (rows.length === 0) {
        return jsonRes({ error: "العميل غير موجود" }, 404);
      }

      const c = rows[0];
      const currentPts = Number(c.points || 0);
      const currentSpend = Number(c.lifetime_spend || 0);
      const tier = getTier(currentPts);
      const pointsEarned = Math.max(1, Math.floor((amount / 5) * tier.rate * mult));
      const newPoints = currentPts + pointsEarned;
      const newSpend = Number((currentSpend + amount).toFixed(2));

      const updated = await sql`
        UPDATE customers
        SET points = ${newPoints}, lifetime_spend = ${newSpend}
        WHERE id = ${customerId}
        RETURNING id, public_token, full_name, phone_number, points, lifetime_spend, created_at
      `;

      await sql`
        INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
        VALUES (${customerId}, 'earn', ${amount}, ${pointsEarned}, ${note})
      `;

      return jsonRes({ customer: updated[0], points_earned: pointsEarned });
    }

    // API استبدال النقاط
    if (path === "/api/transaction/redeem" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body) return jsonRes({ error: "بيانات الطلب غير صالحة" }, 400);

      const pin = String(body.pin || "").trim();
      if (!pin || pin !== staffPin) {
        return jsonRes({ error: "غير مصرح" }, 401);
      }

      const customerId = Number(body.customer_id);
      const points = Math.floor(Number(body.points));

      if (!Number.isInteger(customerId) || customerId <= 0 || !(points > 0)) {
        return jsonRes({ error: "يرجى إدخال عدد نقاط صحيح للاستبدال" }, 400);
      }

      const rows = await sql`
        SELECT * FROM customers WHERE id = ${customerId} LIMIT 1
      `;
      if (rows.length === 0) {
        return jsonRes({ error: "العميل غير موجود" }, 404);
      }

      const c = rows[0];
      const currentPts = Number(c.points || 0);
      if (currentPts < points) {
        return jsonRes({ error: "رصيد النقاط الحالي غير كافٍ للاستبدال" }, 400);
      }

      const updated = await sql`
        UPDATE customers
        SET points = ${currentPts - points}
        WHERE id = ${customerId}
        RETURNING id, public_token, full_name, phone_number, points, lifetime_spend, created_at
      `;

      await sql`
        INSERT INTO transactions (customer_id, tx_type, amount_lyd, points_delta, note)
        VALUES (${customerId}, 'redeem', 0, ${-points}, 'استبدال نقاط مكافأة')
      `;

      return jsonRes({ customer: updated[0] });
    }

    return new Response("Not Found", { status: 404 });
  }
};