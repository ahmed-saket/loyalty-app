function headMarkup(manifestHref) {
  return `
<link rel="manifest" href="${manifestHref}">
<meta name="theme-color" content="#251a12">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="نفائس الدار">
<link rel="icon" type="image/svg+xml" href="/pwa-icon.svg">
<link rel="apple-touch-icon" href="/logo.jpg">
`;
}

function bodyMarkup(audience) {
  const isCustomer = audience === "customer";
  const navigation = isCustomer
    ? `
  <a href="/" data-pwa-route="/" aria-label="بطاقة العميل"><span aria-hidden="true">▣</span><small>بطاقة العميل</small></a>
  <a href="/register" data-pwa-route="/register" aria-label="تسجيل عميل"><span aria-hidden="true">＋</span><small>التسجيل</small></a>`
    : `
  <a href="/internal/card" data-pwa-route="/internal/card" aria-label="بطاقات العملاء"><span aria-hidden="true">▣</span><small>البطاقات</small></a>
  <a href="/internal/register" data-pwa-route="/internal/register" aria-label="تسجيل عميل"><span aria-hidden="true">＋</span><small>التسجيل</small></a>
  <a href="/staff" data-pwa-route="/staff" aria-label="واجهة الكاشير"><span aria-hidden="true">▤</span><small>الكاشير</small></a>
  <a href="/manager" data-pwa-route="/manager" aria-label="لوحة المدير"><span aria-hidden="true">⚙</span><small>المدير</small></a>`;
  const columnCount = isCustomer ? 2 : 4;
  const dockWidth = isCustomer ? "440px" : "680px";
  const navigationLabel = isCustomer
    ? "التنقل بين بطاقة العميل والتسجيل"
    : "التنقل بين أقسام التطبيق";

  return `
<nav class="pwa-dock" aria-label="${navigationLabel}">
${navigation}
</nav>
<button id="pwa-install-button" class="pwa-install-button" type="button">تثبيت التطبيق</button>
<style data-pwa-styles>
  body { padding-bottom: 112px !important; }
  .pwa-dock {
    position: fixed; z-index: 1000; left: 50%;
    bottom: calc(10px + env(safe-area-inset-bottom));
    transform: translateX(-50%); width: min(${dockWidth}, calc(100% - 20px));
    display: grid; grid-template-columns: repeat(${columnCount}, minmax(0, 1fr)); gap: 4px;
    padding: 8px; border: 1px solid rgba(139, 98, 52, .2); border-radius: 19px;
    background: rgba(255, 253, 249, .96); box-shadow: 0 10px 32px rgba(37, 26, 18, .18);
    backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  }
  .pwa-dock a {
    min-width: 0; min-height: 52px; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 2px; border-radius: 12px;
    color: #655544; text-decoration: none; font-weight: 700;
  }
  .pwa-dock a > span { font-size: 19px; line-height: 1.1; }
  .pwa-dock a small { font-size: 10px; white-space: nowrap; }
  .pwa-dock a[aria-current="page"] { color: #fff; background: linear-gradient(135deg, #936b3c, #76502b); }
  .pwa-install-button {
    position: fixed; z-index: 1001; inset-inline-end: max(14px, env(safe-area-inset-right));
    bottom: calc(82px + env(safe-area-inset-bottom)); min-height: 40px; padding: 8px 13px;
    border: 1px solid rgba(255,255,255,.35); border-radius: 999px;
    background: #251a12; color: #fff; font: inherit; font-size: 12px; font-weight: 800;
    box-shadow: 0 6px 18px rgba(37, 26, 18, .2); cursor: pointer;
  }
  .pwa-install-button:focus-visible, .pwa-dock a:focus-visible { outline: 3px solid #d8b875; outline-offset: 3px; }
  @media (min-width: 900px) { .pwa-dock { bottom: 16px; } .pwa-install-button { bottom: 90px; } }
  @media (max-width: 380px) {
    .pwa-dock { width: calc(100% - 12px); gap: 2px; padding: 6px; }
    .pwa-dock a { min-height: 48px; }
    .pwa-dock a small { font-size: 9px; }
  }
  @media (prefers-reduced-motion: reduce) { .pwa-dock, .pwa-install-button { transition: none !important; } }
</style>
<script data-pwa-runtime>
(() => {
  const installButton = document.getElementById("pwa-install-button");
  const path = window.location.pathname;
  const currentPath = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  document.querySelectorAll("[data-pwa-route]").forEach((link) => {
    const route = link.getAttribute("data-pwa-route");
    if (route === currentPath) link.setAttribute("aria-current", "page");
  });

  if ("serviceWorker" in navigator &&
      (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    }, { once: true });
  }

  let installPrompt = null;
  const isInstalled = () =>
    window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (isInstalled()) installButton.hidden = true;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
  });

  installButton.addEventListener("click", async () => {
    if (!installPrompt) {
      const userAgent = navigator.userAgent || "";
      const isAppleTablet = /iPad|iPhone|iPod/.test(userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      let instructions;
      if (isAppleTablet) {
        instructions = "على iPad: افتح الصفحة في Safari، اضغط زر المشاركة، ثم اختر «إضافة إلى الشاشة الرئيسية».";
      } else if (/Android/i.test(userAgent)) {
        instructions = "على Android: افتح قائمة Chrome واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».";
      } else if (/Windows/i.test(userAgent)) {
        instructions = "على Windows: افتح قائمة Chrome أو Edge واختر «تثبيت التطبيق» أو «Apps > Install this site as an app».";
      } else {
        instructions = "افتح قائمة المتصفح وابحث عن «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».";
      }
      window.alert(instructions);
      return;
    }
    const promptEvent = installPrompt;
    installPrompt = null;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice && choice.outcome === "accepted") installButton.hidden = true;
  });

  window.addEventListener("appinstalled", () => {
    installButton.hidden = true;
    installPrompt = null;
  });
})();
</script>
`;
}

export function withPwaShell(html, options = {}) {
  const audience = options?.audience === "customer" ? "customer" : "internal";
  const manifestHref = audience === "customer"
    ? "/customer-manifest.webmanifest"
    : "/manifest.webmanifest";
  let output = String(html ?? "");

  if (!output.includes(`rel="manifest" href="${manifestHref}"`)) {
    output = output.replace("</head>", headMarkup(manifestHref) + "\n</head>");
  }
  if (!output.includes("data-pwa-runtime")) {
    output = output.replace("</body>", bodyMarkup(audience) + "\n</body>");
  }
  return output;
}
