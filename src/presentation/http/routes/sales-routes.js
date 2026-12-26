export async function dispatchSalesRoutes(request, pathname, isHttps, controller) {
  const method = request.method;
  if (method === "POST" && pathname === "/api/staff/earn") return controller.earn(request, isHttps);
  if (method === "POST" && pathname === "/api/staff/redeem") return controller.redeem(request, isHttps);
  if (method === "POST" && pathname === "/api/staff/refund") return controller.refund(request, isHttps);
  return null;
}
