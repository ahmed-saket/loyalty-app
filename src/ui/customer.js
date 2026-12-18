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
        <label>رقم الهاتف لعرض البطاقة ورمز QR</label>
        <input id="phone-input" type="tel" placeholder="091xxxxxxx" />
        <button id="login-btn" class="full">${lucideIcon("qr")} عرض بطاقتي ورمز QR</button>
        <div id="auth-msg" class="msg"></div>
        <div style="margin-top:14px;border-top:1px solid #eee;padding-top:12px">
          <p class="muted">لحماية بياناتك، لا يكفي رقم الهاتف وحده لفتح البطاقة على جهاز جديد.</p>
          <button type="button" id="show-device-code" class="ghost full">إظهار رمز ربط هذا الجهاز للكاشير</button>
          <div id="device-code-panel" class="hidden" style="margin-top:8px">
            <label>رمز ربط الجهاز — اعرضه للكاشير بعد إبراز بطاقة العضوية</label>
            <input id="device-code" type="text" dir="ltr" readonly autocomplete="off" />
            <button type="button" id="copy-device-code" class="secondary full" style="margin-top:6px">نسخ رمز الربط</button>
          </div>
        </div>
      </div>

      <div id="card-section" class="hidden">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong id="c-name"></strong>
            <span id="c-tier" style="background:rgba(255,255,255,.18);padding:4px 10px;border-radius:999px;font-size:12px"></span>
          </div>
          <div class="muted" style="color:#e8d7b7;margin-top:4px">رقم العضوية: <span id="c-member-no"></span></div>
          <div class="pts"><span id="c-points">0</span> نقطة</div>
          <div class="muted" style="color:#efe6d8">إجمالي المشتريات: <span id="c-spent">0</span> ${safeCurrency}</div>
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

        <button type="button" id="logout-btn" class="ghost full no-print">تغيير رقم الهاتف</button>

        <h3 style="margin:18px 0 8px;font-size:15px">سجل العمليات الأخيرة</h3>
        <div id="tx-list"></div>

      </div>
    </div>
  </div>

  <script>
    ${qrEncoderScriptBlock()}
    let currentCustomer = null;
    let currentQrSvg = "";

    function renderCustomer(customer, txs) {
      currentCustomer = customer;
      document.getElementById("auth-section").classList.add("hidden");
      document.getElementById("card-section").classList.remove("hidden");

      document.getElementById("c-name").textContent = customer.full_name;
      document.getElementById("c-member-no").textContent = customer.membership_number || "";
      document.getElementById("c-tier").textContent = "المستوى: " + customer.tier;
      document.getElementById("c-points").textContent = customer.points;
      document.getElementById("c-spent").textContent = Number(customer.total_spent_lyd || 0).toFixed(2);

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
          body: JSON.stringify({
            phone,
            device_id: window.NafaesEngagement ? window.NafaesEngagement.getDeviceId() : "",
            notification_permission: "unknown",
            geolocation_permission: "unknown"
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { authMsg.textContent = data.error || "تعذر الدخول"; return; }
        localStorage.setItem("nafaes_phone", phone);
        if (data.customer_device_id && window.NafaesEngagement) {
          try { localStorage.setItem("nafaes_device_id", data.customer_device_id); } catch {}
        }
        renderCustomer(data.customer, data.transactions || []);
        if (window.NafaesEngagement) window.NafaesEngagement.resume();
      } catch (_) {
        authMsg.textContent = "تعذر الاتصال بالخادم. يرجى المحاولة مجدداً.";
      }
    }

    document.getElementById("show-device-code").addEventListener("click", function() {
      const deviceId = window.NafaesEngagement && window.NafaesEngagement.getDeviceId
        ? window.NafaesEngagement.getDeviceId()
        : "";
      if (!/^[A-Za-z0-9_-]{20,100}$/.test(deviceId)) {
        document.getElementById("auth-msg").textContent = "تعذر إنشاء رمز ربط آمن لهذا الجهاز. حدّث الصفحة وحاول مجدداً.";
        return;
      }
      document.getElementById("device-code").value = deviceId;
      document.getElementById("device-code-panel").classList.remove("hidden");
    });
    document.getElementById("copy-device-code").addEventListener("click", async function() {
      const code = document.getElementById("device-code").value;
      try {
        await navigator.clipboard.writeText(code);
        document.getElementById("auth-msg").textContent = "تم نسخ رمز ربط الجهاز. اعرضه للكاشير بعد التحقق من بطاقة العضوية.";
      } catch (_) {
        document.getElementById("device-code").select();
        document.getElementById("auth-msg").textContent = "حدّد رمز الربط وانسخه يدوياً.";
      }
    });

    document.getElementById("login-btn").addEventListener("click", doCustomerLogin);
    document.getElementById("phone-input").addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); doCustomerLogin(); }
    });

    document.getElementById("c-dl-qr").addEventListener("click", function() {
      if (currentCustomer && currentQrSvg) {
        downloadQrSvg(currentQrSvg, "qr-" + (currentCustomer.membership_number || "member") + ".svg");
      }
    });
    document.getElementById("c-print-qr").addEventListener("click", () => window.print());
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

