import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../web/cloudflare/studio.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../web/cloudflare/studio.css", import.meta.url), "utf8");

test("workspace shell exposes only implemented local tools", () => {
  for (const path of ["./editor.html", "./video-editor.html", "./prompt-studio.html"]) {
    assert.ok(html.includes('href="' + path + '"'), "workspace must link to " + path);
  }
  assert.match(html, /LOCAL-FIRST · NO AUTO UPLOAD/);
  assert.match(html, /Cloud AI engine[\s\S]*Disabled/);
  assert.match(html, /Private inference[\s\S]*Not provisioned/);
  assert.match(html, /Media upload[\s\S]*Disabled/);
  assert.doesNotMatch(html, /Generate image now|Generate video now|AI generation ready/i);
});

test("workspace shell includes responsive and reduced-motion behavior", () => {
  assert.match(css, /@media\s*\(max-width:\s*680px\)/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(html, /aria-label="Navigasi utama"/);
  assert.match(html, /aria-current="page"/);
});
