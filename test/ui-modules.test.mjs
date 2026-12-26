import test from "node:test";
import assert from "node:assert/strict";
import { renderCustomerPage as publicCustomer, renderRegistrationPage as publicRegistration, renderStaffPage as publicStaff } from "../src/ui.js";
import { renderCustomerPage as customer } from "../src/ui/customer.js";
import { renderRegistrationPage as registration } from "../src/ui/registration.js";
import { renderStaffPage as staff } from "../src/ui/staff.js";
import { qrEncoderScriptBlock } from "../src/ui/qr-renderer.js";
import { whatsappShareScriptBlock } from "../src/ui/whatsapp.js";

test("UI page modules preserve the public renderer exports", () => {
  assert.equal(publicCustomer, customer);
  assert.equal(publicRegistration, registration);
  assert.equal(publicStaff, staff);
});

test("shared UI script modules remain available", () => {
  assert.match(qrEncoderScriptBlock(), /function buildQrSvg/);
  assert.match(whatsappShareScriptBlock(), /shareCustomerViaWhatsApp/);
});

test("cashier QR scanning has a decoder fallback when BarcodeDetector is unavailable", () => {
  const html = staff({ brandName: "نفائس الدار", currency: "د.ل" });
  assert.match(html, /async function ensureQrDecoder\(\)/);
  assert.match(html, /script\.src = "\/jsQR\.js"/);
  assert.match(html, /window\.jsQR\(frame\.data, width, height/);
  assert.match(html, /operation-actions/);
});

test("customer membership card renders when the optional voucher request fails", () => {
  const html = customer({ brandName: "نفائس الدار", currency: "د.ل" });
  const start = html.indexOf("async function renderAuthenticatedCustomer(data)");
  const end = html.indexOf("async function doCustomerLogin()", start);
  assert.ok(start >= 0 && end > start, "authenticated customer renderer is present");
  const renderer = html.slice(start, end);
  assert.match(renderer, /try\s*\{/);
  assert.match(renderer, /catch\s*\(_\)\s*\{/);
  assert.match(renderer, /renderCustomer\(data\.customer, data\.transactions \|\| \[\], vouchers\)/);
});

test("customer login normalizes Arabic, Persian, and full-width digits before PIN validation", () => {
  const html = customer({ brandName: "نفائس الدار", currency: "د.ل" });
  assert.match(html, /function toAsciiDigits\\(value\\)/);
  assert.match(html, /replace\\(\\/[٠-٩]\\//);
  assert.match(html, /replace\\(\\/[۰-۹]\\//);
  assert.match(html, /replace\\(\\/[０-９]\\//);
  assert.match(html, /toAsciiDigits\\(document\\.getElementById\\("pin-input"\\)\\.value\\)\\.trim\\(\\)/);
  assert.match(html, /forEach\\(bindDigitNormalizer\\)/);
});
