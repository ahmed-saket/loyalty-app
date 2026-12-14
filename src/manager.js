import { sha256Hex } from "./auth.js";

const COOKIE = "nafaes_mgr_sid";
const TTL = 1800;
const cookie = (v, age, secure) =>
  `${COOKIE}=${v}; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Strict; Max-Age=${age}`;
const readToken = (req) =>
  (req.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`))?.[1];

const PERIOD = `t.created_at >= ($1::date::timestamp AT TIME ZONE $3)
  AND t.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)`;

const OVERVIEW = `
WITH p AS (
  SELECT t.*, o.tx_type AS orig FROM transactions t
  LEFT JOIN transactions o ON o.id = t.reference_tx_id
  WHERE ${PERIOD}
), s AS (
  SELECT
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='EARN'),0) AS purchases,
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='REFUND' AND orig='EARN'),0) AS refunds,
    COUNT(*) FILTER (WHERE tx_type='EARN') AS purchase_count,
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='REDEEM'),0) AS redeemed_value,
    COALESCE(SUM(amount_lyd) FILTER (WHERE tx_type='REFUND' AND orig='REDEEM'),0) AS redeem_reversed,
    COALESCE(SUM(points_delta) FILTER (WHERE tx_type='EARN'),0) AS points_earned,
    COALESCE(-SUM(points_delta) FILTER (WHERE tx_type='REDEEM'),0) AS points_redeemed,
    COUNT(*) FILTER (WHERE tx_type='REDEEM') AS redemptions,
    COUNT(DISTINCT customer_id) FILTER (WHERE tx_type='EARN') AS buyers
  FROM p
)
SELECT s.*, purchases - refunds AS net,
  COALESCE(purchases / NULLIF(purchase_count,0), 0) AS average,
  (SELECT COUNT(*) FROM (SELECT customer_id FROM p WHERE tx_type='EARN'
     GROUP BY 1 HAVING COUNT(*) > 1) r) AS repeat_buyers,
  (SELECT COUNT(*) FROM customers) AS customers,
  (SELECT COUNT(*) FROM customers t WHERE ${PERIOD}) AS new_customers,
  (SELECT COALESCE(SUM(points),0) FROM customers) AS points_held,
  (SELECT COALESCE(AVG(total_spent_lyd),0) FROM customers) AS avg_lifetime,
  (SELECT COUNT(*) FROM customers WHERE tier='برونزي') AS bronze,
  (SELECT COUNT(*) FROM customers WHERE tier='فضي') AS silver,
  (SELECT COUNT(*) FROM customers WHERE tier='ذهبي') AS gold
