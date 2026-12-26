import { handleManager } from "../../../manager.js";
import { csvResponse, htmlResponse, jsonResponse } from "../responses/http-responses.js";
import { requireAdminAuth } from "./staff-controller.js";

export function createManagerController(container) {
  return {
    handle(request, isHttps) {
      return handleManager(request, {
        sql: container.sql,
        env: container.env,
        isHttps,
        requireAdminAuth: (req, body, _sql, _env) => requireAdminAuth(req, body, container),
        json: jsonResponse,
        html: htmlResponse,
        csv: csvResponse,
      });
    },
  };
}
