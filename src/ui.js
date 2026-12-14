function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sharedStyles() {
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
    .brand-logo-svg {
      width: 54px;
      height: 54px;
      flex: 0 0 auto;
      border-radius: 16px;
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
      .brand-logo-svg { width: 48px; height: 48px; }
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
    rotate: `<svg class="icon-svg" viewBox="0 0 24 24"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
  };
  return icons[name] || "";
}

export function qrEncoderScriptBlock() {
  return `
    function generateRealQrMatrix(text) {
      const VERSIONS = [
        { v: 1, size: 21, dataCw: 19, ecCw: 7, maxBytes: 17, align: [] },
        { v: 2, size: 25, dataCw: 34, ecCw: 10, maxBytes: 32, align: [6, 18] },
        { v: 3, size: 29, dataCw: 55, ecCw: 15, maxBytes: 53, align: [6, 22] },
        { v: 4, size: 33, dataCw: 80, ecCw: 20, maxBytes: 78, align: [6, 26] },
        { v: 5, size: 37, dataCw: 108, ecCw: 26, maxBytes: 106, align: [6, 30] },
      ];

      const rawBytes = Array.from(new TextEncoder().encode(String(text || "")));
      const spec = VERSIONS.find((item) => rawBytes.length <= item.maxBytes) || VERSIONS[VERSIONS.length - 1];
      const bytes = rawBytes.slice(0, spec.maxBytes);
      const N = spec.size;

      // Byte mode bit stream (ISO/IEC 18004)
      const dataBits = [];
      function pushBits(val, len) {
        for (let b = len - 1; b >= 0; b--) dataBits.push(((val >>> b) & 1) === 1);
      }
      pushBits(0b0100, 4);
      pushBits(bytes.length, 8);
      for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

      const maxDataBits = spec.dataCw * 8;
      const termLen = Math.min(4, maxDataBits - dataBits.length);
      for (let i = 0; i < termLen; i++) dataBits.push(false);
      while (dataBits.length % 8 !== 0) dataBits.push(false);

      const dataCw = [];
      for (let i = 0; i < dataBits.length; i += 8) {
        let byte = 0;
        for (let b = 0; b < 8; b++) {
          byte = (byte << 1) | (dataBits[i + b] ? 1 : 0);
        }
        dataCw.push(byte);
      }
      const padBytes = [0xec, 0x11];
      let pIdx = 0;
      while (dataCw.length < spec.dataCw) {
        dataCw.push(padBytes[pIdx % 2]);
        pIdx++;
      }

      // GF(256) with primitive polynomial 0x11d
      const exp = new Array(256);
      const log = new Array(256);
      let x = 1;
      for (let i = 0; i < 255; i++) {
        exp[i] = x;
        log[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
      }
      exp[255] = exp[0];

      function gfMul(a, b) {
        if (a === 0 || b === 0) return 0;
        return exp[(log[a] + log[b]) % 255];
      }

      let gen = [1];
      for (let i = 0; i < spec.ecCw; i++) {
        const next = new Array(gen.length + 1).fill(0);
        for (let j = 0; j < gen.length; j++) {
          next[j] ^= gen[j];
          next[j + 1] ^= gfMul(gen[j], exp[i]);
        }
        gen = next;
      }

      const ecc = new Array(spec.ecCw).fill(0);
      for (let i = 0; i < dataCw.length; i++) {
        const factor = dataCw[i] ^ ecc[0];
        for (let j = 0; j < spec.ecCw - 1; j++) ecc[j] = ecc[j + 1];
        ecc[spec.ecCw - 1] = 0;
        for (let j = 0; j < spec.ecCw; j++) {
          ecc[j] ^= gfMul(gen[j + 1], factor);
        }
      }

      const bits = [];
      dataCw.concat(ecc).forEach((cw) => {
        for (let b = 7; b >= 0; b--) bits.push(((cw >>> b) & 1) === 1);
      });

      const baseGrid = Array.from({ length: N }, () => Array(N).fill(false));
      const reserved = Array.from({ length: N }, () => Array(N).fill(false));

      function drawFinder(r0, c0) {
        for (let r = -1; r <= 7; r++) {
          for (let c = -1; c <= 7; c++) {
            const rr = r0 + r, cc = c0 + c;
            if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
            const border = r === -1 || r === 7 || c === -1 || c === 7;
            const outer = r === 0 || r === 6 || c === 0 || c === 6;
            const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
            baseGrid[rr][cc] = !border && (outer || inner);
            reserved[rr][cc] = true;
          }
        }
      }
      drawFinder(0, 0);
      drawFinder(0, N - 7);
      drawFinder(N - 7, 0);

      for (let i = 0; i < spec.align.length; i++) {
        for (let j = 0; j < spec.align.length; j++) {
          const cr = spec.align[i], cc = spec.align[j];
          if (reserved[cr][cc]) continue;
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              baseGrid[cr + dr][cc + dc] = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
              reserved[cr + dr][cc + dc] = true;
            }
          }
        }
      }

      for (let i = 8; i < N - 8; i++) {
        const val = i % 2 === 0;
        if (!reserved[6][i]) { baseGrid[6][i] = val; reserved[6][i] = true; }
        if (!reserved[i][6]) { baseGrid[i][6] = val; reserved[i][6] = true; }
      }

      // Dark module at (4*version + 9, 8)
      baseGrid[4 * spec.v + 9][8] = true;
      reserved[4 * spec.v + 9][8] = true;

      for (let i = 0; i < 9; i++) {
        reserved[8][i] = true;
        reserved[i][8] = true;
      }
      for (let i = 0; i < 8; i++) {
        reserved[8][N - 1 - i] = true;
        reserved[N - 1 - i][8] = true;
      }

      function computeFormatBits(mask) {
        const fmtData = (1 << 3) | mask; // EC Level L = 01
        let rem = fmtData << 10;
        const poly = 0x537;
        for (let bit = 14; bit >= 10; bit--) {
          if ((rem >>> bit) & 1) rem ^= poly << (bit - 10);
        }
        const raw = ((fmtData << 10) | rem) ^ 0x5412;
        const out = [];
        for (let i = 14; i >= 0; i--) out.push(((raw >>> i) & 1) === 1);
        return out;
      }

      function maskPredicate(mask, r, c) {
        switch (mask) {
          case 0: return (r + c) % 2 === 0;
          case 1: return r % 2 === 0;
          case 2: return c % 3 === 0;
          case 3: return (r + c) % 3 === 0;
          case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
          case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
          case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
          default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        }
      }

      function buildMaskedGrid(mask) {
        const g = baseGrid.map((row) => row.slice());
        let bitIdx = 0;
        let upward = true;
        for (let col = N - 1; col >= 1; col -= 2) {
          if (col === 6) col = 5;
          for (let step = 0; step < N; step++) {
            const row = upward ? (N - 1 - step) : step;
            for (let d = 0; d < 2; d++) {
              const c = col - d;
              if (!reserved[row][c]) {
                const rawBit = bitIdx < bits.length ? bits[bitIdx++] : false;
                g[row][c] = maskPredicate(mask, row, c) ? !rawBit : rawBit;
              }
            }
          }
          upward = !upward;
        }

        const fmtBits = computeFormatBits(mask);
        const tlCoords = [
          [8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],
          [7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]
        ];
        for (let i = 0; i < 15; i++) {
          g[tlCoords[i][0]][tlCoords[i][1]] = fmtBits[i];
        }
        for (let i = 0; i < 7; i++) {
          g[N - 1 - i][8] = fmtBits[i];
        }
        for (let i = 7; i < 15; i++) {
          g[8][N - 15 + i] = fmtBits[i];
        }
        return g;
      }

      function penaltyScore(g) {
        let score = 0;
        for (let r = 0; r < N; r++) {
          let runColor = g[r][0], runLen = 1;
          for (let c = 1; c < N; c++) {
            if (g[r][c] === runColor) {
              runLen++;
            } else {
              if (runLen >= 5) score += 3 + (runLen - 5);
              runColor = g[r][c];
              runLen = 1;
            }
          }
          if (runLen >= 5) score += 3 + (runLen - 5);
        }
        for (let c = 0; c < N; c++) {
          let runColor = g[0][c], runLen = 1;
          for (let r = 1; r < N; r++) {
            if (g[r][c] === runColor) {
              runLen++;
            } else {
              if (runLen >= 5) score += 3 + (runLen - 5);
              runColor = g[r][c];
              runLen = 1;
            }
          }
          if (runLen >= 5) score += 3 + (runLen - 5);
        }
        for (let r = 0; r < N - 1; r++) {
          for (let c = 0; c < N - 1; c++) {
            const v = g[r][c];
            if (v === g[r][c + 1] && v === g[r + 1][c] && v === g[r + 1][c + 1]) score += 3;
          }
        }
        const patA = [true, false, true, true, true, false, true, false, false, false, false];
        const patB = [false, false, false, false, true, false, true, true, true, false, true];
        for (let r = 0; r < N; r++) {
          for (let c = 0; c <= N - 11; c++) {
            let mA = true, mB = true;
            for (let k = 0; k < 11; k++) {
              if (g[r][c + k] !== patA[k]) mA = false;
              if (g[r][c + k] !== patB[k]) mB = false;
            }
            if (mA) score += 40;
            if (mB) score += 40;
          }
        }
        for (let c = 0; c < N; c++) {
          for (let r = 0; r <= N - 11; r++) {
            let mA = true, mB = true;
            for (let k = 0; k < 11; k++) {
              if (g[r + k][c] !== patA[k]) mA = false;
              if (g[r + k][c] !== patB[k]) mB = false;
            }
            if (mA) score += 40;
            if (mB) score += 40;
          }
        }
        let dark = 0;
        for (let r = 0; r < N; r++) {
          for (let c = 0; c < N; c++) if (g[r][c]) dark++;
        }
        const pct = (dark * 100) / (N * N);
        score += Math.floor(Math.abs(pct - 50) / 5) * 10;
        return score;
      }

      let bestGrid = null;
      let bestScore = Infinity;
      for (let m = 0; m < 8; m++) {
        const candidate = buildMaskedGrid(m);
        const s = penaltyScore(candidate);
        if (s < bestScore) {
          bestScore = s;
          bestGrid = candidate;
        }
      }

      return { grid: bestGrid, size: N };
    }

    function buildQrSvg(text, pxSize = 180) {
      const { grid, size } = generateRealQrMatrix(text);
      const pad = 4;
      const total = size + pad * 2;
      let rects = "";
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (grid[r][c]) {
            rects += '<rect x="' + (c + pad) + '" y="' + (r + pad) + '" width="1" height="1" fill="#1f1d1a"/>';
          }
        }
      }
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" width="' + pxSize + '" height="' + pxSize + '" shape-rendering="crispEdges"><rect width="' + total + '" height="' + total + '" fill="#ffffff"/>' + rects + '</svg>';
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

