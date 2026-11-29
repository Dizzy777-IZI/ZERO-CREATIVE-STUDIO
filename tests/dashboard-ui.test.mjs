import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../web/cloudflare/index.html", import.meta.url), "utf8");

test("studio dashboard exposes working local editors", () => {
  assert.match(html, /href="\.\/editor\.html"/);
  assert.match(html, /href="\.\/video-editor\.html"/);
  assert.match(html, /Image studio/);
  assert.match(html, /Video studio/);
});

test("dashboard communicates actual disabled AI and upload state", () => {
  assert.match(html, /Cloud AI engine/);
  assert.match(html, /Private AI engine/);
  assert.match(html, /Server media upload/);
  assert.match(html, /Disabled/);
  assert.match(html, /No automatic uploads/);
  assert.match(html, /Rp0 mode/);
});

test("dashboard has responsive navigation and accessible page structure", () => {
  assert.match(html, /<nav class="nav"/);
  assert.match(html, /aria-label="Navigasi utama"/);
  assert.match(html, /@media\(max-width:680px\)/);
  assert.match(html, /<main class="main">/);
  assert.doesNotMatch(html, /nav a:nth-child\\(n\\+3\\)\\s*\\{\\s*display:\\s*none/);
});
