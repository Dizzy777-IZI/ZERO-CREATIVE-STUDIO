import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const pages = [
  "web/cloudflare/index.html",
  "web/cloudflare/studio.html",
  "web/cloudflare/editor.html",
  "web/cloudflare/video-editor.html",
  "web/cloudflare/prompt-studio.html"
];

function readTag(source, start) {
  let index = start + 1;
  let quote = "";
  while (index < source.length) {
    const char = source[index];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === "\"" || char === "'") {
      quote = char;
    } else if (char === ">") {
      break;
    }
    index += 1;
  }
  if (index === source.length) return null;

  let cursor = start + 1;
  while (/\s/.test(source[cursor] || "")) cursor += 1;
  const closing = source[cursor] === "/";
  if (closing) cursor += 1;
  const nameStart = cursor;
  while (/[A-Za-z0-9:-]/.test(source[cursor] || "")) cursor += 1;
  if (cursor === nameStart) return { end: index + 1, name: "", closing, attrs: [] };

  const name = source.slice(nameStart, cursor).toLowerCase();
  const attrs = [];
  while (cursor < index) {
    while (cursor < index && /\s|\//.test(source[cursor])) cursor += 1;
    const attrStart = cursor;
    while (cursor < index && !/[\s=/>]/.test(source[cursor])) cursor += 1;
    if (cursor === attrStart) {
      cursor += 1;
      continue;
    }
    const attrName = source.slice(attrStart, cursor).toLowerCase();
    while (cursor < index && /\s/.test(source[cursor])) cursor += 1;
    let value = "";
    if (source[cursor] === "=") {
      cursor += 1;
      while (cursor < index && /\s/.test(source[cursor])) cursor += 1;
      const delimiter = source[cursor] === "\"" || source[cursor] === "'" ? source[cursor++] : "";
      const valueStart = cursor;
      if (delimiter) {
        while (cursor < index && source[cursor] !== delimiter) cursor += 1;
      } else {
        while (cursor < index && !/[\s>]/.test(source[cursor])) cursor += 1;
      }
      value = source.slice(valueStart, cursor);
      if (delimiter && source[cursor] === delimiter) cursor += 1;
    }
    attrs.push({ name: attrName, value });
  }
  return { end: index + 1, name, closing, attrs };
}

function findScriptEnd(source, from) {
  let cursor = from;
  while (cursor < source.length) {
    const candidate = source.indexOf("<", cursor);
    if (candidate < 0) return null;
    if (source[candidate + 1] === "/" &&
        source.slice(candidate + 2, candidate + 8).toLowerCase() === "script" &&
        /[\s>]/.test(source[candidate + 8] || "")) {
      const tag = readTag(source, candidate);
      if (tag?.closing && tag.name === "script") return { start: candidate, end: tag.end };
    }
    cursor = candidate + 1;
  }
  return null;
}

function inspectHtml(source, path, inlineScripts) {
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf("<", cursor);
    if (start < 0) break;
    if (source.startsWith("<!--", start)) {
      const commentEnd = source.indexOf("-->", start + 4);
      cursor = commentEnd < 0 ? source.length : commentEnd + 3;
      continue;
    }
    const tag = readTag(source, start);
    if (!tag) break;
    cursor = tag.end;
    if (tag.name === "script" && !tag.closing) {
      const close = findScriptEnd(source, tag.end);
      if (!close) break;
      if (!tag.attrs.some(attribute => attribute.name === "src")) {
        inlineScripts.push(source.slice(tag.end, close.start));
      }
      cursor = close.end;
      continue;
    }
    if (!tag.name || tag.closing) continue;
    for (const attribute of tag.attrs) {
      assert.ok(!attribute.name.startsWith("on"),
        path + " contains an inline event-handler attribute: " + attribute.name);
      assert.notEqual(attribute.name, "style", path + " contains an inline style attribute");
      if (attribute.name !== "src" && attribute.name !== "href") continue;
      const url = attribute.value.trim();
      assert.ok(!url.toLowerCase().startsWith("http://") && !url.toLowerCase().startsWith("https://"),
        path + " contains a hard-coded external resource URL: " + url);
      const compactScheme = url.replace(/[\u0000-\u0020\u007f]/g, "").toLowerCase();
      for (const scheme of ["javascript:", "data:", "vbscript:"]) {
        assert.ok(!compactScheme.startsWith(scheme), path + " contains a disallowed " + scheme + " URL");
      }
    }
  }
}

const inlineScripts = [];
for (const path of pages) {
  inspectHtml(await readFile(path, "utf8"), path, inlineScripts);
}
const clientCode = inlineScripts.join("\n");
const videoModule = await readFile("web/cloudflare/video-timeline.mjs", "utf8");
const timelineCore = await readFile("web/cloudflare/video-timeline-core.mjs", "utf8");
const externalClientCode = clientCode + "\n" + videoModule + "\n" + timelineCore;
for (const [label, pattern] of [
  ["eval()", /\beval\s*\(/],
  ["Function constructor", /\bnew\s+Function\s*\(/],
  ["document.write()", /\bdocument\.write\s*\(/],
  ["innerHTML assignment", /\.innerHTML\s*=/],
  ["outerHTML assignment", /\.outerHTML\s*=/],
  ["XMLHttpRequest", /\bXMLHttpRequest\b/]
]) {
  assert.doesNotMatch(externalClientCode, pattern, "Client scripts contain " + label);
}
assert.doesNotMatch(externalClientCode, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/, "Video modules must not upload media or call external services");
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
console.log("PASS scoped source security audit: five HTML pages, inline and Video module sinks, CSP, stale representation headers, HTTP method gates, and CORS.");
