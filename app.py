import io
import json
import os
import re
import secrets
import sqlite3
from datetime import datetime, timedelta
from functools import wraps
from pathlib import Path

from flask import (
    Flask,
    jsonify,
    redirect,
    render_template,
    request,
    send_file,
    session,
    url_for,
)

BASE_DIR = Path(__file__).resolve().parent
BACKUP_DIR = BASE_DIR / "backups"

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "nafaes-aldar-lyd-secret-2026")
app.permanent_session_lifetime = timedelta(hours=12)

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
USE_POSTGRES = bool(DATABASE_URL)
DB_PATH = os.environ.get("LOYALTY_DB_PATH", str(BASE_DIR / "loyalty.db"))
STAFF_PIN = os.environ.get("STAFF_PIN", "2026")

if USE_POSTGRES:
    import psycopg
    from psycopg.rows import dict_row

# قواعد النقاط والفئات بالعملة الليبية (د.ل - LYD)
WELCOME_BONUS_POINTS = 25
POINTS_PER_5_LYD_HOME = 1
POINTS_PER_5_LYD_ANTIQUES = 2
SILVER_THRESHOLD_LYD = 1500.0
GOLD_THRESHOLD_LYD = 4500.0

REWARDS_CATALOG = [
    {"id": 1, "title": "قسيمة خصم 10 د.ل", "points": 100},
    {"id": 2, "title": "قسيمة خصم 25 د.ل", "points": 240},
    {"id": 3, "title": "رصيد تحف 60 د.ل", "points": 550},
]

TIER_LABELS_AR = {
    "Standard": "عضو الدار",
    "Silver": "عضو فضي",
    "Gold": "عضو ذهبي",
}


class DBConnectionWrapper:
    """غلاف موحد لاتصال SQLite و PostgreSQL لتسهيل المعاملات والاستعلامات."""

    def __init__(self, raw_conn, is_postgres: bool):
        self.raw_conn = raw_conn
        self.is_postgres = is_postgres
        self._tx_active = False

    def _adapt_sql(self, sql: str) -> str:
        if self.is_postgres:
            return sql.replace("?", "%s")
        return sql

    def execute(self, sql: str, params=()):
        adapted = self._adapt_sql(sql)
        if self.is_postgres:
            cur = self.raw_conn.cursor(row_factory=dict_row)
            cur.execute(adapted, params)
            return cur
        return self.raw_conn.execute(adapted, params)

    def begin_write(self):
        self._tx_active = True
        if not self.is_postgres:
            self.raw_conn.execute("BEGIN IMMEDIATE")

    def commit(self):
        self.raw_conn.commit()
        self._tx_active = False

    def rollback(self):
        try:
            self.raw_conn.rollback()
        finally:
            self._tx_active = False

    def close(self):
        self.raw_conn.close()


def normalize_ly_phone(raw_phone: str) -> str:
    """توحيد صيغة رقم الهاتف الليبي (09xxxxxxxx) ومعالجة الأرقام العربية والمقدمة الدولية."""
    if not raw_phone:
        return ""
    arabic_digits = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
    cleaned = raw_phone.translate(arabic_digits)
    digits = re.sub(r"\D", "", cleaned)

    if digits.startswith("00218"):
        digits = "0" + digits[5:]
    elif digits.startswith("218") and len(digits) >= 12:
        digits = "0" + digits[3:]
    elif digits.startswith("9") and len(digits) == 9:
        digits = "0" + digits

    return digits


def is_valid_ly_phone(normalized_phone: str) -> bool:
    """التحقق من أن الرقم الليبي الموحد يبدأ بـ 09 أو 02 بطول 10 أرقام."""
    return bool(re.fullmatch(r"0(?:9\d{8}|2\d{8})", normalized_phone or ""))


def format_whatsapp_phone(normalized_phone: str) -> str:
    """تحويل رقم الهاتف الليبي إلى صيغة واتساب الدولية (2189xxxxxxxx)."""
    digits = re.sub(r"\D", "", normalized_phone or "")
    if digits.startswith("00218"):
        return digits[2:]
    if digits.startswith("0") and len(digits) == 10:
        return "218" + digits[1:]
    if digits.startswith("9") and len(digits) == 9:
        return "218" + digits
    return digits


