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
