/**
 * ZERO Cloudflare Worker: read-only control API plus local-first static UI.
 * Media stays in the browser. No upload, inference, queue, or storage binding exists.
 */
const SERVICE = "zero-creative-studio";
const STATUS = Object.freeze({
  project: "ZERO Creative Studio",
  service: SERVICE,
  mode: "rp0",
  deployment: "preview",
  browser_local_person_segmentation_available: true,
  cloud_inference_enabled: false,
  private_inference_enabled: false,
  media_upload_enabled: false,
  note: "The editor includes optional browser-local person segmentation; no server-side inference worker or cloud media upload is connected."
});

const JSON_SECURITY_HEADERS = Object.freeze({
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin"
});

function json(body, status = 200, headOnly = false) {
  const headers = new Headers(JSON_SECURITY_HEADERS);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(headOnly ? null : JSON.stringify(body, null, 2), { status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "method_not_allowed" }, 405);
    }
    if (url.pathname === "/healthz") {
      return json({ status: "ok", service: SERVICE }, 200, request.method === "HEAD");
    }
    if (url.pathname === "/api/status") {
      return json(STATUS, 200, request.method === "HEAD");
    }
    if (env?.ASSETS && typeof env.ASSETS.fetch === "function") {
      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status === 404) {
        return json({ error: "not_found" }, 404, request.method === "HEAD");
      }
      return assetResponse;
    }
    return json({ error: "not_found" }, 404);
  }
};