def get_db() -> DBConnectionWrapper:
    if USE_POSTGRES:
        conn = psycopg.connect(DATABASE_URL)
        return DBConnectionWrapper(conn, is_postgres=True)

    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return DBConnectionWrapper(conn, is_postgres=False)


def init_db():
    conn = get_db()
    try:
        if USE_POSTGRES:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS customers (
                    customer_id SERIAL PRIMARY KEY,
                    public_token TEXT UNIQUE NOT NULL,
                    full_name TEXT NOT NULL,
                    phone_number TEXT UNIQUE NOT NULL,
                    points_balance INTEGER DEFAULT 0,
                    lifetime_spend DOUBLE PRECISION DEFAULT 0.0,
                    tier TEXT DEFAULT 'Standard',
                    created_at TEXT NOT NULL
                );
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS transactions (
                    tx_id SERIAL PRIMARY KEY,
                    customer_id INTEGER NOT NULL REFERENCES customers(customer_id),
                    tx_type TEXT NOT NULL,
                    category TEXT,
                    receipt_no TEXT,
                    amount_lyd DOUBLE PRECISION DEFAULT 0.0,
                    points_changed INTEGER NOT NULL,
                    note TEXT,
                    staff_actor TEXT,
                    created_at TEXT NOT NULL
                );
            """)
            conn.execute(
                "ALTER TABLE transactions ADD COLUMN IF NOT EXISTS staff_actor TEXT;"
            )
        else:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS customers (
                    customer_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    public_token TEXT UNIQUE NOT NULL,
                    full_name TEXT NOT NULL,
                    phone_number TEXT UNIQUE NOT NULL,
                    points_balance INTEGER DEFAULT 0,
                    lifetime_spend REAL DEFAULT 0.0,
                    tier TEXT DEFAULT 'Standard',
                    created_at TEXT NOT NULL
                );
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS transactions (
                    tx_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    customer_id INTEGER NOT NULL,
                    tx_type TEXT NOT NULL,
                    category TEXT,
                    receipt_no TEXT,
                    amount_lyd REAL DEFAULT 0.0,
                    points_changed INTEGER NOT NULL,
                    note TEXT,
                    staff_actor TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
                );
            """)
            cols = [
                r["name"]
                for r in conn.execute("PRAGMA table_info(transactions)").fetchall()
            ]
            if "staff_actor" not in cols:
                conn.execute("ALTER TABLE transactions ADD COLUMN staff_actor TEXT")
        conn.commit()
    finally:
        conn.close()


def create_sqlite_backup() -> Path:
    """إنشاء نسخة احتياطية متماسكة لقاعدة بيانات SQLite."""
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_file = BACKUP_DIR / f"loyalty_backup_{stamp}.db"
    src = sqlite3.connect(DB_PATH, timeout=10.0)
    dst = sqlite3.connect(str(backup_file))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    return backup_file


def calculate_tier(lifetime_spend: float) -> str:
    if lifetime_spend >= GOLD_THRESHOLD_LYD:
        return "Gold"
    if lifetime_spend >= SILVER_THRESHOLD_LYD:
        return "Silver"
    return "Standard"


def get_next_tier_info(lifetime_spend) -> dict:
    spend = float(lifetime_spend or 0.0)
    if spend < SILVER_THRESHOLD_LYD:
        remaining = round(SILVER_THRESHOLD_LYD - spend, 2)
        pct = max(0, min(100, round((spend / SILVER_THRESHOLD_LYD) * 100, 1)))
        return {"next_tier": "عضو فضي", "remaining_lyd": remaining, "progress_pct": pct}
    if spend < GOLD_THRESHOLD_LYD:
        remaining = round(GOLD_THRESHOLD_LYD - spend, 2)
        span = GOLD_THRESHOLD_LYD - SILVER_THRESHOLD_LYD
        pct = max(0, min(100, round(((spend - SILVER_THRESHOLD_LYD) / span) * 100, 1)))
        return {"next_tier": "عضو ذهبي", "remaining_lyd": remaining, "progress_pct": pct}
    return {"next_tier": None, "remaining_lyd": 0.0, "progress_pct": 100}


