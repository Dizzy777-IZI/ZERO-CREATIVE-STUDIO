import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../web/cloudflare/index.html", import.meta.url), "utf8");

test("studio dashboard exposes working local editors and prompt studio", () => {
  for (const path of ["editor.html", "video-editor.html", "prompt-studio.html"]) {
    assert.ok(html.includes('href="./' + path + '"'), "dashboard links to " + path);
  }
  assert.match(html, /Image studio/);
  assert.match(html, /Video studio/);
  assert.match(html, /Prompt studio/);
});

test("dashboard markup contains no literal escaped newlines", () => {
  assert.doesNotMatch(html, /\\\\n\\s*</);
});

test("dashboard communicates actual disabled AI and upload state", () => {
  assert.match(html, /Cloud AI engine/);
  assert.match(html, /Private AI engine/);
  assert.match(html, /Server media upload/);
  assert.match(html, /Disabled/);
  assert.match(html, /No automatic uploads/);
  assert.match(html, /Rp0 mode/);
  assert.match(html, /AI generation/);
});

test("dashboard has responsive navigation and accessible page structure", () => {
  assert.match(html, /<nav class="nav"/);
  assert.match(html, /aria-label="Navigasi utama"/);
  assert.match(html, /@media\(max-width:680px\)/);
  assert.match(html, /<main class="main">/);
  assert.match(html, /repeat\(auto-fit,minmax\(220px,1fr\)\)/);
});
