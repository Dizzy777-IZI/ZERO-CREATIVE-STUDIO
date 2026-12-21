import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { test } from "node:test";

const html = await readFile(new URL("../web/cloudflare/editor.html", import.meta.url), "utf8");
function extractInlineScript(markup) {
  const lower = markup.toLowerCase();
  const opening = lower.indexOf("<script>");
  if (opening < 0) return null;
  const contentStart = opening + "<script>".length;
  const closing = lower.indexOf("</script>", contentStart);
  return closing < 0 ? null : markup.slice(contentStart, closing);
}

function runEditorWithCanvasFilter(supportsFilter, initialFile = { type: "image/png", size: 128 }, blobTypeOverride = null) {
  const ids = [
    "photo", "preview", "empty", "controls", "status", "filterSupport", "autoTone", "analyzeClipping", "clippingOverlay", "clippingReport", "clippingThreshold", "clippingThresholdValue", "analyzeHistogram", "histogramCanvas", "histogramSummary", "sampleColor", "sampleColorReadout",
    "brightness", "brightnessValue", "contrast", "contrastValue",
    "saturation", "saturationValue", "hue", "hueValue", "warmth", "warmthValue", "vignette", "vignetteValue", "straightenAngle", "straightenAngleValue", "cropRatio", "customCropControls", "customCropWidth", "customCropHeight", "customCropSummary", "cropPositionControls", "centerCrop", "cropX", "cropY", "cropXValue", "cropYValue", "canvasDimensions", "exportFormat", "exportFilename", "exportSize", "exportDimensions", "customExportSizeField", "customExportEdge", "customExportEdgeValue", "exportQuality", "exportQualityField", "exportQualityValue", "jpegBackground", "jpegBackgroundField", "compareOriginal", "undo", "redo", "rotateLeft", "rotateRight", "flipHorizontal", "flipVertical", "reset", "resetColor", "resetComposition", "compositionGuide", "compositionGuides", "download"
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, {
    id,
    dataset: {},
    hidden: false,
    disabled: false,
    value: id === "clippingThreshold" ? "4" : ["brightness", "contrast", "saturation"].includes(id) ? "100" : id === "cropRatio" ? "original" : id === "straightenAngle" ? "0" : ["customCropWidth", "customCropHeight"].includes(id) ? "1" : ["cropX", "cropY"].includes(id) ? "50" : "",
    files: [],
    textContent: "",
    listeners: {},
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name] ?? null; },
    addEventListener(type, callback) { this.listeners[type] = callback; },
    getBoundingClientRect() { const width=200; const height=width*(this.height||1)/(this.width||1); return { left:0, top:0, width, height, right:width, bottom:height }; },
    setPointerCapture(pointerId) { this.capturedPointerId=pointerId; },
    hasPointerCapture(pointerId) { return this.capturedPointerId===pointerId; },
    releasePointerCapture(pointerId) { if(this.capturedPointerId===pointerId)this.capturedPointerId=null; },
    click() { this.listeners.click?.({ target: this }); }
  }]));
  elements.compareOriginal.attributes["aria-pressed"] = "false";
  elements.compositionGuide.value = "off";
  elements.compositionGuides.hidden = true;
  elements.histogramCanvas.width = 256;
  elements.histogramCanvas.height = 96;
  elements.clippingOverlay.width = 1;
  elements.clippingOverlay.height = 1;
  elements.clippingOverlay.hidden = true;
  elements.clippingOverlay.setAttribute("aria-hidden", "true");
  elements.clippingThresholdValue.textContent = "4";
  elements.histogramCanvas.hidden = true;
  elements.histogramSummary.textContent = "Histogram belum dihitung.";
  elements.sampleColor.setAttribute("aria-pressed", "false");
  elements.sampleColorReadout.hidden = true;
  elements.sampleColorReadout.textContent = "Belum ada warna dipilih.";
  elements.hue.value = "0";
  elements.hueValue.textContent = "0°";
  elements.warmth.value = "0";
  elements.warmthValue.textContent = "0%";
  elements.vignette.value = "0";
  elements.vignetteValue.textContent = "0%";
  elements.exportFormat.value = "image/png";
  elements.exportFilename.value = "ziro-image-edited";
  elements.exportSize.value = "original";
  elements.customExportSizeField.hidden = true;
  elements.customExportEdge.value = "2048";
  elements.customExportEdgeValue.textContent = "2048 px";
  elements.exportDimensions.textContent = "—";
  elements.exportQuality.value = "90";
  elements.exportQualityField.hidden = true;
  elements.jpegBackground.value = "#ffffff";
  elements.jpegBackgroundField.hidden = true;
  elements.customCropControls.hidden = true;
  elements.customCropSummary.textContent = "1:1";
  let drawCalls = 0;
  const downloads = [];
  const exportCalls = [];
  const exportDrawCalls = [];
  const exportFillCalls = [];
  const createdExportCanvases = [];
  const createdSampleCanvases = [];
  const scales = [];
  let gradientCalls = 0;
  const rotations = [];
  const translations = [];
  const histogramDrawCalls = [];
  const clippingOverlayDrawCalls = [];
  const clippingOverlayPixelBuffers = [];
  const clippingOverlayContext = { clearRect() {}, drawImage(...args) { clippingOverlayDrawCalls.push(args); } };
  elements.clippingOverlay.getContext = () => clippingOverlayContext;
  const histogramContext = {
    fillStyle: "",
    clearRect(...args) { histogramDrawCalls.push({ type: "clear", args }); },
    fillRect(...args) { histogramDrawCalls.push({ type: "fill", fillStyle: this.fillStyle, args }); }
  };
  elements.histogramCanvas.getContext = () => histogramContext;
  const context = {
    save() {},
    restore() {},
    translate(x, y) { translations.push([x, y]); },
    rotate(angle) { rotations.push(angle); },
    scale(x, y) { scales.push([x, y]); },
    drawImage() { drawCalls += 1; },
    getImageData() { return { data: new Uint8ClampedArray([17, 34, 51, 255]) }; },
    createRadialGradient() { gradientCalls += 1; return { addColorStop() {} }; },
    fillRect() {}
  };
  if (supportsFilter) context.filter = "none";
  elements.preview.getContext = () => context;
  elements.preview.toBlob = (callback, type, quality) => { exportCalls.push({ type, quality, width: elements.preview.width, height: elements.preview.height }); callback({ size: 12, type: blobTypeOverride ?? type }); };
  const createdUrls = [];
  const revokedUrls = [];
  const createdImages = [];
  const fakeUrl = {
    createObjectURL(file) { createdUrls.push(file); return "blob:local-photo-" + createdUrls.length; },
    revokeObjectURL(url) { revokedUrls.push(url); }
  };
  class FakeImage {
    constructor() {
      const file = elements.photo.files[0] ?? initialFile;
      this.naturalWidth = file.naturalWidth ?? 4;
      this.naturalHeight = file.naturalHeight ?? 3;
      createdImages.push(this);
    }
    set src(value) {
      this.source = value;
      if (value) this.onload?.();
    }
    removeAttribute(name) { if (name === "src") this.source = ""; }
  }
  const document = {
    getElementById(id) { return elements[id]; },
    createElement(tag) {
      if (tag === "a") return { click() { downloads.push({ href: this.href, download: this.download }); } };
      if (tag === "canvas") {
        const exportContext = { fillStyle: "#000000", save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, createRadialGradient() { gradientCalls += 1; return { addColorStop() {} }; }, fillRect(...args) { exportFillCalls.push({ fillStyle: this.fillStyle, args }); }, drawImage(...args) { exportDrawCalls.push(args); } };
        const samplePixels = [[0,0,0],[8,8,8], ...Array.from({ length: 10 }, (_, index) => [25 + index * 17, 225 - index * 13, 15 + index * 19]), [247,247,247],[255,255,255]];
        const sampleData = new Uint8ClampedArray(samplePixels.flatMap(([red,green,blue]) => [red,green,blue,255]));
        const sampleContext = {
          drawImage() {},
          getImageData() { return { data: sampleData }; },
          createImageData(width, height) { return { width, height, data: new Uint8ClampedArray(width * height * 4) }; },
          putImageData(imageData) { clippingOverlayPixelBuffers.push(imageData.data.slice()); }
        };
        const exportCanvas = { width: 0, height: 0, getContext(type, options) {
          if (options?.willReadFrequently) { createdSampleCanvases.push(this); return sampleContext; }
          createdExportCanvases.push(this); return exportContext;
        }, toBlob(callback, type, quality) { exportCalls.push({ type, quality, width: this.width, height: this.height }); callback({ size: 12, type: blobTypeOverride ?? type }); } };
        return exportCanvas;
      }
      throw new Error("Unexpected DOM element creation: " + tag);
    }
  };
  const windowListeners = {};
  const script = extractInlineScript(html);
  assert.ok(script, "inline editor script exists");
  new Script(script).runInNewContext({
    document,
    URL: fakeUrl,
    Image: FakeImage,
    window: { addEventListener(type, callback) { windowListeners[type] = callback; } },
    setTimeout() {},
    Date
  });
  elements.photo.files = [initialFile];
  elements.photo.listeners.change();
  return { elements, context, windowListeners, getDrawCalls: () => drawCalls, getGradientCalls: () => gradientCalls, scales, translations, downloads, exportCalls, exportDrawCalls, exportFillCalls, createdExportCanvases, createdSampleCanvases, createdImages, createdUrls, revokedUrls, rotations, histogramDrawCalls, clippingOverlayDrawCalls, clippingOverlayPixelBuffers };
}

