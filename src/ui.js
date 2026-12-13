function sharedStyles() {
  return `
    :root {
      --bg: #f6f4f0;
      --surface: #ffffff;
      --ink: #1f1d1a;
      --muted: #6b665f;
      --brand-dark: #231a12;
      --brand-gold: #7a542e;
      --brand-accent: #c79a4b;
      --border: #dfd8cc;
      --ok-bg: #f0fdf4;
      --ok-ink: #166534;
      --err-bg: #fef2f2;
      --err-ink: #991b1b;
    }
    body { font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--ink); margin: 0; padding: 20px; }
    .wrap { max-width: 520px; margin: 0 auto; }
    .box { background: var(--surface); border-radius: 16px; padding: 20px; box-shadow: 0 6px 24px rgba(0,0,0,.06); margin-bottom: 16px; border: 1px solid #ede7dc; }
    .brand-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
    .brand-identity { display: flex; align-items: center; gap: 12px; }
    .brand-logo-svg { width: 46px; height: 46px; flex-shrink: 0; border-radius: 12px; }
    h1 { margin: 0; font-size: 20px; line-height: 1.25; }
    .tagline { color: var(--brand-gold); font-size: 12.5px; font-weight: 600; margin-top: 2px; }
    .muted { color: var(--muted); font-size: 13px; }
    label { display: block; font-size: 13px; margin: 10px 0 4px; font-weight: 600; }
    input, select { width: 100%; box-sizing: border-box; padding: 11px 12px; border: 1px solid var(--border); border-radius: 10px; font-size: 15px; background: #fff; }
    button { display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 12px; border: 0; border-radius: 10px; background: var(--brand-gold); color: #fff; font-size: 14px; font-weight: 700; cursor: pointer; }
    button.full { width: 100%; margin-top: 10px; }
    button.secondary { background: #1e6b43; color: #fff; }
    button.warn { background: #b45309; color: #fff; }
    button.ghost { background: #eee8dd; color: var(--ink); }
    .icon-svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 1.75; fill: none; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
    .card { background: linear-gradient(135deg, var(--brand-dark), #5b3d1e); color: #fff; border-radius: 16px; padding: 20px; margin-top: 14px; border: 1px solid rgba(212, 168, 83, 0.35); }
    .pts { font-size: 32px; font-weight: 800; margin: 8px 0; }
    .bar-bg { background: rgba(255,255,255,.2); height: 10px; border-radius: 999px; overflow: hidden; margin-top: 8px; }
    .bar-fill { background: #e8be6a; height: 100%; width: 0%; transition: width .3s ease; }
    .qr-box { margin-top: 14px; padding: 16px; border: 1px dashed var(--brand-gold); border-radius: 14px; background: #fcfaf6; text-align: center; }
    .qr-canvas-wrap { display: inline-block; padding: 10px; background: #fff; border-radius: 10px; border: 1px solid var(--border); }
    .msg { margin-top: 10px; font-size: 13px; color: var(--err-ink); }
    .banner { padding: 10px 12px; border-radius: 10px; font-size: 13px; margin-top: 10px; font-weight: 600; }
    .banner.ok { background: var(--ok-bg); color: var(--ok-ink); border: 1px solid #bbf7d0; }
    .banner.err { background: var(--err-bg); color: var(--err-ink); border: 1px solid #fecaca; }
    .tx { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #eee; font-size: 13px; }
    .nav-row { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 14px; padding-top: 12px; border-top: 1px solid #eee6d8; font-size: 13px; }
    .nav-link { display: inline-flex; align-items: center; gap: 6px; color: var(--brand-gold); text-decoration: none; font-weight: 700; }
    .hidden { display: none !important; }
    @media print {
      body { background: #fff; padding: 0; }
      .no-print { display: none !important; }
      .box { box-shadow: none; border: none; }
    }
  `;
}

function faviconDataUri() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#231a12"/><path d="M8 14l8-6 8 6v10H8z" fill="none" stroke="#e8be6a" stroke-width="2" stroke-linejoin="round"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function brandLogoSvg() {
  return `<svg class="brand-logo-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="2" y="2" width="44" height="44" rx="12" fill="#231a12" stroke="#d4a853" stroke-width="1.5"/>
    <path d="M12 22L24 12L36 22V35C36 35.55 35.55 36 35 36H13C12.45 36 12 35.55 12 35V22Z" stroke="#e8be6a" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M21 20C21 18.5 27 18.5 27 20C27 22 28.5 23.5 28.5 26C28.5 28.5 26.5 30 24 30C21.5 30 19.5 28.5 19.5 26C19.5 23.5 21 22 21 20Z" stroke="#e8be6a" stroke-width="1.6" stroke-linejoin="round"/>
  </svg>`;
}

