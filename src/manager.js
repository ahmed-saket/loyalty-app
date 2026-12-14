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

const FIELDS = `id, full_name, phone, email, date_of_birth, created_at, tier, points, total_spent_lyd, qr_status`;
const SORTS = { created: "c.created_at", spent: "c.total_spent_lyd", points: "c.points", activity: "last_activity" };

export async function handleManager(request, { sql, env, isHttps, requireAdminAuth, json, html }) {
  const url = new URL(request.url);
  const path = url.pathname;
  const q = url.searchParams;
  const get = request.method === "GET";

  if (get && path === "/manager") return html(page(env.CURRENCY || "د.ل"));

  if (request.method === "POST" && path === "/api/manager/login") {
    const body = await request.json().catch(() => ({}));
    const auth = await requireAdminAuth(request, body, sql, env);
    if (!auth.ok) return auth.response;
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await sql("DELETE FROM manager_sessions WHERE expires_at <= NOW()", []);
    await sql(`INSERT INTO manager_sessions VALUES ($1, NOW() + INTERVAL '${TTL} seconds')`, [await sha256Hex(token)]);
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
    const isDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d || "") && new Date(d + "T00:00Z").toJSON()?.startsWith(d);
    if (!isDate(from) || !isDate(to) || from > to) return json({ error: "فترة غير صالحة." }, 400);
    return json((await sql(OVERVIEW, [from, to, tz]))[0]);
  }

  if (path === "/api/manager/customers") {
    const search = (q.get("search") || "").trim().replace(/[\\%_]/g, "\\$&");
    const size = [10, 25, 50].includes(Number(q.get("size"))) ? Number(q.get("size")) : 25;
    const pageNo = Math.min(100000, Math.max(1, parseInt(q.get("page"), 10) || 1));
    const rows = await sql(
      `SELECT ${FIELDS}, last_activity, COUNT(*) OVER() AS total FROM customers c
       LEFT JOIN LATERAL (SELECT MAX(created_at) AS last_activity FROM transactions WHERE customer_id=c.id) a ON TRUE
       WHERE ($1 = '' OR c.full_name ILIKE '%'||$1||'%' OR c.phone ILIKE '%'||$1||'%')
         AND ($2 = '' OR c.tier = $2)
       ORDER BY ${SORTS[q.get("sort")] || SORTS.created} DESC NULLS LAST, c.id DESC
       LIMIT $3 OFFSET $4`,
      [search, q.get("tier") || "", size, (pageNo - 1) * size]
    );
    return json({ rows, total: Number(rows[0]?.total || 0), page: pageNo, size });
  }

  const id = Number(path.match(/^\/api\/manager\/customers\/(\d{1,9})$/)?.[1]);
  if (id) {
    const [customer] = await sql(`SELECT ${FIELDS} FROM customers WHERE id=$1`, [id]);
    if (!customer) return json({ error: "العميل غير موجود." }, 404);
    const transactions = await sql(
      `SELECT id, created_at, tx_type, amount_lyd, points_delta, note, reference_tx_id
       FROM transactions WHERE customer_id=$1 ORDER BY id DESC`, [id]);
    return json({ customer, transactions });
  }
  return json({ error: "Not found" }, 404);
}