test("auto tone samples local pixels, applies bounded brightness/contrast, and supports undo/redo", () => {
  const { elements, createdSampleCanvases } = runEditorWithCanvasFilter(true);
  assert.equal(elements.autoTone.disabled, false);
  elements.autoTone.click();
  const applied = [Number(elements.brightness.value), Number(elements.contrast.value)];
  assert.notDeepEqual(applied, [100, 100], "the synthetic tonal range must produce a real adjustment");
  assert.ok(applied[0] >= 70 && applied[0] <= 140);
  assert.ok(applied[1] >= 75 && applied[1] <= 160);
  assert.equal(elements.undo.disabled, false, "auto tone is one undoable edit");
  assert.deepEqual([createdSampleCanvases[0].width, createdSampleCanvases[0].height], [1, 1],
    "the temporary analysis canvas bitmap is released immediately");
  elements.undo.click();
  assert.deepEqual([elements.brightness.value, elements.contrast.value], ["100", "100"]);
  elements.redo.click();
  assert.deepEqual([elements.brightness.value, elements.contrast.value], applied.map(String));
  elements.undo.click();
  assert.deepEqual([elements.brightness.value, elements.contrast.value], ["100", "100"]);
});

test("auto tone is disabled when Canvas 2D filters are unavailable", () => {
  const { elements } = runEditorWithCanvasFilter(false);
  assert.equal(elements.autoTone.disabled, true);
});

test("clipping analysis reports shadow and highlight clipping and toggles a preview-only overlay without creating an edit", () => {
  const { elements, createdSampleCanvases, clippingOverlayDrawCalls, clippingOverlayPixelBuffers, exportDrawCalls } =
    runEditorWithCanvasFilter(true, { type: "image/png", size: 128, naturalWidth: 7, naturalHeight: 2 });
  const historyBefore = elements.undo.disabled;
  assert.equal(elements.clippingOverlay.hidden, true);
  elements.analyzeClipping.click();
  assert.match(elements.clippingReport.textContent, /Bayangan terpotong: 7\.1%/);
  assert.match(elements.clippingReport.textContent, /Sorotan terpotong: 7\.1%/);
  assert.equal(elements.clippingOverlay.hidden, false);
  assert.equal(elements.clippingOverlay.getAttribute("aria-hidden"), "false");
  assert.equal(elements.analyzeClipping.getAttribute("aria-pressed"), "true");
  assert.equal(elements.analyzeClipping.textContent, "Sembunyikan overlay clipping");
  assert.deepEqual([elements.clippingOverlay.width, elements.clippingOverlay.height], [7, 2]);
  assert.deepEqual([...clippingOverlayPixelBuffers.at(-1).slice(0, 4)], [40, 120, 255, 170],
    "shadow clipping is marked blue in the independent overlay bitmap");
  assert.deepEqual([...clippingOverlayPixelBuffers.at(-1).slice(-4)], [255, 70, 48, 170],
    "highlight clipping is marked red in the independent overlay bitmap");
  assert.equal(clippingOverlayDrawCalls.length, 1, "the sampled overlay is drawn above the preview");
  assert.equal(elements.undo.disabled, historyBefore, "analysis must not add an undoable edit");
  elements.download.click();
  assert.equal(exportDrawCalls.some(args => args[0] === elements.clippingOverlay), false,
    "the preview-only overlay must never be composited into an export canvas");
  elements.analyzeClipping.click();
  assert.equal(elements.clippingOverlay.hidden, true, "the same control hides the overlay");
  assert.deepEqual([elements.clippingOverlay.width, elements.clippingOverlay.height], [1, 1],
    "hiding the overlay releases its backing bitmap");
  assert.equal(elements.analyzeClipping.getAttribute("aria-pressed"), "false");
  elements.analyzeClipping.click();
  assert.equal(elements.clippingOverlay.hidden, false);
  elements.brightness.value = "110";
  elements.brightness.listeners.input();
  assert.equal(elements.clippingOverlay.hidden, true, "a changed preview invalidates the previous overlay");
  assert.equal(elements.clippingOverlay.getAttribute("aria-hidden"), "true");
  assert.match(elements.clippingReport.textContent, /jalankan analisis ulang/i,
    "a new preview render must invalidate the previous clipping report");
  assert.equal(elements.undo.disabled, historyBefore, "overlay analysis must not create an edit-history entry");
  assert.deepEqual([createdSampleCanvases[0].width, createdSampleCanvases[0].height], [1, 1],
    "the temporary clipping-analysis canvas must release its bitmap");
});

test("clipping sensitivity detects near-clipped pixels and invalidates a stale overlay when changed", () => {
  const { elements, clippingOverlayPixelBuffers } = runEditorWithCanvasFilter(true);
  elements.clippingThreshold.value = "24";
  elements.clippingThreshold.listeners.input();
  assert.equal(elements.clippingThresholdValue.textContent, "24");
  elements.analyzeClipping.click();
  assert.match(elements.clippingReport.textContent, /Bayangan terpotong: 14\.3%/);
  assert.match(elements.clippingReport.textContent, /ambang ≤24 \/ ≥231/);
  assert.deepEqual([...clippingOverlayPixelBuffers.at(-1).slice(4, 8)], [40, 120, 255, 170],
    "a near-black sample must be marked when the sensitivity threshold includes it");
  elements.clippingThreshold.value = "8";
  elements.clippingThreshold.listeners.input();
  assert.equal(elements.clippingOverlay.hidden, true, "changing sensitivity must hide the stale overlay");
  assert.match(elements.clippingReport.textContent, /Ambang clipping berubah/i);
});

