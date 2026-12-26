import { handleAppUpdate } from "./app-update.js";
import { createContainer } from "./bootstrap/container.js";
import { readWorkerConfig } from "./infrastructure/cloudflare/worker-adapters.js";
import { jsonResponse } from "./presentation/http/responses/http-responses.js";
import { createCustomerController } from "./presentation/http/controllers/customer-controller.js";
import { createStaffController } from "./presentation/http/controllers/staff-controller.js";
import { createManagerController } from "./presentation/http/controllers/manager-controller.js";
import { dispatchCustomerRoutes, matchCustomerShellRoute } from "./presentation/http/routes/customer-routes.js";
import { dispatchManagerRoutes } from "./presentation/http/routes/manager-routes.js";
import { dispatchSalesRoutes } from "./presentation/http/routes/sales-routes.js";
import { dispatchStaffRoutes } from "./presentation/http/routes/staff-routes.js";
import { dispatchVoucherRoutes } from "./presentation/http/routes/voucher-routes.js";

/**
 * Lightweight Cloudflare Worker composition and HTTP dispatch entry point.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const isHttps = url.protocol === "https:";

    // App-update checks and APK downloads are public and do not need a database connection.
    const appUpdateResponse = await handleAppUpdate(request);
    if (appUpdateResponse) return appUpdateResponse;

    const workerConfig = readWorkerConfig(env);

    // Customer-facing shell pages are static HTML and remain available during database
    // outages, including on isolated Cloudflare Previews without production credentials.
    const shellResponse = matchCustomerShellRoute(request.method, pathname, workerConfig);
    if (shellResponse) return shellResponse;

    if (!workerConfig.hasDatabase) {
      return jsonResponse({ error: "DATABASE_URL is not configured." }, 500);
    }

    const container = createContainer(env);
    const customerController = createCustomerController(container);
    const staffController = createStaffController(container);
    const managerController = createManagerController(container);

    try {
      const response =
        (await dispatchManagerRoutes(request, pathname, isHttps, managerController)) ||
        (await dispatchStaffRoutes(request, pathname, isHttps, { config: container.config, controller: staffController })) ||
        (await dispatchCustomerRoutes(request, pathname, isHttps, customerController)) ||
        (await dispatchVoucherRoutes(request, pathname, customerController)) ||
        (await dispatchSalesRoutes(request, pathname, isHttps, staffController));

      return response || jsonResponse({ error: "Not found" }, 404);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "unhandled_error",
          method: request.method,
          path: pathname,
          message: err?.message || String(err),
        })
      );
      return jsonResponse({ error: "حدث خطأ غير متوقع في الخادم." }, 500);
    }
  },
};