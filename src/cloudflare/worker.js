/**
 * ZERO Creative Studio edge entrypoint.
 * Static assets pass through this Worker so every response receives the same
 * security headers. The API remains read-only and exposes no user data.
 */
const SERVICE = "zero-creative-studio";
const STATUS = Object.freeze({
  project: "ZERO Creative Studio",
  service: SERVICE,
  mode: "rp0",
  cloud_inference_enabled: false,
  private_inference_enabled: false,
  media_upload_enabled: false,
  note: "Static creative workspace with read-only API; no inference worker is connected."
});

const SECURITY_HEADERS = Object.freeze({
  "content-security-policy": "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "cross-origin-resource-policy": "same-origin"
});

function withSecurityHeaders(response, { api = false } = {}) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  if (api) headers.set("cache-control", "no-store");
  else if (/text\/html/i.test(headers.get("content-type") || "")) headers.set("cache-control", "no-cache");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname === "/healthz" || url.pathname.startsWith("/api/");

    if (isApi) {
      if (request.method !== "GET") {
        return withSecurityHeaders(json({ error: "method_not_allowed" }, 405), { api: true });
      }
      if (url.pathname === "/healthz") {
        return withSecurityHeaders(json({ status: "ok", service: SERVICE }), { api: true });
      }
      if (url.pathname === "/api/status") {
        return withSecurityHeaders(json(STATUS), { api: true });
      }
      return withSecurityHeaders(json({ error: "not_found" }, 404), { api: true });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return withSecurityHeaders(json({ error: "method_not_allowed" }, 405));
    }
    if (!env?.ASSETS?.fetch) {
      return withSecurityHeaders(json({ error: "static_assets_unavailable" }, 503));
    }
    const assetResponse = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResponse);
  }
};
