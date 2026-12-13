import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../web/cloudflare/studio.css", import.meta.url), "utf8");
const browserWorkflow = readFileSync(new URL("../.github/workflows/browser-qa.yml", import.meta.url), "utf8");

test("video timeline clip selector is constrained to its own grid track", () => {
  const row = css.match(/\.video-clip-row\{([^}]*)\}/)?.[1] || "";
  const selector = css.match(/\.video-clip-select\{([^}]*)\}/)?.[1] || "";
  assert.match(row, /display:flex/);
  assert.match(row, /flex-wrap:wrap/);
  assert.match(row, /min-width:0/);
  assert.match(row, /width:100%/);
  assert.match(selector, /flex:1 1 100%/);
  assert.match(selector, /min-width:0/);
  assert.match(selector, /width:100%/);
  assert.match(selector, /overflow:hidden/);
});

test("disabled timeline controls cannot intercept the clip selector pointer target", () => {
  const disabled = css.match(/\.video-clip-row button:disabled\{([^}]*)\}/)?.[1] || "";
  assert.match(disabled, /pointer-events:none/);
});

test("Chromium Preview gate follows the responsive Video timeline layout", () => {
  assert.ok(browserWorkflow.includes("grep -Fq '.video-clip-row{display:flex;flex-wrap:wrap'"),
    "the Preview gate must wait for the current flex-wrapped timeline selector asset");
  assert.doesNotMatch(browserWorkflow, /video-clip-row\\{display:grid/,
    "the Preview gate must not wait for the retired grid layout");
});