test("RGB and luminance histogram draw bounded local samples without changing pixels or edit history", () => {
  const { elements, createdSampleCanvases, histogramDrawCalls } = runEditorWithCanvasFilter(true);
  const historyBefore = elements.undo.disabled;
  elements.analyzeHistogram.click();
  assert.equal(elements.histogramCanvas.hidden, false);
  assert.match(elements.histogramSummary.textContent, /14 piksel · 64 bin per kanal RGB \+ luminance/);
  assert.equal(histogramDrawCalls.filter(call => call.type === "clear").length, 1);
  assert.equal(histogramDrawCalls.filter(call => call.type === "fill").length, 56,
    "14 visible chromatic samples must render 14 bars for each RGB channel and luminance");
  assert.equal(histogramDrawCalls.filter(call => call.type === "fill" && call.fillStyle === "#e5e7eb").length, 14,
    "the independent luminance row must render one bar for every sampled luminance bin");
  assert.equal(elements.undo.disabled, historyBefore, "analysis must not add an edit-history entry");
  assert.deepEqual([createdSampleCanvases[0].width, createdSampleCanvases[0].height], [1, 1],
    "the temporary histogram sample canvas must release its bitmap");
  elements.brightness.value = "110";
  elements.brightness.listeners.input();
  assert.equal(elements.histogramCanvas.hidden, true, "a changed preview must hide the stale histogram");
  assert.match(elements.histogramSummary.textContent, /jalankan ulang histogram/i);
});

test("photo editor test harness extracts the inline script without parsing HTML", () => {
  assert.equal(extractInlineScript("<script>safe()</script>"), "safe()");
  assert.equal(extractInlineScript("<div>safe()</div>"), null);
  assert.equal(extractInlineScript("<script>safe()"), null);
});

test("photo editor rejects empty files before creating an object URL", () => {
  const { elements, createdUrls, getDrawCalls } = runEditorWithCanvasFilter(true, { type: "image/png", size: 0 });
  assert.equal(createdUrls.length, 0);
  assert.equal(getDrawCalls(), 0);
  assert.equal(elements.photo.value, "");
  assert.equal(elements.status.textContent, "File foto kosong dan tidak dapat diproses.");
});

test("photo editor releases decoded images and canvas backing storage on replacement and unload", () => {
  const { elements, createdImages, revokedUrls, windowListeners } = runEditorWithCanvasFilter(true);
  const firstImage = createdImages[0];
  assert.ok(firstImage.source, "initial image is decoded from a local object URL");

  elements.photo.files = [{ type: "image/png", size: 128, naturalWidth: 128, naturalHeight: 96 }];
  elements.photo.listeners.change();
  assert.equal(firstImage.source, "", "replaced image source is cleared");
  assert.equal(firstImage.onload, null);
  assert.equal(firstImage.onerror, null);
  assert.ok(revokedUrls.includes("blob:local-photo-1"), "replaced object URL is revoked");
  assert.deepEqual({ width: elements.preview.width, height: elements.preview.height }, { width: 128, height: 96 });

  const activeImage = createdImages[1];
  windowListeners.beforeunload();
  assert.equal(activeImage.source, "", "active image source is cleared on page exit");
  assert.equal(activeImage.onload, null);
  assert.equal(activeImage.onerror, null);
  assert.deepEqual({ width: elements.preview.width, height: elements.preview.height }, { width: 1, height: 1 });
});

test("photo editor exposes local image input and supported formats", () => {
  assert.match(html, /type="file" accept="image\/jpeg,image\/png,image\/webp,image\/avif"/);
  assert.match(html, /MAX_BYTES=30\*1024\*1024/);
  assert.match(html, /MAX_PIXELS=40_000_000/);
  assert.match(html, /MAX_PREVIEW_EDGE=2048/);
  assert.match(html, /Pratinjau dibatasi hingga 2048 px untuk menghemat memori/);
  assert.match(html, /option value="1">Persegi/);
  assert.match(html, /option value="0\.8">Potret/);
  assert.match(html, /option value="1\.7777777778">Lanskap/);
  assert.match(html, /option value="custom">Kustom · Rasio sendiri/);
  assert.match(html, /id="customCropControls"/);
  assert.match(html, /id="customCropWidth"/);
  assert.match(html, /id="customCropHeight"/);
  assert.match(html, /URL\.createObjectURL\(file\)/);
});

test("photo editor crops a 9:16 TikTok/Reels frame and supports undo/redo", () => {
  assert.match(html, /option value="0\.5625">TikTok \/ Reels · 9:16/);
  const { elements, exportCalls, createdExportCanvases } = runEditorWithCanvasFilter(true, { type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000 });
  elements.cropRatio.value = "0.5625";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.deepEqual({ width: elements.preview.width, height: elements.preview.height }, { width: 1152, height: 2048 });
  assert.equal(elements.undo.disabled, false, "the crop is recorded in edit history");
  elements.undo.listeners.click();
  assert.deepEqual({ width: elements.preview.width, height: elements.preview.height }, { width: 2048, height: 1536 });
  elements.redo.listeners.click();
  assert.deepEqual({ width: elements.preview.width, height: elements.preview.height }, { width: 1152, height: 2048 });
  elements.exportSize.value = "2048";
  elements.download.listeners.click();
  assert.deepEqual(exportCalls.at(-1), { type: "image/png", quality: undefined, width: 1152, height: 2048 });
  assert.deepEqual({ width: createdExportCanvases[0].width, height: createdExportCanvases[0].height }, { width: 1, height: 1 }, "temporary export canvas bitmap is released after Blob creation");
});

test("large image preview is capped while full-resolution export is rendered from the decoded source", () => {
  const { elements, exportCalls, exportDrawCalls, createdExportCanvases, createdImages } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  assert.deepEqual(
    { width: elements.preview.width, height: elements.preview.height },
    { width: 2048, height: 1536 },
    "the preview bitmap stays within the 2048 px long-edge budget"
  );
  assert.equal(elements.canvasDimensions.textContent, "4000 × 3000 px",
    "the UI continues to report the full source dimensions");
  assert.equal(elements.exportDimensions.textContent, "4000 × 3000 px",
    "the original-resolution export remains available");
  elements.download.listeners.click();
  assert.deepEqual(
    [exportCalls.at(-1).width, exportCalls.at(-1).height],
    [4000, 3000],
    "original export is rendered at full source resolution"
  );
  assert.equal(exportDrawCalls[0][0], createdImages[0],
    "export draws from the decoded original instead of enlarging the reduced preview");
  assert.deepEqual(
    { width: createdExportCanvases[0].width, height: createdExportCanvases[0].height },
    { width: 1, height: 1 },
    "the full-resolution temporary export canvas is released after encoding"
  );
});

test("photo editor warmth applies sepia to preview and export and supports undo/redo", () => {
  assert.match(html, /id="warmth" type="range" min="0" max="40"/);
  const { elements, context, createdExportCanvases } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 64, naturalHeight: 48
  });
  elements.warmth.value = "35";
  elements.warmth.listeners.input();
  assert.equal(elements.warmthValue.textContent, "35%");
  assert.match(context.filter, /sepia\(35%\)/, "warmth must affect the live preview filter");
  elements.warmth.listeners.change();
  elements.undo.listeners.click();
  assert.equal(elements.warmth.value, "0", "undo restores neutral warmth");
  assert.match(context.filter, /sepia\(0%\)/);
  elements.redo.listeners.click();
  assert.equal(elements.warmth.value, "35", "redo restores warmth");
  elements.download.listeners.click();
  assert.match(createdExportCanvases[0].getContext().filter, /sepia\(35%\)/,
    "full-resolution export must use the same warmth filter");
});

test("photo editor vignette is rendered, exported, undoable, and resettable", () => {
  const { elements, getGradientCalls } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 64, naturalHeight: 48
  });
  elements.vignette.value = "75";
  elements.vignette.listeners.input();
  assert.equal(elements.vignetteValue.textContent, "75%");
  assert.ok(getGradientCalls() >= 1, "preview must draw a radial vignette overlay");
  elements.vignette.listeners.change();
  elements.undo.listeners.click();
  assert.equal(elements.vignette.value, "0", "undo restores the unmodified image");
  elements.redo.listeners.click();
  assert.equal(elements.vignette.value, "75", "redo restores the vignette strength");
  elements.download.listeners.click();
  assert.ok(getGradientCalls() >= 2, "full-resolution export must draw the same vignette effect");
  elements.reset.listeners.click();
  assert.equal(elements.vignette.value, "0", "reset clears vignette strength");
});