def staff_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get("is_staff"):
            return jsonify({"error": "غير مصرح — يرجى تسجيل الدخول"}), 401
        return f(*args, **kwargs)

    return decorated


# تهيئة الجداول عند استيراد التطبيق بواسطة Gunicorn أو تشغيله مباشرة
try:
    init_db()
except Exception as exc:
    app.logger.warning("Database init skipped or pending env: %s", exc)


# --- مسارات العملاء ---


@app.route("/", methods=["GET", "POST"])
@app.route("/join", methods=["GET", "POST"])
def join():
    if request.method == "POST":
        action = request.form.get("action", "join")
        full_name = " ".join(request.form.get("full_name", "").strip().split())
        raw_phone = request.form.get("phone_number", "")
        phone = normalize_ly_phone(raw_phone)

        if not is_valid_ly_phone(phone):
            return render_template(
                "join.html",
                error="يرجى إدخال رقم هاتف ليبي صحيح (مثال: 0912345678).",
                mode=action,
                phone_prefill=raw_phone,
            )

        conn = get_db()
        try:
            existing = conn.execute(
                "SELECT public_token FROM customers WHERE phone_number = ?", (phone,)
            ).fetchone()

            if existing:
                return redirect(url_for("view_card", token=existing["public_token"]))

            if action == "login":
                return render_template(
                    "join.html",
                    error="هذا الرقم غير مسجل بعد. أدخل اسمك بالأسفل لإنشاء بطاقتك واستلام الهدية الترحيبية.",
                    mode="join",
                    phone_prefill=phone,
                )

            if not full_name or len(full_name) < 2:
                return render_template(
                    "join.html",
                    error="يرجى إدخال الاسم بالكامل لإتمام التسجيل.",
                    mode="join",
                    phone_prefill=phone,
                )

            token = secrets.token_urlsafe(8)
            now = datetime.now().strftime("%Y-%m-%d %H:%M")

            conn.begin_write()
            if USE_POSTGRES:
                row = conn.execute(
                    """INSERT INTO customers (public_token, full_name, phone_number, points_balance, lifetime_spend, tier, created_at)
                       VALUES (%s, %s, %s, %s, 0.0, 'Standard', %s)
                       RETURNING customer_id""",
                    (token, full_name, phone, WELCOME_BONUS_POINTS, now),
                ).fetchone()
                cust_id = row["customer_id"]
            else:
                cur = conn.execute(
                    """INSERT INTO customers (public_token, full_name, phone_number, points_balance, lifetime_spend, tier, created_at)
                       VALUES (?, ?, ?, ?, 0.0, 'Standard', ?)""",
                    (token, full_name, phone, WELCOME_BONUS_POINTS, now),
                )
                cust_id = cur.lastrowid

            conn.execute(
                """INSERT INTO transactions (customer_id, tx_type, category, receipt_no, amount_lyd, points_changed, note, staff_actor, created_at)
                   VALUES (?, 'EARN', 'Welcome Bonus', 'WELCOME', 0, ?, 'هدية ترحيبية عند التسجيل', 'SYSTEM', ?)""",
                (cust_id, WELCOME_BONUS_POINTS, now),
            )
            conn.commit()
        except Exception as exc:
            conn.rollback()
            is_unique_err = (
                isinstance(exc, sqlite3.IntegrityError)
                or (USE_POSTGRES and getattr(exc, "sqlstate", "") == "23505")
            )
            if is_unique_err:
                existing = conn.execute(
                    "SELECT public_token FROM customers WHERE phone_number = ?", (phone,)
                ).fetchone()
                if existing:
                    return redirect(url_for("view_card", token=existing["public_token"]))
                return render_template(
                    "join.html",
                    error="تعذر إتمام التسجيل، يرجى المحاولة مرة أخرى.",
                    mode="join",
                    phone_prefill=phone,
                )
            raise
        finally:
            conn.close()

        return redirect(url_for("view_card", token=token))

    return render_template("join.html", mode="join", phone_prefill="")


