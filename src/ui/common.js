export function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function sharedStyles() {
  return `
    :root {
      color-scheme: light;
      --bg: #f5f1e9;
      --surface: #fffdf9;
      --surface-soft: #fbf8f2;
      --ink: #29231d;
      --muted: #766e64;
      --brand-dark: #251a12;
      --brand-gold: #8b6234;
      --brand-accent: #d8b875;
      --border: #e8dfd1;
      --ok-bg: #edf7ef;
      --ok-ink: #24613b;
      --err-bg: #fff0ee;
      --err-ink: #9b3028;
      --shadow: 0 18px 48px rgba(54, 39, 22, .08);
    }
    * { box-sizing: border-box; }
    html { min-height: 100%; background: var(--bg); }
    body {
      min-height: 100vh;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, Arial, sans-serif;
      background:
        radial-gradient(ellipse at 8% 0%, rgba(216,184,117,.18), transparent 34rem),
        linear-gradient(180deg, #f8f5ef 0%, var(--bg) 100%);
      color: var(--ink);
      margin: 0;
      padding: clamp(14px, 3vw, 34px);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    .wrap { width: 100%; max-width: 620px; margin: 0 auto; }
    .box {
      background: var(--surface);
      border: 1px solid rgba(222, 210, 192, .85);
      border-radius: 24px;
      padding: clamp(18px, 3vw, 30px);
      box-shadow: var(--shadow);
      margin: 0 auto 18px;
    }
    .brand-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding-bottom: 18px;
      margin-bottom: 22px;
      border-bottom: 1px solid var(--border);
    }
    .brand-identity { display: flex; align-items: center; gap: 13px; min-width: 0; }
    .brand-logo-image {
      width: 54px;
      height: 54px;
      flex: 0 0 auto;
      border-radius: 16px;
      object-fit: contain;
      object-position: center;
      background: #fff;
      border: 1px solid rgba(216, 184, 117, .4);
      box-shadow: 0 7px 18px rgba(37, 26, 18, .15);
    }
    h1 { margin: 0; font-size: clamp(19px, 3vw, 23px); line-height: 1.3; letter-spacing: -.3px; }
    h2 { color: var(--brand-dark); }
    h3 { color: var(--brand-dark); }
    .tagline { color: var(--brand-gold); font-size: 12px; font-weight: 700; margin-top: 4px; letter-spacing: .2px; }
    .muted { color: var(--muted); font-size: 13px; }
    label { display: block; font-size: 13px; margin: 15px 0 6px; font-weight: 700; color: #50473d; }
    input, select {
      display: block;
      width: 100%;
      min-height: 48px;
      box-sizing: border-box;
      padding: 11px 14px;
      border: 1px solid #ded5c8;
      border-radius: 12px;
      font: inherit;
      font-size: 14px;
      color: var(--ink);
      background: #fff;
      outline: none;
      transition: border-color .18s ease, box-shadow .18s ease, background .18s ease;
    }
    input::placeholder { color: #aaa196; }
    input:focus, select:focus {
      border-color: var(--brand-gold);
      box-shadow: 0 0 0 4px rgba(139, 98, 52, .12);
      background: #fffefa;
    }
    input[type="checkbox"] { accent-color: var(--brand-gold); }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 11px 15px;
      border: 1px solid transparent;
      border-radius: 12px;
      background: linear-gradient(135deg, #936b3c, #76502b);
      color: #fff;
      font: inherit;
      font-size: 13px;
      font-weight: 750;
      cursor: pointer;
      box-shadow: 0 5px 12px rgba(104, 71, 36, .13);
      transition: transform .16s ease, box-shadow .16s ease, filter .16s ease;
    }
    button:hover { transform: translateY(-1px); box-shadow: 0 8px 16px rgba(104, 71, 36, .18); filter: saturate(1.06); }
    button:active { transform: translateY(0); }
    button:focus-visible, a:focus-visible { outline: 3px solid rgba(139,98,52,.32); outline-offset: 3px; }
    button:disabled { opacity: .45; cursor: not-allowed; transform: none; box-shadow: none; }
    button.full { width: 100%; margin-top: 14px; min-height: 50px; }
    button.secondary { background: linear-gradient(135deg, #2e7550, #20583b); color: #fff; box-shadow: 0 5px 12px rgba(31, 91, 59, .13); }
    button.warn { background: linear-gradient(135deg, #b85a3a, #963b2e); color: #fff; }
    button.ghost { background: #f4efe6; color: #4a3928; border-color: #e6dccb; box-shadow: none; }
    button.ghost:hover { background: #eee5d7; box-shadow: 0 5px 12px rgba(54, 39, 22, .07); }
    .icon-svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 1.75; fill: none; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
    .card {
      position: relative;
      overflow: hidden;
      background: linear-gradient(130deg, #251a12 0%, #48301d 62%, #684a2c 100%);
      color: #fff;
      border-radius: 20px;
      padding: 24px;
      margin-top: 16px;
      border: 1px solid rgba(216, 184, 117, .42);
      box-shadow: 0 15px 30px rgba(37, 26, 18, .18);
    }
    .card::after {
      content: "";
      position: absolute;
      width: 210px;
      height: 210px;
      border: 1px solid rgba(232, 190, 106, .18);
      border-radius: 50%;
      inset: auto -100px -130px auto;
      box-shadow: 0 0 0 18px rgba(232,190,106,.035), 0 0 0 38px rgba(232,190,106,.025);
      pointer-events: none;
    }
    .pts { font-size: clamp(32px, 7vw, 42px); line-height: 1.2; font-weight: 850; letter-spacing: -.8px; margin: 12px 0 8px; font-variant-numeric: tabular-nums; }
    .bar-bg { background: rgba(255,255,255,.2); height: 9px; border-radius: 999px; overflow: hidden; margin-top: 10px; }
    .bar-fill { background: linear-gradient(90deg, #d7ad60, #f1d99d); height: 100%; width: 0%; border-radius: inherit; transition: width .3s ease; }
    .qr-box {
      margin-top: 18px;
      padding: 20px;
      border: 1px solid var(--border);
      border-radius: 18px;
      background: linear-gradient(180deg, #fffefa, #faf6ee);
      text-align: center;
    }
    .qr-canvas-wrap { display: inline-block; max-width: 100%; padding: 12px; background: #fff; border-radius: 14px; border: 1px solid #e5dfd5; box-shadow: 0 5px 18px rgba(42,32,20,.06); }
    .qr-canvas-wrap svg { display: block; max-width: 100%; height: auto; }
    .msg { margin-top: 10px; font-size: 13px; color: var(--err-ink); line-height: 1.6; }
    .banner { padding: 12px 14px; border-radius: 13px; font-size: 13px; margin-top: 12px; font-weight: 650; white-space: pre-line; line-height: 1.65; }
    .banner.ok { background: var(--ok-bg); color: var(--ok-ink); border: 1px solid #cce7d1; }
    .banner.err { background: var(--err-bg); color: var(--err-ink); border: 1px solid #f2d0ca; }
    .banner.neutral { background: #f7f3eb; color: #51483e; border: 1px solid #e9dfd0; }
    .tx { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 2px; border-bottom: 1px solid #eee8de; font-size: 13px; }
    .tx:last-child { border-bottom: 0; }
    .tx-chip { display: inline-flex; align-items: center; gap: 4px; background: #f1e9dc; color: var(--ink); border-radius: 8px; padding: 5px 9px; font-size: 12px; margin: 3px 0 0 4px; cursor: pointer; border: 0; font-weight: 700; box-shadow: none; }
    .nav-row { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border); font-size: 13px; }
    .nav-link { display: inline-flex; align-items: center; gap: 7px; color: var(--brand-gold); text-decoration: none; font-weight: 750; }
    .nav-link:hover { color: #56391d; text-decoration: underline; text-underline-offset: 3px; }
    .hidden { display: none !important; }
    .customer-page #card-section h3 { margin: 24px 0 8px; font-size: 15px; }
    .registration-page #reg-form-view h2 { font-size: 19px !important; margin-bottom: 5px !important; }
    .registration-page #r-terms { flex: 0 0 auto; width: 17px; height: 17px; }
    .registration-page #r-terms + span { line-height: 1.7; }
    .cashier-page .wrap { max-width: 1060px; }
    .cashier-page .box { padding: clamp(18px, 2.8vw, 30px); }
    .cashier-page #pin-screen { max-width: 540px; margin: 4vh auto 0; }
    .cashier-page #cashier-screen, .cashier-page #admin-panel { max-width: 1060px; }
    .cashier-page .pin-display { text-align: center; font-size: 28px; letter-spacing: 10px; font-weight: 850; padding: 16px; background: #fbf8f2; border: 1px solid #ded4c4; border-radius: 14px; margin: 16px 0; direction: ltr; min-height: 60px; }
    .cashier-page .keypad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 14px auto 0; max-width: 420px; direction: ltr; }
    .cashier-page .key { background: #f7f3eb; color: #3b3026; border: 1px solid #e2d9ca; font-size: 20px; font-weight: 800; padding: 14px 0; border-radius: 14px; min-height: 56px; box-shadow: none; }
    .cashier-page .key:hover { background: #eee5d7; box-shadow: none; }
    .cashier-page .key.clear { background: #fff0ee; color: #963b2e; border-color: #f1d3ce; font-size: 14px; }
    .cashier-page .key.submit { background: linear-gradient(135deg, #936b3c, #76502b); color: #fff; font-size: 15px; }
    .cashier-page .row2 { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 10px; margin-top: 12px; }
    .cashier-page .row3 { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 10px; margin-top: 14px; }
    .cashier-page .row3 button { min-height: 50px; }
    .cashier-page .cust-summary { background: #fbf8f2; border: 1px solid #e7ddce; border-radius: 17px; padding: 17px; margin: 15px 0; }
    .cashier-page .scanner-frame-wrap { position: relative; margin-top: 12px; border-radius: 18px; overflow: hidden; background: #17130f; border: 5px solid #f1e9dc; }
    .cashier-page video.cam-preview { width: 100%; max-height: 360px; display: block; object-fit: cover; }
    .cashier-page .reticle { position: absolute; inset: 18%; border: 2px solid #e8be6a; border-radius: 14px; pointer-events: none; box-shadow: 0 0 0 999px rgba(0,0,0,.28); }
    .cashier-page #s-result { padding: 14px 16px; }
    .cashier-page #s-search { flex: 1; min-width: 0; }
    .cashier-page #btn-search-customer { flex: 0 0 auto; }
    .cashier-page .brand-header { margin-bottom: 18px; }
    @media (max-width: 640px) {
      body { padding: 12px; }
      .box { border-radius: 19px; padding: 17px; }
      .brand-logo-image { width: 48px; height: 48px; }
      .brand-header { gap: 9px; }
      .cashier-page .row3 { grid-template-columns: 1fr; }
      .cashier-page .row2 { grid-template-columns: 1fr; }
      .cashier-page .brand-header { align-items: flex-start; }
      .cashier-page .brand-header > div:last-child { flex-wrap: wrap; justify-content: flex-end; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { scroll-behavior: auto !important; transition-duration: .01ms !important; animation-duration: .01ms !important; }
    }
    @media print {
      body { background: #fff; padding: 0; }
      .no-print { display: none !important; }
      .box { box-shadow: none; border: none; }
      .card { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      .qr-box { break-inside: avoid; }
    }
  `;
}

export function brandLogoImage() {
  return `<img class="brand-logo-image" src="/logo.jpg" alt="" width="54" height="54" decoding="async" />`;
}

export function lucideIcon(name) {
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
    rotate: `<svg class="icon-svg" viewBox="0 0 24 24"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
  };
  return icons[name] || "";
}


export function pwaHeadMarkup() {
  return `
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="stylesheet" href="/pwa.css" />
    <meta name="theme-color" content="#251a12" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="application-name" content="نفائس الدار" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <link rel="apple-touch-icon" href="/pwa-icon.svg" />
  `;
}

export function pwaRuntimeScript() {
  return '<script src="/pwa.js" defer></script>';
}
