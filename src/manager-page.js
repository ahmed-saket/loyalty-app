export function renderManagerPage(currency, timeZone) {
  const safeCurrency = JSON.stringify(String(currency || "د.ل")).replace(/</g, "\\u003c");
  const safeTimeZone = JSON.stringify(String(timeZone || "Africa/Tripoli")).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>لوحة المدير – نفائس الدار</title>
<style>
:root{color-scheme:light;--bg:#f5f1e9;--surface:#fffdf9;--ink:#29231d;--muted:#766e64;--dark:#251a12;--gold:#8b6234;--gold-soft:#d8b875;--border:#e8dfd1;--shadow:0 16px 42px rgba(54,39,22,.08);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 8% 0%,rgba(216,184,117,.18),transparent 34rem),linear-gradient(180deg,#f8f5ef 0%,var(--bg) 100%);color:var(--ink);line-height:1.6;-webkit-font-smoothing:antialiased}
header{position:relative;background:linear-gradient(110deg,#251a12,#49311d 70%,#63472a);color:#f0d99f;padding:13px clamp(16px,3vw,34px);display:flex;gap:13px;align-items:center;box-shadow:0 8px 24px rgba(37,26,18,.16)}
header img{width:48px;height:48px;object-fit:contain;background:#fff;border-radius:15px;border:1px solid rgba(216,184,117,.55)}
header b{font-size:17px}
header button{margin-inline-start:auto}
main,#login{width:min(1320px,calc(100% - 32px));margin:24px auto}
#login{max-width:490px;margin:7vh auto 16px;padding:24px;background:var(--surface);border:1px solid var(--border);border-radius:22px;box-shadow:var(--shadow);display:flex;align-items:center;gap:10px}
#login input{flex:1;min-width:0}
#msg{min-height:24px;margin:4px auto 14px;padding:0 16px;color:#9b3028;font-size:13px}
input,select,button{font:inherit;min-height:42px;padding:9px 12px;border:1px solid #ded5c8;border-radius:11px;background:#fff;color:var(--ink)}
input:focus,select:focus,button:focus-visible{outline:3px solid rgba(139,98,52,.25);outline-offset:1px;border-color:var(--gold)}
input::placeholder{color:#aaa196}
button{cursor:pointer;background:linear-gradient(135deg,#936b3c,#76502b);border-color:transparent;color:#fff;font-weight:750;font-size:13px;box-shadow:0 5px 12px rgba(104,71,36,.12)}
button:hover:not(:disabled){filter:saturate(1.06);transform:translateY(-1px)}
button:disabled{opacity:.45;cursor:not-allowed;box-shadow:none;transform:none}
button.secondary{background:#f1e9dc;color:#604528;border:1px solid #e5d8c4;box-shadow:none}
#app{padding:clamp(15px,2.2vw,28px);background:var(--surface);border:1px solid var(--border);border-radius:22px;box-shadow:var(--shadow)}
.toolbar,.bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0 14px}
.toolbar label,.bar label{font-size:12px;font-weight:700;color:var(--muted)}
.toolbar input,.bar input{min-width:145px}
#period{display:inline-flex;margin:3px 0 10px;padding:7px 11px;border-radius:999px;background:#f3ede2;color:#62513c;font-size:12px;font-weight:700}
.tabs{display:flex;gap:7px;flex-wrap:wrap;margin:13px 0 18px;padding:7px;background:#f4eee4;border:1px solid var(--border);border-radius:15px}
.tabs button{background:transparent;color:#68563f;box-shadow:none;border:1px solid transparent}
.tabs button[aria-selected="true"]{background:#fff;color:#392819;border-color:#e6d9c6;box-shadow:0 3px 9px rgba(54,39,22,.07)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));gap:11px;margin:14px 0 23px}
.kpi{min-width:0;min-height:100px;background:linear-gradient(145deg,#fff,#fbf7ef);border:1px solid var(--border);border-radius:15px;padding:13px;color:var(--muted);font-size:12px;font-weight:650;box-shadow:0 5px 15px rgba(54,39,22,.035)}
.kpi b{display:block;max-width:100%;margin-top:6px;color:var(--dark);font-size:clamp(14px,2vw,22px);font-weight:850;line-height:1.35;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;word-break:break-word}
.kpi small{display:block;margin-top:4px;font-size:10px;font-weight:500;color:#877d70}
.section-note{font-size:12px;color:var(--muted);margin:0 0 12px}
h2{font-size:19px;color:var(--dark);margin:9px 0}
h3{font-size:16px;color:var(--dark);margin:22px 0 10px}
.chart-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:12px;margin:12px 0 22px}
.chart-card{min-width:0;border:1px solid var(--border);border-radius:15px;padding:13px;background:#fff}
.chart-card h3{margin:0 0 8px;font-size:14px}
.chart-card svg{display:block;width:100%;height:auto;overflow:visible}
.chart-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--muted);margin:7px 0}
.legend-dot{display:inline-block;width:9px;height:9px;border-radius:3px;margin-inline-end:4px}
.chart-summary{display:flex;gap:10px;flex-wrap:wrap;color:var(--muted);font-size:10px;margin-top:5px}
.chart-summary>span{min-width:0;overflow-wrap:anywhere}
.onboarding-card{margin:18px 0;padding:clamp(20px,4vw,36px);border:1px solid var(--border);border-radius:18px;background:linear-gradient(145deg,#fff,#fbf5e9);text-align:center}
.onboarding-card h3{margin:8px 0;font-size:20px}
.onboarding-card p{max-width:620px;margin:8px auto 18px;color:var(--muted);font-size:13px}
.onboarding-card button{min-width:min(100%,220px)}
.chart-empty{display:flex;min-height:120px;flex-direction:column;justify-content:center}
.chart-empty p{margin:6px 0;color:var(--muted);font-size:12px}
details{margin-top:9px;font-size:11px;color:var(--muted)}details summary{cursor:pointer;font-weight:750}
.wrap{width:100%;overflow:auto;border:1px solid var(--border);border-radius:14px;background:#fff}
table{width:100%;min-width:850px;border-collapse:separate;border-spacing:0;background:#fff;font-size:12px}
th,td{padding:11px 10px;border-bottom:1px solid #eee8de;text-align:start;white-space:nowrap;vertical-align:middle}
th{position:sticky;top:0;background:#f5efe4;color:#5d4a33;font-size:11px;font-weight:800;z-index:1}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover{background:#fdfaf5}
td button{min-height:31px;padding:5px 9px;border-radius:8px;box-shadow:none;background:#f1e9dc;color:#604528;border:1px solid #e5d8c4}
#info,.muted{color:var(--muted);font-size:12px;font-weight:650}
.pager{display:flex;gap:9px;align-items:center;justify-content:flex-start;flex-wrap:wrap;margin:12px 0}
[hidden]{display:none!important}
dialog{width:min(980px,calc(100% - 28px));max-height:88vh;overflow:auto;background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:20px;padding:22px;box-shadow:0 24px 70px rgba(0,0,0,.25)}
dialog::backdrop{background:rgba(32,24,17,.52);backdrop-filter:blur(3px)}
dialog h3{margin:6px 0 12px;font-size:19px}
.profile-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:9px;margin:12px 0}
.profile-grid div{min-width:0;border:1px solid var(--border);border-radius:11px;padding:10px;background:#fff;font-size:12px;color:var(--muted)}
.profile-grid b{display:block;max-width:100%;color:var(--dark);font-size:14px;overflow-wrap:anywhere;word-break:break-word}
.integrity-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:10px;margin:12px 0}
.integrity-summary div{min-width:0;border:1px solid var(--border);border-radius:12px;padding:13px;background:#fff}
.integrity-summary b{display:block;max-width:100%;font-size:22px;color:var(--dark);overflow-wrap:anywhere;word-break:break-word}
.status-ok{color:#2e6b42;font-weight:800}.status-warning{color:#a45b20;font-weight:800}
.report-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin:14px 0}
.report-actions button{min-height:58px;text-align:start}
@media(max-width:700px){
 header{padding:11px 14px}header b{font-size:15px}header img{width:42px;height:42px}
 main,#login{width:calc(100% - 24px)}#login{margin:5vh auto 14px;padding:18px;flex-direction:column;align-items:stretch}
 #app{padding:13px;border-radius:17px}.toolbar,.bar{align-items:stretch}.toolbar input,.toolbar select,.toolbar button,.bar input,.bar select,.bar button{width:100%;min-width:0}
 .kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.kpi{min-width:0;min-height:83px;padding:10px}.kpi b{font-size:clamp(14px,4vw,16px)}
 .tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.tabs button{width:100%}
 dialog{padding:14px}
}
@media(max-width:380px){.kpis{grid-template-columns:1fr}}
@media print{
 body{background:#fff}header button,.tabs,.toolbar button,.bar button,#login,#msg,.no-print{display:none!important}
 main,#app{width:100%;margin:0;padding:0;border:0;box-shadow:none}
 #app{display:block!important}.manager-section[hidden]{display:none!important}
 .wrap{overflow:visible;border:0}table{min-width:0;font-size:9px}th,td{white-space:normal;padding:5px 3px;font-size:9px}
 .chart-grid{display:block}.chart-card{break-inside:avoid;margin-bottom:12px}
 dialog{position:static;border:0;width:100%;max-height:none;box-shadow:none;display:block}
 body:has(dialog[open]) main{display:none}body:has(dialog[open]) dialog[open]{display:block}
}
</style>
</head>
<body class="manager-page">
<header><img src="/logo.jpg" alt="" width="48" height="48" decoding="async"><b>نفائس الدار – لوحة المدير</b><button id="out" class="secondary" hidden>خروج</button></header>
<form id="login"><input id="pw" type="password" placeholder="كلمة مرور المدير" autocomplete="current-password" required><button id="login-submit">دخول</button></form>
<p id="msg" role="alert" aria-live="polite" style="text-align:center"></p>
<main id="app" hidden>
  <div class="toolbar">
    <label for="preset">الفترة</label>
    <select id="preset">
      <option value="month">الشهر الحالي</option><option value="today">اليوم</option>
      <option value="yesterday">أمس</option><option value="7">آخر 7 أيام</option>
      <option value="30">آخر 30 يوماً</option><option value="previous">الشهر السابق</option>
      <option value="custom">فترة مخصصة</option>
    </select>
    <label for="from">من</label><input id="from" type="date">
    <label for="to">إلى</label><input id="to" type="date">
    <button id="print" class="secondary" type="button">طباعة / PDF</button>
  </div>
  <p id="period"></p>
  <nav class="tabs" role="tablist" aria-label="أقسام لوحة المدير">
    <button type="button" role="tab" data-tab="overview" aria-selected="true">نظرة عامة</button>
    <button type="button" role="tab" data-tab="transactions" aria-selected="false">سجل العمليات</button>
    <button type="button" role="tab" data-tab="customers" aria-selected="false">العملاء</button>
    <button type="button" role="tab" data-tab="integrity" aria-selected="false">سلامة البيانات</button>
    <button type="button" role="tab" data-tab="reports" aria-selected="false">التقارير والتصدير</button>
    <button type="button" role="tab" data-tab="engagement" aria-selected="false">التفاعل والإشعارات</button>
  </nav>

  <section id="section-overview" class="manager-section">
    <h2>ملخص النشاط التجاري والولاء</h2>
    <p class="section-note">تُعرض مؤشرات المشتريات والاستبدال خلال الفترة المحددة. إجمالي العملاء والنقاط الحالية ومتوسط الإنفاق وتوزيع الفئات هي لقطات حالية لجميع السجلات.</p>
    <div id="overview-empty" class="onboarding-card" hidden aria-live="polite"></div>
    <div id="overview-content">
      <div class="kpis" id="kpis" aria-live="polite"></div>
      <h3>الاتجاهات والتحليلات</h3>
      <div class="chart-grid" id="charts"></div>
      <p id="trend-summary" class="section-note"></p>
    </div>
  </section>

  <section id="section-transactions" class="manager-section" hidden>
    <h2>سجل العمليات – للقراءة فقط</h2>
    <p class="section-note">كل عملية مرتجع مرتبطة بالعملية الأصلية. لا تُمكّن هذه الشاشة تعديل العمليات أو حذفها.</p>
    <div class="bar">
      <label for="tx-from">من</label><input id="tx-from" type="date">
      <label for="tx-to">إلى</label><input id="tx-to" type="date">
      <select id="tx-type"><option value="">كل الأنواع</option><option value="EARN">شراء (EARN)</option><option value="REDEEM">استبدال (REDEEM)</option><option value="REFUND">مرتجع (REFUND)</option></select>
      <input id="tx-search" placeholder="اسم العميل أو الهاتف">
      <input id="tx-customer" inputmode="numeric" placeholder="رقم العميل">
      <input id="tx-id" inputmode="numeric" placeholder="رقم العملية">
      <input id="tx-original" inputmode="numeric" placeholder="العملية الأصلية">
      <button id="tx-apply" type="button">تطبيق الفلاتر</button>
    </div>
    <div class="integrity-summary" id="tx-totals"></div>
    <div class="wrap"><table id="transactions"></table></div>
    <div class="pager"><button id="tx-prev" class="secondary" type="button">السابق</button><span id="tx-info" class="muted"></span><button id="tx-next" class="secondary" type="button">التالي</button></div>
  </section>

  <section id="section-customers" class="manager-section" hidden>
    <h2>إدارة العملاء</h2>
    <div class="bar">
      <input id="search" placeholder="ابحث بالاسم أو الهاتف">
      <select id="tier"><option value="">كل المستويات</option><option>برونزي</option><option>فضي</option><option>ذهبي</option></select>
      <select id="sort"><option value="created">الأحدث تسجيلاً</option><option value="spent">الأعلى إنفاقاً</option><option value="points">الأكثر نقاطاً</option><option value="activity">آخر نشاط</option></select>
      <button id="customer-apply" type="button">بحث</button>
    </div>
    <div class="wrap"><table id="list"></table></div>
    <div class="pager"><button id="prev" class="secondary" type="button">السابق</button><span id="info" class="muted"></span><button id="next" class="secondary" type="button">التالي</button></div>
  </section>

  <section id="section-integrity" class="manager-section" hidden>
    <h2>مراقبة سلامة البيانات</h2>
    <p class="section-note">الفحص ينفّذ استعلامات قراءة فقط عند طلب المدير. لا يتم تعديل النقاط أو الإنفاق أو مستوى الولاء أو سجل العمليات تلقائياً.</p>
    <button id="run-integrity" type="button">تشغيل فحص سلامة البيانات</button>
    <p id="integrity-status" class="section-note" aria-live="polite">لم يتم تشغيل الفحص في هذه الجلسة.</p>
    <div id="integrity-results"></div>
  </section>

  <section id="section-reports" class="manager-section" hidden>
    <h2>التقارير والتصدير</h2>
    <p class="section-note">تُطبّق فلاتر الفترة الحالية أو فلاتر السجل عند تصدير العمليات. الحد الأقصى للتصدير الواحد 5,000 صف لمنع تحميل مجموعات غير محدودة في ذاكرة Worker.</p>
    <div class="report-actions">
      <button type="button" data-export="customers">تصدير تقرير العملاء CSV</button>
      <button type="button" data-export="transactions">تصدير سجل العمليات CSV</button>
      <button type="button" data-export="financial">تصدير ملخص النشاط المالي CSV</button>
      <button type="button" data-export="loyalty">تصدير ملخص نشاط الولاء CSV</button>
      <button type="button" data-export="tiers">تصدير توزيع مستويات العملاء CSV</button>
    </div>
    <p id="export-status" class="section-note" aria-live="polite"></p>
  </section>

  <section id="section-engagement" class="manager-section" hidden>
    <h2>التفاعل التلقائي مع العملاء</h2>
    <p class="section-note">إعدادات مركزية لإشعارات أعياد الميلاد، القرب من المتجر، الحملات، عمليات الولاء، الزيارات، والعملاء غير النشطين. لا توجد تفضيلات تصنيف مطلوبة من العميل.</p>
    <div id="engagement-status" class="integrity-summary" aria-live="polite"></div>
    <div class="chart-card">
      <h3>إعدادات المتجر والتنبيهات</h3>
      <div class="bar">
        <label for="e-timezone">المنطقة الزمنية</label><input id="e-timezone" value="Africa/Tripoli">
        <label for="e-lat">خط العرض</label><input id="e-lat" inputmode="decimal" placeholder="32.8872">
        <label for="e-lon">خط الطول</label><input id="e-lon" inputmode="decimal" placeholder="13.1913">
      </div>
      <div class="bar">
        <label for="e-radius">نطاق القرب بالمتر</label><input id="e-radius" type="number" min="25" max="5000" value="500">
        <label for="e-accuracy">أقصى خطأ GPS بالمتر</label><input id="e-accuracy" type="number" min="25" max="1000" value="150">
        <label for="e-near-cooldown">فاصل تنبيه القرب بالدقائق</label><input id="e-near-cooldown" type="number" min="15" max="10080" value="720">
      </div>
      <div class="bar">
        <label for="e-visit-cooldown">فاصل رسالة العودة بالدقائق</label><input id="e-visit-cooldown" type="number" min="15" max="10080" value="1440">
        <label for="e-inactivity">عدم النشاط بعد (يوم)</label>
        <select id="e-inactivity"><option value="30">30 يوماً</option><option value="45">45 يوماً</option><option value="60">60 يوماً</option><option value="90">90 يوماً</option></select>
        <label for="e-visit-dedupe">دمج مسح الزيارة بالدقائق</label><input id="e-visit-dedupe" type="number" min="5" max="240" value="30">
      </div>
      <div class="bar" style="gap:14px">
        <label><input id="e-birthday" type="checkbox" checked> أعياد الميلاد</label>
        <label><input id="e-nearby" type="checkbox" checked> القرب من المتجر</label>
        <label><input id="e-campaigns" type="checkbox" checked> الحملات الترويجية</label>
        <label><input id="e-loyalty" type="checkbox" checked> عمليات الولاء</label>
        <label><input id="e-inactivity-enabled" type="checkbox" checked> العملاء غير النشطين</label>
        <label><input id="e-visits" type="checkbox" checked> رسائل العودة والزيارة</label>
      </div>
      <p class="section-note">تُحسب عدم النشاط من آخر زيارة مؤكدة بالكاشير أو آخر عملية شراء قديمة، وليس من آخر تسجيل دخول. عند زيارة جديدة تبدأ دورة عدم النشاط من جديد. الموقع لا يُراقب في الخلفية؛ القياس يتم فقط أثناء فتح التطبيق أو عند عودته للنشاط.</p>
      <button id="e-save" type="button">حفظ إعدادات التفاعل</button>
      <span id="e-settings-message" class="section-note" role="status" aria-live="polite"></span>
    </div>
    <div class="chart-card" style="margin-top:14px">
      <h3>إنشاء حملة إشعارات</h3>
      <div class="bar">
        <label for="e-campaign-title">العنوان</label><input id="e-campaign-title" maxlength="120" placeholder="عنوان الإشعار">
        <label for="e-campaign-time">موعد الإرسال</label><input id="e-campaign-time" type="datetime-local">
      </div>
      <div class="bar">
        <label for="e-campaign-body">المحتوى</label><input id="e-campaign-body" maxlength="2000" style="flex:1;min-width:260px" placeholder="رسالة الحملة للعملاء">
        <label for="e-campaign-url">صفحة الفتح</label><input id="e-campaign-url" value="/" placeholder="/">
        <button id="e-campaign-create" type="button">جدولة الحملة</button>
      </div>
      <p class="section-note">موعد الحملة يُفسر حسب المنطقة الزمنية للمتجر المحددة أعلاه.</p>
      <p id="e-campaign-message" class="section-note" role="status" aria-live="polite"></p>
      <h3>آخر الحملات</h3>
      <div class="wrap"><table id="e-campaign-table"></table></div>
    </div>
  </section>
</main>

<dialog id="profile">
  <div class="bar"><button id="close" class="secondary" type="button">إغلاق</button><button id="print2" type="button">طباعة / PDF</button></div>
  <div id="detail"></div>
</dialog>

<script>
const $ = (id) => document.getElementById(id);
const CUR = ${safeCurrency};
const TZ=${safeTimeZone};
const esc = (value) => String(value ?? "—").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const numeric = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const fullNum = (value) => numeric(value).toLocaleString("en", { maximumFractionDigits: 2 });
const num = (value) => {
  const n = numeric(value);
  return n.toLocaleString("en", {
    notation: Math.abs(n) >= 1000 ? "compact" : "standard",
    compactDisplay: "short",
    maximumFractionDigits: 2
  });
};
const fullMoney = (value) => fullNum(value) + " " + CUR;
const money = (value) => num(value) + " " + CUR;
const day = (value) => { if (!value) return "—"; const d = new Date(value); return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-GB", { timeZone:TZ }); };
const dateOnly = (value) => { const s = String(value ?? ""); return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s) ? s.split("-").reverse().join("/") : day(value); };
const dateParts = (date) => { const parts = new Intl.DateTimeFormat("en-CA", { timeZone:TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date); const o = {}; parts.forEach((p) => { if (p.type !== "literal") o[p.type] = p.value; }); return o.year + "-" + o.month + "-" + o.day; };
const addDays = (iso, amount) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + amount); return d.toISOString().slice(0, 10); };
const monthStart = (iso) => iso.slice(0, 7) + "-01";
const escapeParam = (v) => String(v ?? "").trim();
const validDateInput = (value) => {
  if (!value) return true;
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
let customerPage = 1, customerSeq = 0, overviewSeq = 0, ledgerPage = 1, ledgerSeq = 0, profileSeq = 0, integritySeq = 0;
let activeCustomerId = null, transactionPage = 1, currentTab = "overview", searchTimer = null;

function setMessage(message) { $("msg").textContent = message || ""; }
function show(on) {
  $("app").hidden = !on; $("out").hidden = !on; $("login").hidden = on;
  if (!on) {
    overviewSeq++; customerSeq++; ledgerSeq++; profileSeq++; integritySeq++;
    activeCustomerId = null; customerPage = 1; ledgerPage = 1; transactionPage = 1;
    $("profile").close();
    $("overview-empty").innerHTML = ""; $("overview-empty").hidden = true; $("overview-content").hidden = false;
    $("kpis").innerHTML = ""; $("charts").innerHTML = ""; $("list").innerHTML = ""; $("detail").innerHTML = "";
    $("transactions").innerHTML = ""; $("tx-totals").innerHTML = "";
    $("integrity-results").innerHTML = ""; $("integrity-status").textContent = "لم يتم تشغيل الفحص في هذه الجلسة.";
    $("export-status").textContent = ""; $("info").textContent = ""; $("tx-info").textContent = "";
    $("search").value = ""; $("tier").value = ""; $("sort").value = "created";
    $("tx-from").value = ""; $("tx-to").value = ""; $("tx-type").value = ""; $("tx-search").value = "";
    $("tx-customer").value = ""; $("tx-id").value = ""; $("tx-original").value = "";
  }
}
async function api(path, options = {}) {
  const requestOptions = { ...options, credentials: "same-origin" };
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");
  if (typeof requestOptions.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  requestOptions.headers = headers;
  let response;
  try {
    const safePath = String(path ?? "").replace(/^\\/+/, "");
    response = await fetch(new URL("/api/manager/" + safePath, window.location.origin), requestOptions);
  } catch {
    const error = new Error("تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت ثم حاول مجدداً.");
    setMessage(error.message); throw error;
  }
  const responseText = await response.text().catch(() => "");
  let data = {};
  if (responseText.trim()) {
    try { data = JSON.parse(responseText); }
    catch {
      if (response.ok) { const error = new Error("استجابة غير صالحة من الخادم."); setMessage(error.message); throw error; }
    }
  }
  if (!response.ok) {
    if (response.status === 401) show(false);
    const message = typeof data.error === "string" && data.error.trim() ? data.error : response.status === 401 ? "انتهت جلسة المدير. يرجى تسجيل الدخول مجدداً." : "تعذر تنفيذ الطلب. يرجى المحاولة مجدداً.";
    setMessage(message); const error = new Error(message); error.status = response.status; throw error;
  }
  setMessage("");
  return data;
}
function setTab(name, load = true) {
  currentTab = name;
  document.querySelectorAll("[data-tab]").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.tab === name)));
  document.querySelectorAll(".manager-section").forEach((section) => { section.hidden = section.id !== "section-" + name; });
  if (!load) return;
  if (name === "overview") loadOverview().catch(() => {});
  if (name === "transactions") loadLedger().catch(() => {});
  if (name === "customers") loadCustomers().catch(() => {});
  if (name === "engagement") loadEngagement().catch((error) => setMessage(error.message));
}
function dateRange() { return { from: $("from").value, to: $("to").value }; }
function applyPreset(value) {
  const today = datePartsInShop();
  let from = today, to = today;
  if (value === "yesterday") from = to = addDays(today, -1);
  else if (value === "7" || value === "30") from = addDays(today, -(Number(value) - 1));
  else if (value === "month") from = monthStart(today);
  else if (value === "previous") { const first = monthStart(today); to = addDays(first, -1); from = monthStart(to); }
  else if (value === "custom") return;
  $("from").value = from; $("to").value = to;
  $("tx-from").value = from; $("tx-to").value = to;
}
function datePartsInShop() { return dateParts(new Date()); }
function updatePeriodLabel() { const r = dateRange(); $("period").textContent = "الفترة المحددة: " + (r.from || "—") + " إلى " + (r.to || "—") + " — المنطقة الزمنية: " + TZ; }
function selectedRangeValid() { const r = dateRange(); return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(r.from) && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(r.to) && r.from <= r.to; }
function makeKpis(data) {
  const groups = [
    ["المشتريات الإجمالية", data.gross_purchase_value, "money", "قيمة EARN قبل المرتجعات"],
    ["مرتجعات المشتريات", data.purchase_refund_value, "money", "قيمة REFUND المرتبطة بعملية شراء"],
    ["صافي نشاط المشتريات", data.net_purchase_value, "money", "المشتريات ناقص مرتجعاتها"],
    ["عدد المشتريات", data.purchase_count, "number", "عدد عمليات EARN"],
    ["عدد مرتجعات المشتريات", data.purchase_refund_count, "number", "مرتجعات مرتبطة بعملية EARN"],
    ["متوسط قيمة الشراء", data.average_purchase_value, "money", "إجمالي الشراء ÷ عدد عمليات EARN"],
    ["قيمة الاستبدال الإجمالية", data.gross_redemption_value, "money", "قيمة عمليات REDEEM"],
    ["قيمة الاستبدال المعكوسة", data.reversed_redemption_value, "money", "قيمة REFUND المرتبط بعملية REDEEM"],
    ["صافي قيمة الاستبدال", data.net_redemption_value, "money", "الاستبدال ناقص الاستبدال المعكوس"],
    ["النقاط المكتسبة", data.points_earned, "number", "عمليات EARN خلال الفترة"],
    ["النقاط المستبدلة", data.points_redeemed, "number", "عمليات REDEEM خلال الفترة"],
    ["نقاط مستعادة", data.points_restored, "number", "عكس استبدال سابق عبر REFUND"],
    ["نقاط مكتسبة معكوسة", data.points_earned_reversed, "number", "إزالة نقاط EARN عبر REFUND"],
    ["صافي حركة النقاط", data.net_points_movement, "number", "مجموع points_delta الموقّع"],
    ["عملاء اشتروا", data.buyers, "number", "عملاء مميزون لديهم EARN خلال الفترة"],
    ["عملاء متكررون", data.repeat_customers, "number", "عميل لديه عمليتا EARN أو أكثر خلال الفترة"],
    ["عملاء جدد", data.new_customers, "number", "تاريخ التسجيل ضمن الفترة"],
    ["إجمالي العملاء الحالي", data.customers, "number", "لقطة حالية لجميع العملاء"],
    ["متوسط الإنفاق مدى الحياة", data.avg_lifetime, "money", "متوسط total_spent_lyd الحالي لكل العملاء"],
    ["النقاط الحالية المحتفظ بها", data.points_held, "number", "لقطة حالية لجميع أرصدة العملاء"],
    ["الفئة البرونزية", data.bronze, "number", "توزيع حالي لجميع العملاء"],
    ["الفئة الفضية", data.silver, "number", "توزيع حالي لجميع العملاء"],
    ["الفئة الذهبية", data.gold, "number", "توزيع حالي لجميع العملاء"]
  ];
  $("kpis").innerHTML = groups.map((item) => {
    const isMoney = item[2] === "money";
    const display = isMoney ? money(item[1]) : num(item[1]);
    const full = isMoney ? fullMoney(item[1]) : fullNum(item[1]);
    return "<div class='kpi'>" + esc(item[0]) + "<b title='" + esc(full) + "'>" + esc(display) + "</b><small>" + esc(item[3]) + "</small></div>";
  }).join("");
}
function chartCard(title, rows, series) {
  const hasValues = Array.isArray(rows) && rows.some((row) => series.some((s) => numeric(row[s.key]) !== 0));
  if (!hasValues) return "<article class='chart-card chart-empty'><h3>" + esc(title) + "</h3><p>لا توجد قيم مسجلة لهذا المؤشر خلال الفترة المحددة.</p></article>";
  const width = 720, height = 210, left = 38, top = 12, plotW = 660, plotH = 142;
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => numeric(r[s.key]))));
  const groupW = plotW / rows.length, gap = Math.max(1, Math.min(5, groupW * .12)), barW = Math.max(1, (groupW - gap * 2) / series.length - 1);
  let bars = "";
  rows.forEach((row, index) => {
    series.forEach((s, si) => {
      const value = numeric(row[s.key]), barH = value / max * (plotH - 12);
      const x = left + index * groupW + gap + si * (barW + 1);
      const y = top + plotH - barH;
      bars += "<rect x='" + x.toFixed(2) + "' y='" + y.toFixed(2) + "' width='" + Math.max(.8, barW).toFixed(2) + "' height='" + Math.max(0, barH).toFixed(2) + "' rx='2' fill='" + s.color + "'><title>" + esc(row.day) + " – " + esc(s.label) + ": " + esc(fullNum(value)) + "</title></rect>";
    });
  });
  let labels = "";
  const step = Math.max(1, Math.ceil(rows.length / 7));
  rows.forEach((row, i) => { if (i % step === 0 || i === rows.length - 1) labels += "<text x='" + (left + i * groupW + groupW / 2).toFixed(2) + "' y='178' text-anchor='middle' font-size='9' fill='#766e64'>" + esc((/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(row.day)) ? String(row.day).slice(5) : String(row.day))) + "</text>"; });
  const legend = series.map((s) => "<span><i class='legend-dot' style='background:" + s.color + "'></i>" + esc(s.label) + "</span>").join("");
  const summary = series.map((s) => {
    const total = rows.reduce((sum, row) => sum + numeric(row[s.key]), 0);
    return "<span>" + esc(s.label) + ": <b title='" + esc(fullNum(total)) + "'>" + esc(num(total)) + "</b></span>";
  }).join("");
  const valueRows = rows.map((row) => "<tr><td>" + esc(row.day) + "</td>" + series.map((s) => "<td title='" + esc(fullNum(row[s.key])) + "'>" + esc(num(row[s.key])) + "</td>").join("") + "</tr>").join("");
  const valueTable = "<details><summary>عرض القيم الرقمية اليومية</summary><div class='wrap'><table><thead><tr><th>اليوم</th>" + series.map((s) => "<th>" + esc(s.label) + "</th>").join("") + "</tr></thead><tbody>" + valueRows + "</tbody></table></div></details>";
  return "<article class='chart-card'><h3>" + esc(title) + "</h3><div class='chart-legend'>" + legend + "</div><svg viewBox='0 0 " + width + " " + height + "' role='img' aria-label='" + esc(title) + "'><line x1='" + left + "' y1='" + (top + plotH) + "' x2='" + (left + plotW) + "' y2='" + (top + plotH) + "' stroke='#ded5c8'/>" + bars + labels + "</svg><div class='chart-summary'>" + summary + "</div>" + valueTable + "</article>";
}
function renderCharts(rows, overviewData) {
  const charts = [
    chartCard("اتجاه المشتريات اليومية", rows, [{key:"purchases",label:"المشتريات",color:"#8b6234"}]),
    chartCard("المشتريات الإجمالية مقابل المرتجعات", rows, [{key:"purchases",label:"المشتريات",color:"#8b6234"},{key:"purchase_refunds",label:"مرتجعات الشراء",color:"#b65b4a"}]),
    chartCard("اتجاه الاستبدال اليومي", rows, [{key:"redemptions",label:"قيمة الاستبدال",color:"#b9874b"},{key:"redemption_refunds",label:"الاستبدال المعكوس",color:"#78906b"}]),
    chartCard("تسجيل العملاء الجدد يومياً", rows, [{key:"new_customers",label:"عملاء جدد",color:"#607d5b"}]),
    chartCard("النقاط المكتسبة والمستبدلة والمعكوسة", rows, [{key:"points_earned",label:"مكتسبة",color:"#8b6234"},{key:"points_redeemed",label:"مستبدلة",color:"#b9874b"},{key:"points_reversed",label:"معكوسة (EARN)",color:"#b65b4a"},{key:"points_restored",label:"مستعادة (REDEEM)",color:"#607d5b"}]),
    chartCard("توزيع مستويات الولاء الحالي", [
      {day:"برونزي",tier_count:overviewData.bronze},{day:"فضي",tier_count:overviewData.silver},{day:"ذهبي",tier_count:overviewData.gold}
    ], [{key:"tier_count",label:"العملاء",color:"#8b6234"}])
  ];
  let cumulative = 0;
  const growth = rows.map((r) => { cumulative += numeric(r.new_customers); return { day: r.day, total: cumulative }; });
  charts.splice(4, 0, chartCard("النمو التراكمي للعملاء الجدد خلال الفترة", growth, [{key:"total",label:"تراكمي",color:"#607d5b"}]));
  $("charts").innerHTML = charts.join("");
  $("trend-summary").textContent = "تُعرض القيم الرقمية مجمعة أسفل كل رسم. اتجاهات التسجيل والشراء والاستبدال تخص الفترة المحددة، أما توزيع الفئات فيمثل الوضع الحالي.";
}
function renderFirstCustomerStep() {
  $("overview-content").hidden = true;
  $("overview-empty").hidden = false;
  $("overview-empty").innerHTML =
    "<div aria-hidden='true'>✦</div>" +
    "<h3>ابدأ بتسجيل أول عميل</h3>" +
    "<p>حسابك جاهز للعمل، لكن لا توجد حسابات عملاء بعد. الخطوة الأولى هي دعوة عميل للتسجيل في برنامج الولاء؛ يمكنه إنشاء حسابه بنفسه والحصول على بطاقة QR.</p>" +
    "<button id='first-step-action' type='button'>فتح صفحة تسجيل العملاء</button>";
  $("first-step-action").addEventListener("click", () => { window.location.href = "/internal/register"; }, { once: true });
}
async function loadOverview() {
  if (!selectedRangeValid()) { setMessage("يرجى اختيار فترة صحيحة."); return; }
  const seq = ++overviewSeq, r = dateRange();
  updatePeriodLabel();
  $("overview-empty").hidden = true; $("overview-content").hidden = false;
  $("kpis").textContent = "جارٍ تحميل المؤشرات…"; $("charts").textContent = "جارٍ تحميل التحليلات…";
  const params = new URLSearchParams(r);
  const results = await Promise.all([api("overview?" + params), api("analytics?" + params)]);
  if (seq !== overviewSeq) return;
  const overview = results[0];
  if (!overview || typeof overview !== "object" || !Object.prototype.hasOwnProperty.call(overview, "customers")) {
    throw new Error("استجابة ملخص لوحة المدير غير مكتملة.");
  }
  if (numeric(overview.customers) === 0) {
    renderFirstCustomerStep();
    return;
  }
  if (!Array.isArray(results[1]?.rows)) throw new Error("استجابة التحليلات غير مكتملة.");
  makeKpis(overview); renderCharts(results[1].rows, overview);
}
function tableCell(value, fullValue) {
  const title = fullValue === undefined ? "" : " title='" + esc(fullValue) + "'";
  return "<td" + title + ">" + esc(value) + "</td>";
}
function metricCard(label, value, isMoney = false) {
  const display = isMoney ? money(value) : num(value);
  const full = isMoney ? fullMoney(value) : fullNum(value);
  return "<div>" + esc(label) + "<b title='" + esc(full) + "'>" + esc(display) + "</b></div>";
}
function profileField(label, value, fullValue) {
  const title = fullValue === undefined ? "" : " title='" + esc(fullValue) + "'";
  return "<div>" + esc(label) + "<b" + title + ">" + esc(value) + "</b></div>";
}
function table(headers, rows, emptyText) {
  return "<thead><tr>" + headers.map((h) => "<th>" + esc(h) + "</th>").join("") + "</tr></thead><tbody>" + (rows.join("") || "<tr><td colspan='" + headers.length + "'>" + esc(emptyText || "لا توجد بيانات") + "</td></tr>") + "</tbody>";
}
async function loadCustomers() {
  const seq = ++customerSeq;
  const params = new URLSearchParams({ search: $("search").value, tier: $("tier").value, sort: $("sort").value, page: String(customerPage), size: "25" });
  const data = await api("customers?" + params);
  if (seq !== customerSeq) return;
  const customerRows = data.rows.map((c) => "<tr><td><button type='button' data-customer-id='" + Number(c.id) + "'>" + Number(c.id) + "</button></td>" +
    [
      tableCell(c.full_name),tableCell(c.phone),tableCell(day(c.created_at)),tableCell(c.tier),
      tableCell(num(c.points),fullNum(c.points)),tableCell(money(c.total_spent_lyd),fullMoney(c.total_spent_lyd)),
      tableCell(day(c.last_activity)),tableCell(c.qr_status)
    ].join("") + "</tr>");
  $("list").innerHTML = table(["رقم","الاسم","الهاتف","التسجيل","المستوى","النقاط","الإنفاق الصافي المسجل","آخر نشاط","حالة QR"], customerRows);
  $("info").textContent = "صفحة " + customerPage + " — " + num(data.total) + " عميل";
  $("info").title = fullNum(data.total);
  $("prev").disabled = customerPage <= 1; $("next").disabled = customerPage * data.size >= data.total;
}
async function openCustomer(id) {
  const seq = ++profileSeq; activeCustomerId = id; transactionPage = 1;
  const params = new URLSearchParams({ page: "1", size: "50" });
  const data = await api("customers/" + id + "?" + params);
  if (seq !== profileSeq) return;
  const c = data.customer, a = data.activity || {};
  $("detail").innerHTML = "<h3>" + esc(c.full_name) + " (#" + Number(c.id) + ")</h3><div class='profile-grid'>" +
    [
      ["الهاتف",c.phone],["البريد",c.email],["تاريخ الميلاد",dateOnly(c.date_of_birth)],["تاريخ التسجيل",day(c.created_at)],
      ["المستوى",c.tier],["النقاط الحالية",num(c.points),fullNum(c.points)],["الإنفاق المسجل",money(c.total_spent_lyd),fullMoney(c.total_spent_lyd)],
      ["حالة QR",c.qr_status],["إجمالي المشتريات",money(a.gross_purchases),fullMoney(a.gross_purchases)],
      ["مرتجعات المشتريات",money(a.purchase_refunds),fullMoney(a.purchase_refunds)],["صافي المشتريات",money(a.net_purchases),fullMoney(a.net_purchases)],
      ["الاستبدالات",money(a.redemptions),fullMoney(a.redemptions)],["آخر نشاط",day(a.last_activity)]
    ].map((pair) => profileField(pair[0],pair[1],pair[2])).join("") + "</div>" +
    "<h3>سجل عمليات العميل</h3><div class='wrap'><table id='profile-transactions'></table></div>" +
    "<div class='pager'><button id='load-more-transactions' class='secondary' type='button'>عرض عمليات أقدم</button><span id='transaction-count' class='muted'></span></div>";
  renderProfileTransactions(data);
  $("profile").showModal();
}
function renderProfileTransactions(data, append) {
  const rows = (data.transactions || []).map((x) => "<tr>" + [
    tableCell(x.id),tableCell(day(x.created_at)),tableCell({EARN:"شراء (EARN)",REDEEM:"استبدال (REDEEM)",REFUND:"مرتجع (REFUND)"}[x.tx_type] || x.tx_type),
    tableCell(money(x.amount_lyd),fullMoney(x.amount_lyd)),tableCell(num(x.points_delta),fullNum(x.points_delta)),
    tableCell(x.note),tableCell(x.reference_tx_id || "—")
  ].join("") + "</tr>").join("");
  if (append) $("profile-transactions").querySelector("tbody").insertAdjacentHTML("beforeend", rows);
  else $("profile-transactions").innerHTML = table(["رقم","التاريخ","النوع","المبلغ","تغير النقاط","ملاحظة","العملية الأصلية"], [rows], "لا توجد عمليات");
  const shown = Math.min(data.transactionPage * data.transactionSize, data.transactionTotal);
  $("transaction-count").textContent = "عرض " + shown + " من " + data.transactionTotal + " عملية";
  $("load-more-transactions").hidden = shown >= data.transactionTotal;
}
async function loadMoreCustomerTransactions() {
  if (!activeCustomerId) return;
  const button = $("load-more-transactions"); if (button.disabled) return;
  const nextPage = transactionPage + 1; button.disabled = true;
  try {
    const data = await api("customers/" + activeCustomerId + "?" + new URLSearchParams({ page: String(nextPage), size: "50" }));
    if (Number(activeCustomerId) !== Number(data.customer.id)) return;
    transactionPage = data.transactionPage; renderProfileTransactions(data, true);
  } finally { if (button.isConnected) button.disabled = false; }
}
function ledgerFilters() {
  return {
    from: $("tx-from").value, to: $("tx-to").value, type: $("tx-type").value,
    search: $("tx-search").value.trim(), customer_id: $("tx-customer").value.trim(),
    transaction_id: $("tx-id").value.trim(), original_transaction_id: $("tx-original").value.trim(),
    page: String(ledgerPage), size: "50"
  };
}
async function loadLedger() {
  const seq = ++ledgerSeq, filters = ledgerFilters();
  if (!validDateInput(filters.from) || !validDateInput(filters.to) || (filters.from && filters.to && filters.from > filters.to)) {
    setMessage("فترة سجل العمليات غير صالحة."); return;
  }
  $("transactions").textContent = "جارٍ تحميل سجل العمليات…";
  const params = new URLSearchParams(filters), data = await api("transactions?" + params);
  if (seq !== ledgerSeq) return;
  if (!data || !Array.isArray(data.rows) || !Number.isFinite(Number(data.total)) || !Number.isFinite(Number(data.size))) {
    const error = new Error("تعذر قراءة سجل العمليات بسبب استجابة غير مكتملة من الخادم.");
    setMessage(error.message);
    throw error;
  }
  $("transactions").innerHTML = table(["رقم العملية","التاريخ","العميل","رقم العميل","النوع","المبلغ","تغير النقاط","معرّف العملية","العملية الأصلية","ملاحظة"],
    data.rows.map((x) => "<tr>" + [
      tableCell(x.id),tableCell(day(x.created_at)),tableCell(x.customer_name),tableCell(x.customer_id),
      tableCell(x.tx_type === "REFUND" ? (x.original_tx_type === "EARN" ? "مرتجع شراء" : "عكس استبدال") : (x.tx_type === "EARN" ? "شراء" : "استبدال")),
      tableCell(money(x.amount_lyd),fullMoney(x.amount_lyd)),tableCell(num(x.points_delta),fullNum(x.points_delta)),
      tableCell(x.operation_id || "—"),tableCell(x.reference_tx_id || "—"),tableCell(x.note)
    ].join("") + "</tr>"), "لا توجد عمليات تطابق الفلاتر المحددة.");
  const t = data.totals || {};
  $("tx-totals").innerHTML = [
    metricCard("عدد النتائج",data.total),metricCard("مشتريات",t.gross_purchases,true),metricCard("مرتجعات مشتريات",t.purchase_refunds,true),
    metricCard("استبدالات",t.redemptions,true),metricCard("استبدالات معكوسة",t.reversed_redemptions,true),
    metricCard("صافي المشتريات",numeric(t.gross_purchases)-numeric(t.purchase_refunds),true)
  ].join("");
  $("tx-info").textContent = "صفحة " + ledgerPage + " — " + num(data.total) + " عملية";
  $("tx-info").title = fullNum(data.total);
  $("tx-prev").disabled = ledgerPage <= 1; $("tx-next").disabled = ledgerPage * data.size >= data.total;
}
async function runIntegrity() {
  const button = $("run-integrity"); if (button.disabled) return;
  button.disabled = true; $("integrity-status").textContent = "جارٍ تنفيذ فحص قراءة فقط…"; $("integrity-results").textContent = "";
  const seq = ++integritySeq;
  try {
    const data = await api("integrity");
    if (seq !== integritySeq || $("app").hidden) return;
    const s = data.summary || {};
    const issues = numeric(s.inconsistent_customer_count) + numeric(s.invalid_transaction_count) + numeric(s.potential_duplicate_phone_group_count) + numeric(s.duplicate_reversal_reference_count);
    $("integrity-status").textContent = "اكتمل الفحص في " + day(data.checked_at) + ". هذا وقت الفحص الحالي وليس تاريخاً محفوظاً لفحوص سابقة.";
    $("integrity-results").innerHTML = "<p class='" + (issues ? "status-warning" : "status-ok") + "'>" + (issues ? "تم العثور على عناصر تحتاج إلى مراجعة." : "لم يتم العثور على اختلافات ضمن الفحوص المنفذة.") + "</p>" +
      "<div class='integrity-summary'>" + [
        metricCard("عملاء غير متطابقين",s.inconsistent_customer_count),metricCard("عمليات غير صالحة",s.invalid_transaction_count),
        metricCard("مجموعات هواتف محتملة التكرار",s.potential_duplicate_phone_group_count),
        metricCard("مراجع مرتجعات مكررة",s.duplicate_reversal_reference_count),metricCard("العملاء المفحوصون",s.customers_scanned)
      ].join("") + "</div>" +
      sectionTable("اختلافات أرصدة العملاء والإنفاق",["رقم العميل","العميل","النقاط المسجلة","النقاط المتوقعة","فرق النقاط","الإنفاق المسجل","الإنفاق المتوقع","المستوى المسجل","المستوى المتوقع"],data.inconsistent_customers || [],["customer_id","customer_name","stored_points","expected_points","points_difference","stored_spending","expected_spending","stored_tier","expected_tier"],["stored_points","expected_points","points_difference","stored_spending","expected_spending"]) +
      sectionTable("سجلات عمليات غير صالحة",["العملية","العميل","النوع","المبلغ","النقاط","العملية الأصلية","المشكلة"],data.invalid_transactions || [],["transaction_id","customer_id","tx_type","amount_lyd","points_delta","reference_tx_id","issue"],["amount_lyd","points_delta"]) +
      sectionTable("مجموعات أرقام الهواتف المحتمل تكرارها",["الهاتف بعد التوحيد","العملاء"],(data.duplicate_phone_groups || []).map((g) => ({normalized_phone:g.normalized_phone,customers:g.customers.map((c) => c.customer_id + " – " + c.customer_name + " (" + c.stored_phone + ")").join(" | ")})),["normalized_phone","customers"]) +
      sectionTable("مراجع المرتجعات المكررة",["رقم العملية الأصلية","عدد المرتجعات"],data.duplicate_reversals || [],["reference_tx_id","count"],["count"]);
  } catch (error) { if (seq === integritySeq && !$("app").hidden) $("integrity-status").textContent = error.message || "تعذر إكمال الفحص."; }
  finally { button.disabled = false; }
}
function sectionTable(title, headers, records, keys, numericKeys = []) {
  const numericFields = new Set(numericKeys);
  const rows = records.map((record) => "<tr>" + keys.map((key) => {
    const value = record[key];
    return numericFields.has(key) && value !== null && value !== undefined && value !== ""
      ? tableCell(num(value),fullNum(value))
      : tableCell(value);
  }).join("") + "</tr>");
  return "<h3>" + esc(title) + "</h3><div class='wrap'><table>" + table(headers, rows, "لا توجد اختلافات") + "</table></div>";
}
async function downloadReport(type, button) {
  const status = $("export-status");
  if (button?.disabled) return;
  if (button) button.disabled = true;
  status.textContent = "جارٍ إعداد ملف التقرير…";
  try {
    let params = new URLSearchParams(dateRange());
    if (type === "transactions") params = new URLSearchParams(ledgerFilters());
    if (type === "customers") params = new URLSearchParams({ ...dateRange(), search: $("search").value, tier: $("tier").value, sort: $("sort").value });
    const response = await fetch(new URL("/api/manager/export/" + encodeURIComponent(type) + "?" + params, window.location.origin), { credentials: "same-origin", headers: { Accept: "text/csv, application/json" } });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) show(false);
      status.textContent = payload.error || "تعذر إنشاء التقرير."; return;
    }
    const blob = await response.blob();
    if ($("app").hidden) return;
    const url = URL.createObjectURL(blob), anchor = document.createElement("a");
    anchor.href = url; anchor.download = "nafaes-" + type + "-" + datePartsInShop() + ".csv";
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    status.textContent = "تم إنشاء ملف CSV. عدد الصفوف يحدده الخادم وفق الفلاتر والحد الآمن.";
  } catch {
    status.textContent = "تعذر الاتصال بالخادم.";
  } finally {
    if (button) button.disabled = false;
  }
}
function renderEngagementStatus(data) {
  const settings = data.settings || {};
  const subs = data.subscriptions || {}, d = data.deliveries || {};
  const rows = [
    ["اشتراكات نشطة",num(subs.active || 0)],
    ["إشعارات بانتظار الإرسال",num(d.pending || 0)],
    ["قبلتها خدمة Push خلال 30 يوماً",num(d.accepted || 0)],
    ["فشل الإرسال خلال 30 يوماً",num(d.failed || 0)],
    ["مفاتيح VAPID",data.vapid_configured ? "مهيأة" : "غير مهيأة"],
    ["مفتاح جلسة العميل",data.customer_session_configured ? "مهيأ" : "غير مهيأ"],
    ["تكرار المهمة المجدولة",String(data.cron_interval_minutes || 5) + " دقائق"]
  ];
  $("engagement-status").innerHTML = rows.map((x) => "<div>" + esc(x[0]) + "<b>" + esc(x[1]) + "</b></div>").join("");
  const warnings = [];
  if (!data.vapid_configured) {
    warnings.push(data.vapid_subject_valid === false
      ? "عنوان VAPID_SUBJECT ما زال تجريبياً أو غير صالح. ضع عنوان بريد مراقَباً (mailto:) أو رابط HTTPS حقيقياً قبل إرسال الإشعارات."
      : "مفاتيح VAPID أو عنوان الاتصال غير مهيأة: سيعالج المجدول الحملات، لكن لن يرسل الإشعارات حتى اكتمال الإعداد.");
  }
  if (!data.customer_session_configured) {
    warnings.push("CUSTOMER_SESSION_SECRET غير مهيأ: لا يمكن إنشاء جلسات العملاء أو تسجيل اشتراكات Push.");
  }
  if (Number(subs.active || 0) === 0) {
    warnings.push("لا توجد اشتراكات Push نشطة: لن تستقبل أي حملة عملاء حتى يسجل جهاز عميل اشتراكاً نشطاً.");
  }
  if (settings.campaigns_enabled === false) {
    warnings.push("الحملات الترويجية متوقفة من إعدادات التفاعل.");
  }
  if (warnings.length) {
    $("engagement-status").insertAdjacentHTML("beforeend",
      warnings.map((message) => "<p class='status-warning'>" + esc(message) + "</p>").join(""));
  }
}
const CAMPAIGN_STATUS_LABELS = {
  SCHEDULED: "مجدولة",
  PROCESSING: "جارٍ تجهيز المستلمين",
  COMPLETED: "اكتمل تجهيز الإرسال",
  CANCELLED: "ملغاة",
};
function renderCampaigns(campaigns) {
  const rows = (campaigns || []).map((x) => {
    const cancel = ["SCHEDULED","PROCESSING"].includes(x.status)
      ? "<button class='secondary' type='button' data-campaign-cancel='" + Number(x.id) + "'>إلغاء</button>" : "—";
    const status = CAMPAIGN_STATUS_LABELS[x.status] || x.status || "—";
    return "<tr>" + [
      tableCell(x.id),tableCell(x.title),tableCell(day(x.scheduled_at)),tableCell(status),
      tableCell(num(x.total)),tableCell(num(x.pending)),tableCell(num(x.accepted)),tableCell(num(x.failed))
    ].join("") + "<td>" + cancel + "</td></tr>";
  });
  $("e-campaign-table").innerHTML = table(
    ["رقم","الحملة","موعد الإرسال","حالة تجهيز الحملة","إجمالي الإشعارات","بانتظار أو قيد الإرسال","قبلتها خدمة Push","فشل","إجراء"],
    rows,"لا توجد حملات بعد."
  );
}
async function loadEngagement() {
  const [data,campaignData] = await Promise.all([
    api("engagement/settings"),api("engagement/campaigns")
  ]);
  const s = data.settings || {};
  $("e-timezone").value = s.business_time_zone || TZ;
  $("e-lat").value = s.shop_latitude ?? "";
  $("e-lon").value = s.shop_longitude ?? "";
  $("e-radius").value = s.nearby_radius_m ?? 500;
  $("e-accuracy").value = s.location_accuracy_m ?? 150;
  $("e-near-cooldown").value = s.nearby_cooldown_minutes ?? 720;
  $("e-visit-cooldown").value = s.visit_cooldown_minutes ?? 1440;
  $("e-visit-dedupe").value = s.visit_dedupe_minutes ?? 30;
  $("e-inactivity").value = String(s.inactivity_days ?? 30);
  $("e-birthday").checked = s.birthday_enabled !== false;
  $("e-nearby").checked = s.nearby_enabled !== false;
  $("e-campaigns").checked = s.campaigns_enabled !== false;
  $("e-loyalty").checked = s.loyalty_enabled !== false;
  $("e-inactivity-enabled").checked = s.inactivity_enabled !== false;
  $("e-visits").checked = s.visit_enabled !== false;
  renderEngagementStatus(data);
  renderCampaigns(campaignData.campaigns || []);
  $("e-settings-message").textContent = "";
}
async function saveEngagementSettings() {
  const button = $("e-save"); if (button.disabled) return;
  button.disabled = true; $("e-settings-message").textContent = "جارٍ الحفظ…";
  const rawLat = $("e-lat").value.trim(), rawLon = $("e-lon").value.trim();
  const payload = {
    business_time_zone: $("e-timezone").value.trim(),
    shop_latitude: rawLat === "" ? null : Number(rawLat),
    shop_longitude: rawLon === "" ? null : Number(rawLon),
    nearby_radius_m: Number($("e-radius").value),
    location_accuracy_m: Number($("e-accuracy").value),
    nearby_cooldown_minutes: Number($("e-near-cooldown").value),
    visit_cooldown_minutes: Number($("e-visit-cooldown").value),
    visit_dedupe_minutes: Number($("e-visit-dedupe").value),
    inactivity_days: Number($("e-inactivity").value),
    birthday_enabled: $("e-birthday").checked,
    nearby_enabled: $("e-nearby").checked,
    campaigns_enabled: $("e-campaigns").checked,
    loyalty_enabled: $("e-loyalty").checked,
    inactivity_enabled: $("e-inactivity-enabled").checked,
    visit_enabled: $("e-visits").checked
  };
  try {
    await api("engagement/settings",{method:"POST",body:JSON.stringify(payload)});
    await loadEngagement();
    $("e-settings-message").textContent = "تم حفظ إعدادات التفاعل بنجاح.";
  } catch (error) {
    $("e-settings-message").textContent = error.message || "تعذر حفظ الإعدادات.";
  } finally { button.disabled = false; }
}
async function createEngagementCampaign() {
  const button = $("e-campaign-create"); if (button.disabled) return;
  button.disabled = true; $("e-campaign-message").textContent = "جارٍ جدولة الحملة…";
  try {
    await api("engagement/campaigns",{
      method:"POST",
      body:JSON.stringify({
        title:$("e-campaign-title").value,
        body:$("e-campaign-body").value,
        click_url:$("e-campaign-url").value,
        scheduled_at:$("e-campaign-time").value || null
      })
    });
    $("e-campaign-title").value = ""; $("e-campaign-body").value = "";
    $("e-campaign-message").textContent = "تمت جدولة الحملة. سيعالجها المجدول تلقائياً.";
    await loadEngagement();
  } catch (error) {
    $("e-campaign-message").textContent = error.message || "تعذر إنشاء الحملة.";
  } finally { button.disabled = false; }
}
async function cancelEngagementCampaign(id, button) {
  if (button.disabled) return;
  button.disabled = true;
  try { await api("engagement/campaigns/" + id + "/cancel",{method:"POST"}); await loadEngagement(); }
  catch (error) { $("e-campaign-message").textContent = error.message || "تعذر إلغاء الحملة."; }
  finally { if (button.isConnected) button.disabled = false; }
}

async function start() {
  show(true); $("tx-from").value = $("from").value; $("tx-to").value = $("to").value;
  setTab("overview", false);
  await loadOverview();
}
$("login").onsubmit = async (event) => {
  event.preventDefault(); const button = $("login-submit"); button.disabled = true;
  const admin_secret = $("pw").value; $("pw").value = "";
  try { await api("login", { method: "POST", body: JSON.stringify({ admin_secret }) }); await start(); }
  catch {}
  finally { button.disabled = false; }
};
$("out").onclick = async () => { $("out").disabled = true; try { await api("logout", { method: "POST" }); show(false); } catch {} finally { $("out").disabled = false; } };
document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => setTab(button.dataset.tab)));
$("preset").onchange = () => { applyPreset($("preset").value); updatePeriodLabel(); loadOverview().catch(() => {}); };
$("from").onchange = $("to").onchange = () => { $("preset").value = "custom"; $("tx-from").value = $("from").value; $("tx-to").value = $("to").value; updatePeriodLabel(); loadOverview().catch(() => {}); };
$("print").onclick = $("print2").onclick = () => window.print();
$("customer-apply").onclick = () => { customerPage = 1; loadCustomers().catch(() => {}); };
$("search").oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { customerPage = 1; loadCustomers().catch(() => {}); }, 300); };
$("tier").onchange = $("sort").onchange = () => { customerPage = 1; loadCustomers().catch(() => {}); };
$("prev").onclick = () => { if (customerPage > 1) { customerPage--; loadCustomers().catch(() => {}); } };
$("next").onclick = () => { customerPage++; loadCustomers().catch(() => {}); };
$("list").onclick = (event) => { const button = event.target.closest("[data-customer-id]"); if (button) openCustomer(Number(button.dataset.customerId)).catch((error) => setMessage(error.message)); };
$("close").onclick = () => $("profile").close();
$("detail").onclick = () => loadMoreCustomerTransactions().catch((error) => setMessage(error.message));
$("tx-apply").onclick = () => { ledgerPage = 1; loadLedger().catch(() => {}); };
$("tx-prev").onclick = () => { if (ledgerPage > 1) { ledgerPage--; loadLedger().catch(() => {}); } };
$("tx-next").onclick = () => { ledgerPage++; loadLedger().catch(() => {}); };
$("run-integrity").onclick = runIntegrity;
$("e-save").onclick = saveEngagementSettings;
$("e-campaign-create").onclick = createEngagementCampaign;
$("e-campaign-table").onclick = (event) => { const button = event.target.closest("[data-campaign-cancel]"); if (button) cancelEngagementCampaign(Number(button.dataset.campaignCancel),button); };
document.querySelectorAll("[data-export]").forEach((button) => button.addEventListener("click", () => downloadReport(button.dataset.export, button)));
const today = datePartsInShop(); $("to").value = today; $("from").value = monthStart(today); $("preset").value = "month";
api("session").then(start).catch((error) => { if (error.status === 401) setMessage(""); });
</script>
</body>
</html>`;
}
