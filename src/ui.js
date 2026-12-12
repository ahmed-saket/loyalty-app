export function renderCustomerPage({ brandName, currency }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${brandName} — بطاقة الولاء</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f6f4f0; color: #1f1d1a; margin: 0; padding: 20px; }
    .wrap { max-width: 480px; margin: 0 auto; }
    .box { background: #fff; border-radius: 16px; padding: 20px; box-shadow: 0 6px 24px rgba(0,0,0,.06); margin-bottom: 16px; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    .muted { color: #6b665f; font-size: 13px; }
    label { display: block; font-size: 13px; margin: 10px 0 4px; font-weight: 600; }
    input { width: 100%; box-sizing: border-box; padding: 11px 12px; border: 1px solid #d8d2c7; border-radius: 10px; font-size: 15px; }
    button { width: 100%; margin-top: 12px; padding: 12px; border: 0; border-radius: 10px; background: #7a542e; color: #fff; font-size: 15px; font-weight: 700; cursor: pointer; }
    button.secondary { background: #25d366; color: #092412; }
    .card { background: linear-gradient(135deg, #2b2118, #6c4926); color: #fff; border-radius: 16px; padding: 20px; margin-top: 14px; }
    .pts { font-size: 32px; font-weight: 800; margin: 8px 0; }
    .bar-bg { background: rgba(255,255,255,.22); height: 10px; border-radius: 999px; overflow: hidden; margin-top: 8px; }
    .bar-fill { background: #f3c677; height: 100%; width: 0%; transition: width .3s ease; }
    .msg { margin-top: 10px; font-size: 13px; color: #9e2a2b; }
    .tx { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #eee; font-size: 13px; }
    .hidden { display: none; }
    a.staff-link { display: inline-block; margin-top: 12px; font-size: 13px; color: #7a542e; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body data-brand="${brandName}" data-currency="${currency}">
  <div class="wrap">
    <div class="box">
      <h1>${brandName}</h1>
      <div class="muted">تفاصيل ... تصنع الفارق</div>

      <div id="auth-section">
        <label>رقم الهاتف</label>
        <input id="phone-input" type="tel" placeholder="091xxxxxxx" />
        <button id="login-btn">عرض بطاقتي</button>

        <hr style="margin:18px 0;border:0;border-top:1px solid #eee" />

        <div class="muted" style="font-weight:700;color:#1f1d1a">عميل جديد؟ سجل الآن</div>
        <label>الاسم الكامل</label>
        <input id="name-input" type="text" placeholder="الاسم الكامل" />
        <button id="register-btn" style="background:#4a3520">إنشاء بطاقة جديدة</button>
        <div id="auth-msg" class="msg"></div>
      </div>

      <div id="card-section" class="hidden">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong id="c-name"></strong>
            <span id="c-tier" style="background:rgba(255,255,255,.18);padding:4px 10px;border-radius:999px;font-size:12px"></span>
          </div>
          <div class="pts"><span id="c-points">0</span> نقطة</div>
          <div class="muted" style="color:#efe6d8">إجمالي المشتريات: <span id="c-spent">0</span> ${currency}</div>
          <div id="tier-progress-text" class="muted" style="color:#f8dfa8;margin-top:8px"></div>
          <div class="bar-bg"><div id="tier-bar" class="bar-fill"></div></div>
        </div>

        <button id="wa-btn" class="secondary">مشاركة رصيدي عبر واتساب</button>
        <button id="logout-btn" style="background:#e7e2d8;color:#1f1d1a">تغيير رقم الهاتف</button>

        <h3 style="margin:18px 0 8px;font-size:15px">سجل العمليات الأخيرة</h3>
        <div id="tx-list"></div>
      </div>

      <a class="staff-link" href="/staff">واجهة الكاشير (/staff)</a>
    </div>
  </div>

  <script>
    const BRAND = document.body.dataset.brand || "";
    const CURRENCY = document.body.dataset.currency || "";
    let currentCustomer = null;

    const authSection = document.getElementById("auth-section");
    const cardSection = document.getElementById("card-section");
    const authMsg = document.getElementById("auth-msg");

    function renderCustomer(customer, txs) {
      currentCustomer = customer;
      authSection.classList.add("hidden");
      cardSection.classList.remove("hidden");

      document.getElementById("c-name").textContent = customer.full_name;
      document.getElementById("c-tier").textContent = "المستوى: " + customer.tier;
      document.getElementById("c-points").textContent = customer.points;
      document.getElementById("c-spent").textContent = Number(customer.total_spent_lyd || 0).toFixed(2);

      const progText = document.getElementById("tier-progress-text");
      const bar = document.getElementById("tier-bar");
      if (!customer.nextTier) {
        progText.textContent = "لقد وصلت إلى أعلى مستوى (ذهبي)";
        bar.style.width = "100%";
      } else {
        const span = Math.max(1, customer.max - customer.min);
        const pct = Math.min(100, Math.max(0, ((customer.points - customer.min) / span) * 100));
        progText.textContent = "المتبقي للمستوى " + customer.nextTier + ": " + Math.max(0, customer.max - customer.points) + " نقطة";
        bar.style.width = pct + "%";
      }

      const txList = document.getElementById("tx-list");
      txList.innerHTML = (txs && txs.length)
        ? txs.map(function(t) {
            const sign = t.points_delta > 0 ? "+" : "";
            return '<div class="tx"><span>' + (t.note || t.tx_type) + '</span><strong>' + sign + t.points_delta + ' نقطة</strong></div>';
          }).join("")
        : '<div class="muted">لا توجد عمليات بعد.</div>';
    }

    document.getElementById("login-btn").addEventListener("click", async function() {
      authMsg.textContent = "";
      const phone = document.getElementById("phone-input").value.trim();
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone })
      });
      const data = await res.json();
      if (!res.ok) {
        authMsg.textContent = data.error || "تعذر الدخول";
        return;
      }
      localStorage.setItem("nafaes_phone", phone);
      renderCustomer(data.customer, data.transactions || []);
    });

    document.getElementById("register-btn").addEventListener("click", async function() {
      authMsg.textContent = "";
      const phone = document.getElementById("phone-input").value.trim();
      const full_name = document.getElementById("name-input").value.trim();
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone, full_name: full_name })
      });
      const data = await res.json();
      if (!res.ok) {
        authMsg.textContent = data.error || "تعذر التسجيل";
        return;
      }
      localStorage.setItem("nafaes_phone", phone);
      renderCustomer(data.customer, []);
    });

    document.getElementById("wa-btn").addEventListener("click", function() {
      if (!currentCustomer) return;
      const text = "مرحباً " + currentCustomer.full_name + "، رصيدك في " + BRAND + " هو " + currentCustomer.points + " نقطة (المستوى: " + currentCustomer.tier + ").";
      const cleanPhone = currentCustomer.phone.replace(/[^0-9]/g, "");
      window.open("https://wa.me/" + cleanPhone + "?text=" + encodeURIComponent(text), "_blank");
    });

    document.getElementById("logout-btn").addEventListener("click", function() {
      localStorage.removeItem("nafaes_phone");
      currentCustomer = null;
      cardSection.classList.add("hidden");
      authSection.classList.remove("hidden");
    });

    const savedPhone = localStorage.getItem("nafaes_phone");
    if (savedPhone) {
      document.getElementById("phone-input").value = savedPhone;
      document.getElementById("login-btn").click();
    }
  </script>
</body>
</html>`;
}

export function renderStaffPage({ brandName, currency }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${brandName} — الكاشير</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f6f4f0; color: #1f1d1a; margin: 0; padding: 20px; }
    .wrap { max-width: 480px; margin: 0 auto; }
    .box { background: #fff; border-radius: 16px; padding: 20px; box-shadow: 0 6px 24px rgba(0,0,0,.06); margin-bottom: 16px; }
    .topbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 12px; }
    h1 { margin: 0; font-size: 20px; color: #1f1d1a; }
    .muted { color: #6b665f; font-size: 13px; }
    label { display: block; font-size: 13px; margin: 10px 0 4px; font-weight: 600; }
    input, select { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #d8d2c7; border-radius: 10px; font-size: 15px; background: #fff; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 14px; }
    button { padding: 12px; border: 0; border-radius: 10px; font-size: 14px; font-weight: 700; cursor: pointer; color: #fff; transition: opacity .15s; }
    button:active { opacity: 0.85; }
    .earn { background: #15803d; }
    .redeem { background: #b45309; }
    .primary { background: #7a542e; width: 100%; }
    .lock-btn { background: #2b2118; padding: 8px 12px; font-size: 12px; border-radius: 8px; }
    .ghost-btn { background: #ede8df; color: #1f1d1a; padding: 8px 12px; font-size: 12px; border-radius: 8px; }
    .result { margin-top: 14px; padding: 12px; border-radius: 10px; background: #f9f7f3; border: 1px solid #ebe5da; font-size: 14px; white-space: pre-line; }
    .status-banner { padding: 10px 12px; border-radius: 10px; font-size: 13px; margin-bottom: 12px; font-weight: 600; }
    .status-error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
    .status-ok { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
    .status-warn { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
    .pin-display {
      text-align: center;
      font-size: 28px;
      letter-spacing: 10px;
      font-weight: 800;
      padding: 14px;
      background: #f6f4f0;
      border: 2px solid #d8d2c7;
      border-radius: 12px;
      margin: 12px 0;
      direction: ltr;
    }
    .keypad {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-top: 12px;
      direction: ltr;
    }
    .key {
      background: #f6f4f0;
      color: #1f1d1a;
      border: 1px solid #dfd8cc;
      font-size: 20px;
      font-weight: 700;
      padding: 15px 0;
      border-radius: 12px;
    }
    .key.clear { background: #fee2e2; color: #991b1b; font-size: 14px; }
    .key.submit { background: #7a542e; color: #fff; font-size: 15px; }
    .hidden { display: none !important; }
    .footer-links { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; font-size: 13px; }
    a.home-link { color: #7a542e; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body data-currency="${currency}">
  <div class="wrap">
    <!-- PIN Lock Screen -->
    <div id="pin-screen" class="box">
      <div class="topbar">
        <div>
          <h1>${brandName} — دخول الكاشير</h1>
          <div class="muted">أدخل رمز PIN للمتابعة</div>
        </div>
        <button type="button" id="toggle-admin-btn" class="ghost-btn">إعدادات المدير</button>
      </div>

      <div id="pin-status" class="status-banner status-warn hidden"></div>

      <input
        id="pin-input"
        class="pin-display"
        type="password"
        inputmode="numeric"
        pattern="[0-9]*"
        maxlength="8"
        placeholder="••••"
        autocomplete="off"
        aria-label="رمز PIN للكاشير"
      />

      <div class="keypad" id="keypad">
        <button type="button" class="key" data-digit="1">1</button>
        <button type="button" class="key" data-digit="2">2</button>
        <button type="button" class="key" data-digit="3">3</button>
        <button type="button" class="key" data-digit="4">4</button>
        <button type="button" class="key" data-digit="5">5</button>
        <button type="button" class="key" data-digit="6">6</button>
        <button type="button" class="key" data-digit="7">7</button>
        <button type="button" class="key" data-digit="8">8</button>
        <button type="button" class="key" data-digit="9">9</button>
        <button type="button" class="key clear" id="pin-clear">مسح</button>
        <button type="button" class="key" data-digit="0">0</button>
        <button type="button" class="key submit" id="pin-submit">دخول</button>
      </div>

      <div class="footer-links">
        <a class="home-link" href="/">صفحة العميل (/)</a>
        <span class="muted">حماية مشفرة للجلسة</span>
      </div>
    </div>

    <!-- Cashier Operations Screen (Hidden until server session verified) -->
    <div id="cashier-screen" class="box hidden">
      <div class="topbar">
        <h1>${brandName} — إدارة نقاط العملاء</h1>
        <div style="display:flex;gap:6px">
          <button type="button" id="open-admin-from-staff" class="ghost-btn">إدارة PIN</button>
          <button type="button" id="lock-screen-btn" class="lock-btn">قفل الشاشة</button>
        </div>
      </div>

      <div id="auth-toast" class="status-banner status-ok hidden"></div>

      <label>رقم هاتف العميل</label>
      <input id="s-phone" type="tel" placeholder="091xxxxxxx" />

      <label>قيمة الفاتورة (${currency}) — لإضافة النقاط</label>
      <input id="s-amount" type="number" step="0.01" placeholder="100" />

      <label>نوع احتساب النقاط</label>
      <select id="s-mult">
        <option value="1">نقاط عادية (1x)</option>
        <option value="2">نقاط مضاعفة (2x)</option>
      </select>

      <label>عدد النقاط — للاستبدال</label>
      <input id="s-redeem-pts" type="number" placeholder="50" />

      <label>ملاحظة (اختياري)</label>
      <input id="s-note" type="text" placeholder="مثال: فاتورة #104" />

      <div class="row">
        <button type="button" class="earn" id="btn-earn">إضافة نقاط</button>
        <button type="button" class="redeem" id="btn-redeem">استبدال نقاط</button>
      </div>
      <div id="s-result" class="result">جاهز للعمل.</div>

      <div class="footer-links">
        <a class="home-link" href="/">صفحة العميل (/)</a>
        <span id="session-timer-label" class="muted"></span>
      </div>
    </div>

    <!-- Administrator PIN Settings Panel -->
    <div id="admin-panel" class="box hidden">
      <div class="topbar">
        <h1>إعدادات رمز PIN (للمدير فقط)</h1>
        <button type="button" id="close-admin-btn" class="ghost-btn">إغلاق</button>
      </div>
      <div class="muted">يتطلب كلمة مرور المدير (ADMIN_SECRET) لإنشاء أو تغيير أو إيقاف رمز الكاشير.</div>

      <label>كلمة مرور المدير</label>
      <input id="admin-secret-input" type="password" placeholder="أدخل ADMIN_SECRET" autocomplete="off" />

      <label>رمز PIN الجديد للكاشير (4 إلى 8 أرقام)</label>
      <input id="admin-new-pin" type="password" inputmode="numeric" maxlength="8" placeholder="مثال: 4829" autocomplete="off" />

      <label>مهلة القفل التلقائي عند عدم النشاط (بالدقائق)</label>
      <input id="admin-ttl-min" type="number" min="1" max="1440" value="15" />

      <div class="row">
        <button type="button" class="primary" id="admin-save-pin">حفظ / تغيير PIN</button>
        <button type="button" class="redeem" id="admin-reset-pin">إعادة ضبط (مسح PIN)</button>
      </div>
      <div class="row">
        <button type="button" class="earn" id="admin-enable-pin">تفعيل الحماية</button>
        <button type="button" class="ghost-btn" id="admin-disable-pin">إيقاف الحماية</button>
      </div>
      <div id="admin-msg" class="result">في انتظار إجراء المدير.</div>
    </div>
  </div>

  <script>
    const CURRENCY = document.body.dataset.currency || "";
    const pinScreen = document.getElementById("pin-screen");
    const cashierScreen = document.getElementById("cashier-screen");
    const adminPanel = document.getElementById("admin-panel");
    const pinInput = document.getElementById("pin-input");
    const pinStatus = document.getElementById("pin-status");
    const authToast = document.getElementById("auth-toast");
    const out = document.getElementById("s-result");
    const adminMsg = document.getElementById("admin-msg");

    let sessionTtlMs = 15 * 60 * 1000;
    let inactivityTimer = null;

    function showPinBanner(text, type) {
      pinStatus.textContent = text;
      pinStatus.className = "status-banner " + (type || "status-error");
      pinStatus.classList.remove("hidden");
    }

    function hidePinBanner() {
      pinStatus.classList.add("hidden");
      pinStatus.textContent = "";
    }

    function clearOperationFields() {
      document.getElementById("s-amount").value = "";
      document.getElementById("s-redeem-pts").value = "";
      document.getElementById("s-note").value = "";
      document.getElementById("s-mult").value = "1";
    }

    function resetInactivityTimer() {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      if (cashierScreen.classList.contains("hidden")) return;
      inactivityTimer = setTimeout(function() {
        lockCashierUI("انتهت الجلسة تلقائياً بسبب عدم النشاط. يرجى إدخال رمز PIN مجدداً.");
      }, sessionTtlMs);
    }

    function unlockCashierUI(message, ttlSeconds) {
      if (ttlSeconds) sessionTtlMs = Number(ttlSeconds) * 1000;
      pinInput.value = "";
      hidePinBanner();
      pinScreen.classList.add("hidden");
      cashierScreen.classList.remove("hidden");
      if (message) {
        authToast.textContent = message;
        authToast.classList.remove("hidden");
        setTimeout(function() { authToast.classList.add("hidden"); }, 4000);
      }
      document.getElementById("session-timer-label").textContent =
        "القفل التلقائي: " + Math.round(sessionTtlMs / 60000) + " د";
      resetInactivityTimer();
    }

    async function lockCashierUI(reasonMessage) {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      await fetch("/api/staff/lock", { method: "POST" }).catch(function() {});
      pinInput.value = "";
      cashierScreen.classList.add("hidden");
      pinScreen.classList.remove("hidden");
      if (reasonMessage) {
        showPinBanner(reasonMessage, "status-warn");
      }
      pinInput.focus();
    }

    async function checkInitialSession() {
      try {
        const res = await fetch("/api/staff/session/status");
        const data = await res.json();
        if (data.authenticated) {
          unlockCashierUI(
            data.pin_enabled ? "" : "حماية PIN معطلة حالياً من إعدادات المدير.",
            data.ttl_seconds
          );
          return;
        }
        if (!data.pin_configured) {
          showPinBanner("لم يتم إعداد رمز PIN بعد. افتح (إعدادات المدير) لإنشائه.", "status-warn");
        } else if (data.reason === "expired_session") {
          showPinBanner("انتهت الجلسة السابقة. يرجى إدخال رمز PIN مجدداً.", "status-warn");
        }
      } catch (e) {
        showPinBanner("تعذر التحقق من حالة الجلسة.", "status-error");
      }
      pinInput.focus();
    }

    async function submitPin() {
      const pin = pinInput.value.replace(/[^0-9]/g, "");
      if (!pin) {
        showPinBanner("يرجى إدخال رمز PIN.", "status-error");
        return;
      }
      const res = await fetch("/api/staff/pin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pin })
      });
      const data = await res.json();
      if (!res.ok) {
        pinInput.value = "";
        showPinBanner(data.error || "رمز PIN غير صحيح.", "status-error");
        pinInput.focus();
        return;
      }
      unlockCashierUI("تم التحقق من رمز PIN بنجاح.", data.ttl_seconds);
    }

    // Keypad events
    document.getElementById("keypad").addEventListener("click", function(e) {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.digit !== undefined) {
        if (pinInput.value.length < 8) {
          pinInput.value += btn.dataset.digit;
          hidePinBanner();
        }
      } else if (btn.id === "pin-clear") {
        pinInput.value = "";
        hidePinBanner();
      } else if (btn.id === "pin-submit") {
        submitPin();
      }
    });

    // Physical keyboard support on PIN input
    pinInput.addEventListener("input", function() {
      pinInput.value = pinInput.value.replace(/[^0-9]/g, "").slice(0, 8);
    });
    pinInput.addEventListener("keydown", function(e) {
      if (e.key === "Enter") {
        e.preventDefault();
        submitPin();
      }
    });

    // Lock screen button
    document.getElementById("lock-screen-btn").addEventListener("click", function() {
      lockCashierUI("تم قفل شاشة الكاشير يدوياً.");
    });

    // Track user activity to refresh client-side inactivity timer
    ["click", "keydown", "touchstart"].forEach(function(evt) {
      document.addEventListener(evt, resetInactivityTimer, { passive: true });
    });

    // Admin panel toggle & actions
    document.getElementById("toggle-admin-btn").addEventListener("click", function() {
      adminPanel.classList.toggle("hidden");
    });
    document.getElementById("open-admin-from-staff").addEventListener("click", function() {
      adminPanel.classList.remove("hidden");
    });
    document.getElementById("close-admin-btn").addEventListener("click", function() {
      adminPanel.classList.add("hidden");
    });

    async function callAdminApi(payload) {
      const secret = document.getElementById("admin-secret-input").value;
      const res = await fetch("/api/admin/pin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Secret": secret
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      adminMsg.textContent = res.ok ? data.message : (data.error || "فشل تنفيذ أمر المدير");
      if (res.ok) {
        document.getElementById("admin-new-pin").value = "";
        await checkInitialSession();
      }
    }

    document.getElementById("admin-save-pin").addEventListener("click", function() {
      const newPin = document.getElementById("admin-new-pin").value.trim();
      const ttlMin = Number(document.getElementById("admin-ttl-min").value || 15);
      callAdminApi({
        action: "set",
        new_pin: newPin,
        session_ttl_seconds: Math.max(60, ttlMin * 60)
      });
    });

    document.getElementById("admin-reset-pin").addEventListener("click", function() {
      callAdminApi({ action: "reset" });
    });

    document.getElementById("admin-enable-pin").addEventListener("click", function() {
      callAdminApi({ action: "toggle", pin_enabled: true });
    });

    document.getElementById("admin-disable-pin").addEventListener("click", function() {
      callAdminApi({ action: "toggle", pin_enabled: false });
    });

    // Existing Cashier Earn & Redeem Endpoints
    document.getElementById("btn-earn").addEventListener("click", async function() {
      const payload = {
        phone: document.getElementById("s-phone").value.trim(),
        amount_lyd: document.getElementById("s-amount").value,
        multiplier: document.getElementById("s-mult").value,
        note: document.getElementById("s-note").value.trim()
      };
      const res = await fetch("/api/staff/earn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.status === 401 && data.auth_required) {
        lockCashierUI(data.error);
        return;
      }
      if (res.ok) {
        out.textContent = "تمت إضافة " + data.earned_points + " نقطة للعميل " + data.customer.full_name + "\\nالرصيد الحالي: " + data.customer.points + " نقطة";
        clearOperationFields();
      } else {
        out.textContent = data.error || "حدث خطأ";
      }
    });

    document.getElementById("btn-redeem").addEventListener("click", async function() {
      const payload = {
        phone: document.getElementById("s-phone").value.trim(),
        points: document.getElementById("s-redeem-pts").value,
        note: document.getElementById("s-note").value.trim()
      };
      const res = await fetch("/api/staff/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.status === 401 && data.auth_required) {
        lockCashierUI(data.error);
        return;
      }
      if (res.ok) {
        out.textContent = "تم استبدال " + data.redeemed_points + " نقطة (خصم " + data.discount_lyd + " " + CURRENCY + ")\\nالرصيد المتبقي: " + data.customer.points + " نقطة";
        clearOperationFields();
      } else {
        out.textContent = data.error || "حدث خطأ";
      }
    });

    // Note: To require PIN on every fresh page open/refresh, uncomment the next line:
    // lockCashierUI();
    checkInitialSession();
  </script>
</body>
</html>`;
}