@app.route("/login", methods=["GET", "POST"])
def customer_login():
    if request.method == "POST":
        raw_phone = request.form.get("phone_number", "")
        phone = normalize_ly_phone(raw_phone)

        if not is_valid_ly_phone(phone):
            return render_template(
                "join.html",
                error="يرجى إدخال رقم هاتف ليبي صحيح (مثال: 0912345678).",
                mode="login",
                phone_prefill=raw_phone,
            )

        conn = get_db()
        try:
            existing = conn.execute(
                "SELECT public_token FROM customers WHERE phone_number = ?", (phone,)
            ).fetchone()
        finally:
            conn.close()

        if existing:
            return redirect(url_for("view_card", token=existing["public_token"]))

        return render_template(
            "join.html",
            error="الرقم غير مسجل. يمكنك التسجيل الآن في ثوانٍ.",
            mode="join",
            phone_prefill=phone,
        )

    return render_template("join.html", mode="login", phone_prefill="")


@app.route("/card/<token>")
def view_card(token):
    conn = get_db()
    try:
        customer = conn.execute(
            "SELECT * FROM customers WHERE public_token = ?", (token,)
        ).fetchone()

        if not customer:
            return "البطاقة غير موجودة.", 404

        history = conn.execute(
            """SELECT tx_type, category, amount_lyd, points_changed, note, created_at
               FROM transactions WHERE customer_id = ? ORDER BY tx_id DESC LIMIT 10""",
            (customer["customer_id"],),
        ).fetchall()
    finally:
        conn.close()

    tier_ar = TIER_LABELS_AR.get(customer["tier"], "عضو الدار")
    next_tier_info = get_next_tier_info(customer["lifetime_spend"])
    return render_template(
        "card.html",
        customer=customer,
        tier_ar=tier_ar,
        next_tier_info=next_tier_info,
        history=history,
        rewards=REWARDS_CATALOG,
    )


@app.route("/manifest.json")
def manifest():
    return jsonify({
        "name": "نفائسُ الدَّار - برنامج الولاء",
        "short_name": "نفائس الدار",
        "start_url": "/login",
        "display": "standalone",
        "background_color": "#18181a",
        "theme_color": "#18181a",
        "icons": [
            {
                "src": "/static/logo.jpg",
                "sizes": "512x512",
                "type": "image/jpeg",
            }
        ],
    })


# --- مسارات الكاشير والنسخ الاحتياطي ---


@app.route("/staff", methods=["GET", "POST"])
def staff_portal():
    error = None
    if request.method == "POST":
        pin_entered = request.form.get("pin", "").strip()
        actor_label = " ".join(request.form.get("staff_name", "").strip().split()) or "كاشير"
        if pin_entered == STAFF_PIN:
            session.permanent = True
            session["is_staff"] = True
            session["staff_actor"] = actor_label
        else:
            error = "الرمز السري للكاشير غير صحيح."

    return render_template(
        "staff.html",
        authenticated=bool(session.get("is_staff")),
        staff_actor=session.get("staff_actor", "كاشير"),
        rewards=REWARDS_CATALOG,
        error=error,
    )


@app.route("/staff/logout")
def staff_logout():
    session.pop("is_staff", None)
    session.pop("staff_actor", None)
    return redirect(url_for("staff_portal"))


