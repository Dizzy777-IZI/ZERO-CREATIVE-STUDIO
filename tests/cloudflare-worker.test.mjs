import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/cloudflare/worker.js", import.meta.url), "utf8");
const moduleSource = source.replace("export default {", "globalThis.__worker = {");
assert.notEqual(moduleSource, source, "Cloudflare Worker default export exists");
assert.doesNotThrow(() => new Script(moduleSource), "Cloudflare Worker entrypoint parses");

let nonceSeed = 0;
const sandbox = { URL, Response, Headers, crypto: { getRandomValues(bytes) { bytes.fill(++nonceSeed); return bytes; } }, btoa: (value) => Buffer.from(value, 'binary').toString('base64') };
runInNewContext(moduleSource, sandbox);
const worker = sandbox.__worker;
const assets = {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (["/", "/index.html", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"].includes(path)) {
      return new Response(request.method === "HEAD" ? null : "<!doctype html><title>ZERO</title><style>.x{}</style><script src='/app.js'></script><script>window.ready=true</script>", {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-length": "999",
          "content-encoding": "gzip",
          "content-md5": "stale-md5",
          "etag": '"stale-etag"',
          "last-modified": "Wed, 01 Jan 2020 00:00:00 GMT",
          "accept-ranges": "bytes"
        }
      });
    }
    return new Response("Not Found", { status: 404, headers: { "content-type": "text/plain" } });
  }
};
const env = { ASSETS: assets };

test("GET /healthz returns a valid no-store health response with security headers", async () => {
  const response = await worker.fetch(new Request("https://zero.test/healthz"), env);
  assert.equal(response.status, 200);
  assert.ok(response.headers.get("content-type").includes("application/json"));
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  const csp = response.headers.get("content-security-policy");
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes("base-uri 'self'"));
  assert.ok(csp.includes("form-action 'self'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes("connect-src 'self'"));
  assert.equal(csp.includes("'unsafe-eval'"), false, "CSP must not allow eval");
  assert.equal(csp.includes("'unsafe-inline'"), false, "API CSP must not allow inline execution");
  assert.ok(csp.includes("script-src-attr 'none'"));
  assert.ok(csp.includes("style-src-attr 'none'"));
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.deepEqual(await response.json(), { status: "ok", service: "zero-creative-studio" });
});

test("GET /api/status reports fail-closed Rp0 capabilities", async () => {
  const response = await worker.fetch(new Request("https://zero.test/api/status"), env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(body.mode, "rp0");
  assert.equal(body.service, "zero-creative-studio");
  assert.equal(body.cloud_inference_enabled, false);
  assert.equal(body.private_inference_enabled, false);
  assert.equal(body.media_upload_enabled, false);
});

test("static studio pages are served through ASSETS with security headers", async () => {
  let previousNonce = null;
  for (const path of ["/", "/index.html", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"]) {
    const response = await worker.fetch(new Request("https://zero.test" + path), env);
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.get("content-type").includes("text/html"), path);
    assert.equal(response.headers.get("cache-control"), "no-cache", path);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(response.headers.get("x-frame-options"), "DENY", path);
    assert.ok(response.headers.get("permissions-policy").includes("camera=()"), path);
    const csp = response.headers.get('content-security-policy');
    assert.equal(csp.includes("'unsafe-inline'"), false, path);
    assert.ok(csp.includes("script-src-attr 'none'"), path);
    assert.ok(csp.includes("style-src-attr 'none'"), path);
    const nonce = csp.match(/script-src 'self' 'nonce-([^']+)'/)?.[1];
    assert.ok(nonce, 'HTML CSP has a per-response nonce: ' + path);
    assert.notEqual(nonce, previousNonce, 'each HTML response gets a fresh nonce');
    previousNonce = nonce;
    const html = await response.text();
    assert.ok(html.includes('<script nonce="' + nonce + '"'), path);
    assert.ok(html.includes('<style nonce="' + nonce + '"'), path);
    assert.ok(html.includes("<script src='/app.js'></script>"), path, 'external scripts are not rewritten');
    for (const header of ['content-length', 'content-encoding', 'content-md5', 'etag', 'last-modified', 'accept-ranges']) {
      assert.equal(response.headers.has(header), false, 'rewritten HTML must not retain stale ' + header);
    }
  }
});

test("non-GET API requests and unsupported static methods are rejected", async () => {
  for (const path of ["/healthz", "/api/status"]) {
    const methodResponse = await worker.fetch(new Request("https://zero.test" + path, { method: "POST" }), env);
    assert.equal(methodResponse.status, 405, path);
    assert.deepEqual(await methodResponse.json(), { error: "method_not_allowed" }, path);
  }

  const staticMethodResponse = await worker.fetch(new Request("https://zero.test/editor.html", { method: "POST" }), env);
  assert.equal(staticMethodResponse.status, 405);
});

test("unknown API paths return JSON 404 and missing asset binding fails closed", async () => {
  const routeResponse = await worker.fetch(new Request("https://zero.test/api/private"), env);
  assert.equal(routeResponse.status, 404);
  assert.deepEqual(await routeResponse.json(), { error: "not_found" });

  const missingAssets = await worker.fetch(new Request("https://zero.test/"), {});
  assert.equal(missingAssets.status, 503);
});

test("HEAD HTML responses keep an empty body and do not claim a script nonce", async () => {
  const response = await worker.fetch(new Request("https://zero.test/editor.html", { method: "HEAD" }), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
  assert.ok(response.headers.get("content-security-policy").includes("script-src 'self'"));
  assert.equal(response.headers.get("content-security-policy").includes("'nonce-"), false);
});

test("served HTML source contains no inline event handlers or style attributes", () => {
  for (const page of ["index.html", "studio.html", "editor.html", "video-editor.html", "prompt-studio.html"]) {
    const html = readFileSync(new URL("../web/cloudflare/" + page, import.meta.url), "utf8");
    assert.doesNotMatch(html, /<[a-z][^>]*\\son[a-z]+\\s*=/i, page + " must not use inline event handlers");
    assert.doesNotMatch(html, /<[a-z][^>]*\\sstyle\\s*=/i, page + " must not use style attributes");
  }
});
