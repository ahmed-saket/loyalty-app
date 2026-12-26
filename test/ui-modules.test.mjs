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
  assert.ok(html.includes("function toAsciiDigits(value)"));
  assert.ok(html.includes(".replace(/[٠-٩]/g"));
  assert.ok(html.includes(".replace(/[۰-۹]/g"));
  assert.ok(html.includes(".replace(/[０-９]/g"));
  assert.ok(html.includes('toAsciiDigits(document.getElementById("pin-input").value).trim()'));
  assert.ok(html.includes("forEach(bindDigitNormalizer)"));
  assert.equal(html.split("!/^[0-9]{6}$/.test(pin)").length - 1, 2,
    "both login and PIN enrollment must emit a real six-digit check");
});
