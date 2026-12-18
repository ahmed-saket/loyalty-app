import { escapeHtml, sharedStyles, brandLogoImage, lucideIcon } from "./common.js";
import { qrEncoderScriptBlock } from "./qr-renderer.js";

export function renderRegistrationPage({ brandName, currency }) {
  const safeBrand = escapeHtml(brandName);
  const safeCurrency = escapeHtml(currency);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/jpeg" href="/logo.jpg" />
  <title>${safeBrand} — تسجيل عضوية جديدة</title>
  <style>${sharedStyles()}</style>
</head>
<body class="registration-page" data-brand="${safeBrand}" data-currency="${safeCurrency}">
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

      <div id="reg-form-view">
        <h2 style="margin:0 0 4px;font-size:17px">تسجيل ذاتي في برنامج الولاء</h2>
        <div class="muted">أنشئ بطاقتك واحصل على رمز QR الخاص بك فوراً.</div>

        <label>الاسم الكامل *</label>
        <input id="r-name" type="text" placeholder="الاسم الثلاثي أو الكامل" required />

        <label>رقم الهاتف المحمول *</label>
        <input id="r-phone" type="tel" placeholder="091xxxxxxx" required />

        <label>البريد الإلكتروني (اختياري)</label>
        <input id="r-email" type="email" placeholder="name@example.com" />

        <label>تاريخ الميلاد (اختياري)</label>
        <input id="r-dob" type="date" />

        <label style="display:flex;align-items:flex-start;gap:8px;font-weight:500;margin-top:12px">
          <input id="r-terms" type="checkbox" checked style="width:auto;margin-top:3px" />
          <span>أوافق على سياسة الخصوصية وشروط وأحكام برنامج الولاء لمتجر ${safeBrand}.</span>
        </label>

        <p class="section-note" style="margin-top:12px">عند الضغط على إتمام التسجيل سيطلب المتصفح إذن الإشعارات والموقع. نستخدم الموقع للتحقق من القرب أثناء فتح التطبيق فقط؛ رفض أي إذن لا يمنع إتمام العضوية.</p>
        <button type="button" id="r-submit" class="full">${lucideIcon("userPlus")} إتمام التسجيل وإصدار رمز QR</button>
        <div id="r-msg" class="msg"></div>

      </div>

      <div id="reg-success-view" class="hidden">
        <div class="banner ok">أهلاً بك في ${safeBrand}! تم تفعيل عضويتك وإصدار رمز QR الخاص بك.</div>
        <div class="card">
          <strong id="s-cust-name"></strong>
          <div class="muted" style="color:#e8d7b7;margin-top:4px">رقم العضوية: <span id="s-cust-member"></span></div>
          <div class="muted" style="color:#efe6d8;margin-top:4px">المستوى: <span id="s-cust-tier"></span> | الرصيد: <span id="s-cust-pts">0</span> نقطة</div>
        </div>
        <div class="qr-box">
          <div style="font-weight:700;margin-bottom:8px">رمز QR الشخصي للعضوية</div>
          <div id="s-qr-wrap" class="qr-canvas-wrap"></div>
          <div class="muted" style="margin-top:10px;line-height:1.6">
            طريقة الاستخدام: ابرز رمز QR للكاشير عند الشراء لتسجيل النقاط أو استبدالها، واحفظه أو اطبعه للرجوع إليه لاحقاً.
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px" class="no-print">
            <button type="button" id="s-dl-qr" class="ghost">${lucideIcon("download")} تحميل QR</button>
            <button type="button" id="s-print-qr" class="ghost">${lucideIcon("printer")} طباعة QR</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    ${qrEncoderScriptBlock()}
    let lastQrSvg = "";
    let lastMemberNo = "";

    document.getElementById("r-submit").addEventListener("click", async function() {
      const msg = document.getElementById("r-msg");
      msg.style.color = "#991b1b";
      msg.textContent = "";
      const submittedPhone = document.getElementById("r-phone").value.trim();
      const submittedName = document.getElementById("r-name").value.trim();
      if (!submittedName || submittedName.length < 2 || !submittedPhone || !document.getElementById("r-terms").checked) {
        msg.textContent = "يرجى إدخال الاسم ورقم الهاتف والموافقة على الشروط أولاً.";
        return;
      }
      // Both browser prompts are started synchronously from this registration click.
      const permissionPromise = window.NafaesEngagement
        ? window.NafaesEngagement.requestRegistrationPermissions()
        : Promise.resolve({ notification_permission: "unsupported", geolocation_permission: "unsupported", position: null });
      const deviceId = window.NafaesEngagement ? window.NafaesEngagement.getDeviceId() : "";

      try {
        const res = await fetch("/api/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            full_name: submittedName,
            phone: submittedPhone,
            email: document.getElementById("r-email").value.trim(),
            date_of_birth: document.getElementById("r-dob").value.trim(),
            accept_terms: document.getElementById("r-terms").checked,
            device_id: deviceId,
            notification_permission: "default",
            geolocation_permission: "unknown"
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { msg.textContent = data.error || "تعذر التسجيل"; return; }

        const c = data.customer;
        const phoneToStore = c.phone || submittedPhone;
        if (window.NafaesEngagement) {
          window.NafaesEngagement.finishRegistration(permissionPromise, data.customer_device_id).catch(() => {});
        }
        if (phoneToStore) localStorage.setItem("nafaes_phone", phoneToStore);
        lastMemberNo = c.membership_number || "";
        lastQrSvg = buildQrSvg(c.qr_token || "", 184);

        document.getElementById("s-cust-name").textContent = c.full_name;
        document.getElementById("s-cust-member").textContent = lastMemberNo;
        document.getElementById("s-cust-tier").textContent = c.tier;
        document.getElementById("s-cust-pts").textContent = c.points;
        document.getElementById("s-qr-wrap").innerHTML = lastQrSvg;
        document.getElementById("reg-form-view").classList.add("hidden");
        document.getElementById("reg-success-view").classList.remove("hidden");
      } catch (_) {
        msg.textContent = "تعذر الاتصال بالخادم. يرجى المحاولة مجدداً.";
      }
    });

    document.getElementById("s-dl-qr").addEventListener("click", () => {
      if (lastQrSvg) downloadQrSvg(lastQrSvg, "qr-" + (lastMemberNo || "member") + ".svg");
    });
    document.getElementById("s-print-qr").addEventListener("click", () => window.print());
  </script>
</body>
</html>`;
}