test("photo editor resets composition while preserving color effects and undo history", () => {
  const { elements } = runEditorWithCanvasFilter(true, { type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000 });
  elements.cropRatio.value = "0.5625";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  elements.cropX.value = "0"; elements.cropX.listeners.input(); elements.cropX.listeners.change();
  elements.straightenAngle.value = "15"; elements.straightenAngle.listeners.input(); elements.straightenAngle.listeners.change();
  elements.rotateRight.click(); elements.flipHorizontal.click();
  elements.brightness.value = "125"; elements.brightness.listeners.input(); elements.brightness.listeners.change();
  elements.vignette.value = "35"; elements.vignette.listeners.input(); elements.vignette.listeners.change();
  elements.resetComposition.click();
  assert.equal(elements.cropRatio.value, "original");
  assert.equal(elements.cropX.value, "50"); assert.equal(elements.cropY.value, "50");
  assert.equal(elements.straightenAngle.value, "0");
  assert.equal(elements.brightness.value, "125", "composition reset must preserve brightness");
  assert.equal(elements.vignette.value, "35", "composition reset must preserve vignette");
  assert.deepEqual([elements.preview.width, elements.preview.height], [2048, 1536]);
  elements.undo.click();
  assert.equal(elements.cropRatio.value, "0.5625", "undo restores the previous crop ratio");
  assert.equal(elements.straightenAngle.value, "15", "undo restores the previous straighten angle");
  assert.equal(elements.brightness.value, "125");
  elements.redo.click();
  assert.equal(elements.cropRatio.value, "original");
  assert.equal(elements.vignette.value, "35");
});

test("photo editor straightens at arbitrary angles without clipping and restores angle through undo/redo", () => {
  const { elements, rotations } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4, naturalHeight: 3
  });
  assert.equal(elements.straightenAngle.value, "0");
  elements.straightenAngle.value = "45";
  elements.straightenAngle.listeners.input();
  assert.equal(elements.straightenAngleValue.textContent, "45°");
  assert.deepEqual([elements.preview.width, elements.preview.height], [5, 5],
    "45-degree rotation must expand the canvas to contain the complete 4x3 source");
  assert.ok(Math.abs(rotations.at(-1) - Math.PI / 4) < 1e-10,
    "straighten angle must be applied as radians to the canvas transform");
  elements.straightenAngle.listeners.change();
  elements.undo.listeners.click();
  assert.deepEqual([elements.preview.width, elements.preview.height], [4, 3],
    "undo restores the original unrotated geometry");
  assert.equal(elements.straightenAngle.value, "0");
  elements.redo.listeners.click();
  assert.deepEqual([elements.preview.width, elements.preview.height], [5, 5],
    "redo restores the straightened geometry");
  assert.equal(elements.straightenAngle.value, "45");
  elements.reset.listeners.click();
  assert.deepEqual([elements.preview.width, elements.preview.height], [4, 3],
    "reset clears the straighten angle");
  assert.equal(elements.straightenAngle.value, "0");
});

test("photo export caps expanded arbitrary-angle geometry at 40 megapixels", () => {
  const { elements } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 8000, naturalHeight: 5000
  });
  elements.straightenAngle.value = "45";
  elements.straightenAngle.listeners.input();
  assert.match(elements.exportDimensions.textContent, /otomatis dibatasi 40 MP/);
  const [width, height] = elements.exportDimensions.textContent.split(" px")[0].split(" × ").map(Number);
  assert.ok(width > 0 && height > 0 && width * height <= 40_000_000,
    "rotated export must never allocate more than the 40 MP output ceiling");
  assert.deepEqual([elements.preview.width, elements.preview.height], [2048, 2048],
    "preview remains within its separate 2048 px edge budget");
});

test("photo editor pans an active crop with pointer drag and commits one undoable state", () => {
  const { elements, windowListeners } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  assert.match(html, /data-crop-draggable="false"/);
  elements.cropRatio.value = "0.5625";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.preview.dataset.cropDraggable, "true");
  const pointer = (pointerId, clientX, clientY) => ({
    pointerId, button: 0, isPrimary: true, clientX, clientY, preventDefault() {}
  });
  elements.preview.listeners.pointerdown(pointer(7, 100, 100));
  assert.equal(elements.preview.capturedPointerId, 7, "drag captures the active pointer");
  windowListeners.pointermove(pointer(7, 120, 100));
  elements.preview.listeners.lostpointercapture(pointer(7, 120, 100));
  assert.equal(elements.preview.dataset.cropDragging, "true", "a canvas redraw may release capture without ending the drag");
  windowListeners.pointermove(pointer(7, 125, 100));
  const draggedX = Number(elements.cropX.value);
  assert.ok(draggedX < 50, "dragging the image right selects a crop farther to the left");
  windowListeners.pointerup(pointer(7, 120, 100));
  assert.equal(elements.preview.dataset.cropDragging, "false");
  assert.equal(elements.preview.capturedPointerId, null);
  elements.undo.click();
  assert.equal(elements.cropX.value, "50", "one drag is recorded as one undoable edit");
  elements.redo.click();
  assert.equal(elements.cropX.value, String(draggedX), "redo restores the dragged crop position");

  elements.preview.listeners.pointerdown(pointer(8, 100, 100));
  windowListeners.pointermove(pointer(8, 80, 100));
  windowListeners.pointercancel(pointer(8, 80, 100));
  assert.equal(elements.cropX.value, String(draggedX), "pointer cancellation restores the crop position at drag start");
  elements.cropRatio.value = "original";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.preview.dataset.cropDraggable, "false", "dragging is disabled when no crop area is removed");
});

test("photo editor adjusts crop position and preserves it through undo/redo", () => {
  const { elements, translations } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  elements.cropRatio.value = "0.5625";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.cropPositionControls.hidden, false, "crop position controls appear for an active crop");
  assert.equal(elements.cropX.disabled, false, "horizontal crop movement is available for a wide source");
  assert.equal(elements.cropY.disabled, true, "vertical movement is disabled when the crop already spans the full height");
  const centered = translations.at(-1)[0];
  assert.equal(elements.cropX.value, "50");
  elements.cropX.value = "0";
  elements.cropX.listeners.input();
  assert.ok(translations.at(-1)[0] > centered, "position 0 selects the left edge by shifting the source right");
  elements.cropX.listeners.change();
  elements.undo.listeners.click();
  assert.equal(elements.cropX.value, "50", "undo restores the centered crop");
  assert.ok(Math.abs(translations.at(-1)[0] - centered) < 0.01);
  elements.redo.listeners.click();
  assert.equal(elements.cropX.value, "0", "redo restores the selected crop position");
  elements.cropX.value = "100";
  elements.cropX.listeners.input();
  assert.ok(translations.at(-1)[0] < centered, "position 100 selects the right edge");
});

test("photo editor enables vertical crop positioning when the crop removes image height", () => {
  const { elements } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 3000, naturalHeight: 4000
  });
  elements.cropRatio.value = "1.7777777778";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.cropPositionControls.hidden, false);
  assert.equal(elements.cropX.disabled, true);
  assert.equal(elements.cropY.disabled, false);
});

