import { escapeHtml, sharedStyles, brandLogoImage, lucideIcon } from "./common.js";
import { qrEncoderScriptBlock } from "./qr-renderer.js";
import { STORE_CONTACT_PHONE, STORE_ADDRESS } from "../store.js";
import { whatsappShareScriptBlock } from "./whatsapp.js";

export function renderStaffPage({ brandName, currency }) {
  const safeBrand = escapeHtml(brandName);
  const safeCurrency = escapeHtml(currency);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="icon" type="image/jpeg" href="/logo.jpg" />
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
          ${brandLogoImage()}
          <div>
            <h1>${safeBrand}</h1>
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

    </div>

    <div id="cashier-screen" class="box hidden">
      <div class="brand-header">
        <div class="brand-identity">
          ${brandLogoImage()}
          <div>
            <h1>${safeBrand}</h1>
            <div class="tagline">تفاصيل ... تصنع الفارق</div>
          </div>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" id="open-admin-from-staff" class="ghost">${lucideIcon("settings")} إدارة</button>
          <button type="button" id="lock-screen-btn" class="ghost">${lucideIcon("lock")} قفل</button>
        </div>
      </div>

      <div id="auth-toast" class="banner ok hidden"></div>

      <div class="nav-row" style="margin:0 0 12px">
        <a class="nav-link" href="tel:${STORE_CONTACT_PHONE}">${STORE_CONTACT_PHONE}</a>
        <span class="muted">${STORE_ADDRESS}</span>
      </div>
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
        <div id="sc-voucher-list" class="muted" style="margin-top:8px"></div>
        <button type="button" id="btn-customer-pin-code" class="ghost full no-print" style="margin-top:10px">إصدار رمز تفعيل PIN لمرة واحدة</button>
        <button type="button" id="staff-wa-btn" class="secondary full no-print" style="margin-top:10px">${lucideIcon("gift")} مشاركة الرصيد عبر واتساب</button>
      </div>

      <label>بحث يدوي (هاتف / رقم عضوية ND-... / اسم / رمز QR)</label>
      <div style="display:flex;gap:8px">
        <input id="s-search" type="text" placeholder="091xxxxxxx أو ND-000001 أو nfq_..." />
        <button type="button" id="btn-search-customer" class="ghost" style="white-space:nowrap">بحث</button>
      </div>

      <label>قيمة الفاتورة قبل الخصم (${safeCurrency})</label>
      <input id="s-amount" type="number" step="0.01" min="0.01" placeholder="100" />

      <label>خصم إضافي على الفاتورة (${safeCurrency})</label>
      <input id="s-discount" type="number" step="0.01" min="0" value="0" />
      <label>رمز قسيمة مشتريات لاستخدامها في هذه الفاتورة (اختياري)</label>
      <input id="s-voucher-code" type="text" placeholder="NFD-..." autocomplete="off" />
      <label>طريقة الدفع</label>
      <select id="s-payment-method">
        <option value="CASH">نقداً</option>
        <option value="CARD">بطاقة مصرفية</option>
        <option value="TRANSFER">تحويل مصرفي</option>
        <option value="OTHER">أخرى</option>
      </select>

      <label>نوع احتساب النقاط</label>
      <select id="s-mult">
        <option value="1">نقاط عادية (1x)</option>
        <option value="2">نقاط مضاعفة (2x)</option>
      </select>

      <label>عدد النقاط — إصدار قسائم المشتريات</label>
      <input id="s-redeem-pts" type="number" step="200" min="200" placeholder="200" />
      <div class="muted" style="margin-top:6px">كل 5 ${safeCurrency} من قيمة الشراء المؤهلة بعد الخصومات تمنح نقطة واحدة (ويمكن تفعيل 2x). كل 200 نقطة = قسيمة بقيمة 100 ${safeCurrency}.</div>
      <div id="s-voucher-preview" class="muted" role="status" aria-live="polite" style="margin-top:4px">أدخل 200 نقطة أو مضاعفاتها لمعاينة قيمة القسيمة.</div>

      <label>ملاحظة العملية (اختياري)</label>
      <input id="s-note" type="text" placeholder="مثال: فاتورة #104" />

      <label>رقم عملية محدد للعكس (اختياري — اتركه فارغاً لعكس آخر عملية)</label>
      <input id="s-refund-tx-id" type="number" step="1" min="1" placeholder="مثال: 42" />

      <div class="row3 operation-actions">
        <button type="button" class="secondary" id="btn-earn">${lucideIcon("gift")} إضافة نقاط</button>
        <button type="button" class="warn" id="btn-redeem">استبدال نقاط</button>
        <button type="button" class="ghost" id="btn-refund">عكس / مرتجع</button>
      </div>

      <div id="s-result" class="banner neutral">جاهز للعمل.</div>

      <div class="muted no-print" style="margin-top:12px">
        <span id="session-timer-label" role="status" aria-live="polite"></span>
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
    let activeVouchers = [];
    let txInFlight = false;
    let scanProcessing = false;
    let camStream = null;
    let scanRaf = null;
    let facingMode = "environment";
    let torchOn = false;
    let qrDecoderPromise = null;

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

    function updateVoucherPreview() {
      const raw = document.getElementById("s-redeem-pts").value.trim();
      const points = /^\d+$/.test(raw) ? Number(raw) : 0;
      const preview = document.getElementById("s-voucher-preview");
      if (!raw) {
        preview.textContent = "كل 200 نقطة = قسيمة مشتريات بقيمة 100 " + CURRENCY + ".";
        return;
      }
      if (!Number.isSafeInteger(points) || points < 200 || points % 200 !== 0) {
        preview.textContent = "يجب إدخال 200 نقطة أو مضاعفاتها (400، 600، ...).";
        return;
      }
      const count = points / 200;
      preview.textContent = "سيتم إصدار " + count + " قسيمة مشتريات بقيمة إجمالية " +
        (count * 100).toFixed(2) + " " + CURRENCY + ".";
    }

    document.getElementById("s-redeem-pts").addEventListener("input", updateVoucherPreview);

    function clearOperationFields() {
      document.getElementById("s-amount").value = "";
      document.getElementById("s-discount").value = "0";
      document.getElementById("s-voucher-code").value = "";
      document.getElementById("s-payment-method").value = "CASH";
      document.getElementById("s-redeem-pts").value = "";
      document.getElementById("s-note").value = "";
      document.getElementById("s-refund-tx-id").value = "";
      document.getElementById("s-mult").value = "1";
      updateVoucherPreview();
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

    function setActiveCustomer(cust, txs, vouchers) {
      activeCustomer = cust;
      const box = document.getElementById("selected-customer-box");
      if (!cust) {
        activeTransactions = [];
        activeVouchers = [];
        box.classList.add("hidden");
        document.getElementById("sc-tx-list").textContent = "";
        document.getElementById("sc-voucher-list").textContent = "";
        return;
      }
      if (Array.isArray(txs)) {
        activeTransactions = txs.slice(0, 10);
      } else if (txs && typeof txs === "object") {
        activeTransactions = [txs].concat(activeTransactions).slice(0, 10);
      }
      if (Array.isArray(vouchers)) activeVouchers = vouchers.slice(0,100);
      box.classList.remove("hidden");
      document.getElementById("sc-name").textContent = cust.full_name;
      document.getElementById("sc-member").textContent = cust.membership_number || "";
      document.getElementById("sc-phone").textContent = cust.phone || "";
      document.getElementById("sc-points").textContent = cust.points;
      document.getElementById("sc-tier").textContent = cust.tier;
      document.getElementById("sc-qr-status").textContent = cust.qr_status || "ACTIVE";
      if (cust.phone) document.getElementById("s-search").value = cust.phone;
      renderStaffTxList();
      renderStaffVouchers(activeVouchers);
    }

    function renderStaffVouchers(vouchers) {
      const wrap = document.getElementById("sc-voucher-list");
      wrap.textContent = "";
      const title = document.createElement("div");
      title.textContent = "قسائم المشتريات:";
      wrap.appendChild(title);
      if (!Array.isArray(vouchers) || vouchers.length === 0) {
        const empty = document.createElement("div");
        empty.textContent = "لا توجد قسائم صادرة.";
        wrap.appendChild(empty);
        return;
      }
      vouchers.slice(0,8).forEach(function(voucher) {
        const row = document.createElement("div");
        row.className = "tx";
        const label = document.createElement("span");
        label.textContent = voucher.voucher_code + " — " + voucher.status;
        const balance = document.createElement("strong");
        balance.textContent = Number(voucher.remaining_value_lyd || 0).toFixed(2) + " " + CURRENCY;
        row.appendChild(label);
        row.appendChild(balance);
        wrap.appendChild(row);
      });
    }

    function stopCamera() {
      if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = null; }
      if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
      const video = document.getElementById("qr-video");
      if (video) {
        video.pause();
        video.srcObject = null;
      }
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
        setActiveCustomer(data.customer, data.transactions || [], data.vouchers || []);
        setBanner(out, "تم تحديد العميل: " + data.customer.full_name + " (" + data.customer.points + " نقطة)", "ok");
        return true;
      } catch (_) {
        setBanner(out, "تعذر الاتصال بالخادم أثناء البحث.", "err");
        return false;
      }
    }

    async function ensureQrDecoder() {
      if (typeof window.jsQR === "function") return;
      if (!qrDecoderPromise) {
        qrDecoderPromise = new Promise((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "/jsQR.js";
          script.async = true;
          script.onload = () => {
            if (typeof window.jsQR === "function") resolve();
            else reject(new Error("تعذر تهيئة قارئ QR."));
          };
          script.onerror = () => {
            script.remove();
            qrDecoderPromise = null;
            reject(new Error("تعذر تحميل قارئ QR. تحقق من اتصال الإنترنت ثم أعد المحاولة."));
          };
          document.head.appendChild(script);
        });
      }
      return qrDecoderPromise;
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
      video.pause();
      video.srcObject = null;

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

        let detector = null;
        if (typeof window.BarcodeDetector === "function") {
          try {
            if (typeof window.BarcodeDetector.getSupportedFormats === "function") {
              const formats = await window.BarcodeDetector.getSupportedFormats();
              if (!Array.isArray(formats) || !formats.includes("qr_code")) {
                throw new Error("QR format is not supported by BarcodeDetector.");
              }
            }
            detector = new window.BarcodeDetector({ formats: ["qr_code"] });
          } catch (_) {
            detector = null;
          }
        }

        if (!detector) {
          camStatus.textContent = "الكاميرا تعمل. جارٍ تحميل قارئ QR المتوافق...";
          await ensureQrDecoder();
        }

        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("تعذر تهيئة قارئ QR على هذا الجهاز.");
        let lastScanAt = 0;
        camStatus.textContent = "وجّه الكاميرا نحو رمز QR الخاص بالعميل...";
        const tick = async function(timestamp) {
          if (!camStream || scanProcessing) return;
          if (video.readyState >= 2 && timestamp - lastScanAt >= 140) {
            lastScanAt = timestamp;
            try {
              let rawValue = "";
              if (detector) {
                const codes = await detector.detect(video);
                if (codes && codes.length > 0 && codes[0].rawValue) {
                  rawValue = String(codes[0].rawValue).trim();
                }
              } else {
                const width = Math.min(video.videoWidth || 0, 640);
                const height = width > 0
                  ? Math.max(1, Math.round(width * video.videoHeight / video.videoWidth))
                  : 0;
                if (width > 0 && height > 0) {
                  if (canvas.width !== width || canvas.height !== height) {
                    canvas.width = width;
                    canvas.height = height;
                  }
                  context.drawImage(video, 0, 0, width, height);
                  const frame = context.getImageData(0, 0, width, height);
                  const code = window.jsQR(frame.data, width, height, { inversionAttempts: "attemptBoth" });
                  if (code && code.data) rawValue = String(code.data).trim();
                }
              }

              if (rawValue) {
                scanProcessing = true;
                const ok = await identifyOnServer(
                  rawValue.startsWith("nfq_") ? { qr_token: rawValue } : { query: rawValue }
                );
                stopCamera();
                if (!ok) scanProcessing = false;
                return;
              }
            } catch (_) {}
          }
          if (camStream && !scanProcessing) scanRaf = requestAnimationFrame(tick);
        };
        scanRaf = requestAnimationFrame(tick);
      } catch (err) {
        if (camStream) {
          camStream.getTracks().forEach((track) => track.stop());
          camStream = null;
        }
        video.pause();
        video.srcObject = null;
        const denied = err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
        camStatus.textContent = denied
          ? "تم رفض إذن الكاميرا. يرجى السماح بالوصول للكاميرا من إعدادات المتصفح أو استخدام البحث اليدوي."
          : (err && err.message ? err.message : "تعذر تشغيل الكاميرا. يمكنك إعادة المحاولة أو استخدام البحث اليدوي.");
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

    document.getElementById("btn-customer-pin-code").addEventListener("click", async function() {
      if (!activeCustomer) {
        setBanner(out, "يرجى تحديد العميل أولاً لإصدار رمز تفعيل PIN.", "err");
        return;
      }
      try {
        const response = await fetch("/api/staff/customer-pin/enrollment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(targetIdentityPayload())
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setBanner(out, data.error || "تعذر إصدار رمز التفعيل.", "err");
          return;
        }
        setBanner(out, "رمز التفعيل المؤقت للعميل: " + data.enrollment_code +
          " — صالح لمدة 15 دقيقة ويستخدم مرة واحدة. سلّمه للعميل بأمان.", "ok");
      } catch (_) {
        setBanner(out, "تعذر الاتصال بالخادم لإصدار رمز التفعيل.", "err");
      }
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
      if (!/^\d{4,8}$/.test(newPin)) {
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
          discount_lyd: document.getElementById("s-discount").value || "0",
          voucher_code: document.getElementById("s-voucher-code").value.trim(),
          payment_method: document.getElementById("s-payment-method").value,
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
          setActiveCustomer(data.customer, data.duplicate ? undefined : data.transaction, data.vouchers);
          setBanner(
            out,
            (data.duplicate ? "هذه العملية مسجلة مسبقاً ولم تتكرر. " : "") + "تمت إضافة " +
              data.earned_points +
              " نقطة للعميل " +
              data.customer.full_name +
              ". رقم الفاتورة: " + (data.invoice?.invoice_number || "—") +
              ". النقد المحصل: " + (data.invoice?.amount_collected_lyd || 0) + " " + CURRENCY +
              ". قيمة الشراء المؤهلة: " + (data.invoice?.eligible_purchase_lyd || 0) + " " + CURRENCY +
              ". قيمة القسيمة المستخدمة: " + (data.voucher_applied_lyd || 0) + " " + CURRENCY +
              "\\nالرصيد الحالي: " + data.customer.points + " نقطة",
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
      const requestedPoints = Number(document.getElementById("s-redeem-pts").value);
      if (!Number.isSafeInteger(requestedPoints) || requestedPoints < 200 || requestedPoints % 200 !== 0) {
        setBanner(out, "يجب إدخال 200 نقطة أو مضاعفاتها لإصدار قسيمة بقيمة 100 د.ل لكل 200 نقطة.", "err");
        return;
      }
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
          setActiveCustomer(data.customer, data.duplicate ? undefined : data.transaction, data.vouchers);
          setBanner(
            out,
            (data.duplicate ? "هذه العملية مسجلة مسبقاً ولم تتكرر. " : "") +
              "تم إصدار " + data.voucher_count + " قسيمة مشتريات؛ قيمة كل قسيمة " +
              data.voucher_value_lyd + " " + CURRENCY + "، والإجمالي " +
              data.discount_lyd + " " + CURRENCY + ". تم استبدال " +
              data.redeemed_points + " نقطة. الرصيد المتبقي: " +
              data.customer.points + " نقطة",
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
      if (txIdRaw && !/^\d+$/.test(txIdRaw)) {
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
          setActiveCustomer(data.customer, data.transaction, data.vouchers);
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