function page(currency) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>لوحة المدير – نفائس الدار</title>
<style>
body{margin:0;font-family:Tahoma,Arial,sans-serif;background:#f7f2e9;color:#3b2a1a}
header{background:#3b2a1a;color:#d4af37;padding:12px;display:flex;gap:10px;align-items:center}
header img{height:40px;border-radius:8px}header button{margin-inline-start:auto}
main,#login{max-width:1100px;margin:auto;padding:12px}
input,select,button{font:inherit;padding:8px;border:1px solid #c9a84c;border-radius:10px;background:#fff;color:#3b2a1a}
button{cursor:pointer;background:#d4af37}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin:12px 0}
.kpis div,dialog{background:#fff;border:1px solid #e4d6b0;border-radius:14px;padding:12px}
.kpis b{display:block;font-size:1.3em}
.wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;background:#fff}
th,td{padding:8px;border-bottom:1px solid #eee;text-align:start;white-space:nowrap}
dialog{width:min(900px,92vw)}[hidden]{display:none!important}
@media print{header button,.bar{display:none!important}.wrap{overflow:visible}th,td{white-space:normal;font-size:11px}
body:has(dialog[open]) main{display:none}dialog[open]{position:static;border:0;width:100%;max-height:none}}
</style></head><body>
<header><img src="/logo.jpg" alt=""><b>نفائس الدار – لوحة المدير</b><button id="out" hidden>خروج</button></header>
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
const $=(i)=>document.getElementById(i),CUR=${JSON.stringify(currency).replace(/</g, "\\u003c")};
const esc=(v)=>String(v??"—").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
const num=(v)=>Number(v).toLocaleString("en",{maximumFractionDigits:2});
const money=(v)=>num(v)+" "+CUR;
const day=(v)=>v?new Date(v).toLocaleString("en-GB",{timeZone:"Africa/Tripoli"}):"—";
let pageNo=1,seq=0;
function show(on){$("app").hidden=$("out").hidden=!on;$("login").hidden=on;if(!on){$("profile").close();$("kpis").innerHTML=$("list").innerHTML=$("detail").innerHTML=""}}
async function api(p,o){const r=await fetch("/api/manager/"+p,o),d=await r.json().catch(()=>({}));
if(!r.ok){if(r.status===401)show(false);$("msg").textContent=d.error||"حدث خطأ";throw new Error(d.error)}$("msg").textContent="";return d}
const table=(h,rows)=>"<thead><tr>"+h.map(x=>"<th>"+x+"</th>").join("")+"</tr></thead><tbody>"+(rows.join("")||"<tr><td colspan="+h.length+">لا توجد بيانات</td></tr>")+"</tbody>";
async function overview(){const f=$("from").value,t=$("to").value;$("kpis").textContent="جارٍ التحميل…";$("period").textContent="الفترة: "+f+" — "+t;
const d=await api("overview?from="+f+"&to="+t).catch(e=>{$("kpis").textContent="";throw e});
const k=[["قيمة المشتريات","purchases",money],["مرتجعات المشتريات","refunds",money],["صافي المشتريات","net",money],["عمليات الشراء","purchase_count"],["متوسط الشراء","average",money],["قيمة الخصم المستبدل","redeemed_value",money],["خصومات معكوسة","redeem_reversed",money],["إجمالي العملاء","customers"],["عملاء جدد","new_customers"],["عملاء اشتروا","buyers"],["عملاء متكررون","repeat_buyers"],["متوسط إنفاق العميل (كلي)","avg_lifetime",money],["النقاط الحالية","points_held"],["نقاط مكتسبة","points_earned"],["نقاط مستبدلة","points_redeemed"],["عمليات الاستبدال","redemptions"],["برونزي","bronze"],["فضي","silver"],["ذهبي","gold"]];
$("kpis").innerHTML=k.map(([l,key,fm=num])=>"<div>"+l+"<b>"+esc(fm(d[key]))+"</b></div>").join("")}
async function list(){const n=++seq,d=await api("customers?"+new URLSearchParams({search:$("search").value,tier:$("tier").value,sort:$("sort").value,page:pageNo}));if(n!==seq)return;
$("list").innerHTML=table(["#","الاسم","الهاتف","البريد","التسجيل","المستوى","النقاط","الإنفاق","آخر نشاط","QR"],d.rows.map(c=>"<tr><td><button data-id="+c.id+">"+c.id+"</button></td>"+[c.full_name,c.phone,c.email,day(c.created_at),c.tier,c.points,money(c.total_spent_lyd),day(c.last_activity),c.qr_status].map(v=>"<td>"+esc(v)+"</td>").join("")+"</tr>"));
$("info").textContent="صفحة "+pageNo+" — "+d.total+" عميل";$("prev").disabled=pageNo<2;$("next").disabled=pageNo*d.size>=d.total}
$("list").onclick=async(e)=>{const id=e.target.dataset.id;if(!id)return;const {customer:c,transactions:t}=await api("customers/"+id);
$("detail").innerHTML="<h3>"+esc(c.full_name)+" (#"+c.id+")</h3><p>"+[["الهاتف",c.phone],["البريد",c.email],["الميلاد",c.date_of_birth],["التسجيل",day(c.created_at)],["المستوى",c.tier],["النقاط",c.points],["الإنفاق",money(c.total_spent_lyd)],["QR",c.qr_status],["آخر نشاط",day(t[0]?.created_at)]].map(([l,v])=>l+": <b>"+esc(v)+"</b>").join("<br>")+"</p><div class=wrap><table>"+table(["#","التاريخ","النوع","المبلغ","النقاط","ملاحظة","العملية الأصلية"],t.map(x=>"<tr>"+[x.id,day(x.created_at),{EARN:"🟢 شراء",REDEEM:"🟠 استبدال",REFUND:"🔴 مرتجع"}[x.tx_type],money(x.amount_lyd),x.points_delta,x.note,x.reference_tx_id].map(v=>"<td>"+esc(v)+"</td>").join("")+"</tr>"))+"</table></div>";$("profile").showModal()};
function start(){show(true);return Promise.all([overview(),list()])}
$("login").onsubmit=async(e)=>{e.preventDefault();const admin_secret=$("pw").value;$("pw").value="";await api("login",{method:"POST",body:JSON.stringify({admin_secret})});start()};
$("out").onclick=async()=>{await api("logout",{method:"POST"});show(false)};
$("from").onchange=$("to").onchange=overview;
let timer;$("search").oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{pageNo=1;list()},300)};
$("tier").onchange=$("sort").onchange=()=>{pageNo=1;list()};
$("prev").onclick=()=>{pageNo--;list()};$("next").onclick=()=>{pageNo++;list()};
$("print").onclick=$("print2").onclick=()=>print();$("close").onclick=()=>$("profile").close();
const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Tripoli"}).format(new Date());$("to").value=today;$("from").value=today.slice(0,8)+"01";
api("session").then(start,()=>{$("msg").textContent=""});
</script></body></html>`;
}