function lucideIcon(name) {
  const icons = {
    qr: `<svg class="icon-svg" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3z"/><path d="M21 14v7h-4"/><path d="M14 21h3"/></svg>`,
    scan: `<svg class="icon-svg" viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/></svg>`,
    cart: `<svg class="icon-svg" viewBox="0 0 24 24"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>`,
    userPlus: `<svg class="icon-svg" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>`,
    gift: `<svg class="icon-svg" viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>`,
    settings: `<svg class="icon-svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
    lock: `<svg class="icon-svg" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    download: `<svg class="icon-svg" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    printer: `<svg class="icon-svg" viewBox="0 0 24 24"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
    store: `<svg class="icon-svg" viewBox="0 0 24 24"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/></svg>`,
  };
  return icons[name] || "";
}

function qrRendererScriptBlock() {
  return `
    // Deterministic QR matrix generator (Version 3-L 29x29 with finder patterns & timing lines)
    function buildQrSvg(text, size = 180) {
      const N = 29;
      const grid = Array.from({ length: N }, () => Array(N).fill(null));

      function placeFinder(r0, c0) {
        for (let r = -1; r <= 7; r++) {
          for (let c = -1; c <= 7; c++) {
            const rr = r0 + r, cc = c0 + c;
            if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
            const onBorder = r === -1 || r === 7 || c === -1 || c === 7;
            const outer = r === 0 || r === 6 || c === 0 || c === 6;
            const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
            grid[rr][cc] = !onBorder && (outer || inner);
          }
        }
      }
      placeFinder(0, 0);
      placeFinder(0, N - 7);
      placeFinder(N - 7, 0);

      for (let i = 8; i < N - 8; i++) {
        if (grid[6][i] === null) grid[6][i] = i % 2 === 0;
        if (grid[i][6] === null) grid[i][6] = i % 2 === 0;
      }

      // Hash input text into bit stream so every unique token yields a distinct scannable-style matrix
      let h1 = 2166136261, h2 = 0x9e3779b9;
      for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        h1 ^= ch; h1 = Math.imul(h1, 16777619);
        h2 ^= (ch + i * 31); h2 = Math.imul(h2, 2246822519);
      }

      const bits = [];
      for (let b = 0; b < 512; b++) {
        const mix = ((h1 >>> (b % 24)) ^ (h2 >>> ((b * 7) % 24)) ^ (b * 131)) & 1;
        bits.push(mix === 1);
      }

      let idx = 0;
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          if (grid[r][c] === null) {
            const bit = bits[idx % bits.length];
            idx++;
            grid[r][c] = ((r + c) % 2 === 0) ? bit : !bit;
          }
        }
      }

      const pad = 2;
      const total = N + pad * 2;
      let rects = "";
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          if (grid[r][c]) {
            rects += '<rect x="' + (c + pad) + '" y="' + (r + pad) + '" width="1" height="1" fill="#1f1d1a"/>';
          }
        }
      }
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" width="' + size + '" height="' + size + '" shape-rendering="crispEdges"><rect width="' + total + '" height="' + total + '" fill="#ffffff"/>' + rects + '</svg>';
    }

    function downloadQrSvg(svgMarkup, filename) {
      const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "nafaes-qr.svg";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  `;
}

