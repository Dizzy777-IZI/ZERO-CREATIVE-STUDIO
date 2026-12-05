import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const pages = [
  "web/cloudflare/index.html",
  "web/cloudflare/studio.html",
  "web/cloudflare/editor.html",
  "web/cloudflare/video-editor.html",
  "web/cloudflare/prompt-studio.html"
];
const inlineScripts = [];
for (const path of pages) {
  const html = await readFile(path, "utf8");
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  inlineScripts.push(...scripts.map(match => match[2]));
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  for (const tag of markup.matchAll(/<[a-z][^>]*>/gi)) {
    assert.doesNotMatch(tag[0], /\son[a-z]+\s*=/i, path + " contains an inline event-handler attribute");
    assert.doesNotMatch(tag[0], /\sstyle\s*=/i, path + " contains an inline style attribute");
    const urls = [...tag[0].matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)].map(item => item[1]);
    for (const url of urls) {
      assert.doesNotMatch(url, /^https?:\/\//i, path + " contains a hard-coded external resource URL: " + url);
      assert.doesNotMatch(url, /^javascript:/i, path + " contains a javascript: URL");
    }
  }
}
const clientCode = inlineScripts.join("\n");
for (const [label, pattern] of [
  ["eval()", /\beval\s*\(/],
  ["Function constructor", /\bnew\s+Function\s*\(/],
  ["document.write()", /\bdocument\.write\s*\(/],
  ["innerHTML assignment", /\.innerHTML\s*=/],
  ["outerHTML assignment", /\.outerHTML\s*=/],
  ["XMLHttpRequest", /\bXMLHttpRequest\b/]
]) {
  assert.doesNotMatch(clientCode, pattern, "Client inline scripts contain " + label);
}
const worker = await readFile("src/cloudflare/worker.js", "utf8");
assert.match(worker, /crypto\.getRandomValues\(bytes\)/, "HTML CSP nonce must use cryptographic randomness");
assert.match(worker, /script-src-attr 'none'/, "CSP must block inline script attributes");
assert.match(worker, /style-src-attr 'none'/, "CSP must block inline style attributes");
assert.doesNotMatch(worker, /script-src[^;]*'unsafe-inline'/, "CSP must not permit unsafe inline scripts");
assert.doesNotMatch(worker, /style-src[^;]*'unsafe-inline'/, "CSP must not permit unsafe inline styles");
for (const header of ["content-encoding", "content-length", "etag", "content-md5", "digest", "accept-ranges"]) {
  assert.ok(worker.includes("'" + header + "'"), "Rewritten HTML must remove stale " + header + " metadata");
}
assert.match(worker, /request\.method !== "GET" && request\.method !== "HEAD"/,
  "Static routes must reject methods other than GET and HEAD");
assert.match(worker, /request\.method !== "GET"/,
  "API routes must remain read-only GET endpoints");
assert.doesNotMatch(worker, /Access-Control-Allow-Origin/i, "Worker must not add permissive CORS headers");
console.log("PASS scoped source security audit: five HTML pages, inline script sinks, CSP, stale representation headers, HTTP method gates, and CORS.");
