import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../web/cloudflare/studio.css", import.meta.url), "utf8");
const browserWorkflow = readFileSync(new URL("../.github/workflows/browser-qa.yml", import.meta.url), "utf8");

test("video timeline drag handle and clip selector share a row without overlapping actions", () => {
  const row = css.match(/\.video-clip-row\{([^}]*)\}/)?.[1] || "";
  const handle = css.match(/\.video-clip-drag\{([^}]*)\}/)?.[1] || "";
  const selector = css.match(/\.video-clip-select\{([^}]*)\}/)?.[1] || "";
  assert.match(row, /display:flex/);
  assert.match(row, /flex-wrap:wrap/);
  assert.match(row, /min-width:0/);
  assert.match(row, /width:100%/);
  assert.ok(handle.includes("flex:0 0 30px"));
  assert.ok(handle.includes("min-width:30px"));
  assert.ok(selector.includes("flex:1 1 calc(100% - 38px)"));
  assert.ok(selector.includes("width:calc(100% - 38px)"));
  assert.match(selector, /min-width:0/);
  assert.match(selector, /overflow:hidden/);
});

test("disabled timeline controls cannot intercept the clip selector pointer target", () => {
  const disabled = css.match(/\.video-clip-row button:disabled\{([^}]*)\}/)?.[1] || "";
  assert.match(disabled, /pointer-events:none/);
});

test("Chromium Preview gate follows the responsive Video timeline layout", () => {
  assert.ok(browserWorkflow.includes("grep -Fq '.video-clip-row{display:flex;flex-wrap:wrap'"),
    "the Preview gate must wait for the current flex-wrapped timeline selector asset");
  assert.ok(browserWorkflow.includes("calc(100% - 38px)"),
    "the Preview gate must wait for the drag-handle-aware selector width that prevents action overlap");
  assert.doesNotMatch(browserWorkflow, /video-clip-row\\{display:grid/,
    "the Preview gate must not wait for the retired grid layout");
});