test("photo editor applies custom crop ratios and restores them through undo and redo", () => {
  const { elements, exportCalls } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  elements.cropRatio.value = "custom";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.customCropControls.hidden, false);
  assert.deepEqual([elements.customCropWidth.value, elements.customCropHeight.value], ["1", "1"]);

  elements.customCropWidth.value = "9";
  elements.customCropWidth.listeners.input();
  elements.customCropWidth.listeners.change();
  elements.customCropHeight.value = "16";
  elements.customCropHeight.listeners.input();
  elements.customCropHeight.listeners.change();
  assert.equal(elements.customCropSummary.textContent, "9:16");
  assert.deepEqual(
    [elements.preview.width, elements.preview.height],
    [1152, 2048],
    "a 9:16 custom crop must use the requested aspect ratio within the preview budget"
  );

  elements.undo.listeners.click();
  elements.undo.listeners.click();
  assert.deepEqual([elements.customCropWidth.value, elements.customCropHeight.value], ["1", "1"],
    "undo restores both custom ratio fields");
  assert.deepEqual([elements.preview.width, elements.preview.height], [2048, 2048],
    "undo restores the square crop");
  elements.redo.listeners.click();
  elements.redo.listeners.click();
  assert.deepEqual([elements.customCropWidth.value, elements.customCropHeight.value], ["9", "16"],
    "redo restores both custom ratio fields");
  elements.download.listeners.click();
  assert.deepEqual([exportCalls.at(-1).width, exportCalls.at(-1).height], [1688, 3000],
    "export uses the original source and the custom 9:16 crop geometry");
});

test("photo editor rejects invalid custom crop dimensions without corrupting the current ratio", () => {
  const { elements } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  elements.cropRatio.value = "custom";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  elements.customCropWidth.value = "12";
  elements.customCropWidth.listeners.input();
  elements.customCropWidth.listeners.change();
  elements.customCropHeight.value = "0";
  elements.customCropHeight.listeners.change();
  assert.equal(elements.customCropWidth.value, "12");
  assert.equal(elements.customCropHeight.value, "1");
  assert.match(elements.status.textContent, /bilangan bulat 1–10\.000/);
});

test("photo editor includes non-destructive adjustments and guarded PNG export", () => {
  for (const control of ["brightness", "contrast", "saturation", "undo", "redo", "rotateLeft", "rotateRight", "flipHorizontal", "flipVertical", "reset", "download"]) {
    assert.match(html, new RegExp('id="' + control + '"'));
  }
  assert.match(html, /\.toBlob/);
  assert.match(html, /option value="image\/jpeg"/);
  assert.match(html, /option value="image\/webp"/);
  assert.match(html, /id="exportSize"/);
  assert.match(html, /tahan tombol Backslash untuk melihat foto asli/);
  assert.match(html, /option value="2048">Maks\. 2048 px/);
  assert.match(html, /function getExportDimensions\(\)/);
  assert.match(html, /backgroundColor="#ffffff"/);
  assert.ok(html.includes("targetContext.scale(scaleX,scaleY);") && html.includes("targetContext.rotate((rotation+straightenAngle)*Math.PI/180);"),
    "straighten rotation must scale and rotate the full source bounding box");
  assert.match(html, /if\(!blob\|\|!blob\.size\)/);
  assert.match(html, /setTimeout\(\(\)=>URL\.revokeObjectURL\(url\),1500\)/);
});

test("photo editor ignores stale image loads and releases object URLs", () => {
  assert.match(html, /let sourceImage=null,pendingImage=null,sourceUrl=null,rotation=0,straightenAngle=0,flipX=false,flipY=false,cropRatio="original",cropMode="original",customCropWidth=1,customCropHeight=1,cropX=50,cropY=50,loadSequence=0/);
  assert.match(html, /id="straightenAngle"/);
  assert.ok(html.includes("targetContext.scale(scaleX,scaleY);") && html.includes("targetContext.rotate((rotation+straightenAngle)*Math.PI/180);"),
    "straighten rotation must scale and rotate the full source bounding box");
  assert.match(html, /sequence!==loadSequence\|\|sourceUrl!==url/);
  assert.match(html, /function releaseSource\(\)/);
  assert.match(html, /URL\.revokeObjectURL\(sourceUrl\)/);
  assert.match(html, /image\.onerror/);
  assert.match(html, /if\(render\(\)\)announce\(supportsCanvasFilter\?/);
  assert.match(html, /return false/);
  assert.ok(html.indexOf("file.type))") < html.indexOf("const sequence=++loadSequence;"));
  assert.ok(html.indexOf("targetContext.save();") < html.indexOf("finally{targetContext.restore()}"), "preview and export contexts are restored even when drawing fails");
});

test("photo editor rejects invalid dimensions and does not upload media", () => {
  assert.match(html, /naturalWidth\*image\.naturalHeight>MAX_PIXELS/);
  assert.doesNotMatch(html, /fetch\s*\(/);
  assert.doesNotMatch(html, /XMLHttpRequest/);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.match(html, /Tidak ada upload ke server/);
});

test("photo editor inline script parses and reports preview failures", () => {
  const script = extractInlineScript(html);
  assert.ok(script, "inline editor script exists");
  assert.doesNotThrow(() => new Script(script));
  assert.match(script, /if\(render\(\)\)announce/);
  assert.match(script, /catch\(error\)/);
});

test("photo editor disables Canvas-filter controls when the browser lacks support", () => {
  const { elements, context, getDrawCalls } = runEditorWithCanvasFilter(false);
  for (const control of ["brightness", "contrast", "saturation", "hue", "warmth"]) {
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
  for (const control of ["brightness", "contrast", "saturation", "hue", "warmth"]) {
    assert.equal(elements[control].disabled, false, control + " should remain available");
  }
  assert.equal(elements.filterSupport.hidden, true, "compatibility notice stays hidden");
  assert.equal(context.filter, "brightness(100%) contrast(100%) saturate(100%) hue-rotate(0deg) sepia(0%)");
  assert.equal(getDrawCalls(), 1, "supported local preview renders once");
});

test("photo editor rotates left and right in 90-degree steps with undo and redo", () => {
  const { elements, rotations } = runEditorWithCanvasFilter(true);
  elements.rotateLeft.listeners.click();
  assert.equal(elements.preview.width, 3, "counterclockwise rotation swaps preview width");
  assert.equal(elements.preview.height, 4, "counterclockwise rotation swaps preview height");
  assert.ok(Math.abs(rotations.at(-1) - 3 * Math.PI / 2) < 1e-10,
    "rotate-left applies a 270-degree canvas rotation, equivalent to -90 degrees");
  assert.match(elements.status.textContent, /ke kiri/);
  elements.undo.listeners.click();
  assert.equal(elements.preview.width, 4, "undo restores the original orientation");
  assert.equal(elements.preview.height, 3);
  elements.redo.listeners.click();
  assert.equal(elements.preview.width, 3, "redo restores the counterclockwise orientation");
  assert.equal(elements.preview.height, 4);
  elements.rotateRight.listeners.click();
  assert.equal(elements.preview.width, 4, "a clockwise step returns the image to its original orientation");
  assert.equal(elements.preview.height, 3);
  assert.ok(Math.abs(rotations.at(-1)) < 1e-10, "the combined left/right steps normalize to zero degrees");
  assert.match(elements.status.textContent, /ke kanan/);
});

test("photo export always uses the edited frame while original comparison is active", () => {
  const { elements, exportCalls } = runEditorWithCanvasFilter(true);
  elements.rotateRight.listeners.click();
  elements.compareOriginal.listeners.click();
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "true");
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).width, 3, "export keeps the edited rotated width");
  assert.equal(exportCalls.at(-1).height, 4, "export keeps the edited rotated height");
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "false", "export returns the preview to the edited state");
});

test("photo editor supports hold-to-compare with Backslash and restores the edited preview on keyup or window blur", () => {
  const { elements, windowListeners } = runEditorWithCanvasFilter(true);
  elements.rotateRight.listeners.click();
  assert.deepEqual([elements.preview.width, elements.preview.height], [3, 4]);

  let prevented = 0;
  const bodyKey = { key: "Backslash", code: "Backslash", target: { tagName: "BODY" }, preventDefault() { prevented += 1; } };
  windowListeners.keydown(bodyKey);
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "true");
  assert.deepEqual([elements.preview.width, elements.preview.height], [4, 3],
    "holding Backslash displays the unedited source orientation");
  windowListeners.keyup(bodyKey);
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "false");
  assert.deepEqual([elements.preview.width, elements.preview.height], [3, 4],
    "releasing Backslash restores the edited composition");

  windowListeners.keydown({ ...bodyKey, repeat: false });
  windowListeners.blur();
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "false",
    "losing window focus must not leave the original comparison stuck on screen");
  assert.deepEqual([elements.preview.width, elements.preview.height], [3, 4]);

  windowListeners.keydown({ ...bodyKey, target: { tagName: "INPUT" } });
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "false",
    "the shortcut must not interfere with text and form controls");
  assert.equal(prevented, 2);
});

