export async function dispatchVoucherRoutes(request, pathname, customerController) {
  if (request.method === "GET" && pathname === "/api/customer/vouchers") {
    return customerController.listVouchers(request);
  }
  return null;
}
