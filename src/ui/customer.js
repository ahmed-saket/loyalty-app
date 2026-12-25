import { escapeHtml, sharedStyles, brandLogoImage, lucideIcon } from "./common.js";
import { qrEncoderScriptBlock } from "./qr-renderer.js";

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
  <style>${sharedStyles()}</style>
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
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px" class="no-print">
            <button type="button" id="c-dl-qr" class="ghost">${lucideIcon("download")} تحميل QR</button>
            <button type="button" id="c-print-qr" class="ghost">${lucideIcon("printer")} طباعة QR</button>
          </div>
        </div>

        <button type="button" id="logout-btn" class="ghost full no-print">تسجيل الخروج</button>

        <h3 style="margin:18px 0 8px;font-size:15px">سجل العمليات الأخيرة</h3>
        <div id="tx-list"></div>

      </div>
    </div>
  </div>

  <script>
    ${qrEncoderScriptBlock()}
    let currentCustomer = null;
    let currentQrSvg = "";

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
      const availableVouchers = Math.floor(currentPoints / 200);
      const pointsRemainder = currentPoints % 200;
      const voucherStatus = document.getElementById("c-voucher-status");
      voucherStatus.textContent = "مكافأة الولاء: كل 200 نقطة = قسيمة مشتريات بقيمة 100 " +
        (document.body.dataset.currency || "") + ". " +
        (availableVouchers > 0
          ? "رصيدك يكفي لإصدار " + availableVouchers + " قسيمة. "
          : "اجمع " + (200 - pointsRemainder) + " نقطة لإتاحة أول قسيمة. ") +
        (pointsRemainder > 0 ? "المتبقي بعد احتساب القسائم الكاملة: " + pointsRemainder + " نقطة." : "");

      currentQrSvg = buildQrSvg(customer.qr_token || "", 180);
      document.getElementById("c-qr-wrap").innerHTML = currentQrSvg;
      const st = document.getElementById("c-qr-status");
      st.textContent = customer.qr_status === "REVOKED" ? "حالة الرمز: ملغى (يرجى مراجعة الإدارة)" : "حالة الرمز: نشط";
      st.style.color = customer.qr_status === "REVOKED" ? "#991b1b" : "#166534";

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

    async function doCustomerLogin() {
      const authMsg = document.getElementById("auth-msg");
      authMsg.textContent = "";
      const phone = document.getElementById("phone-input").value.trim();
      if (!phone) {
        authMsg.textContent = "يرجى إدخال رقم الهاتف.";
        return;
      }
      try {
        const res = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { authMsg.textContent = data.error || "تعذر الدخول"; return; }
        localStorage.setItem("nafaes_phone", phone);
        renderCustomer(data.customer, data.transactions || []);
      } catch (_) {
        authMsg.textContent = "تعذر الاتصال بالخادم. يرجى المحاولة مجدداً.";
      }
    }

    document.getElementById("login-btn").addEventListener("click", doCustomerLogin);
    document.getElementById("phone-input").addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); doCustomerLogin(); }
    });

    document.getElementById("c-dl-qr").addEventListener("click", function() {
      if (currentCustomer && currentQrSvg) {
        downloadQrSvg(currentQrSvg, "qr-" + (currentCustomer.membership_number || "member") + ".svg");
      }
    });
    function printCustomerCard() {
      if (window.AndroidApp && typeof window.AndroidApp.printCurrentPage === "function" &&
          window.AndroidApp.printCurrentPage("بطاقة العميل")) return;
      window.print();
    }
    document.getElementById("c-print-qr").addEventListener("click", printCustomerCard);
    document.getElementById("logout-btn").addEventListener("click", function() {
      localStorage.removeItem("nafaes_phone");
      currentCustomer = null;
      document.getElementById("card-section").classList.add("hidden");
      document.getElementById("auth-section").classList.remove("hidden");
    });

    const savedPhone = localStorage.getItem("nafaes_phone");
    if (savedPhone && savedPhone !== "undefined" && savedPhone !== "null") {
      document.getElementById("phone-input").value = savedPhone;
      doCustomerLogin();
    } else if (savedPhone) {
      localStorage.removeItem("nafaes_phone");
    }
  </script>
</body>
</html>`;
}