export function whatsappShareScriptBlock() {
  return `
    function formatWhatsAppPhone(rawPhone) {
      const ascii = String(rawPhone || "")
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
      let digits = ascii.replace(/[^0-9]/g, "");
      if (!digits) return null;
      if (digits.startsWith("00218") && digits.length >= 14) {
        digits = "218" + digits.slice(5);
      } else if (digits.startsWith("00")) {
        digits = digits.slice(2);
      } else if (/^0[29]\\d{8}$/.test(digits)) {
        digits = "218" + digits.slice(1);
      } else if (/^9\\d{8}$/.test(digits)) {
        digits = "218" + digits;
      }
      if (digits.startsWith("0") || digits.length < 8 || digits.length > 15) {
        return null;
      }
      return digits;
    }

    function buildWhatsAppLoyaltyMessage(customer, brandName) {
      return "مرحباً " + (customer.full_name || "") + "، رصيدك في " + (brandName || "") + " هو " + customer.points + " نقطة (المستوى: " + (customer.tier || "") + ").";
    }

    function shareCustomerViaWhatsApp(customer, brandName, onError) {
      if (!customer) {
        if (onError) onError("يرجى تحديد العميل أولاً.");
        return false;
      }
      const waPhone = formatWhatsAppPhone(customer.phone);
      if (!waPhone) {
        if (onError) onError("لا يمكن المشاركة عبر واتساب: رقم هاتف العميل غير صالح أو غير متوفر.");
        return false;
      }
      const text = buildWhatsAppLoyaltyMessage(customer, brandName);
      window.open("https://wa.me/" + waPhone + "?text=" + encodeURIComponent(text), "_blank", "noopener");
      return true;
    }
  `;
}