FROM s`;

const FIELDS = `c.id, c.full_name, c.phone, c.email, c.date_of_birth, c.created_at, c.tier, c.points, c.total_spent_lyd, c.qr_status`;
const SORTS = { created: "c.created_at", spent: "c.total_spent_lyd", points: "c.points", activity: "last_activity" };

export async function handleManager(request, { sql, env, isHttps, requireAdminAuth, json, html }) {
  const url = new URL(request.url);
  const path = url.pathname;
  const q = url.searchParams;
  const get = request.method === "GET";

  const businessTimeZone = getBusinessTimeZone(env.BUSINESS_TZ);

  if (get && path === "/manager") return html(page(env.CURRENCY || "د.ل", businessTimeZone));

  if (request.method === "POST" && path === "/api/manager/login") {
    const body = await request.json().catch(() => ({}));
    const auth = await requireAdminAuth(request, body, sql, env);
    if (!auth.ok) return auth.response;
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await sql("DELETE FROM manager_sessions WHERE expires_at <= NOW()", []);
    await sql(
      `INSERT INTO manager_sessions (token_hash, expires_at) VALUES ($1, NOW() + INTERVAL '${TTL} seconds')`,
      [await sha256Hex(token)]
    );
    return json({ ok: true }, 200, { "Set-Cookie": cookie(token, TTL, isHttps) });
  }

  const token = readToken(request);
  const hash = token && (await sha256Hex(token));
  if (request.method === "POST" && path === "/api/manager/logout") {
    if (hash) await sql("DELETE FROM manager_sessions WHERE token_hash=$1", [hash]);
    return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0, isHttps) });
  }
  const valid = hash && (await sql("SELECT 1 FROM manager_sessions WHERE token_hash=$1 AND expires_at > NOW()", [hash])).length;
  if (!valid) return json({ error: "يرجى تسجيل دخول المدير." }, 401);
  if (!get) return json({ error: "Not found" }, 404);
  if (path === "/api/manager/session") return json({ authenticated: true });

  if (path === "/api/manager/overview") {
    const tz = env.BUSINESS_TZ || "Africa/Tripoli";
    const from = q.get("from"), to = q.get("to");
    const isDate = (d) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) return false;
      const parsed = new Date(d + "T00:00:00.000Z");
      return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
    };
    if (!isDate(from) || !isDate(to) || from > to) return json({ error: "فترة غير صالحة." }, 400);
    return json((await sql(OVERVIEW, [from, to, tz]))[0]);
  }

  if (path === "/api/manager/customers") {
    const search = (q.get("search") || "").trim().replace(/[\\%_]/g, "\\$&") || null;
    const size = [10, 25, 50].includes(Number(q.get("size"))) ? Number(q.get("size")) : 25;
    const requestedPage = Number(q.get("page"));
    const pageNo = Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? Math.min(100000, requestedPage)
      : 1;
    const tier = q.get("tier") || null;
    const totalRows = await sql(
      "SELECT COUNT(*)::int AS total FROM customers c " +
      "WHERE ($1::text IS NULL OR c.full_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%') " +
      "AND ($2::text IS NULL OR c.tier = $2)",
      [search, tier]
    );
    const rows = await sql(
      "SELECT " + FIELDS + ", a.last_activity FROM customers c " +
      "LEFT JOIN LATERAL (SELECT MAX(created_at) AS last_activity FROM transactions WHERE customer_id=c.id) a ON TRUE " +
      "WHERE ($1::text IS NULL OR c.full_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%') " +
      "AND ($2::text IS NULL OR c.tier = $2) " +
      "ORDER BY " + (SORTS[q.get("sort")] || SORTS.created) + " DESC NULLS LAST, c.id DESC " +
      "LIMIT $3 OFFSET $4",
      [search, tier, size, (pageNo - 1) * size]
    );
    return json({ rows, total: Number(totalRows[0]?.total || 0), page: pageNo, size });
  }

  const customerMatch = path.match(/^\/api\/manager\/customers\/(\d{1,9})$/);
  if (customerMatch) {
    const id = Number(customerMatch[1]);
    const [customer] = await sql("SELECT " + FIELDS + " FROM customers c WHERE c.id=$1", [id]);
    if (!customer) return json({ error: "العميل غير موجود." }, 404);

    const requestedPage = Number(q.get("page"));
    const transactionPage = Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? Math.min(100000, requestedPage)
      : 1;
    const transactionSize = [25, 50, 100].includes(Number(q.get("size")))
      ? Number(q.get("size"))
      : 50;
    const [transactionCount] = await sql(
      "SELECT COUNT(*)::int AS total FROM transactions WHERE customer_id=$1",
      [id]
    );
    const transactions = await sql(
      "SELECT id, created_at, tx_type, amount_lyd, points_delta, note, reference_tx_id " +
      "FROM transactions WHERE customer_id=$1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3",
      [id, transactionSize, (transactionPage - 1) * transactionSize]
    );
    return json({
      customer,
      transactions,
      transactionTotal: Number(transactionCount?.total || 0),
      transactionPage,
      transactionSize,
    });
  }
    return json({ error: "Not found" }, 404);
}

function getBusinessTimeZone(value) {
  const candidate = String(value || "Africa/Tripoli").trim();
  try {
    new Intl.DateTimeFormat("en", { timeZone: candidate }).format(0);
    return candidate;
  } catch {
    return "Africa/Tripoli";
  }
}

function page(currency, timeZone) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>لوحة المدير – نفائس الدار</title>
<style>
:root{color-scheme:light;--bg:#f5f1e9;--surface:#fffdf9;--ink:#29231d;--muted:#766e64;--dark:#251a12;--gold:#8b6234;--gold-soft:#d8b875;--border:#e8dfd1;--shadow:0 16px 42px rgba(54,39,22,.08)}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,Arial,sans-serif;background:radial-gradient(ellipse at 8% 0%,rgba(216,184,117,.18),transparent 34rem),linear-gradient(180deg,#f8f5ef 0%,var(--bg) 100%);color:var(--ink);line-height:1.6;-webkit-font-smoothing:antialiased}
header{position:relative;background:linear-gradient(110deg,#251a12,#49311d 70%,#63472a);color:#f0d99f;padding:13px clamp(16px,3vw,34px);display:flex;gap:13px;align-items:center;box-shadow:0 8px 24px rgba(37,26,18,.16)}
header img{width:48px;height:48px;object-fit:contain;background:#fff;border-radius:15px;border:1px solid rgba(216,184,117,.55);box-shadow:0 5px 14px rgba(0,0,0,.16)}
header b{font-size:17px;letter-spacing:.1px}
header button{margin-inline-start:auto!important}
main,#login{width:min(1240px,calc(100% - 32px));margin:24px auto;padding:0}
#login{max-width:490px;margin:7vh auto 16px;padding:24px;background:var(--surface);border:1px solid var(--border);border-radius:22px;box-shadow:var(--shadow);display:flex;align-items:center;gap:10px}
#login input{flex:1;min-width:0}
#msg{min-height:24px;margin:4px auto 14px;padding:0 16px;color:#9b3028;font-size:13px}
input,select,button{font:inherit;min-height:44px;padding:10px 13px;border:1px solid #ded5c8;border-radius:12px;background:#fff;color:var(--ink);outline:none;transition:border-color .18s ease,box-shadow .18s ease,background .18s ease}
input:focus,select:focus{border-color:var(--gold);box-shadow:0 0 0 4px rgba(139,98,52,.12)}
input::placeholder{color:#aaa196}
button{cursor:pointer;background:linear-gradient(135deg,#936b3c,#76502b);border-color:transparent;color:#fff;font-weight:750;font-size:13px;box-shadow:0 5px 12px rgba(104,71,36,.12)}
button:hover:not(:disabled){filter:saturate(1.06);transform:translateY(-1px)}
button:disabled{opacity:.4;cursor:not-allowed;box-shadow:none}
#app{padding:clamp(16px,2.4vw,28px);background:var(--surface);border:1px solid var(--border);border-radius:22px;box-shadow:var(--shadow)}
#app h3{font-size:17px;margin:28px 0 12px;color:var(--dark)}
.bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0 14px}
.bar input{width:auto;min-width:170px}
.bar select{min-width:160px}
#period{display:inline-flex;margin:3px 0 10px;padding:7px 11px;border-radius:999px;background:#f3ede2;color:#62513c;font-size:12px;font-weight:700}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:12px;margin:14px 0 24px}
.kpis div{position:relative;overflow:hidden;min-height:98px;background:linear-gradient(145deg,#fff,#fbf7ef);border:1px solid var(--border);border-radius:16px;padding:14px;color:var(--muted);font-size:12px;font-weight:650;box-shadow:0 5px 15px rgba(54,39,22,.035)}
.kpis b{display:block;margin-top:7px;color:var(--dark);font-size:clamp(17px,2vw,22px);font-weight:850;line-height:1.35;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.wrap{width:100%;overflow:auto;border:1px solid var(--border);border-radius:15px;background:#fff}
table{width:100%;min-width:980px;border-collapse:separate;border-spacing:0;background:#fff;font-size:12px}
th,td{padding:12px 11px;border-bottom:1px solid #eee8de;text-align:start;white-space:nowrap;vertical-align:middle}
th{position:sticky;top:0;background:#f5efe4;color:#5d4a33;font-size:11px;font-weight:800;z-index:1}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover{background:#fdfaf5}
td button{min-height:32px;padding:5px 10px;border-radius:9px;box-shadow:none;background:#f1e9dc;color:#604528;border:1px solid #e5d8c4}
td button:hover{background:#e9dcc7}
#info{color:var(--muted);font-size:12px;font-weight:650}
dialog{width:min(960px,calc(100% - 28px));max-height:88vh;overflow:auto;background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:20px;padding:22px;box-shadow:0 24px 70px rgba(0,0,0,.25)}
dialog::backdrop{background:rgba(32,24,17,.52);backdrop-filter:blur(3px)}
dialog h3{margin:6px 0 14px;color:var(--dark);font-size:20px}
dialog p{line-height:2;background:#faf6ef;border:1px solid var(--border);border-radius:14px;padding:14px}
dialog .bar{justify-content:flex-end}
[hidden]{display:none!important}
@media(max-width:700px){
 header{padding:11px 14px}
 header b{font-size:15px}
 header img{width:42px;height:42px}
 main,#login{width:calc(100% - 24px)}
 #login{margin:5vh auto 14px;padding:18px;flex-direction:column;align-items:stretch}
 #login button{width:100%}
 #app{padding:14px;border-radius:17px}
 .bar{align-items:stretch}
 .bar input,.bar select,.bar button{width:100%;min-width:0}
 .kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 .kpis div{min-height:84px;padding:11px}
 .kpis b{font-size:17px}
 dialog{padding:14px}
}
@media(max-width:380px){.kpis{grid-template-columns:1fr}}
@media print{
 body{background:#fff}
 header button,.bar button,#login,#msg{display:none!important}
 main,#app{width:100%;margin:0;padding:0;border:0;box-shadow:none}
 #app{display:block!important}
 .wrap{overflow:visible;border:0}
 table{min-width:0;font-size:10px}
 th,td{white-space:normal;padding:6px 4px;font-size:9px}
 dialog{position:static;border:0;width:100%;max-height:none;box-shadow:none;display:block}
 body:has(dialog[open]) main{display:none}
 body:has(dialog[open]) dialog[open]{display:block}
}
</style></head><body class="manager-page">
<header><img src="/logo.jpg" alt="" width="48" height="48" decoding="async"><b>نفائس الدار – لوحة المدير</b><button id="out" hidden>خروج</button></header>
<form id="login"><input id="pw" type="password" placeholder="كلمة مرور المدير" autocomplete="current-password" required> <button>دخول</button></form>
<p id="msg" role="alert" style="text-align:center"></p>
<main id="app" hidden>
<div class="bar">من <input id="from" type="date"> إلى <input id="to" type="date"> <button id="print">طباعة / PDF</button></div>
<p id="period"></p><div class="kpis" id="kpis"></div>
<h3>العملاء</h3>
<div class="bar"><input id="search" placeholder="الاسم أو الهاتف">
<select id="tier"><option value="">كل المستويات</option><option>برونزي</option><option>فضي</option><option>ذهبي</option></select>
<select id="sort"><option value="created">الأحدث تسجيلاً</option><option value="spent">الأعلى إنفاقاً</option><option value="points">الأكثر نقاطاً</option><option value="activity">آخر نشاط</option></select></div>
<div class="wrap"><table id="list"></table></div>
<p class="bar"><button id="prev">السابق</button> <span id="info"></span> <button id="next">التالي</button></p>
</main>
<dialog id="profile"><div class="bar"><button id="close">إغلاق</button> <button id="print2">طباعة / PDF</button></div><div id="detail"></div></dialog>
<script>
const $=(i)=>document.getElementById(i),CUR=${JSON.stringify(currency).replace(/</g, "\\u003c")},TZ=${JSON.stringify(timeZone).replace(/</g, "\\u003c")};
const esc=(v)=>String(v??"—").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
const num=(v)=>Number(v).toLocaleString("en",{maximumFractionDigits:2});
const money=(v)=>num(v)+" "+CUR;
const day=(v)=>{if(!v)return "—";const d=new Date(v);return Number.isNaN(d.getTime())?"—":d.toLocaleString("en-GB",{timeZone:TZ})};
const dateOnly=(v)=>{const s=String(v??"");return /^\\d{4}-\\d{2}-\\d{2}$/.test(s)?s.split("-").reverse().join("/"):day(v)};
let pageNo=1,seq=0;
function show(on){$("app").hidden=$("out").hidden=!on;$("login").hidden=on;if(!on){$("profile").close();$("kpis").innerHTML=$("list").innerHTML=$("detail").innerHTML=""}}
async function api(path, options = {}) {
  const requestOptions = {
    ...options,
    credentials: "same-origin"
  };
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");
  if (typeof requestOptions.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  requestOptions.headers = headers;

  let response;
  try {
    const managerPath = String(path ?? "").replace(/^\/+/, "");
    const managerUrl = new URL("/api/manager/" + managerPath, window.location.origin);
    response = await fetch(managerUrl, requestOptions);
  } catch (_) {
    const message = "تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت ثم حاول مجدداً.";
    $("msg").textContent = message;
    throw new Error(message);
  }

  const responseText = await response.text().catch(() => "");
  let data = {};
  if (responseText.trim()) {
    try {
      data = JSON.parse(responseText);
    } catch (_) {
      if (response.ok) {
        const message = "استجابة غير صالحة من الخادم. يرجى المحاولة مجدداً.";
        $("msg").textContent = message;
        throw new Error(message);
      }
    }
  }

  if (!response.ok) {
    if (response.status === 401) show(false);
    const message = typeof data.error === "string" && data.error.trim()
      ? data.error
      : response.status === 401
        ? "يرجى تسجيل دخول المدير مجدداً."
        : "تعذر تنفيذ الطلب. يرجى المحاولة مجدداً.";
    $("msg").textContent = message;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  $("msg").textContent = "";
  return data;
}
const table=(h,rows)=>"<thead><tr>"+h.map(x=>"<th>"+x+"</th>").join("")+"</tr></thead><tbody>"+(rows.join("")||"<tr><td colspan="+h.length+">لا توجد بيانات</td></tr>")+"</tbody>";
async function overview(){const f=$("from").value,t=$("to").value;$("kpis").textContent="جارٍ التحميل…";$("period").textContent="الفترة: "+f+" — "+t;
const d=await api("overview?"+new URLSearchParams({from:f,to:t})).catch(e=>{$("kpis").textContent="";throw e});
const k=[["قيمة المشتريات","purchases",money],["مرتجعات المشتريات","refunds",money],["صافي المشتريات","net",money],["عمليات الشراء","purchase_count"],["متوسط الشراء","average",money],["قيمة الخصم المستبدل","redeemed_value",money],["خصومات معكوسة","redeem_reversed",money],["إجمالي العملاء","customers"],["عملاء جدد","new_customers"],["عملاء اشتروا","buyers"],["عملاء متكررون","repeat_buyers"],["متوسط إنفاق العميل (كلي)","avg_lifetime",money],["النقاط الحالية","points_held"],["نقاط مكتسبة","points_earned"],["نقاط مستبدلة","points_redeemed"],["عمليات الاستبدال","redemptions"],["برونزي","bronze"],["فضي","silver"],["ذهبي","gold"]];
$("kpis").innerHTML=k.map(([l,key,fm=num])=>"<div>"+l+"<b>"+esc(fm(d[key]))+"</b></div>").join("")}
async function list(){const n=++seq,d=await api("customers?"+new URLSearchParams({search:$("search").value,tier:$("tier").value,sort:$("sort").value,page:pageNo}));if(n!==seq)return;
$("list").innerHTML=table(["#","الاسم","الهاتف","البريد","التسجيل","المستوى","النقاط","الإنفاق","آخر نشاط","QR"],d.rows.map(c=>"<tr><td><button data-id="+c.id+">"+c.id+"</button></td>"+[c.full_name,c.phone,c.email,day(c.created_at),c.tier,c.points,money(c.total_spent_lyd),day(c.last_activity),c.qr_status].map(v=>"<td>"+esc(v)+"</td>").join("")+"</tr>"));
$("info").textContent="صفحة "+pageNo+" — "+d.total+" عميل";$("prev").disabled=pageNo<2;$("next").disabled=pageNo*d.size>=d.total}
let activeCustomerId=null,transactionPage=1;
const transactionHeaders=["#","التاريخ","النوع","المبلغ","النقاط","ملاحظة","العملية الأصلية"];
const transactionRows=(items)=>items.map(x=>"<tr>"+[x.id,day(x.created_at),{EARN:"🟢 شراء",REDEEM:"🟠 استبدال",REFUND:"🔴 مرتجع"}[x.tx_type],money(x.amount_lyd),x.points_delta,x.note,x.reference_tx_id].map(v=>"<td>"+esc(v)+"</td>").join("")+"</tr>").join("");
function updateTransactionPager(total,size){const shown=Math.min(transactionPage*size,total);$("transaction-count").textContent="عرض "+shown+" من "+total+" عملية";$("load-more-transactions").hidden=shown>=total;}
$("list").onclick=async(e)=>{const button=e.target.closest("button[data-id]");const id=button?.dataset.id;if(!id)return;try{const params=new URLSearchParams({page:"1",size:"50"});const d=await api("customers/"+id+"?"+params);const c=d.customer;activeCustomerId=id;transactionPage=d.transactionPage;
$("detail").innerHTML="<h3>"+esc(c.full_name)+" (#"+c.id+")</h3><p>"+[["الهاتف",c.phone],["البريد",c.email],["الميلاد",dateOnly(c.date_of_birth)],["التسجيل",day(c.created_at)],["المستوى",c.tier],["النقاط",c.points],["الإنفاق",money(c.total_spent_lyd)],["QR",c.qr_status],["آخر نشاط",day(d.transactions[0]?.created_at)]].map(([l,v])=>l+": <b>"+esc(v)+"</b>").join("<br>")+"</p><h3>سجل العمليات</h3><div class=wrap><table><thead><tr>"+transactionHeaders.map(x=>"<th>"+x+"</th>").join("")+"</tr></thead><tbody id=transactions-body>"+transactionRows(d.transactions)+"</tbody></table></div><div class=bar><button id=load-more-transactions type=button>عرض عمليات أقدم</button><span id=transaction-count></span></div>";updateTransactionPager(d.transactionTotal,d.transactionSize);$("profile").showModal();}catch(_){}};
$("detail").onclick=async(e)=>{const button=e.target.closest("#load-more-transactions");if(!button||!activeCustomerId)return;const nextPage=transactionPage+1;button.disabled=true;try{const params=new URLSearchParams({page:String(nextPage),size:"50"});const d=await api("customers/"+activeCustomerId+"?"+params);$("transactions-body").insertAdjacentHTML("beforeend",transactionRows(d.transactions));transactionPage=d.transactionPage;updateTransactionPager(d.transactionTotal,d.transactionSize);}catch(_){}finally{if(button.isConnected)button.disabled=false;}};
function start(){show(true);return Promise.all([overview(),list()])}
$("login").onsubmit=async(e)=>{e.preventDefault();const admin_secret=$("pw").value;$("pw").value="";try{await api("login",{method:"POST",body:JSON.stringify({admin_secret})});await start();}catch(_){}};
$("out").onclick=async()=>{try{await api("logout",{method:"POST"});show(false);}catch(_){}};
const refreshOverview=()=>{overview().catch(()=>{});};
const refreshList=()=>{list().catch(()=>{});};
$("from").onchange=$("to").onchange=refreshOverview;
let timer;$("search").oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{pageNo=1;refreshList();},300)};
$("tier").onchange=$("sort").onchange=()=>{pageNo=1;refreshList()};
$("prev").onclick=()=>{if(pageNo>1){pageNo--;refreshList()}};$("next").onclick=()=>{pageNo++;refreshList()};
$("print").onclick=$("print2").onclick=()=>print();$("close").onclick=()=>$("profile").close();
const today=new Intl.DateTimeFormat("en-CA",{timeZone:TZ}).format(new Date());$("to").value=today;$("from").value=today.slice(0,8)+"01";
api("session").then(start).catch((error)=>{if(error.status===401)$("msg").textContent="";});
</script></body></html>`;
}