test("photo editor toggles between original and edited previews accessibly", () => {
  const { elements, context, getDrawCalls } = runEditorWithCanvasFilter(true);
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "false");

  elements.rotateRight.listeners.click();
  assert.equal(elements.preview.width, 3);
  assert.equal(elements.preview.height, 4);
  elements.compareOriginal.listeners.click();
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "true");
  assert.equal(elements.compareOriginal.textContent, "Lihat hasil edit");
  assert.equal(elements.preview.width, 4, "original preview uses the source width, not rotated dimensions");
  assert.equal(elements.preview.height, 3, "original preview uses the source height, not rotated dimensions");
  assert.equal(getDrawCalls(), 3, "original comparison draws the untouched source image");

  elements.compareOriginal.listeners.click();
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "false");
  assert.equal(elements.compareOriginal.textContent, "Bandingkan asli");
  assert.equal(elements.preview.width, 3, "returning to edited view restores the rotated width");
  assert.equal(elements.preview.height, 4, "returning to edited view restores the rotated height");
  assert.equal(getDrawCalls(), 4, "second toggle restores the edited canvas");
  assert.equal(context.filter, "brightness(100%) contrast(100%) saturate(100%) hue-rotate(0deg) sepia(0%)");

  elements.compareOriginal.listeners.click();
  elements.brightness.value = "125";
  elements.brightness.listeners.input();
  assert.equal(elements.compareOriginal.getAttribute("aria-pressed"), "false",
    "changing an adjustment exits original-only comparison");
  assert.equal(elements.compareOriginal.textContent, "Bandingkan asli");
});

test("photo editor history supports undo, redo, reset, and keyboard shortcuts", () => {
  const { elements, windowListeners } = runEditorWithCanvasFilter(true);
  assert.equal(elements.undo.disabled, true, "undo starts disabled");
  assert.equal(elements.redo.disabled, true, "redo starts disabled");

  elements.brightness.value = "125";
  elements.brightness.listeners.input();
  elements.brightness.listeners.change();
  assert.equal(elements.undo.disabled, false, "committed adjustment can be undone");

  elements.undo.listeners.click();
  assert.equal(elements.brightness.value, "100");
  assert.equal(elements.undo.disabled, true);
  assert.equal(elements.redo.disabled, false);

  elements.redo.listeners.click();
  assert.equal(elements.brightness.value, "125");
  assert.equal(elements.undo.disabled, false);
  assert.equal(elements.redo.disabled, true);

  let prevented = false;
  windowListeners.keydown({
    key: "z",
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: { id: "brightness" },
    preventDefault() { prevented = true; }
  });
  assert.equal(prevented, true, "Ctrl/Cmd+Z is handled by the editor");
  assert.equal(elements.brightness.value, "100");

  windowListeners.keydown({
    key: "y",
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: { id: "brightness" },
    preventDefault() {}
  });
  assert.equal(elements.brightness.value, "125", "Ctrl/Cmd+Y redoes the previous edit");

  windowListeners.keydown({
    key: "z",
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: { id: "brightness" },
    preventDefault() {}
  });
  assert.equal(elements.brightness.value, "100");

  elements.contrast.value = "130";
  elements.contrast.listeners.input();
  elements.contrast.listeners.change();
  assert.equal(elements.redo.disabled, true, "a new edit after undo discards the redo branch");

  elements.rotateRight.listeners.click();
  assert.equal(elements.preview.width, 3);
  assert.equal(elements.preview.height, 4);

  elements.reset.listeners.click();
  assert.equal(elements.preview.width, 4);
  assert.equal(elements.preview.height, 3);

  windowListeners.keydown({
    key: "z",
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: { id: "reset" },
    preventDefault() {}
  });
  assert.equal(elements.preview.width, 3, "Ctrl/Cmd+Z undoes the reset");
  assert.equal(elements.preview.height, 4);

  windowListeners.keydown({
    key: "z",
    ctrlKey: true,
    metaKey: false,
    shiftKey: true,
    altKey: false,
    target: { id: "reset" },
    preventDefault() {}
  });
  assert.equal(elements.preview.width, 4, "Ctrl/Cmd+Shift+Z redoes the reset");
  assert.equal(elements.preview.height, 3);
});

test("photo editor applies centered crop presets and stores them in undo/redo history", () => {
  const { elements } = runEditorWithCanvasFilter(true);
  assert.equal(elements.preview.width, 4);
  assert.equal(elements.preview.height, 3);
  elements.cropRatio.value = "1";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.preview.width, 3);
  assert.equal(elements.preview.height, 3, "square crop uses the centered 3x3 region");
  elements.undo.listeners.click();
  assert.equal(elements.preview.width, 4, "undo restores original width");
  assert.equal(elements.preview.height, 3, "undo restores original height");
  elements.redo.listeners.click();
  assert.equal(elements.preview.width, 3);
  assert.equal(elements.preview.height, 3, "redo restores square crop");
  elements.reset.listeners.click();
  assert.equal(elements.cropRatio.value, "original");
  assert.equal(elements.preview.width, 4);
  assert.equal(elements.preview.height, 3);
});

test("photo editor reports live output dimensions for crop and original comparison", () => {
  const { elements } = runEditorWithCanvasFilter(true);
  assert.equal(elements.canvasDimensions.textContent, "4 × 3 px");
  elements.cropRatio.value = "1";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.canvasDimensions.textContent, "3 × 3 px");
  elements.compareOriginal.listeners.click();
  assert.equal(elements.canvasDimensions.textContent, "4 × 3 px · asli");
  elements.compareOriginal.listeners.click();
  assert.equal(elements.canvasDimensions.textContent, "3 × 3 px");
});

test("photo editor flips both axes and records them in undo/redo history", () => {
  const { elements, scales } = runEditorWithCanvasFilter(true);
  assert.deepEqual(scales.at(-1), [1, 1]);
  elements.flipHorizontal.listeners.click();
  assert.deepEqual(scales.at(-1), [-1, 1]);
  elements.undo.listeners.click();
  assert.deepEqual(scales.at(-1), [1, 1], "undo restores the unflipped image");
  elements.redo.listeners.click();
  assert.deepEqual(scales.at(-1), [-1, 1], "redo restores the horizontal flip");
  elements.flipVertical.listeners.click();
  assert.deepEqual(scales.at(-1), [-1, -1], "both flips combine");
  elements.reset.listeners.click();
  assert.deepEqual(scales.at(-1), [1, 1], "reset clears both flip axes");
  elements.undo.listeners.click();
  assert.deepEqual(scales.at(-1), [-1, -1], "undo restores the combined flip state");
});

