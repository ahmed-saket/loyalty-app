import { escapeHtml, sharedStyles, brandLogoImage, lucideIcon } from "./common.js";
import { qrEncoderScriptBlock } from "./qr-renderer.js";
import { STORE_CONTACT_PHONE, STORE_ADDRESS } from "../store.js";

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
        <div class="muted" style="margin-top:8px">مكافأة البرنامج: كل 5 ${safeCurrency} من الشراء المؤهل تمنح نقطة واحدة. كل 200 نقطة = قسيمة مشتريات بقيمة 100 ${safeCurrency}، ويمكن استبدالها لدى الكاشير.</div>

        <label>الاسم الكامل *</label>
        <input id="r-name" type="text" placeholder="الاسم الثلاثي أو الكامل" required />

        <label>رقم الهاتف المحمول *</label>
        <input id="r-phone" type="tel" placeholder="091xxxxxxx" required />

        <label>إنشاء رمز PIN (6 أرقام) *</label>
        <input id="r-pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required />
        <label>تأكيد رمز PIN *</label>
        <input id="r-pin-confirm" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required />
        <label>البريد الإلكتروني (اختياري)</label>
        <input id="r-email" type="email" placeholder="name@example.com" />

        <label>تاريخ الميلاد (اختياري)</label>
        <input id="r-dob" type="date" />

        <label style="display:flex;align-items:flex-start;gap:8px;font-weight:500;margin-top:12px">
          <input id="r-terms" type="checkbox" checked style="width:auto;margin-top:3px" />
          <span>أوافق على سياسة الخصوصية وشروط وأحكام برنامج الولاء لمتجر ${safeBrand}.</span>
        </label>

        <button type="button" id="r-submit" class="full">${lucideIcon("userPlus")} إتمام التسجيل وإصدار رمز QR</button>
        <div class="muted" style="margin-top:8px">خلال 1–31 يناير 2027 يحصل العضو الجديد على هدية تسجيل 25 نقطة.</div>
        <div id="r-msg" class="msg"></div>

      </div>

      <div id="reg-success-view" class="hidden">
        <div class="banner ok">أهلاً بك في ${safeBrand}! تم تفعيل عضويتك وإصدار رمز QR الخاص بك.</div>
        <div class="card">
          <strong id="s-cust-name"></strong>
          <div class="muted" style="color:#e8d7b7;margin-top:4px">رقم العضوية: <span id="s-cust-member"></span></div>
          <div class="muted" style="color:#efe6d8;margin-top:4px">المستوى: <span id="s-cust-tier"></span> | الرصيد: <span id="s-cust-pts">0</span> نقطة</div>
          <div id="registration-bonus-message" class="muted" style="color:#f8dfa8;margin-top:8px"></div>
        </div>
        <div class="qr-box">
          <div style="font-weight:700;margin-bottom:8px">رمز QR الشخصي للعضوية</div>
          <div id="s-qr-wrap" class="qr-canvas-wrap"></div>
          <div class="muted" style="margin-top:10px;line-height:1.6">
            اعرض رمز QR للكاشير عند الشراء. يتم حفظ البطاقة في حسابك المحمي برمز PIN.
          </div>
        </div>
      </div>

      <div class="nav-row" style="margin-top:18px">
        <a class="nav-link" href="tel:${STORE_CONTACT_PHONE}">${STORE_CONTACT_PHONE}</a>
        <span class="muted">${STORE_ADDRESS}</span>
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

      try {
        const res = await fetch("/api/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            full_name: document.getElementById("r-name").value.trim(),
            phone: submittedPhone,
            email: document.getElementById("r-email").value.trim(),
            date_of_birth: document.getElementById("r-dob").value.trim(),
            accept_terms: document.getElementById("r-terms").checked,
            pin: document.getElementById("r-pin").value,
            pin_confirmation: document.getElementById("r-pin-confirm").value
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { msg.textContent = data.error || "تعذر التسجيل"; return; }

        const c = data.customer;
        lastMemberNo = c.membership_number || "";
        lastQrSvg = buildQrSvg(c.qr_token || "", 184);

        document.getElementById("s-cust-name").textContent = c.full_name;
        document.getElementById("s-cust-member").textContent = lastMemberNo;
        document.getElementById("s-cust-tier").textContent = c.tier;
        document.getElementById("s-cust-pts").textContent = c.points;
        document.getElementById("registration-bonus-message").textContent =
          data.registration_bonus_points > 0
            ? "تهانينا! حصلت على هدية التسجيل: 25 نقطة."
            : "تم إعداد حسابك. استخدم رقم الهاتف ورمز PIN للدخول."
        document.getElementById("s-qr-wrap").innerHTML = lastQrSvg;
        document.getElementById("reg-form-view").classList.add("hidden");
        document.getElementById("reg-success-view").classList.remove("hidden");
      } catch (_) {
        msg.textContent = "تعذر الاتصال بالخادم. يرجى المحاولة مجدداً.";
      }
    });

  </script>
</body>
</html>`;
}

