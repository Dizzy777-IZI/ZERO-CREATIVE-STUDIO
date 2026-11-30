import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { test } from "node:test";

const html = await readFile(new URL("../web/cloudflare/editor.html", import.meta.url), "utf8");

function runEditorWithCanvasFilter(supportsFilter) {
  const ids = [
    "photo", "preview", "empty", "controls", "status", "filterSupport",
    "brightness", "brightnessValue", "contrast", "contrastValue",
    "saturation", "saturationValue", "rotate", "reset", "download"
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, {
    id,
    hidden: false,
    disabled: false,
    value: ["brightness", "contrast", "saturation"].includes(id) ? "100" : "",
    files: [],
    textContent: "",
    listeners: {},
    addEventListener(type, callback) { this.listeners[type] = callback; }
  }]));
  let drawCalls = 0;
  const context = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    drawImage() { drawCalls += 1; }
  };
  if (supportsFilter) context.filter = "none";
  elements.preview.getContext = () => context;
  elements.preview.toBlob = () => {};
  const fakeUrl = {
    createObjectURL() { return "blob:local-photo"; },
    revokeObjectURL() {}
  };
  class FakeImage {
    naturalWidth = 4;
    naturalHeight = 3;
    set src(value) {
      this.source = value;
      this.onload?.();
    }
  }
  const document = {
    getElementById(id) { return elements[id]; },
    createElement() { throw new Error("Unexpected DOM element creation"); }
  };
  const script = html.match(/<script>([\\s\\S]*?)<\\/script>/)?.[1];
  assert.ok(script, "inline editor script exists");
  new Script(script).runInNewContext({
    document,
    URL: fakeUrl,
    Image: FakeImage,
    window: { addEventListener() {} },
    setTimeout() {},
    Date
  });
  elements.photo.files = [{ type: "image/png", size: 128 }];
  elements.photo.listeners.change();
  return { elements, context, getDrawCalls: () => drawCalls };
}

test("photo editor exposes local image input and supported formats", () => {
  assert.match(html, /type="file" accept="image\/jpeg,image\/png,image\/webp,image\/avif"/);
  assert.match(html, /MAX_BYTES=30\*1024\*1024/);
  assert.match(html, /MAX_PIXELS=40_000_000/);
  assert.match(html, /URL\.createObjectURL\(file\)/);
});

test("photo editor includes non-destructive adjustments and guarded PNG export", () => {
  for (const control of ["brightness", "contrast", "saturation", "rotate", "reset", "download"]) {
    assert.match(html, new RegExp('id="' + control + '"'));
  }
  assert.match(html, /canvas\.toBlob/);
  assert.match(html, /if\(!blob\|\|!blob\.size\)/);
  assert.match(html, /setTimeout\(\(\)=>URL\.revokeObjectURL\(url\),1500\)/);
});

test("photo editor ignores stale image loads and releases object URLs", () => {
  assert.match(html, /let sourceImage=null,sourceUrl=null,rotation=0,loadSequence=0/);
  assert.match(html, /sequence!==loadSequence\|\|sourceUrl!==url/);
  assert.match(html, /function releaseSource\(\)/);
  assert.match(html, /URL\.revokeObjectURL\(sourceUrl\)/);
  assert.match(html, /image\.onerror/);
  assert.match(html, /if\(render\(\)\)announce\("Foto berhasil dibuka/);
  assert.match(html, /return false/);
  assert.ok(html.indexOf("file.type))") < html.indexOf("const sequence=++loadSequence;"));
  assert.ok(html.indexOf("let saved=false;") < html.indexOf("catch(error){if(saved)"));
});

test("photo editor rejects invalid dimensions and does not upload media", () => {
  assert.match(html, /naturalWidth\*image\.naturalHeight>MAX_PIXELS/);
  assert.doesNotMatch(html, /fetch\s*\(/);
  assert.doesNotMatch(html, /XMLHttpRequest/);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.match(html, /Tidak ada upload ke server/);
});

test("photo editor inline script parses and reports preview failures", () => {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "inline editor script exists");
  assert.doesNotThrow(() => new Script(script));
  assert.match(script, /if\(render\(\)\)announce/);
  assert.match(script, /catch\(error\)/);
});

test("photo editor disables Canvas-filter controls when the browser lacks support", () => {
  const { elements, context, getDrawCalls } = runEditorWithCanvasFilter(false);
  for (const control of ["brightness", "contrast", "saturation"]) {
    assert.equal(elements[control].disabled, true, control + " must be disabled without Canvas filters");
  }
  assert.equal(elements.filterSupport.hidden, false, "compatibility notice must be visible");
  assert.equal(elements.preview.hidden, false, "local image preview must still render");
  assert.match(elements.status.textContent, /tidak mendukung filter Canvas 2D/);
  assert.equal("filter" in context, false, "unsupported filter property must not be assigned");
  assert.equal(getDrawCalls(), 1, "unfiltered local preview remains available");
});

test("photo editor keeps adjustment controls enabled when Canvas filters are supported", () => {
  const { elements, context, getDrawCalls } = runEditorWithCanvasFilter(true);
  for (const control of ["brightness", "contrast", "saturation"]) {
    assert.equal(elements[control].disabled, false, control + " should remain available");
  }
  assert.equal(elements.filterSupport.hidden, true, "compatibility notice stays hidden");
  assert.equal(context.filter, "brightness(100%) contrast(100%) saturate(100%)");
  assert.equal(getDrawCalls(), 1, "supported local preview renders once");
});
