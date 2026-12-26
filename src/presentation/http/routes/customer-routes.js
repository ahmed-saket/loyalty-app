import { renderCustomerPage, renderRegistrationPage } from "../../ui/index.js";
import { htmlResponse } from "../responses/http-responses.js";

export function matchCustomerShellRoute(method, pathname, { brandName, currency }) {
  if (method === "GET" && pathname === "/") {
    return htmlResponse(renderCustomerPage({ brandName, currency }), 200, { audience: "customer" });
  }
  if (method === "GET" && pathname === "/register") {
    return htmlResponse(renderRegistrationPage({ brandName, currency }), 200, { audience: "customer" });
  }
  return null;
}

export async function dispatchCustomerRoutes(request, pathname, isHttps, controller) {
  const method = request.method;
  if (method === "POST" && pathname === "/api/register") return controller.register(request, isHttps);
  if (method === "POST" && pathname === "/api/login") return controller.login(request, isHttps);
  if (method === "POST" && pathname === "/api/customer/pin/enroll") return controller.enrollPin(request, isHttps);
  if (method === "GET" && pathname === "/api/customer/session") return controller.getSession(request, isHttps);
  if (method === "POST" && pathname === "/api/customer/logout") return controller.logout(request, isHttps);
  return null;
}