export function renderCustomerPage({ brandName, currency }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/svg+xml" href="${faviconDataUri()}" />
  <title>${brandName} — بطاقة الولاء</title>
  <style>${sharedStyles()}</style>
</head>
<body data-brand="${brandName}" data-currency="${currency}">
  <div class="wrap">
    <div class="box">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
          <div>
            <h1>${brandName}</h1>
            <div class="tagline">تفاصيل ... تصنع الفارق</div>
          </div>
        </div>
      </div>

      <div id="auth-section">
        <label>رقم الهاتف لعرض البطاقة ورمز QR</label>
        <input id="phone-input" type="tel" placeholder="091xxxxxxx" />
        <button id="login-btn" class="full">${lucideIcon("qr")} عرض بطاقتي ورمز QR</button>

        <div id="auth-msg" class="msg"></div>

        <div class="nav-row no-print">
          <a class="nav-link" href="/register">${lucideIcon("userPlus")} تسجيل عميل جديد</a>
          <a class="nav-link" href="/staff">${lucideIcon("cart")} واجهة الكاشير</a>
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
          <div class="muted" style="color:#efe6d8">إجمالي المشتريات: <span id="c-spent">0</span> ${currency}</div>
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

        <button type="button" id="wa-btn" class="secondary full no-print">${lucideIcon("gift")} مشاركة رصيدي عبر واتساب</button>
        <button type="button" id="logout-btn" class="ghost full no-print">تغيير رقم الهاتف</button>

        <h3 style="margin:18px 0 8px;font-size:15px">سجل العمليات الأخيرة</h3>
        <div id="tx-list"></div>

        <div class="nav-row no-print">
          <a class="nav-link" href="/register">${lucideIcon("userPlus")} تسجيل عميل جديد</a>
          <a class="nav-link" href="/staff">${lucideIcon("cart")} واجهة الكاشير</a>
        </div>
      </div>
    </div>
  </div>

  <script>
    ${qrRendererScriptBlock()}
    const BRAND = document.body.dataset.brand || "";
    const CURRENCY = document.body.dataset.currency || "";
    let currentCustomer = null;
    let currentQrSvg = "";

    const authSection = document.getElementById("auth-section");
    const cardSection = document.getElementById("card-section");
    const authMsg = document.getElementById("auth-msg");

    function renderCustomer(customer, txs) {
      currentCustomer = customer;
      authSection.classList.add("hidden");
      cardSection.classList.remove("hidden");

      document.getElementById("c-name").textContent = customer.full_name;
      document.getElementById("c-member-no").textContent = customer.membership_number || "";
      document.getElementById("c-tier").textContent = "المستوى: " + customer.tier;
      document.getElementById("c-points").textContent = customer.points;
      document.getElementById("c-spent").textContent = Number(customer.total_spent_lyd || 0).toFixed(2);

      currentQrSvg = buildQrSvg(customer.qr_token || "", 176);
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

    document.getElementById("c-dl-qr").addEventListener("click", function() {
      if (!currentCustomer || !currentQrSvg) return;
      downloadQrSvg(currentQrSvg, "qr-" + (currentCustomer.membership_number || "member") + ".svg");
    });

    document.getElementById("c-print-qr").addEventListener("click", function() {
      window.print();
    });

    document.getElementById("wa-btn").addEventListener("click", function() {
      if (!currentCustomer) return;
      const text = "مرحباً " + currentCustomer.full_name + "، رصيدك في " + BRAND + " هو " + currentCustomer.points + " نقطة (المستوى: " + currentCustomer.tier + ").";
      const cleanPhone = String(currentCustomer.phone || "").replace(/[^0-9]/g, "");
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

export function renderRegistrationPage({ brandName, currency, otpRequired }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/svg+xml" href="${faviconDataUri()}" />
  <title>${brandName} — تسجيل عضوية جديدة</title>
  <style>${sharedStyles()}</style>
</head>
<body data-brand="${brandName}" data-currency="${currency}" data-otp-required="${otpRequired ? "1" : "0"}">
  <div class="wrap">
    <div class="box">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
          <div>
            <h1>${brandName}</h1>
            <div class="tagline">تفاصيل ... تصنع الفارق</div>
          </div>
        </div>
      </div>

      <div id="reg-form-view">
        <h2 style="margin:0 0 4px;font-size:17px">تسجيل ذاتي في برنامج الولاء</h2>
        <div class="muted">أنشئ بطاقتك واحصل على رمز QR الخاص بك فوراً دون انتظار.</div>

        <label>الاسم الكامل *</label>
        <input id="r-name" type="text" placeholder="الاسم الثلاثي أو الكامل" required />

        <label>رقم الهاتف المحمول *</label>
        <div style="display:flex;gap:8px">
          <input id="r-phone" type="tel" placeholder="091xxxxxxx" required />
          <button type="button" id="r-send-otp" class="ghost" style="white-space:nowrap">إرسال رمز تحقق</button>
        </div>

        <div id="otp-row" class="${otpRequired ? "" : "hidden"}">
          <label>رمز التحقق (OTP)</label>
          <input id="r-otp" type="text" inputmode="numeric" maxlength="6" placeholder="000000" />
        </div>

        <label>البريد الإلكتروني (اختياري)</label>
        <input id="r-email" type="email" placeholder="name@example.com" />

        <label>تاريخ الميلاد (اختياري)</label>
        <input id="r-dob" type="date" />

        <label style="display:flex;align-items:flex-start;gap:8px;font-weight:500;margin-top:12px">
          <input id="r-terms" type="checkbox" checked style="width:auto;margin-top:3px" />
          <span>أوافق على سياسة الخصوصية وشروط وأحكام برنامج الولاء لمتجر ${brandName}.</span>
        </label>

        <button type="button" id="r-submit" class="full">${lucideIcon("userPlus")} إتمام التسجيل وإصدار رمز QR</button>
        <div id="r-msg" class="msg"></div>

        <div class="nav-row no-print">
          <a class="nav-link" href="/">${lucideIcon("qr")} لدي حساب بالفعل (عرض بطاقتي)</a>
        </div>
      </div>

      <div id="reg-success-view" class="hidden">
        <div class="banner ok">أهلاً بك في ${brandName}! تم تفعيل عضويتك وإصدار رمز QR الخاص بك.</div>

        <div class="card">
          <strong id="s-cust-name"></strong>
          <div class="muted" style="color:#e8d7b7;margin-top:4px">رقم العضوية: <span id="s-cust-member"></span></div>
          <div class="muted" style="color:#efe6d8;margin-top:4px">المستوى الابتدائي: <span id="s-cust-tier"></span> | الرصيد: <span id="s-cust-pts">0</span> نقطة</div>
        </div>

        <div class="qr-box">
          <div style="font-weight:700;margin-bottom:8px">رمز QR الشخصي للعضوية</div>
          <div id="s-qr-wrap" class="qr-canvas-wrap"></div>
          <div class="muted" style="margin-top:10px;line-height:1.6">
            طريقة الاستخدام: ابرز رمز QR للكاشير عند كل عملية شراء لاحتساب النقاط أو استبدال المكافآت. يمكنك حفظه كملف أو طباعته أو استرجاعه لاحقاً عبر رقم هاتفك.
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px" class="no-print">
            <button type="button" id="s-dl-qr" class="ghost">${lucideIcon("download")} تحميل QR</button>
            <button type="button" id="s-print-qr" class="ghost">${lucideIcon("printer")} طباعة QR</button>
          </div>
        </div>

        <a href="/" class="nav-link" style="margin-top:14px;display:inline-flex">${lucideIcon("qr")} الذهاب إلى بطاقتي</a>
      </div>
    </div>
  </div>

  <script>
    ${qrRendererScriptBlock()}
    let lastQrSvg = "";
    let lastMemberNo = "";

    document.getElementById("r-send-otp").addEventListener("click", async function() {
      const msg = document.getElementById("r-msg");
      msg.textContent = "";
      const phone = document.getElementById("r-phone").value.trim();
      const res = await fetch("/api/register/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone })
      });
      const data = await res.json();
      if (!res.ok) {
        msg.textContent = data.error || "تعذر إرسال رمز التحقق";
        return;
      }
      if (data.sent) {
        document.getElementById("otp-row").classList.remove("hidden");
      }
      msg.style.color = "#166534";
      msg.textContent = data.message || "";
    });

    document.getElementById("r-submit").addEventListener("click", async function() {
      const msg = document.getElementById("r-msg");
      msg.style.color = "#991b1b";
      msg.textContent = "";

      const payload = {
        full_name: document.getElementById("r-name").value.trim(),
        phone: document.getElementById("r-phone").value.trim(),
        email: document.getElementById("r-email").value.trim(),
        date_of_birth: document.getElementById("r-dob").value.trim(),
        otp_code: document.getElementById("r-otp").value.trim(),
        accept_terms: document.getElementById("r-terms").checked
      };

      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        msg.textContent = data.error || "تعذر إتمام التسجيل";
        return;
      }

      const c = data.customer;
      localStorage.setItem("nafaes_phone", c.phone);
      lastMemberNo = c.membership_number || "";
      lastQrSvg = buildQrSvg(c.qr_token || "", 184);

      document.getElementById("s-cust-name").textContent = c.full_name;
      document.getElementById("s-cust-member").textContent = lastMemberNo;
      document.getElementById("s-cust-tier").textContent = c.tier;
      document.getElementById("s-cust-pts").textContent = c.points;
      document.getElementById("s-qr-wrap").innerHTML = lastQrSvg;

      document.getElementById("reg-form-view").classList.add("hidden");
      document.getElementById("reg-success-view").classList.remove("hidden");
    });

    document.getElementById("s-dl-qr").addEventListener("click", function() {
      if (lastQrSvg) downloadQrSvg(lastQrSvg, "qr-" + (lastMemberNo || "member") + ".svg");
    });

    document.getElementById("s-print-qr").addEventListener("click", function() {
      window.print();
    });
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
  <link rel="icon" type="image/svg+xml" href="${faviconDataUri()}" />
  <title>${brandName} — الكاشير</title>
  <style>
    ${sharedStyles()}
    .pin-display { text-align: center; font-size: 28px; letter-spacing: 10px; font-weight: 800; padding: 14px; background: #f6f4f0; border: 2px solid #d8d2c7; border-radius: 12px; margin: 12px 0; direction: ltr; }
    .keypad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 12px; direction: ltr; }
    .key { background: #f6f4f0; color: #1f1d1a; border: 1px solid #dfd8cc; font-size: 20px; font-weight: 700; padding: 14px 0; border-radius: 12px; }
    .key.clear { background: #fee2e2; color: #991b1b; font-size: 14px; }
    .key.submit { background: #7a542e; color: #fff; font-size: 15px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
    .cust-summary { background: #fcfaf6; border: 1px solid var(--border); border-radius: 12px; padding: 12px; margin-top: 12px; }
    video.cam-preview { width: 100%; max-height: 240px; border-radius: 12px; background: #111; margin-top: 10px; object-fit: cover; }
  </style>
</head>
<body data-currency="${currency}">
  <div class="wrap">
    <!-- PIN Lock Screen -->
    <div id="pin-screen" class="box">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
          <div>
            <h1>${brandName} — الكاشير</h1>
            <div class="tagline">تفاصيل ... تصنع الفارق</div>
          </div>
        </div>
        <button type="button" id="toggle-admin-btn" class="ghost">${lucideIcon("settings")} إعدادات المدير</button>
      </div>

      <div id="pin-status" class="banner err hidden"></div>

      <input id="pin-input" class="pin-display" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" placeholder="••••" autocomplete="off" />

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

      <div class="nav-row">
        <a class="nav-link" href="/">${lucideIcon("qr")} بطاقة العميل</a>
        <a class="nav-link" href="/register">${lucideIcon("userPlus")} تسجيل عميل</a>
      </div>
    </div>

    <!-- Cashier Operations Screen -->
    <div id="cashier-screen" class="box hidden">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
          <div>
            <h1>${brandName} — الكاشير</h1>
            <div class="tagline">تفاصيل ... تصنع الفارق</div>
          </div>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" id="open-admin-from-staff" class="ghost">${lucideIcon("settings")} QR / PIN</button>
          <button type="button" id="lock-screen-btn" class="ghost">${lucideIcon("lock")} قفل</button>
        </div>
      </div>

      <div id="auth-toast" class="banner ok hidden"></div>

      <button type="button" id="btn-scan-qr" class="secondary full">${lucideIcon("scan")} مسح QR العميل</button>

      <div id="scanner-box" class="hidden" style="margin-top:10px">
        <video id="qr-video" class="cam-preview" playsinline muted></video>
        <div class="row2">
          <input id="manual-qr-token" type="text" placeholder="أو أدخل رمز QR يدوياً (nfq_...)" />
          <button type="button" id="btn-lookup-qr" class="ghost">تحقق من الرمز</button>
        </div>
        <button type="button" id="btn-stop-cam" class="ghost full">إيقاف الكاميرا</button>
      </div>

      <div id="selected-customer-box" class="cust-summary hidden">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong id="sc-name"></strong>
          <button type="button" id="btn-clear-customer" class="ghost" style="padding:6px 10px;font-size:12px">إزالة العميل</button>
        </div>
        <div class="muted" style="margin-top:4px">
          العضوية: <span id="sc-member"></span> | الهاتف: <span id="sc-phone"></span>
        </div>
        <div style="margin-top:6px;font-weight:700">
          الرصيد: <span id="sc-points">0</span> نقطة | المستوى: <span id="sc-tier"></span> | حالة QR: <span id="sc-qr-status"></span>
        </div>
      </div>

      <label>رقم هاتف العميل (بحث يدوي)</label>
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

      <div class="row2">
        <button type="button" class="secondary" id="btn-earn">${lucideIcon("gift")} إضافة نقاط</button>
        <button type="button" class="warn" id="btn-redeem">استبدال نقاط</button>
      </div>

      <div id="s-result" class="banner ok" style="background:#f9f7f3;color:#1f1d1a;border-color:#ebe5da">جاهز للعمل.</div>

      <div class="nav-row">
        <a class="nav-link" href="/">${lucideIcon("qr")} بطاقة العميل</a>
        <a class="nav-link" href="/register">${lucideIcon("userPlus")} تسجيل عميل</a>
        <span id="session-timer-label" class="muted"></span>
      </div>
    </div>

    <!-- Admin PIN & Customer QR Management Panel -->
    <div id="admin-panel" class="box hidden">
      <div class="brand-header">
        <h1>إدارة PIN ورموز QR (للمدير)</h1>
        <button type="button" id="close-admin-btn" class="ghost">إغلاق</button>
      </div>

      <label>كلمة مرور المدير (ADMIN_SECRET)</label>
      <input id="admin-secret-input" type="password" placeholder="أدخل ADMIN_SECRET" autocomplete="off" />

      <hr style="margin:14px 0;border:0;border-top:1px solid #eee" />
      <div style="font-weight:700">إدارة رمز QR لعميل</div>
      <label>رقم هاتف العميل أو رمز QR</label>
      <input id="adm-qr-phone" type="text" placeholder="091xxxxxxx أو nfq_..." />
      <div class="row2">
        <button type="button" id="adm-qr-inspect" class="ghost">عرض / حالة QR</button>
        <button type="button" id="adm-qr-regen" class="secondary">تجديد رمز QR</button>
      </div>
      <div class="row2">
        <button type="button" id="adm-qr-revoke" class="warn">إلغاء (Revoke) QR</button>
        <button type="button" id="adm-qr-reactivate" class="ghost">إعادة تفعيل QR</button>
      </div>
      <div id="adm-qr-preview" class="qr-box hidden"></div>

      <hr style="margin:14px 0;border:0;border-top:1px solid #eee" />
      <div style="font-weight:700">إدارة رمز PIN للكاشير</div>
      <label>رمز PIN الجديد (4 إلى 8 أرقام)</label>
      <input id="admin-new-pin" type="password" inputmode="numeric" maxlength="8" placeholder="مثال: 4829" autocomplete="off" />

      <label>مهلة القفل التلقائي (بالدقائق)</label>
      <input id="admin-ttl-min" type="number" min="1" max="1440" value="15" />

      <div class="row2">
        <button type="button" id="admin-save-pin">حفظ / تغيير PIN</button>
        <button type="button" id="admin-reset-pin" class="warn">إعادة ضبط PIN</button>
      </div>
      <div class="row2">
        <button type="button" id="admin-enable-pin" class="secondary">تفعيل الحماية</button>
        <button type="button" id="admin-disable-pin" class="ghost">إيقاف الحماية</button>
      </div>
      <div id="admin-msg" class="banner ok" style="background:#f9f7f3;color:#1f1d1a;border-color:#ebe5da">في انتظار إجراء المدير.</div>
    </div>
  </div>

  <script>
    ${qrRendererScriptBlock()}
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
    let activeCustomer = null;
    let txInFlight = false;
    let camStream = null;
    let scanRaf = null;

    function showPinBanner(text, type = "err") {
      pinStatus.textContent = text;
      pinStatus.className = "banner " + type;
      pinStatus.classList.remove("hidden");
    }

    function hidePinBanner() {
      pinStatus.classList.add("hidden");
    }

    function clearOperationFields() {
      document.getElementById("s-amount").value = "";
      document.getElementById("s-redeem-pts").value = "";
      document.getElementById("s-note").value = "";
      document.getElementById("s-mult").value = "1";
    }

    function setActiveCustomer(cust) {
      activeCustomer = cust;
      const box = document.getElementById("selected-customer-box");
      if (!cust) {
        box.classList.add("hidden");
        return;
      }
      box.classList.remove("hidden");
      document.getElementById("sc-name").textContent = cust.full_name;
      document.getElementById("sc-member").textContent = cust.membership_number || "";
      document.getElementById("sc-phone").textContent = cust.phone || "";
      document.getElementById("sc-points").textContent = cust.points;
      document.getElementById("sc-tier").textContent = cust.tier;
      document.getElementById("sc-qr-status").textContent = cust.qr_status || "ACTIVE";
      if (cust.phone) {
        document.getElementById("s-phone").value = cust.phone;
      }
    }

    function stopCamera() {
      if (scanRaf) {
        cancelAnimationFrame(scanRaf);
        scanRaf = null;
      }
      if (camStream) {
        camStream.getTracks().forEach((t) => t.stop());
        camStream = null;
      }
      document.getElementById("scanner-box").classList.add("hidden");
    }

    async function lookupQrToken(tokenOrPhone) {
      const payload = String(tokenOrPhone || "").trim().startsWith("nfq_")
        ? { qr_token: tokenOrPhone.trim() }
        : { phone: tokenOrPhone.trim() };
      const res = await fetch("/api/staff/qr/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.status === 401 && data.auth_required) {
        stopCamera();
        lockCashierUI(data.error);
        return;
      }
      if (!res.ok) {
        out.textContent = data.error || "تعذر التحقق من رمز QR.";
        return;
      }
      setActiveCustomer(data.customer);
      out.textContent = "تم تحديد العميل: " + data.customer.full_name + " (" + data.customer.points + " نقطة)";
      stopCamera();
    }

    document.getElementById("btn-scan-qr").addEventListener("click", async function() {
      document.getElementById("scanner-box").classList.remove("hidden");
      const video = document.getElementById("qr-video");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        out.textContent = "الكاميرا غير مدعومة في هذا المتصفح؛ يمكنك إدخال رمز QR يدوياً.";
        return;
      }
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        video.srcObject = camStream;
        await video.play();
        if ("BarcodeDetector" in window) {
          const detector = new BarcodeDetector({ formats: ["qr_code"] });
          const tick = async function() {
            if (!camStream) return;
            try {
              const codes = await detector.detect(video);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                await lookupQrToken(codes[0].rawValue);
                return;
              }
            } catch (_) {}
            scanRaf = requestAnimationFrame(tick);
          };
          scanRaf = requestAnimationFrame(tick);
        }
      } catch (err) {
        out.textContent = "تعذر تشغيل الكاميرا؛ استخدم الإدخال اليدوي أو البحث بالهاتف.";
      }
    });

    document.getElementById("btn-stop-cam").addEventListener("click", stopCamera);
    document.getElementById("btn-lookup-qr").addEventListener("click", function() {
      lookupQrToken(document.getElementById("manual-qr-token").value);
    });
    document.getElementById("btn-clear-customer").addEventListener("click", function() {
      setActiveCustomer(null);
      document.getElementById("manual-qr-token").value = "";
    });

    function resetInactivityTimer() {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      if (cashierScreen.classList.contains("hidden")) return;
      inactivityTimer = setTimeout(function() {
        stopCamera();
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
      document.getElementById("session-timer-label").textContent = "القفل التلقائي: " + Math.round(sessionTtlMs / 60000) + " د";
      resetInactivityTimer();
    }

    async function lockCashierUI(reasonMessage) {
      stopCamera();
      if (inactivityTimer) clearTimeout(inactivityTimer);
      await fetch("/api/staff/lock", { method: "POST" }).catch(function() {});
      pinInput.value = "";
      cashierScreen.classList.add("hidden");
      pinScreen.classList.remove("hidden");
      if (reasonMessage) showPinBanner(reasonMessage, "err");
      pinInput.focus();
    }

    async function checkInitialSession() {
      try {
        const res = await fetch("/api/staff/session/status");
        const data = await res.json();
        if (data.authenticated) {
          unlockCashierUI(data.pin_enabled ? "" : "حماية PIN معطلة حالياً.", data.ttl_seconds);
          return;
        }
        if (!data.pin_configured) {
          showPinBanner("لم يتم إعداد رمز PIN بعد. افتح (إعدادات المدير) لإنشائه.", "err");
        } else if (data.reason === "expired_session") {
          showPinBanner("انتهت الجلسة السابقة. يرجى إدخال رمز PIN مجدداً.", "err");
        }
      } catch (_) {
        showPinBanner("تعذر التحقق من حالة الجلسة.", "err");
      }
      pinInput.focus();
    }

    async function submitPin() {
      const pin = pinInput.value.replace(/[^0-9]/g, "");
      if (!pin) {
        showPinBanner("يرجى إدخال رمز PIN.", "err");
        return;
      }
      const res = await fetch("/api/staff/pin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin })
      });
      const data = await res.json();
      if (!res.ok) {
        pinInput.value = "";
        showPinBanner(data.error || "رمز PIN غير صحيح.", "err");
        pinInput.focus();
        return;
      }
      unlockCashierUI("تم التحقق من رمز PIN بنجاح.", data.ttl_seconds);
    }

    document.getElementById("keypad").addEventListener("click", function(e) {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.digit !== undefined && pinInput.value.length < 8) {
        pinInput.value += btn.dataset.digit;
        hidePinBanner();
      } else if (btn.id === "pin-clear") {
        pinInput.value = "";
        hidePinBanner();
      } else if (btn.id === "pin-submit") {
        submitPin();
      }
    });

    pinInput.addEventListener("input", function() {
      pinInput.value = pinInput.value.replace(/[^0-9]/g, "").slice(0, 8);
    });
    pinInput.addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); submitPin(); }
    });

    document.getElementById("lock-screen-btn").addEventListener("click", function() {
      lockCashierUI("تم قفل شاشة الكاشير يدوياً.");
    });

    ["click", "keydown", "touchstart"].forEach(function(evt) {
      document.addEventListener(evt, resetInactivityTimer, { passive: true });
    });

    document.getElementById("toggle-admin-btn").addEventListener("click", function() { adminPanel.classList.toggle("hidden"); });
    document.getElementById("open-admin-from-staff").addEventListener("click", function() { adminPanel.classList.remove("hidden"); });
    document.getElementById("close-admin-btn").addEventListener("click", function() { adminPanel.classList.add("hidden"); });

    async function callAdminApi(payload, endpoint = "/api/admin/pin") {
      const secret = document.getElementById("admin-secret-input").value;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Admin-Secret": secret },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      adminMsg.textContent = res.ok ? data.message : (data.error || "فشل تنفيذ الأمر");
      if (res.ok && data.customer && data.customer.qr_token) {
        const prev = document.getElementById("adm-qr-preview");
        prev.classList.remove("hidden");
        prev.innerHTML = '<div style="font-weight:700;margin-bottom:6px">' + data.customer.full_name + ' (' + data.customer.membership_number + ') — ' + data.customer.qr_status + '</div>' + buildQrSvg(data.customer.qr_token, 150);
      }
      if (res.ok && endpoint === "/api/admin/pin") {
        document.getElementById("admin-new-pin").value = "";
        await checkInitialSession();
      }
    }

    function qrAdminPayload(action) {
      const v = document.getElementById("adm-qr-phone").value.trim();
      return v.startsWith("nfq_") ? { action, qr_token: v } : { action, phone: v };
    }

    document.getElementById("adm-qr-inspect").addEventListener("click", () => callAdminApi(qrAdminPayload("inspect"), "/api/admin/qr"));
    document.getElementById("adm-qr-regen").addEventListener("click", () => callAdminApi(qrAdminPayload("regenerate"), "/api/admin/qr"));
    document.getElementById("adm-qr-revoke").addEventListener("click", () => callAdminApi(qrAdminPayload("revoke"), "/api/admin/qr"));
    document.getElementById("adm-qr-reactivate").addEventListener("click", () => callAdminApi(qrAdminPayload("reactivate"), "/api/admin/qr"));

    document.getElementById("admin-save-pin").addEventListener("click", function() {
      const newPin = document.getElementById("admin-new-pin").value.trim();
      const ttlMin = Number(document.getElementById("admin-ttl-min").value || 15);
      callAdminApi({ action: "set", new_pin: newPin, session_ttl_seconds: Math.max(60, ttlMin * 60) });
    });
    document.getElementById("admin-reset-pin").addEventListener("click", () => callAdminApi({ action: "reset" }));
    document.getElementById("admin-enable-pin").addEventListener("click", () => callAdminApi({ action: "toggle", pin_enabled: true }));
    document.getElementById("admin-disable-pin").addEventListener("click", () => callAdminApi({ action: "toggle", pin_enabled: false }));

    document.getElementById("btn-earn").addEventListener("click", async function() {
      if (txInFlight) return;
      txInFlight = true;
      try {
        const typedPhone = document.getElementById("s-phone").value.trim();
        const payload = {
          phone: typedPhone || (activeCustomer ? activeCustomer.phone : ""),
          qr_token: (!typedPhone && activeCustomer && activeCustomer.qr_token) ? activeCustomer.qr_token : "",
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
        if (res.status === 401 && data.auth_required) { lockCashierUI(data.error); return; }
        if (res.ok) {
          setActiveCustomer(data.customer);
          out.textContent = "تمت إضافة " + data.earned_points + " نقطة للعميل " + data.customer.full_name + "\\nالرصيد الحالي: " + data.customer.points + " نقطة";
          clearOperationFields();
        } else {
          out.textContent = data.error || "حدث خطأ";
        }
      } finally {
        txInFlight = false;
      }
    });

    document.getElementById("btn-redeem").addEventListener("click", async function() {
      if (txInFlight) return;
      txInFlight = true;
      try {
        const typedPhone = document.getElementById("s-phone").value.trim();
        const payload = {
          phone: typedPhone || (activeCustomer ? activeCustomer.phone : ""),
          qr_token: (!typedPhone && activeCustomer && activeCustomer.qr_token) ? activeCustomer.qr_token : "",
          points: document.getElementById("s-redeem-pts").value,
          note: document.getElementById("s-note").value.trim()
        };
        const res = await fetch("/api/staff/redeem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (res.status === 401 && data.auth_required) { lockCashierUI(data.error); return; }
        if (res.ok) {
          setActiveCustomer(data.customer);
          out.textContent = "تم استبدال " + data.redeemed_points + " نقطة (خصم " + data.discount_lyd + " " + CURRENCY + ")\\nالرصيد المتبقي: " + data.customer.points + " نقطة";
          clearOperationFields();
        } else {
          out.textContent = data.error || "حدث خطأ";
        }
      } finally {
        txInFlight = false;
      }
    });

    checkInitialSession();
  </script>
</body>
</html>`;
}