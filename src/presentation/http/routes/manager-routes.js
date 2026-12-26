export async function dispatchManagerRoutes(request, pathname, isHttps, managerController) {
  if (pathname === "/manager" || pathname.startsWith("/api/manager/")) {
    return managerController.handle(request, isHttps);
  }
  return null;
}
