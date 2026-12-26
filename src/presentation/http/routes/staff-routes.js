import { renderCustomerPage, renderRegistrationPage, renderStaffPage } from "../../ui/index.js";
import { htmlResponse } from "../responses/http-responses.js";

export async function dispatchStaffRoutes(request, pathname, isHttps, { config, controller }) {
  const method = request.method;
  if (method === "GET" && pathname === "/internal/card") {
    return htmlResponse(renderCustomerPage({ brandName: config.brandName, currency: config.currency }));
  }
  if (method === "GET" && pathname === "/internal/register") {
    return htmlResponse(renderRegistrationPage({ brandName: config.brandName, currency: config.currency }));
  }
  if (method === "GET" && pathname === "/staff") {
    return htmlResponse(renderStaffPage({ brandName: config.brandName, currency: config.currency }));
  }
  if (method === "GET" && pathname === "/api/staff/session/status") return controller.sessionStatus(request, isHttps);
  if (method === "POST" && pathname === "/api/staff/pin/verify") return controller.verifyPin(request, isHttps);
  if (method === "POST" && pathname === "/api/staff/lock") return controller.lock(request, isHttps);
  if (method === "POST" && pathname === "/api/admin/pin") return controller.adminPin(request, isHttps);
  if (method === "POST" && pathname === "/api/admin/qr") return controller.adminQr(request);
  if (method === "POST" && pathname === "/api/staff/customer-pin/enrollment") {
    return controller.issueCustomerPinEnrollment(request, isHttps);
  }
  if (method === "POST" && pathname === "/api/staff/identify") return controller.identify(request, isHttps);
  return null;
}
