import type { IncomingMessage, ServerResponse } from "node:http";
import app from "../server.js";

// The rewrite includes the original route explicitly so Express routing does not
// depend on whether the platform preserves the original URL on the request.
const routes = new Set([
  "/api/health", "/api/auth/me", "/api/auth/register", "/api/auth/login", "/api/auth/logout", "/api/auth/guest", "/api/auth/workspace",
  "/api/gemini/prioritize", "/api/gemini/rescue-plan", "/api/gemini/auto-schedule",
  "/api/gemini/chat", "/api/gemini/study-blueprint", "/auth/callback",
]);
export default function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || "/", "http://localhost");
  const route = routes.has(url.pathname) ? url.pathname : url.searchParams.get("route");
  if (!route || !routes.has(route)) {
    res.writeHead(404, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ error: "API route not found." }));
  }
  req.url = route;
  return app(req, res);
}