test("photo editor exports PNG, JPEG with opaque background, and WebP at selected quality", () => {
  const { elements, downloads, exportCalls, exportFillCalls } = runEditorWithCanvasFilter(true);
  assert.equal(elements.exportQualityField.hidden, true, "PNG does not show lossy quality control");
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).type, "image/png");
  assert.match(downloads.at(-1).download, /\.png$/);

  elements.exportFormat.value = "image/jpeg";
  elements.exportFormat.listeners.change();
  assert.equal(elements.exportQualityField.hidden, false);
  assert.equal(elements.jpegBackgroundField.hidden, false, "JPEG exposes an opaque background color control");
  elements.jpegBackground.value = "#1a2b3c";
  elements.exportQuality.value = "82";
  elements.exportQuality.listeners.input();
  assert.equal(elements.exportQualityValue.textContent, "82%");
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).type, "image/jpeg");
  assert.equal(exportCalls.at(-1).quality, 0.82);
  assert.equal(exportFillCalls.at(-1).fillStyle, "#1a2b3c", "JPEG fills transparent pixels with the selected color");
  assert.match(downloads.at(-1).download, /\.jpg$/);

  elements.exportFormat.value = "image/webp";
  elements.exportFormat.listeners.change();
  assert.equal(elements.jpegBackgroundField.hidden, true, "non-JPEG formats do not expose the opaque background control");
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).type, "image/webp");
  assert.equal(exportCalls.at(-1).quality, 0.82);
  assert.match(downloads.at(-1).download, /\.webp$/);

  elements.exportQuality.value = "50";
  elements.exportQuality.listeners.input();
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).quality, 0.5, "the minimum lossy quality maps to 0.5 encoder quality");

  elements.exportQuality.value = "100";
  elements.exportQuality.listeners.input();
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).quality, 1, "the maximum lossy quality maps to lossless-quality encoder input");

  elements.exportQuality.value = "20";
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).quality, 0.5, "out-of-range values are clamped to the supported minimum");

  elements.exportQuality.value = "120";
  elements.download.listeners.click();
  assert.equal(exportCalls.at(-1).quality, 1, "out-of-range values are clamped to the supported maximum");
});

test("photo export falls back to the actual PNG MIME when the requested encoder returns no type", () => {
  const { elements, downloads } = runEditorWithCanvasFilter(true, { type: "image/png", size: 128 }, "");
  elements.exportFormat.value = "image/webp";
  elements.exportFormat.listeners.change();
  assert.equal(elements.jpegBackgroundField.hidden, true, "non-JPEG formats do not expose the opaque background control");
  elements.download.listeners.click();
  assert.match(downloads.at(-1).download, /\.png$/, "the file extension follows the actual fallback encoding");
  assert.match(elements.status.textContent, /Format image\/webp tidak didukung browser; file diekspor sebagai PNG/);
});

test("photo export presets downscale proportionally and never upscale small images", () => {
  const { elements, exportCalls } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  assert.equal(elements.exportDimensions.textContent, "4000 × 3000 px");
  elements.exportSize.value = "2048";
  elements.exportSize.listeners.change();
  assert.equal(elements.exportDimensions.textContent, "2048 × 1536 px",
    "export preview preserves the source aspect ratio");
  elements.download.listeners.click();
  assert.deepEqual(
    [exportCalls.at(-1).width, exportCalls.at(-1).height],
    [2048, 1536],
    "PNG export uses the selected maximum edge"
  );

  elements.exportFormat.value = "image/jpeg";
  elements.exportFormat.listeners.change();
  elements.download.listeners.click();
  assert.deepEqual(
    [exportCalls.at(-1).width, exportCalls.at(-1).height],
    [2048, 1536],
    "JPEG flattening keeps the selected output dimensions"
  );

  elements.exportSize.value = "original";
  elements.exportSize.listeners.change();
  assert.equal(elements.exportDimensions.textContent, "4000 × 3000 px");
});

test("photo editor supports custom maximum export edge, preserves aspect ratio, and rejects invalid values", () => {
  const { elements, exportCalls } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  elements.exportSize.value = "custom";
  elements.exportSize.listeners.change();
  assert.equal(elements.customExportSizeField.hidden, false);
  elements.customExportEdge.value = "1500";
  elements.customExportEdge.listeners.input();
  assert.equal(elements.customExportEdgeValue.textContent, "1500 px");
  assert.equal(elements.exportDimensions.textContent, "1500 × 1125 px");
  elements.customExportEdge.value = "9000";
  elements.customExportEdge.listeners.input();
  assert.equal(elements.customExportEdge.getAttribute("aria-invalid"), "true");
  assert.equal(elements.exportDimensions.textContent, "1500 × 1125 px");
  elements.customExportEdge.listeners.change();
  assert.equal(elements.customExportEdge.value, "1500");
  assert.equal(elements.customExportEdge.getAttribute("aria-invalid"), "false");
  elements.download.listeners.click();
  assert.deepEqual([exportCalls.at(-1).width, exportCalls.at(-1).height], [1500, 1125]);
  elements.exportSize.value = "original";
  elements.exportSize.listeners.change();
  assert.equal(elements.customExportSizeField.hidden, true);
});

test("photo custom export edge never upscales a small source image", () => {
  const { elements, exportCalls } = runEditorWithCanvasFilter(true);
  elements.exportSize.value = "custom";
  elements.exportSize.listeners.change();
  elements.customExportEdge.value = "8000";
  elements.customExportEdge.listeners.input();
  assert.equal(elements.exportDimensions.textContent, "4 × 3 px");
  elements.download.listeners.click();
  assert.deepEqual([exportCalls.at(-1).width, exportCalls.at(-1).height], [4, 3]);
});

test("photo export presets do not enlarge a small source image", () => {
  const { elements, exportCalls } = runEditorWithCanvasFilter(true);
  elements.exportSize.value = "720";
  elements.exportSize.listeners.change();
  assert.equal(elements.exportDimensions.textContent, "4 × 3 px");
  elements.download.listeners.click();
  assert.deepEqual([exportCalls.at(-1).width, exportCalls.at(-1).height], [4, 3]);
});