@app.route("/staff/backup")
@staff_required
def staff_download_backup():
    if USE_POSTGRES:
        conn = get_db()
        try:
            customers = conn.execute(
                "SELECT * FROM customers ORDER BY customer_id ASC"
            ).fetchall()
            transactions = conn.execute(
                "SELECT * FROM transactions ORDER BY tx_id ASC"
            ).fetchall()
        finally:
            conn.close()

        payload = {
            "exported_at": datetime.now().isoformat(),
            "customers": [dict(r) for r in customers],
            "transactions": [dict(r) for r in transactions],
        }
        buf = io.BytesIO(json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8"))
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        return send_file(
            buf,
            as_attachment=True,
            download_name=f"nafaes_loyalty_backup_{stamp}.json",
            mimetype="application/json",
        )

    if not os.path.exists(DB_PATH):
        return jsonify({"error": "قاعدة البيانات غير موجودة."}), 404
    backup_path = create_sqlite_backup()
    return send_file(backup_path, as_attachment=True, download_name=backup_path.name)


@app.route("/api/customer/lookup")
@staff_required
def api_lookup():
    raw_query = request.args.get("q", "").strip()
    if not raw_query:
        return jsonify({"error": "يرجى إدخال رقم الهاتف أو مسح رمز QR."}), 400

    if "/card/" in raw_query:
        token_or_phone = raw_query.split("/card/")[-1].strip("/").split("?")[0]
    else:
        normalized = normalize_ly_phone(raw_query)
        token_or_phone = normalized if normalized else raw_query

    conn = get_db()
    try:
        customer = conn.execute(
            "SELECT * FROM customers WHERE public_token = ? OR phone_number = ?",
            (token_or_phone, token_or_phone),
        ).fetchone()
    finally:
        conn.close()

    if not customer:
        return jsonify({"error": "العميل غير مسجل"}), 404

    data = dict(customer)
    data["tier_ar"] = TIER_LABELS_AR.get(customer["tier"], "عضو الدار")
    data["wa_phone"] = format_whatsapp_phone(customer["phone_number"])
    data["card_path"] = url_for("view_card", token=customer["public_token"])
    return jsonify(data)


@app.route("/api/transaction/earn", methods=["POST"])
@staff_required
def api_earn():
    data = request.get_json(silent=True) or {}
    customer_id = data.get("customer_id")
    raw_amount = str(data.get("amount_lyd", "")).strip()
    category = data.get("category", "Home Goods")
    receipt_no = str(data.get("receipt_no", "")).strip()
    actor = session.get("staff_actor", "كاشير")

    if not customer_id:
        return jsonify({"error": "يرجى اختيار العميل أولاً."}), 400

    if not raw_amount or not receipt_no:
        return jsonify({"error": "يرجى إدخال رقم الفاتورة والمبلغ بالدينار الليبي."}), 400

    arabic_digits = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
    cleaned_amount = raw_amount.translate(arabic_digits)

    try:
        amount = float(cleaned_amount)
    except ValueError:
        return jsonify({"error": "المبلغ يجب أن يكون رقماً صحيحاً."}), 400

    if amount <= 0:
        return jsonify({"error": "المبلغ يجب أن يكون أكبر من صفر."}), 400

    is_antique = category == "Antiques"
    rate = POINTS_PER_5_LYD_ANTIQUES if is_antique else POINTS_PER_5_LYD_HOME
    points_earned = int((amount // 5) * rate)
    note_ar = (
        f"تحف وقطع فريدة ({amount:g} د.ل - 2x)"
        if is_antique
        else f"أدوات منزلية ({amount:g} د.ل)"
    )

    conn = get_db()
    try:
        conn.begin_write()
        dup = conn.execute(
            "SELECT tx_id FROM transactions WHERE receipt_no = ? AND tx_type = 'EARN'",
            (receipt_no,),
        ).fetchone()
        if dup:
            conn.rollback()
            return jsonify({"error": f"الفاتورة رقم #{receipt_no} مسجلة من قبل."}), 400

        lock_clause = " FOR UPDATE" if USE_POSTGRES else ""
        cust = conn.execute(
            f"SELECT * FROM customers WHERE customer_id = ?{lock_clause}",
            (customer_id,),
        ).fetchone()
        if not cust:
            conn.rollback()
            return jsonify({"error": "العميل غير موجود."}), 404

        new_points = cust["points_balance"] + points_earned
        new_spend = round(float(cust["lifetime_spend"]) + amount, 2)
        new_tier = calculate_tier(new_spend)
        now = datetime.now().strftime("%Y-%m-%d %H:%M")

        conn.execute(
            """UPDATE customers SET points_balance = ?, lifetime_spend = ?, tier = ?
               WHERE customer_id = ?""",
            (new_points, new_spend, new_tier, customer_id),
        )
        conn.execute(
            """INSERT INTO transactions (customer_id, tx_type, category, receipt_no, amount_lyd, points_changed, note, staff_actor, created_at)
               VALUES (?, 'EARN', ?, ?, ?, ?, ?, ?, ?)""",
            (customer_id, category, receipt_no, amount, points_earned, note_ar, actor, now),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    card_url = request.url_root.rstrip("/") + url_for("view_card", token=cust["public_token"])
    tier_ar = TIER_LABELS_AR.get(new_tier, "عضو الدار")
    wa_message = (
        f"أهلاً بك {cust['full_name']} في نفائسُ الدَّار ✨\n"
        f"تم تسجيل فاتورتك بنجاح وإضافة +{points_earned} نقطة مقابل مشتريات بقيمة {amount:g} د.ل.\n"
        f"رصيدك الحالي: {new_points} نقطة ({tier_ar}).\n"
        f"رابط بطاقتك الرقمية: {card_url}"
    )

    return jsonify({
        "message": f"تم إضافة +{points_earned} نقطة بنجاح!",
        "points_balance": new_points,
        "lifetime_spend": new_spend,
        "tier": new_tier,
        "tier_ar": tier_ar,
        "wa_phone": format_whatsapp_phone(cust["phone_number"]),
        "wa_message": wa_message,
    })


@app.route("/api/transaction/redeem", methods=["POST"])
@staff_required
def api_redeem():
    data = request.get_json(silent=True) or {}
    customer_id = data.get("customer_id")
    actor = session.get("staff_actor", "كاشير")

    if not customer_id:
        return jsonify({"error": "يرجى اختيار العميل أولاً."}), 400

    try:
        reward_id = int(data.get("reward_id", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "المكافأة غير صالحة."}), 400

    reward = next((r for r in REWARDS_CATALOG if r["id"] == reward_id), None)
    if not reward:
        return jsonify({"error": "المكافأة غير صالحة."}), 400

    conn = get_db()
    try:
        conn.begin_write()
        lock_clause = " FOR UPDATE" if USE_POSTGRES else ""
        cust = conn.execute(
            f"SELECT * FROM customers WHERE customer_id = ?{lock_clause}",
            (customer_id,),
        ).fetchone()
        if not cust:
            conn.rollback()
            return jsonify({"error": "العميل غير موجود."}), 404

        if cust["points_balance"] < reward["points"]:
            conn.rollback()
            return jsonify({"error": "رصيد النقاط غير كافٍ لهذه المكافأة."}), 400

        new_points = cust["points_balance"] - reward["points"]
        now = datetime.now().strftime("%Y-%m-%d %H:%M")

        conn.execute(
            "UPDATE customers SET points_balance = ? WHERE customer_id = ?",
            (new_points, customer_id),
        )
        conn.execute(
            """INSERT INTO transactions (customer_id, tx_type, category, receipt_no, amount_lyd, points_changed, note, staff_actor, created_at)
               VALUES (?, 'REDEEM', 'Reward', 'REDEEM', 0, ?, ?, ?, ?)""",
            (customer_id, -reward["points"], f"استبدال: {reward['title']}", actor, now),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

    card_url = request.url_root.rstrip("/") + url_for("view_card", token=cust["public_token"])
    wa_message = (
        f"أهلاً بك {cust['full_name']} في نفائسُ الدَّار ✨\n"
        f"تم استبدال مكافأة: {reward['title']} (-{reward['points']} نقطة).\n"
        f"رصيدك المتبقي: {new_points} نقطة.\n"
        f"رابط بطاقتك الرقمية: {card_url}"
    )

    return jsonify({
        "message": f"تم استبدال: {reward['title']}",
        "points_balance": new_points,
        "wa_phone": format_whatsapp_phone(cust["phone_number"]),
        "wa_message": wa_message,
    })


if __name__ == "__main__":
    init_db()
    is_debug = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=5000, debug=is_debug)