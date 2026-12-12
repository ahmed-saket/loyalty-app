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
    body { font-family: system-ui, -apple-system, sans-serif; background: #f2f4f7; color: #111827; margin: 0; padding: 20px; }
    .wrap { max-width: 520px; margin: 0 auto; }
    .box { background: #fff; border-radius: 16px; padding: 20px; box-shadow: 0 6px 20px rgba(0,0,0,.06); }
    h1 { margin: 0 0 12px; font-size: 20px; }
    label { display: block; font-size: 13px; margin: 10px 0 4px; font-weight: 600; }
    input, select { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #d1d5db; border-radius: 10px; font-size: 15px; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 14px; }
    button { padding: 12px; border: 0; border-radius: 10px; font-size: 14px; font-weight: 700; cursor: pointer; color: #fff; }
    .earn { background: #15803d; }
    .redeem { background: #b45309; }
    .result { margin-top: 14px; padding: 12px; border-radius: 10px; background: #f9fafb; font-size: 14px; white-space: pre-line; }
    a.home-link { display: inline-block; margin-top: 12px; font-size: 13px; color: #374151; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body data-currency="${currency}">
  <div class="wrap">
    <div class="box">
      <h1>${brandName} — إدارة نقاط العملاء</h1>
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
        <button class="earn" id="btn-earn">إضافة نقاط</button>
        <button class="redeem" id="btn-redeem">استبدال نقاط</button>
      </div>
      <div id="s-result" class="result">جاهز للعمل.</div>
      <a class="home-link" href="/">صفحة العميل (/)</a>
    </div>
  </div>

  <script>
    const CURRENCY = document.body.dataset.currency || "";
    const out = document.getElementById("s-result");

    function clearOperationFields() {
      document.getElementById("s-amount").value = "";
      document.getElementById("s-redeem-pts").value = "";
      document.getElementById("s-note").value = "";
      document.getElementById("s-mult").value = "1";
    }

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
      if (res.ok) {
        out.textContent = "تم استبدال " + data.redeemed_points + " نقطة (خصم " + data.discount_lyd + " " + CURRENCY + ")\\nالرصيد المتبقي: " + data.customer.points + " نقطة";
        clearOperationFields();
      } else {
        out.textContent = data.error || "حدث خطأ";
      }
    });
  </script>
</body>
</html>`;
}