export function renderCustomerPage({ brandName, currency }) {
  const safeBrand = escapeHtml(brandName);
  const safeCurrency = escapeHtml(currency);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/svg+xml" href="${faviconDataUri()}" />
  <title>${safeBrand} — بطاقة الولاء</title>
  <style>${sharedStyles()}</style>
</head>
<body class="customer-page" data-brand="${safeBrand}" data-currency="${safeCurrency}">
  <div class="wrap">
    <div class="box">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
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

        <div class="nav-row no-print">
          <a class="nav-link" href="/register">${lucideIcon("userPlus")} تسجيل عميل جديد</a>
          <a class="nav-link" href="/staff">${lucideIcon("cart")} واجهة الكاشير</a>
        </div>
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

export function renderRegistrationPage({ brandName, currency }) {
  const safeBrand = escapeHtml(brandName);
  const safeCurrency = escapeHtml(currency);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/svg+xml" href="${faviconDataUri()}" />
  <title>${safeBrand} — تسجيل عضوية جديدة</title>
  <style>${sharedStyles()}</style>
</head>
<body class="registration-page" data-brand="${safeBrand}" data-currency="${safeCurrency}">
  <div class="wrap">
    <div class="box">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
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

        <button type="button" id="r-submit" class="full">${lucideIcon("userPlus")} إتمام التسجيل وإصدار رمز QR</button>
        <div id="r-msg" class="msg"></div>

        <div class="nav-row no-print">
          <a class="nav-link" href="/">${lucideIcon("qr")} لدي حساب بالفعل (عرض بطاقتي)</a>
        </div>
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
        <a href="/" class="nav-link" style="margin-top:14px;display:inline-flex">${lucideIcon("qr")} الذهاب إلى بطاقتي</a>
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
            accept_terms: document.getElementById("r-terms").checked
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { msg.textContent = data.error || "تعذر التسجيل"; return; }

        const c = data.customer;
        const phoneToStore = c.phone || submittedPhone;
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

export function renderStaffPage({ brandName, currency }) {
  const safeBrand = escapeHtml(brandName);
  const safeCurrency = escapeHtml(currency);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/svg+xml" href="${faviconDataUri()}" />
  <title>${safeBrand} — الكاشير</title>
  <style>
    ${sharedStyles()}
    .pin-display { text-align: center; font-size: 28px; letter-spacing: 10px; font-weight: 800; padding: 14px; background: #f6f4f0; border: 2px solid #d8d2c7; border-radius: 12px; margin: 12px 0; direction: ltr; }
    .keypad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 12px; direction: ltr; }
    .key { background: #f6f4f0; color: #1f1d1a; border: 1px solid #dfd8cc; font-size: 20px; font-weight: 700; padding: 14px 0; border-radius: 12px; }
    .key.clear { background: #fee2e2; color: #991b1b; font-size: 14px; }
    .key.submit { background: #7a542e; color: #fff; font-size: 15px; }
    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
    .row3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 10px; }
    .cust-summary { background: #fcfaf6; border: 1px solid var(--border); border-radius: 12px; padding: 12px; margin-top: 12px; }
    .scanner-frame-wrap { position: relative; margin-top: 10px; border-radius: 12px; overflow: hidden; background: #111; }
    video.cam-preview { width: 100%; max-height: 240px; display: block; object-fit: cover; }
    .reticle { position: absolute; inset: 18%; border: 2px solid #e8be6a; border-radius: 10px; pointer-events: none; box-shadow: 0 0 0 999px rgba(0,0,0,.28); }
  </style>
</head>
<body class="cashier-page" data-brand="${safeBrand}" data-currency="${safeCurrency}">
  <div class="wrap">
    <div id="pin-screen" class="box">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
          <div>
            <h1>${safeBrand} — الكاشير</h1>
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

    <div id="cashier-screen" class="box hidden">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoSvg()}
          <div>
            <h1>${safeBrand} — الكاشير</h1>
            <div class="tagline">تفاصيل ... تصنع الفارق</div>
          </div>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" id="open-admin-from-staff" class="ghost">${lucideIcon("settings")} إدارة</button>
          <button type="button" id="lock-screen-btn" class="ghost">${lucideIcon("lock")} قفل</button>
        </div>
      </div>

      <div id="auth-toast" class="banner ok hidden"></div>

      <button type="button" id="btn-scan-qr" class="secondary full">${lucideIcon("scan")} مسح QR العميل</button>

      <div id="scanner-box" class="hidden">
        <div id="cam-status" class="muted" style="margin-top:8px">جاري تهيئة الكاميرا...</div>
        <div class="scanner-frame-wrap">
          <video id="qr-video" class="cam-preview" playsinline muted></video>
          <div class="reticle"></div>
        </div>
        <div class="row3">
          <button type="button" id="btn-switch-cam" class="ghost">${lucideIcon("rotate")} تبديل الكاميرا</button>
          <button type="button" id="btn-torch" class="ghost">الفلاش</button>
          <button type="button" id="btn-stop-cam" class="ghost">إلغاء / إيقاف</button>
        </div>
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
          الرصيد: <span id="sc-points">0</span> نقطة | المستوى: <span id="sc-tier"></span> | QR: <span id="sc-qr-status"></span>
        </div>
        <div id="sc-tx-list" class="muted" style="margin-top:8px"></div>
        <button type="button" id="staff-wa-btn" class="secondary full no-print" style="margin-top:10px">${lucideIcon("gift")} مشاركة الرصيد عبر واتساب</button>
      </div>

      <label>بحث يدوي (هاتف / رقم عضوية ND-... / اسم / رمز QR)</label>
      <div style="display:flex;gap:8px">
        <input id="s-search" type="text" placeholder="091xxxxxxx أو ND-000001 أو nfq_..." />
        <button type="button" id="btn-search-customer" class="ghost" style="white-space:nowrap">بحث</button>
      </div>

      <label>قيمة الفاتورة (${safeCurrency}) — لإضافة النقاط</label>
      <input id="s-amount" type="number" step="0.01" min="0.01" placeholder="100" />

      <label>نوع احتساب النقاط</label>
      <select id="s-mult">
        <option value="1">نقاط عادية (1x)</option>
        <option value="2">نقاط مضاعفة (2x)</option>
      </select>

      <label>عدد النقاط — للاستبدال</label>
      <input id="s-redeem-pts" type="number" step="1" min="1" placeholder="50" />

      <label>ملاحظة العملية (اختياري)</label>
      <input id="s-note" type="text" placeholder="مثال: فاتورة #104" />

      <label>رقم عملية محدد للعكس (اختياري — اتركه فارغاً لعكس آخر عملية)</label>
      <input id="s-refund-tx-id" type="number" step="1" min="1" placeholder="مثال: 42" />

      <div class="row3">
        <button type="button" class="secondary" id="btn-earn">${lucideIcon("gift")} إضافة نقاط</button>
        <button type="button" class="warn" id="btn-redeem">استبدال نقاط</button>
        <button type="button" class="ghost" id="btn-refund">عكس / مرتجع</button>
      </div>

      <div id="s-result" class="banner neutral">جاهز للعمل.</div>

      <div class="nav-row">
        <a class="nav-link" href="/">${lucideIcon("qr")} بطاقة العميل</a>
        <a class="nav-link" href="/register">${lucideIcon("userPlus")} تسجيل عميل</a>
        <span id="session-timer-label" class="muted"></span>
      </div>
    </div>

    <div id="admin-panel" class="box hidden">
      <div class="brand-header">
        <h1>إدارة PIN ورموز QR (للمدير)</h1>
        <button type="button" id="close-admin-btn" class="ghost">إغلاق</button>
      </div>

      <label>كلمة مرور المدير (ADMIN_SECRET)</label>
      <input id="admin-secret-input" type="password" placeholder="أدخل ADMIN_SECRET" autocomplete="off" />

      <hr style="margin:14px 0;border:0;border-top:1px solid #eee" />
      <div style="font-weight:700">إدارة رمز QR لعميل</div>
      <label>رقم هاتف العميل أو عضويته أو رمز QR</label>
      <input id="adm-qr-query" type="text" placeholder="091xxxxxxx أو ND-000001 أو nfq_..." />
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
      <div id="admin-msg" class="banner neutral">في انتظار إجراء المدير.</div>
    </div>
  </div>

  <script>
    ${qrEncoderScriptBlock()}
    ${whatsappShareScriptBlock()}
    const BRAND = document.body.dataset.brand || "";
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
    let activeTransactions = [];
    let txInFlight = false;
    let scanProcessing = false;
    let camStream = null;
    let scanRaf = null;
    let facingMode = "environment";
    let torchOn = false;

    function setBanner(el, text, type = "neutral") {
      el.textContent = text;
      el.className = "banner " + type;
    }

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
      document.getElementById("s-refund-tx-id").value = "";
      document.getElementById("s-mult").value = "1";
    }

    function renderStaffTxList() {
      const wrap = document.getElementById("sc-tx-list");
      wrap.textContent = "";
      if (!activeTransactions || activeTransactions.length === 0) return;
      const reversedIds = new Set(
        activeTransactions
          .filter((t) => t && t.reference_tx_id)
          .map((t) => Number(t.reference_tx_id))
      );
      const title = document.createElement("div");
      title.textContent = "آخر العمليات (اضغط على رقم العملية لاختيارها للعكس):";
      wrap.appendChild(title);
      activeTransactions.slice(0, 6).forEach(function(tx) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "tx-chip";
        const sign = Number(tx.points_delta) > 0 ? "+" : "";
        const isReversed = reversedIds.has(Number(tx.id));
        chip.textContent = "#" + tx.id + " " + tx.tx_type + " (" + sign + tx.points_delta + ")" + (isReversed ? " [معكوسة]" : "");
        if ((tx.tx_type === "EARN" || tx.tx_type === "REDEEM") && !isReversed) {
          chip.addEventListener("click", function() {
            document.getElementById("s-refund-tx-id").value = String(tx.id);
          });
        } else {
          chip.disabled = true;
          chip.style.opacity = "0.65";
        }
        wrap.appendChild(chip);
      });
    }

    function setActiveCustomer(cust, txs) {
      activeCustomer = cust;
      const box = document.getElementById("selected-customer-box");
      if (!cust) {
        activeTransactions = [];
        box.classList.add("hidden");
        document.getElementById("sc-tx-list").textContent = "";
        return;
      }
      if (Array.isArray(txs)) {
        activeTransactions = txs.slice(0, 10);
      } else if (txs && typeof txs === "object") {
        activeTransactions = [txs].concat(activeTransactions).slice(0, 10);
      }
      box.classList.remove("hidden");
      document.getElementById("sc-name").textContent = cust.full_name;
      document.getElementById("sc-member").textContent = cust.membership_number || "";
      document.getElementById("sc-phone").textContent = cust.phone || "";
      document.getElementById("sc-points").textContent = cust.points;
      document.getElementById("sc-tier").textContent = cust.tier;
      document.getElementById("sc-qr-status").textContent = cust.qr_status || "ACTIVE";
      if (cust.phone) document.getElementById("s-search").value = cust.phone;
      renderStaffTxList();
    }

    function stopCamera() {
      if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = null; }
      if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
      torchOn = false;
      scanProcessing = false;
      document.getElementById("scanner-box").classList.add("hidden");
    }

    window.addEventListener("pagehide", stopCamera);

    async function identifyOnServer({ qr_token = "", query = "" }) {
      try {
        const res = await fetch("/api/staff/identify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ qr_token, query })
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 && data.auth_required) {
          stopCamera();
          lockCashierUI(data.error);
          return false;
        }
        if (!res.ok) {
          setBanner(out, data.error || "تعذر تحديد العميل.", "err");
          return false;
        }
        setActiveCustomer(data.customer, data.transactions || []);
        setBanner(out, "تم تحديد العميل: " + data.customer.full_name + " (" + data.customer.points + " نقطة)", "ok");
        return true;
      } catch (_) {
        setBanner(out, "تعذر الاتصال بالخادم أثناء البحث.", "err");
        return false;
      }
    }

    async function startCamera() {
      const camStatus = document.getElementById("cam-status");
      const video = document.getElementById("qr-video");
      document.getElementById("scanner-box").classList.remove("hidden");
      camStatus.textContent = "جاري طلب إذن الكاميرا وتهيئة البث...";

      if (camStream) {
        camStream.getTracks().forEach((t) => t.stop());
        camStream = null;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        camStatus.textContent = "المتصفح لا يدعم الوصول للكاميرا؛ استخدم البحث اليدوي بالهاتف أو رقم العضوية أو الرمز.";
        return;
      }

      try {
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
          });
        } catch (_) {
          camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        video.srcObject = camStream;
        await video.play();
        camStatus.textContent = "وجّه الكاميرا نحو رمز QR الخاص بالعميل...";

        let qrSupported = "BarcodeDetector" in window;
        if (qrSupported && typeof window.BarcodeDetector.getSupportedFormats === "function") {
          try {
            const formats = await window.BarcodeDetector.getSupportedFormats();
            qrSupported = Array.isArray(formats) && formats.includes("qr_code");
          } catch (_) {
            qrSupported = false;
          }
        }
        if (!qrSupported) {
          camStatus.textContent = "الكاميرا تعمل، لكن قارئ QR المدمج غير مدعوم في هذا المتصفح؛ استخدم البحث اليدوي أو قارئ QR خارجي.";
          return;
        }

        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const tick = async function() {
          if (!camStream || scanProcessing) return;
          if (video.readyState >= 2) {
            try {
              const codes = await detector.detect(video);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                scanProcessing = true;
                const rawVal = String(codes[0].rawValue).trim();
                const ok = await identifyOnServer(
                  rawVal.startsWith("nfq_") ? { qr_token: rawVal } : { query: rawVal }
                );
                stopCamera();
                if (!ok) scanProcessing = false;
                return;
              }
            } catch (_) {}
          }
          scanRaf = requestAnimationFrame(tick);
        };
        scanRaf = requestAnimationFrame(tick);
      } catch (err) {
        const denied = err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
        camStatus.textContent = denied
          ? "تم رفض إذن الكاميرا. يرجى السماح بالوصول للكاميرا من إعدادات المتصفح أو استخدام البحث اليدوي."
          : "تعذر تشغيل الكاميرا. يمكنك إعادة المحاولة أو استخدام البحث اليدوي.";
      }
    }

    document.getElementById("btn-scan-qr").addEventListener("click", startCamera);
    document.getElementById("btn-stop-cam").addEventListener("click", stopCamera);
    document.getElementById("btn-switch-cam").addEventListener("click", function() {
      facingMode = facingMode === "environment" ? "user" : "environment";
      startCamera();
    });
    document.getElementById("btn-torch").addEventListener("click", async function() {
      if (!camStream) return;
      const track = camStream.getVideoTracks()[0];
      if (!track || !track.getCapabilities) return;
      const caps = track.getCapabilities();
      if (!caps.torch) {
        document.getElementById("cam-status").textContent = "الفلاش غير مدعوم على هذه الكاميرا.";
        return;
      }
      torchOn = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: torchOn }] }).catch(() => {});
    });

    async function runCustomerSearch() {
      const q = document.getElementById("s-search").value.trim();
      await identifyOnServer(q.startsWith("nfq_") ? { qr_token: q } : { query: q });
    }

    document.getElementById("btn-search-customer").addEventListener("click", runCustomerSearch);
    document.getElementById("s-search").addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); runCustomerSearch(); }
    });

    document.getElementById("s-search").addEventListener("input", function() {
      if (activeCustomer && this.value.trim() !== activeCustomer.phone) {
        setActiveCustomer(null);
      }
    });

    document.getElementById("btn-clear-customer").addEventListener("click", function() {
      setActiveCustomer(null);
      document.getElementById("s-search").value = "";
    });

    document.getElementById("staff-wa-btn").addEventListener("click", function() {
      if (!activeCustomer) {
        setBanner(out, "يرجى تحديد العميل أولاً قبل المشاركة عبر واتساب.", "err");
        return;
      }
      const ok = shareCustomerViaWhatsApp(activeCustomer, BRAND, function(errMsg) {
        setBanner(out, errMsg, "err");
      });
      if (ok) {
        setBanner(out, "تم فتح واتساب لمشاركة رصيد العميل " + activeCustomer.full_name + ".", "ok");
      }
    });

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
        setTimeout(() => authToast.classList.add("hidden"), 4000);
      }
      document.getElementById("session-timer-label").textContent = "القفل التلقائي: " + Math.round(sessionTtlMs / 60000) + " د";
      resetInactivityTimer();
    }

    async function lockCashierUI(reasonMessage) {
      stopCamera();
      if (inactivityTimer) clearTimeout(inactivityTimer);
      setActiveCustomer(null);
      document.getElementById("s-search").value = "";
      clearOperationFields();
      await fetch("/api/staff/lock", { method: "POST" }).catch(() => {});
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
      if (!pin) { showPinBanner("يرجى إدخال رمز PIN.", "err"); return; }
      try {
        const res = await fetch("/api/staff/pin/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          pinInput.value = "";
          showPinBanner(data.error || "رمز PIN غير صحيح.", "err");
          pinInput.focus();
          return;
        }
        unlockCashierUI("تم التحقق من رمز PIN بنجاح.", data.ttl_seconds);
      } catch (_) {
        showPinBanner("تعذر الاتصال بالخادم.", "err");
      }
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

    document.getElementById("lock-screen-btn").addEventListener("click", () => lockCashierUI("تم قفل شاشة الكاشير يدوياً."));
    ["click", "keydown", "touchstart"].forEach((evt) => document.addEventListener(evt, resetInactivityTimer, { passive: true }));

    document.getElementById("toggle-admin-btn").addEventListener("click", () => adminPanel.classList.toggle("hidden"));
    document.getElementById("open-admin-from-staff").addEventListener("click", () => adminPanel.classList.remove("hidden"));
    document.getElementById("close-admin-btn").addEventListener("click", () => adminPanel.classList.add("hidden"));

    async function callAdminApi(payload, endpoint = "/api/admin/pin") {
      const secret = document.getElementById("admin-secret-input").value;
      if (!secret) {
        setBanner(adminMsg, "يرجى إدخال كلمة مرور المدير أولاً.", "err");
        return;
      }
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Admin-Secret": secret },
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        setBanner(adminMsg, res.ok ? (data.message || "تم التنفيذ.") : (data.error || "فشل تنفيذ الأمر"), res.ok ? "ok" : "err");
        if (res.ok && data.customer && data.customer.qr_token) {
          const prev = document.getElementById("adm-qr-preview");
          prev.classList.remove("hidden");
          prev.textContent = "";
          const header = document.createElement("div");
          header.style.fontWeight = "700";
          header.style.marginBottom = "6px";
          header.textContent = data.customer.full_name + " (" + data.customer.membership_number + ") — " + data.customer.qr_status;
          const qrWrap = document.createElement("div");
          qrWrap.className = "qr-canvas-wrap";
          qrWrap.innerHTML = buildQrSvg(data.customer.qr_token, 150);
          prev.appendChild(header);
          prev.appendChild(qrWrap);
        }
        if (res.ok && endpoint === "/api/admin/pin") {
          document.getElementById("admin-new-pin").value = "";
          await checkInitialSession();
        }
      } catch (_) {
        setBanner(adminMsg, "تعذر الاتصال بالخادم.", "err");
      }
    }

    function qrAdminPayload(action) {
      const v = document.getElementById("adm-qr-query").value.trim();
      return v.startsWith("nfq_") ? { action, qr_token: v } : { action, query: v };
    }

    document.getElementById("adm-qr-inspect").addEventListener("click", () => callAdminApi(qrAdminPayload("inspect"), "/api/admin/qr"));
    document.getElementById("adm-qr-query").addEventListener("keydown", function(e) {
      if (e.key === "Enter") { e.preventDefault(); callAdminApi(qrAdminPayload("inspect"), "/api/admin/qr"); }
    });
    document.getElementById("adm-qr-regen").addEventListener("click", () => callAdminApi(qrAdminPayload("regenerate"), "/api/admin/qr"));
    document.getElementById("adm-qr-revoke").addEventListener("click", () => callAdminApi(qrAdminPayload("revoke"), "/api/admin/qr"));
    document.getElementById("adm-qr-reactivate").addEventListener("click", () => callAdminApi(qrAdminPayload("reactivate"), "/api/admin/qr"));

    document.getElementById("admin-save-pin").addEventListener("click", function() {
      const newPin = document.getElementById("admin-new-pin").value.trim();
      if (!/^\\d{4,8}$/.test(newPin)) {
        setBanner(adminMsg, "يجب أن يتكون رمز PIN الجديد من 4 إلى 8 أرقام.", "err");
        return;
      }
      const ttlMin = Number(document.getElementById("admin-ttl-min").value || 15);
      callAdminApi({ action: "set", new_pin: newPin, session_ttl_seconds: Math.max(60, Math.round(ttlMin * 60)) });
    });
    document.getElementById("admin-reset-pin").addEventListener("click", () => callAdminApi({ action: "reset" }));
    document.getElementById("admin-enable-pin").addEventListener("click", () => callAdminApi({ action: "toggle", pin_enabled: true }));
    document.getElementById("admin-disable-pin").addEventListener("click", () => callAdminApi({ action: "toggle", pin_enabled: false }));

    function targetIdentityPayload() {
      if (activeCustomer && activeCustomer.qr_token) {
        return { qr_token: activeCustomer.qr_token };
      }
      const q = document.getElementById("s-search").value.trim();
      return q.startsWith("nfq_") ? { qr_token: q } : { query: q };
    }

    const pendingOperationMemory = Object.create(null);

    function makeOperationId() {
      if (crypto.randomUUID) return crypto.randomUUID();
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
      return hex.slice(0,8) + "-" + hex.slice(8,12) + "-" + hex.slice(12,16) +
        "-" + hex.slice(16,20) + "-" + hex.slice(20);
    }

    function getOperationId(kind, payload) {
      const fingerprint = JSON.stringify(payload);
      const storageKey = "nafaes_pending_operation_" + kind;
      try {
        const previous = JSON.parse(sessionStorage.getItem(storageKey) || "null");
        if (previous && previous.fingerprint === fingerprint && previous.id) {
          pendingOperationMemory[kind] = previous;
          return previous.id;
        }
      } catch (_) {
        const previous = pendingOperationMemory[kind];
        if (previous && previous.fingerprint === fingerprint && previous.id) return previous.id;
      }

      const previous = pendingOperationMemory[kind];
      if (previous && previous.fingerprint === fingerprint && previous.id) return previous.id;

      const value = { fingerprint, id: makeOperationId() };
      pendingOperationMemory[kind] = value;
      try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch (_) {}
      return value.id;
    }

    function clearOperationId(kind) {
      delete pendingOperationMemory[kind];
      try { sessionStorage.removeItem("nafaes_pending_operation_" + kind); } catch (_) {}
    }

    document.getElementById("btn-earn").addEventListener("click", async function() {
      if (txInFlight) return;
      txInFlight = true;
      try {
        const operationPayload = {
          ...targetIdentityPayload(),
          amount_lyd: document.getElementById("s-amount").value,
          multiplier: document.getElementById("s-mult").value,
          note: document.getElementById("s-note").value.trim()
        };
        operationPayload.operation_id = getOperationId("earn", operationPayload);
        const res = await fetch("/api/staff/earn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(operationPayload)
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 && data.auth_required) { lockCashierUI(data.error); return; }
        if (res.ok) {
          setActiveCustomer(data.customer, data.transaction);
          setBanner(
            out,
            "تمت إضافة " +
              data.earned_points +
              " نقطة للعميل " +
              data.customer.full_name +
              "\\nالرصيد الحالي: " +
              data.customer.points +
              " نقطة",
            "ok"
          );
          clearOperationId("earn");
          clearOperationFields();
        } else {
          setBanner(out, data.error || "حدث خطأ", "err");
        }
      } catch (_) {
        setBanner(out, "تعذر الاتصال بالخادم.", "err");
      } finally {
        txInFlight = false;
      }
    });

    document.getElementById("btn-redeem").addEventListener("click", async function() {
      if (txInFlight) return;
      txInFlight = true;
      try {
        const operationPayload = {
          ...targetIdentityPayload(),
          points: document.getElementById("s-redeem-pts").value,
          note: document.getElementById("s-note").value.trim()
        };
        operationPayload.operation_id = getOperationId("redeem", operationPayload);
        const res = await fetch("/api/staff/redeem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(operationPayload)
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 && data.auth_required) { lockCashierUI(data.error); return; }
        if (res.ok) {
          setActiveCustomer(data.customer, data.transaction);
          setBanner(
            out,
            "تم استبدال " +
              data.redeemed_points +
              " نقطة (خصم " +
              data.discount_lyd +
              " " +
              CURRENCY +
              ")\\nالرصيد المتبقي: " +
              data.customer.points +
              " نقطة",
            "ok"
          );
          clearOperationId("redeem");
          clearOperationFields();
        } else {
          setBanner(out, data.error || "حدث خطأ", "err");
        }
      } catch (_) {
        setBanner(out, "تعذر الاتصال بالخادم.", "err");
      } finally {
        txInFlight = false;
      }
    });

    document.getElementById("btn-refund").addEventListener("click", async function() {
      if (txInFlight) return;
      const txIdRaw = document.getElementById("s-refund-tx-id").value.trim();
      if (txIdRaw && !/^\\d+$/.test(txIdRaw)) {
        setBanner(out, "رقم العملية غير صالح.", "err");
        return;
      }
      const confirmLabel = txIdRaw ? ("عكس العملية #" + txIdRaw) : "عكس آخر عملية للعميل";
      if (!window.confirm("هل أنت متأكد من تنفيذ " + confirmLabel + "؟")) {
        return;
      }
      txInFlight = true;
      try {
        const noteField = document.getElementById("s-note").value.trim();
        const res = await fetch("/api/staff/refund", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...targetIdentityPayload(),
            transaction_id: txIdRaw ? Number(txIdRaw) : undefined,
            note: noteField
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 && data.auth_required) { lockCashierUI(data.error); return; }
        if (res.ok) {
          setActiveCustomer(data.customer, data.transaction);
          setBanner(
            out,
            "تم عكس العملية #" +
              data.reversed_tx_id +
              " (" +
              data.reversed_points +
              " نقطة)\\nالرصيد الحالي: " +
              data.customer.points +
              " نقطة",
            "ok"
          );
          clearOperationFields();
        } else {
          setBanner(out, data.error || "حدث خطأ", "err");
        }
      } catch (_) {
        setBanner(out, "تعذر الاتصال بالخادم.", "err");
      } finally {
        txInFlight = false;
      }
    });

    checkInitialSession();
  </script>
</body>
</html>`;
}