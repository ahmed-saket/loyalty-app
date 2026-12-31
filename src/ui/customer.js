import { escapeHtml, sharedStyles, brandLogoImage, lucideIcon } from "./common.js";
import { qrEncoderScriptBlock } from "./qr-renderer.js";
import { STORE_CONTACT_PHONE, STORE_ADDRESS } from "../store.js";

export function renderCustomerPage({ brandName, currency }) {
  const safeBrand = escapeHtml(brandName);
  const safeCurrency = escapeHtml(currency);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/jpeg" href="/logo.jpg" />
  <title>${safeBrand} — بطاقة الولاء</title>

  <style>\${sharedStyles()}
    .customer-tiktok {
      position: relative;
      isolation: isolate;
      display: flex;
      align-items: center;
      gap: 13px;
      width: 100%;
      min-width: 0;
      min-height: 78px;
      margin: -7px 0 20px;
      padding: 13px 15px;
      overflow: hidden;
      border: 1px solid rgba(216, 184, 117, .52);
      border-radius: 17px;
      background: linear-gradient(110deg, #171717 0%, #252525 70%, #171717 100%);
      color: #fff;
      text-decoration: none;
      box-shadow: 0 9px 22px rgba(37, 26, 18, .13);
      animation: customer-tiktok-glow 5s ease-in-out infinite;
      transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease;
    }
    .customer-tiktok::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: 0;
      pointer-events: none;
      background: linear-gradient(105deg, transparent 35%, rgba(37, 244, 238, .09) 48%, rgba(254, 44, 85, .09) 55%, transparent 70%);
    }
    .customer-tiktok > * { position: relative; z-index: 1; }
    .customer-tiktok:hover {
      transform: translateY(-2px);
      border-color: rgba(37, 244, 238, .62);
      box-shadow: 0 14px 28px rgba(37, 26, 18, .2);
      animation-play-state: paused;
    }
    .customer-tiktok:active { transform: translateY(0); }
    .customer-tiktok-icon {
      display: grid;
      place-items: center;
      flex: 0 0 46px;
      width: 46px;
      height: 46px;
      border-radius: 14px;
      background: #080808;
      box-shadow: 3px 0 0 rgba(37, 244, 238, .82), -3px 0 0 rgba(254, 44, 85, .82);
    }
    .customer-tiktok-icon svg {
      display: block;
      width: 26px;
      height: 26px;
      fill: #fff;
      filter: drop-shadow(1.5px 0 0 #25f4ee) drop-shadow(-1.5px 0 0 #fe2c55);
    }
    .customer-tiktok-copy {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
      line-height: 1.4;
    }
    .customer-tiktok-copy strong { color: #fff; font-size: 14px; font-weight: 800; }
    .customer-tiktok-copy span { color: rgba(255,255,255,.76); font-size: 12px; direction: ltr; text-align: right; }
    .customer-tiktok-action {
      display: inline-flex;
      flex: 0 0 auto;
      align-items: center;
      gap: 5px;
      padding: 7px 10px;
      border: 1px solid rgba(255,255,255,.2);
      border-radius: 999px;
      color: #fff;
      font-size: 11px;
      font-weight: 750;
      white-space: nowrap;
      background: rgba(255,255,255,.08);
    }
    .customer-tiktok-action svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    @keyframes customer-tiktok-glow {
      0%, 100% { box-shadow: 0 9px 22px rgba(37, 26, 18, .13); }
      50% { box-shadow: 0 11px 26px rgba(37, 244, 238, .12), 0 0 0 3px rgba(254, 44, 85, .045); }
    }
    @media (max-width: 420px) {
      .customer-tiktok { gap: 10px; min-height: 72px; padding: 12px; }
      .customer-tiktok-icon { flex-basis: 42px; width: 42px; height: 42px; }
      .customer-tiktok-copy strong { font-size: 13px; }
      .customer-tiktok-action { gap: 4px; padding: 7px 8px; font-size: 10px; }
      .customer-tiktok-action svg { width: 13px; height: 13px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .customer-tiktok { animation: none; transition: none; }
    }
  </style>
</head>
<body class="customer-page" data-brand="${safeBrand}" data-currency="${safeCurrency}">
  <div class="wrap">
    <div class="box">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoImage()}
          <div>
            <h1>${safeBrand}</h1>
            <div class="tagline">تفاصيل ... تصنع الفارق</div>
          </div>
        </div>
      </div>

      <a
        class="customer-tiktok"
        href="https://www.tiktok.com/@florya2022"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="تابعونا على تيك توك @florya2022"
        title="تابعونا على تيك توك @florya2022"
      >
        <span class="customer-tiktok-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" focusable="false">
            <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.4v13.67a2.9 2.9 0 0 1-2.9 2.9 2.9 2.9 0 0 1-2.9-2.9 2.9 2.9 0 0 1 2.9-2.9c.18 0 .36.02.53.05V9.35a6.34 6.34 0 0 0-.53-.03 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.71a8.2 8.2 0 0 0 4.8 1.54V6.84a4.85 4.85 0 0 1-1.07-.15z" />
          </svg>
        </span>
        <span class="customer-tiktok-copy">
          <strong>تابعونا على تيك توك</strong>
          <span dir="ltr">@florya2022</span>
        </span>
        <span class="customer-tiktok-action">
          افتح الحساب
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 18l6-6-6-6" /></svg>
        </span>
      </a>

      <div id="customer-pin-enrollment" class="hidden" style="margin-top:14px;padding:12px;border:1px solid #e8dfd1;border-radius:12px">
        <strong>تفعيل PIN للحساب القديم</strong>
        <p class="muted">اطلب رمز تفعيل لمرة واحدة من الكاشير، ثم أدخله هنا لإنشاء أو إعادة ضبط رمز PIN.</p>
        <label>رمز التفعيل</label><input id="customer-enrollment-code" type="text" autocomplete="one-time-code" />
        <label>رمز PIN جديد (6 أرقام)</label><input id="customer-new-pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" />
        <label>تأكيد رمز PIN</label><input id="customer-new-pin-confirm" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" />
        <button type="button" id="customer-pin-enroll-btn" class="full">تفعيل رمز PIN</button>
        <div id="customer-pin-enroll-message" class="msg"></div>
      </div>
      <div id="auth-section">
        <label>رقم الهاتف</label>
        <input id="phone-input" type="tel" placeholder="091xxxxxxx" autocomplete="tel" />
        <label>رمز PIN (6 أرقام)</label>
        <input id="pin-input" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="current-password" />
        <button id="login-btn" class="full">دخول وعرض البطاقة</button>
        <div id="auth-msg" class="msg"></div>
      </div>

      <div id="card-section" class="hidden">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong id="c-name"></strong>
            <span id="c-tier" style="background:rgba(255,255,255,.18);padding:4px 10px;border-radius:999px;font-size:12px"></span>
          </div>
          <div class="muted" style="color:#e8d7b7;margin-top:4px">رقم العضوية: <span id="c-member-no"></span></div>
          <div class="pts"><span id="c-points">0</span> نقطة</div>
          <div class="muted" style="color:#efe6d8">قيمة المشتريات المؤهلة للولاء: <span id="c-spent">0</span> ${safeCurrency}</div>
          <div id="c-voucher-status" class="muted" style="color:#f8dfa8;margin-top:8px"></div>
          <div id="tier-progress-text" class="muted" style="color:#f8dfa8;margin-top:8px"></div>
          <div class="bar-bg"><div id="tier-bar" class="bar-fill"></div></div>
        </div>

        <div class="qr-box">
          <div style="font-weight:700;margin-bottom:8px">رمز QR الخاص ببطاقتك</div>
          <div id="c-qr-wrap" class="qr-canvas-wrap"></div>
          <div class="muted" style="margin-top:8px">اعرض هذا الرمز للكاشير عند الدفع لتسجيل النقاط أو استبدالها.</div>
          <div id="c-qr-status" class="muted" style="margin-top:4px;font-weight:700"></div>
          <div class="muted" style="margin-top:8px">اعرض رمز QR للكاشير فقط؛ لا يلزم تنزيله أو طباعته.</div>
        </div>

        <button type="button" id="logout-btn" class="ghost full no-print">تسجيل الخروج</button>

        <h3 style="margin:18px 0 8px;font-size:15px">قسائم المشتريات الصادرة</h3>
        <div id="voucher-list"></div>
        <h3 style="margin:18px 0 8px;font-size:15px">سجل العمليات الأخيرة</h3>
        <div id="tx-list"></div>

      </div>
      <div class="nav-row">
        <a class="nav-link" href="tel:${STORE_CONTACT_PHONE}">${STORE_CONTACT_PHONE}</a>
        <span class="muted">${STORE_ADDRESS}</span>
      </div>
    </div>
  </div>

  <script>
    ${qrEncoderScriptBlock()}
    let currentCustomer = null;

    function renderCustomer(customer, txs, vouchers) {
      currentCustomer = customer;
      document.getElementById("auth-section").classList.add("hidden");
      document.getElementById("card-section").classList.remove("hidden");

      document.getElementById("c-name").textContent = customer.full_name;
      document.getElementById("c-member-no").textContent = customer.membership_number || "";
      document.getElementById("c-tier").textContent = "المستوى: " + customer.tier;
      document.getElementById("c-points").textContent = customer.points;
      document.getElementById("c-spent").textContent = Number(customer.total_spent_lyd || 0).toFixed(2);

      const currentPoints = Math.max(0, Number(customer.points) || 0);
      const availableBlocks = Math.floor(currentPoints / 200);
      const pointsRemainder = currentPoints % 200;
      const voucherStatus = document.getElementById("c-voucher-status");
      voucherStatus.textContent = "مكافأة البرنامج: كل 5 د.ل من الشراء المؤهل = نقطة واحدة؛ كل 200 نقطة = قسيمة مشتريات بقيمة 100 " +
        (document.body.dataset.currency || "") + ". لديك " + availableBlocks +
        " مجموعة نقاط مكتملة، والمتبقي " + pointsRemainder + " نقطة. القسائم الصادرة تظهر أدناه.";

      document.getElementById("c-qr-wrap").innerHTML = buildQrSvg(customer.qr_token || "", 180);
      const voucherList = document.getElementById("voucher-list");
      voucherList.textContent = "";
      if (Array.isArray(vouchers) && vouchers.length) {
        vouchers.forEach(function(voucher) {
          const item = document.createElement("div");
          item.className = "tx";
          const details = document.createElement("span");
          details.textContent = voucher.voucher_code + " — " +
            (voucher.status === "AVAILABLE" ? "متاحة" :
             voucher.status === "PARTIALLY_USED" ? "مستخدمة جزئياً" :
             voucher.status === "REDEEMED" ? "مستنفدة" : "ملغاة");
          const balance = document.createElement("strong");
          balance.textContent = Number(voucher.remaining_value_lyd || 0).toFixed(2) + " " +
            (document.body.dataset.currency || "");
          item.appendChild(details);
          item.appendChild(balance);
          voucherList.appendChild(item);
        });
      } else {
        const emptyVoucher = document.createElement("div");
        emptyVoucher.className = "muted";
        emptyVoucher.textContent = "لا توجد قسائم مشتريات صادرة حتى الآن.";
        voucherList.appendChild(emptyVoucher);
      }
      const st = document.getElementById("c-qr-status");
      st.textContent = customer.qr_status === "REVOKED" ? "حالة الرمز: ملغى (يرجى مراجعة الإدارة)" : "حالة الرمز: نشط";
      st.style.color = customer.qr_status === "REVOKED" ? "#991b1b" : "#166534";

      const progText = document.getElementById("tier-progress-text");
      const bar = document.getElementById("tier-bar");
      if (!customer.nextTier) {
        progText.textContent = "لقد وصلت إلى أعلى مستوى (" + (customer.tier || "") + ")";
        bar.style.width = "100%";
      } else {
        const span = Math.max(1, customer.max - customer.min);
        const pct = typeof customer.progressPercent === "number"
          ? customer.progressPercent
          : Math.min(100, Math.max(0, ((customer.points - customer.min) / span) * 100));
        const remaining = typeof customer.pointsRemaining === "number"
          ? customer.pointsRemaining
          : Math.max(0, customer.max - customer.points);
        progText.textContent = "المتبقي للمستوى " + customer.nextTier + ": " + remaining + " نقطة";
        bar.style.width = pct + "%";
      }

      const txList = document.getElementById("tx-list");
      txList.textContent = "";
      if (txs && txs.length) {
        txs.forEach(function(t) {
          const row = document.createElement("div");
          row.className = "tx";
          const labelSpan = document.createElement("span");
          labelSpan.textContent = t.note || t.tx_type || "";
          const ptsStrong = document.createElement("strong");
          const sign = Number(t.points_delta) > 0 ? "+" : "";
          ptsStrong.textContent = sign + t.points_delta + " نقطة";
          row.appendChild(labelSpan);
          row.appendChild(ptsStrong);
          txList.appendChild(row);
        });
      } else {
        const empty = document.createElement("div");
        empty.className = "muted";
        empty.textContent = "لا توجد عمليات بعد.";
        txList.appendChild(empty);
      }
    }

    async function renderAuthenticatedCustomer(data) {
      let vouchers = [];
      try {
        const response = await fetch("/api/customer/vouchers", { credentials: "same-origin" });
        if (response.ok) {
          const voucherData = await response.json().catch(() => ({}));
          if (Array.isArray(voucherData.vouchers)) vouchers = voucherData.vouchers;
        }
      } catch (_) {
        // Voucher display is optional; the authenticated membership card must still render.
      }
      renderCustomer(data.customer, data.transactions || [], vouchers);
    }

    function toAsciiDigits(value) {
      return String(value ?? "")
        .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
        .replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10));
    }

    function bindDigitNormalizer(inputId) {
      const input = document.getElementById(inputId);
      if (!input) return;
      input.addEventListener("input", function() {
        const normalized = toAsciiDigits(input.value);
        if (input.value !== normalized) input.value = normalized;
      });
    }

    ["phone-input", "pin-input", "customer-new-pin", "customer-new-pin-confirm"]
      .forEach(bindDigitNormalizer);

    async function doCustomerLogin() {
      const authMsg = document.getElementById("auth-msg");
      authMsg.textContent = "";
      const phone = toAsciiDigits(document.getElementById("phone-input").value).trim();
      const pin = toAsciiDigits(document.getElementById("pin-input").value).trim();
      if (!phone || !/^[0-9]{6}$/.test(pin)) {
        authMsg.textContent = "يرجى إدخال رقم الهاتف ورمز PIN المكوّن من 6 أرقام.";
        return;
      }
      try {
        const res = await fetch("/api/login", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, pin })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          authMsg.textContent = data.error || "تعذر الدخول";
          document.getElementById("customer-pin-enrollment").classList.toggle("hidden", data.requires_pin_enrollment !== true);
          return;
        }
        document.getElementById("customer-pin-enrollment").classList.add("hidden");
        await renderAuthenticatedCustomer(data);
      } catch (_) {
        authMsg.textContent = "تعذر الاتصال بالخادم. يرجى المحاولة مجدداً.";
      }
    }

    document.getElementById("login-btn").addEventListener("click", doCustomerLogin);
    document.getElementById("phone-input").addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); doCustomerLogin(); }
    });
    document.getElementById("pin-input").addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); doCustomerLogin(); }
    });
    document.getElementById("customer-pin-enroll-btn").addEventListener("click", async function() {
      const message = document.getElementById("customer-pin-enroll-message");
      message.textContent = "";
      const phone = toAsciiDigits(document.getElementById("phone-input").value).trim();
      const pin = toAsciiDigits(document.getElementById("customer-new-pin").value).trim();
      const pin_confirmation = toAsciiDigits(document.getElementById("customer-new-pin-confirm").value).trim();
      const enrollment_code = document.getElementById("customer-enrollment-code").value.trim().toLowerCase();
      if (!phone || !/^[0-9]{6}$/.test(pin) || pin !== pin_confirmation || !/^[0-9a-f]{48}$/i.test(enrollment_code)) {
        message.textContent = "تحقق من الهاتف ورمز التفعيل وتطابق رمزي PIN المكوّنين من 6 أرقام.";
        return;
      }
      try {
        const response = await fetch("/api/customer/pin/enroll", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({phone,pin,pin_confirmation,enrollment_code})
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) { message.textContent = data.error || "تعذر تفعيل PIN."; return; }
        document.getElementById("customer-pin-enrollment").classList.add("hidden");
        const sessionResponse = await fetch("/api/customer/session", {credentials:"same-origin"});
        if (sessionResponse.ok) await renderAuthenticatedCustomer(await sessionResponse.json());
        else message.textContent = data.message || "تم إعداد PIN. أعد تسجيل الدخول.";
      } catch (_) { message.textContent = "تعذر الاتصال بالخادم. حاول مجدداً."; }
    });

    document.getElementById("logout-btn").addEventListener("click", async function() {
      await fetch("/api/customer/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
      document.getElementById("card-section").classList.add("hidden");
      document.getElementById("auth-section").classList.remove("hidden");
      document.getElementById("phone-input").value = "";
      document.getElementById("pin-input").value = "";
    });

    fetch("/api/customer/session", { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json();
        if (data.authenticated) await renderAuthenticatedCustomer(data);
      })
      .catch(() => {});
  </script>
</body>
</html>`;
}