test("photo editor history stores bounded edit settings rather than pixel snapshots", () => {
  assert.match(html, /HISTORY_LIMIT=40/);
  assert.match(html, /function currentEditState\(\)/);
  assert.match(html, /editHistory=editHistory\.slice\(0,historyIndex\+1\)/);
  assert.match(html, /cropX,cropY/);
  assert.match(html, /a\.cropX===b\.cropX&&a\.cropY===b\.cropY/);
  const imagePixelWriteContexts = [...html.matchAll(/([A-Za-z_$][\w$]*)\.putImageData\s*\(/g)].map(match => match[1]);
  assert.deepEqual(imagePixelWriteContexts, ["sampleContext"],
    "the diagnostic overlay may write only to its temporary bounded sample canvas, never the edit or export canvas");
  assert.equal((html.match(/getImageData\s*\(/g) || []).length, 4,
    "history stores edit settings; only bounded Auto tone, clipping analysis, RGB/luminance histogram, and one-pixel eyedropper read preview pixels");
  assert.match(html, /const scale=Math.min\(1,256\/Math.max\(canvas\.width,canvas\.height\)\)/);
  assert.equal((html.match(/sampleCanvas\.width=1;sampleCanvas\.height=1/g) || []).length, 3);
  assert.match(html, /a\.hue===b\.hue/);
});

test("photo editor resets color and vignette independently while preserving geometry and history", () => {
  const { elements, rotations } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  elements.warmth.value="40"; elements.warmth.listeners.input(); elements.warmth.listeners.change();
  elements.hue.value="90"; elements.hue.listeners.input(); elements.hue.listeners.change();
  elements.vignette.value="75"; elements.vignette.listeners.input(); elements.vignette.listeners.change();
  elements.cropRatio.value="0.8"; elements.cropRatio.listeners.change({target:elements.cropRatio});
  elements.rotateRight.click();
  const geometryBeforeReset={width:elements.preview.width,height:elements.preview.height};
  const rotationBeforeReset=rotations.at(-1);
  elements.resetColor.click();
  for(const [id,expected] of [["brightness","100"],["contrast","100"],["saturation","100"],["hue","0"],["warmth","0"],["vignette","0"]]) {
    assert.equal(elements[id].value,expected,id+" returns to neutral");
  }
  assert.equal(elements.cropRatio.value,"0.8");
  assert.deepEqual({width:elements.preview.width,height:elements.preview.height},geometryBeforeReset);
  assert.equal(rotations.at(-1),rotationBeforeReset,"color reset preserves orientation");
  elements.undo.click();
  assert.equal(elements.warmth.value,"40");
  assert.equal(elements.hue.value,"90");
  assert.equal(elements.vignette.value,"75");
  assert.equal(elements.cropRatio.value,"0.8");
  elements.redo.click();
  assert.equal(elements.warmth.value,"0");
  assert.equal(elements.vignette.value,"0");
});

test("photo export uses a sanitized user filename and a safe fallback", () => {
  const { elements, downloads } = runEditorWithCanvasFilter(true);
  elements.exportFilename.value = "Studio / Portrait: Final.png";
  elements.download.listeners.click();
  assert.equal(downloads.at(-1).download, "Studio-Portrait-Final.png");
  elements.exportFilename.value = "CON.txt";
  elements.download.listeners.click();
  assert.equal(downloads.at(-1).download, "ziro-image-edited.png",
    "reserved device names remain invalid even when a suffix is supplied");
  elements.exportFilename.value = "/";
  elements.download.listeners.click();
  assert.equal(downloads.at(-1).download, "ziro-image-edited.png",
    "a name containing only unsafe separators must fall back to the default");
  elements.exportFilename.value = "a\\b?.png";
  elements.download.listeners.click();
  assert.equal(downloads.at(-1).download, "a-b.png",
    "unsafe characters and trailing separators are removed cleanly");
  elements.exportFilename.value = "";
  elements.exportFormat.value = "image/jpeg";
  elements.exportFormat.listeners.change();
  elements.download.listeners.click();
  assert.equal(downloads.at(-1).download, "ziro-image-edited.jpg",
    "an empty filename must use the default base name and the actual output extension");
});

test("photo editor uses the shared workspace shell and an accessible canvas", () => {
  assert.match(html, /href="\.\/studio\.css"/);
  assert.match(html, /class="shell"/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /class="inspector editor-inspector"/);
  assert.match(html, /id="preview" class="editor-canvas" role="img" aria-label="Pratinjau hasil edit foto"/);
  assert.match(html, /id="jpegBackground" class="editor-select" type="color" value="#ffffff"/);
  assert.match(html, /class="skip-link"/);
});

test("photo editor revokes the previous source on replacement and the active source on page exit", () => {
  const flow = runEditorWithCanvasFilter(true);
  const { elements, createdUrls, revokedUrls, windowListeners } = flow;
  assert.equal(createdUrls.length, 1);
  elements.photo.files = [{ type: "image/png", size: 256, naturalWidth: 8, naturalHeight: 6 }];
  elements.photo.listeners.change();
  assert.deepEqual(revokedUrls, ["blob:local-photo-1"], "replacement releases the prior source URL");
  assert.equal(createdUrls.length, 2);
  windowListeners.beforeunload();
  assert.deepEqual(revokedUrls, ["blob:local-photo-1", "blob:local-photo-2"], "page exit releases the active source URL");
});

test("photo editor applies hue rotation to preview and full-resolution export with undo/redo", () => {
  const { elements, context, createdExportCanvases } = runEditorWithCanvasFilter(true);
  assert.equal(Number(elements.hue.value), 0);
  elements.hue.value = "90";
  elements.hue.listeners.input();
  assert.match(context.filter, /hue-rotate\(90deg\)/, "preview filter includes the selected hue rotation");
  elements.hue.listeners.change();
  elements.undo.listeners.click();
  assert.equal(Number(elements.hue.value), 0, "undo restores the neutral hue");
  elements.redo.listeners.click();
  assert.equal(Number(elements.hue.value), 90, "redo restores the hue adjustment");
  elements.download.listeners.click();
  assert.match(createdExportCanvases.at(-1).getContext().filter, /hue-rotate\(90deg\)/,
    "full-resolution export uses the same hue filter as the preview");
  elements.reset.listeners.click();
  assert.equal(Number(elements.hue.value), 0, "reset returns hue to neutral");
});


test("photo editor centers an offset crop without changing its ratio and supports undo/redo", () => {
  const { elements } = runEditorWithCanvasFilter(true, {
    type: "image/png", size: 128, naturalWidth: 4000, naturalHeight: 3000
  });
  elements.cropRatio.value = "0.5625";
  elements.cropRatio.listeners.change({ target: elements.cropRatio });
  assert.equal(elements.cropPositionControls.hidden, false);
  elements.cropX.value = "90";
  elements.cropX.listeners.input();
  elements.cropX.listeners.change();
  assert.equal(elements.cropXValue.textContent, "90%");
  const ratio = elements.cropRatio.value;

  elements.centerCrop.click();
  assert.equal(elements.cropX.value, "50");
  assert.equal(elements.cropY.value, "50");
  assert.equal(elements.cropRatio.value, ratio, "centering must preserve the selected crop ratio");
  assert.equal(elements.undo.disabled, false);

  elements.undo.click();
  assert.equal(elements.cropX.value, "90", "undo restores the previous crop position");
  elements.redo.click();
  assert.equal(elements.cropX.value, "50", "redo restores the centered crop");
});

test("photo eyedropper reads one preview pixel without changing history or export and invalidates stale samples", () => {
  const { elements, createdExportCanvases } = runEditorWithCanvasFilter(true);
  assert.equal(elements.sampleColorReadout.hidden, true);
  elements.sampleColor.click();
  assert.equal(elements.sampleColor.getAttribute("aria-pressed"), "true");
  assert.equal(elements.preview.dataset.colorSampling, "true");
  let prevented = false;
  elements.preview.listeners.pointerdown({ clientX: 50, clientY: 50, button: 0, isPrimary: true, preventDefault() { prevented = true; } });
  assert.equal(prevented, true, "sampling consumes the pointer action instead of starting crop dragging");
  assert.equal(elements.sampleColorReadout.hidden, false);
  assert.ok(elements.sampleColorReadout.textContent.includes("#112233"));
  assert.ok(elements.sampleColorReadout.textContent.includes("RGB(17, 34, 51)"));
  assert.ok(elements.sampleColorReadout.textContent.includes("X 2, Y 2"));
  assert.equal(elements.sampleColor.getAttribute("aria-pressed"), "false", "sampling is a one-shot action");
  assert.equal(elements.preview.dataset.colorSampling, "false");
  assert.equal(elements.undo.disabled, true, "sampling must not add an undoable edit");
  elements.download.click();
  assert.ok(createdExportCanvases.length > 0, "sampling does not block a normal export");
  elements.sampleColor.click();
  assert.equal(elements.sampleColor.getAttribute("aria-pressed"), "true");
  elements.brightness.value = "110";
  elements.brightness.listeners.input();
  assert.equal(elements.sampleColorReadout.hidden, true, "a new render invalidates the previous sampled color");
  assert.equal(elements.sampleColor.getAttribute("aria-pressed"), "false", "a new render exits sampling mode");
});

test("composition guides are preview-only, accessible, and do not enter export history", () => {
  const { elements, createdExportCanvases } = runEditorWithCanvasFilter(true);
  assert.equal(elements.compositionGuides.hidden, true);
  elements.compositionGuide.value = "thirds";
  elements.compositionGuide.listeners.change();
  assert.equal(elements.compositionGuides.hidden, false);
  assert.equal(elements.compositionGuides.dataset.guide, "thirds");
  assert.equal(elements.compositionGuides.getAttribute("aria-hidden"), "false");
  elements.compositionGuide.value = "center";
  elements.compositionGuide.listeners.change();
  assert.equal(elements.compositionGuides.dataset.guide, "center");
  elements.compositionGuide.value = "off";
  elements.compositionGuide.listeners.change();
  assert.equal(elements.compositionGuides.hidden, true);
  elements.download.listeners.click();
  assert.ok(createdExportCanvases.length > 0, "export remains available with the guide switched off");
  assert.match(html, /Garis bantu hanya tampil di pratinjau[\s\S]*tidak ikut dirender ke file ekspor/);
});
