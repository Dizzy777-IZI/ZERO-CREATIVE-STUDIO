import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, stat, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { getEncodedAudioBounds, getEncodedAudioPacketCoverage } from "./helpers/ffprobe-audio.mjs";
import { meanPcmDb } from "./helpers/audio-volume.mjs";
import { calculateTimelineExportDurationMs, calculateVideoExportDimensions } from "../web/cloudflare/video-timeline-core.mjs";

const base = (process.env.ZERO_PREVIEW_URL || "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const failures = [];
const browser = await chromium.launch({ headless: true });
const desktop = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });

function chromiumRssMiB() {
  try {
    const lines = execFileSync("ps", ["-eo", "rss,args"], { encoding: "utf8" }).split("\n");
    const kb = lines.reduce((sum, line) => {
      if (!/(?:chromium|chrome)/i.test(line) || /ps -eo/.test(line)) return sum;
      const match = line.trim().match(/^(\d+)\s/);
      return sum + (match ? Number(match[1]) : 0);
    }, 0);
    return Number((kb / 1024).toFixed(1));
  } catch {
    return null;
  }
}

function chromiumPssMiB() {
  try {
    const lines = execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n");
    const kb = lines.reduce((sum, line) => {
      if (!/(?:chromium|chrome)/i.test(line) || /ps -eo/.test(line)) return sum;
      const match = line.trim().match(/^(\d+)\s/);
      if (!match) return sum;
      try {
        const rollup = readFileSync("/proc/" + match[1] + "/smaps_rollup", "utf8");
        const pss = rollup.match(/^Pss:\s+(\d+)\s+kB$/m);
        return sum + (pss ? Number(pss[1]) : 0);
      } catch {
        return sum;
      }
    }, 0);
    return Number((kb / 1024).toFixed(1));
  } catch {
    return null;
  }
}

function watch(page, label) {
  page.on("pageerror", (error) => failures.push(label + " pageerror: " + error.message));
  page.addInitScript(() => {
    window.__zeroCspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__zeroCspViolations.push({
        directive: event.violatedDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
        lineNumber: event.lineNumber,
        sample: event.sample
      });
    });
  });
}

async function checkPage(context, path, viewportLabel) {
  const page = await context.newPage();
  const label = viewportLabel + " " + path;
  watch(page, label);
  const response = await page.goto(base + path, { waitUntil: "domcontentloaded", timeout: 45000 });
  assert.equal(response?.status(), 200, label + " must return HTTP 200");
  await page.locator("main").waitFor({ state: "visible", timeout: 15000 });
  const layout = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    title: document.title,
    main: Boolean(document.querySelector("main"))
  }));
  assert.ok(layout.main, label + " must expose main content");
  assert.ok(layout.scrollWidth <= layout.width + 1, label + " must not have horizontal page overflow: " + JSON.stringify(layout));
  const violations = await page.evaluate(() => window.__zeroCspViolations);
  assert.deepEqual(violations, [], label + " must not emit CSP violations");
  await page.close();
}

async function clickClipSelect(locator) {
  const selectBox = await locator.boundingBox();
  const row = locator.locator("xpath=..");
  const moveUpBox = await row.getByRole("button", { name: /Naikkan/ }).boundingBox();
  assert.ok(selectBox && moveUpBox, "timeline selector and move control must have measurable layout boxes");
  const separated = selectBox.y + selectBox.height <= moveUpBox.y + 0.5 ||
    moveUpBox.y + moveUpBox.height <= selectBox.y + 0.5 ||
    selectBox.x + selectBox.width <= moveUpBox.x + 0.5 ||
    moveUpBox.x + moveUpBox.width <= selectBox.x + 0.5;
  assert.ok(separated,
    "timeline clip selector must not overlap the move-up action: " + JSON.stringify({ selectBox, moveUpBox }));
  await locator.click();
}

async function makePng(page, width, height) {
  const dataUrl = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#172033");
    gradient.addColorStop(1, "#b6f36a");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    const result = canvas.toDataURL("image/png");
    canvas.width = 1;
    canvas.height = 1;
    return result;
  }, { width, height });
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

async function makeSolidPng(page, width, height) {
  const dataUrl = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#334455";
    context.fillRect(0, 0, width, height);
    const result = canvas.toDataURL("image/png");
    canvas.width = 1;
    canvas.height = 1;
    return result;
  }, { width, height });
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

const AUDIO_PCM_SAMPLE_RATE = 48000;
const decodedAudioPcmCache = new Map();

function decodeAudioPcm(ffmpegPath, mediaPath) {
  if (decodedAudioPcmCache.has(mediaPath)) return decodedAudioPcmCache.get(mediaPath);
  const result = spawnSync(ffmpegPath, [
    "-hide_banner", "-nostats", "-i", mediaPath, "-map", "0:a:0", "-vn",
    "-af", "aresample=48000:async=1,asetpts=PTS-STARTPTS",
    "-ac", "1", "-ar", String(AUDIO_PCM_SAMPLE_RATE), "-c:a", "pcm_s16le", "-f", "s16le", "pipe:1"
  ], { maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr?.toString("utf8") || "FFmpeg could not decode the exported audio stream.");
  assert.ok(result.stdout?.length > 0, "FFmpeg must decode PCM samples from the exported audio stream.");
  decodedAudioPcmCache.set(mediaPath, result.stdout);
  return result.stdout;
}

function meanVolumeDb(ffmpegPath, mediaPath, startSeconds, durationSeconds, streamStartSeconds = 0) {
  const relativeStart = startSeconds - streamStartSeconds;
  const measurement = meanPcmDb(
    decodeAudioPcm(ffmpegPath, mediaPath),
    relativeStart,
    durationSeconds,
    AUDIO_PCM_SAMPLE_RATE
  );
  console.log(JSON.stringify({
    check: "decoded-audio-pcm-window",
    startSeconds,
    durationSeconds,
    streamStartSeconds,
    sampleCount: measurement.sampleCount,
    meanVolumeDb: measurement.meanVolumeDb
  }));
  return measurement.meanVolumeDb;
}

async function makeClippingPng(page) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 96;
    const context = canvas.getContext("2d");
    context.fillStyle = "#000000";
    context.fillRect(0, 0, 32, 96);
    context.fillStyle = "#808080";
    context.fillRect(32, 0, 64, 96);
    context.fillStyle = "#ffffff";
    context.fillRect(96, 0, 32, 96);
    const result = canvas.toDataURL("image/png");
    canvas.width = 1;
    canvas.height = 1;
    return result;
  });
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

async function makeWebm(page) {
  return page.evaluate(async () => {
    if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) {
      throw new Error("Chromium does not expose MediaRecorder/canvas captureStream");
    }
    const mimeType = ["video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error("No supported WebM MediaRecorder codec");
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const context = canvas.getContext("2d");
    const stream = canvas.captureStream(12);
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data);
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onerror = (event) => reject(event.error || new Error("MediaRecorder failed"));
      recorder.onstop = resolve;
    });
    recorder.start(200);
    for (let frame = 0; frame < 36; frame++) {
      context.fillStyle = frame % 2 ? "#b6f36a" : "#202638";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#ffffff";
      context.fillRect(frame * 90, 300, 320, 240);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
    canvas.width = 1;
    canvas.height = 1;
    const blob = new Blob(chunks, { type: mimeType });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return { base64: btoa(binary), size: blob.size, mimeType };
  });
}

try {
  // Desktop navigation, rendering, and responsive shell.
  for (const path of ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"]) {
    await checkPage(desktop, path, "desktop-1366x768");
  }

  // Image Studio with a real 12 MP synthetic PNG, edit history, export, and replacement.
  const imagePage = await desktop.newPage();
  watch(imagePage, "desktop-image-studio");
  const imageResponse = await imagePage.goto(base + "/editor.html", { waitUntil: "domcontentloaded", timeout: 45000 });
  assert.equal(imageResponse?.status(), 200);
  const largePng = await makePng(imagePage, 4000, 3000);
  const smallPng = await makePng(imagePage, 128, 96);
  const rssBeforeImage = chromiumRssMiB();
  const pssBeforeImage = chromiumPssMiB();
  let imagePeakRss = rssBeforeImage ?? 0;
  let imagePeakPss = pssBeforeImage;
  const imageSampler = setInterval(() => {
    imagePeakRss = Math.max(imagePeakRss, chromiumRssMiB() ?? 0);
  }, 75);
  const imagePssSampler = setInterval(() => {
    const sample = chromiumPssMiB();
    if (sample !== null) imagePeakPss = Math.max(imagePeakPss ?? 0, sample);
  }, 250);
  try {
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-synthetic-12mp.png",
      mimeType: "image/png",
      buffer: largePng
    });
    await imagePage.waitForFunction(() => {
      const canvas = document.querySelector("#preview");
      const dimensions = document.querySelector("#canvasDimensions")?.textContent;
      return canvas && !canvas.hidden && canvas.width <= 2048 && canvas.height <= 2048 &&
        dimensions === "4000 × 3000 px";
    }, null, { timeout: 30000 });
    const previewBudget = await imagePage.locator("#preview").evaluate((canvas) => ({
      width: canvas.width, height: canvas.height, pixels: canvas.width * canvas.height
    }));
    assert.deepEqual(previewBudget, { width: 2048, height: 1536, pixels: 3145728 },
      "12 MP source should use a 3.15 MP maximum preview bitmap");
    const guidePixelBefore = await imagePage.locator("#preview").evaluate(canvas =>
      Array.from(canvas.getContext("2d").getImageData(120, 120, 1, 1).data));
    await imagePage.locator("#compositionGuide").selectOption("thirds");
    assert.equal(await imagePage.locator("#compositionGuides").isVisible(), true,
      "rule-of-thirds guide must be visible over the preview");
    assert.equal(await imagePage.locator("#compositionGuides").getAttribute("aria-hidden"), "false");
    const guidePixelAfter = await imagePage.locator("#preview").evaluate(canvas =>
      Array.from(canvas.getContext("2d").getImageData(120, 120, 1, 1).data));
    assert.deepEqual(guidePixelAfter, guidePixelBefore,
      "composition guides must remain a DOM overlay and never modify export pixels");
    await imagePage.locator("#compositionGuide").selectOption("center");
    assert.equal(await imagePage.locator("#compositionGuides").getAttribute("data-guide"), "center");
    await imagePage.locator("#compositionGuide").selectOption("off");
    assert.equal(await imagePage.locator("#compositionGuides").isVisible(), false);
    await imagePage.locator("#sampleColor").click();
    await imagePage.locator("#preview").click({ position: { x: 512, y: 384 } });
    const sampledColor = await imagePage.locator("#sampleColorReadout").textContent();
    assert.match(sampledColor || "", /#[0-9A-F]{6}/,
      "Image Studio eyedropper must return a six-digit color from the rendered preview");
    assert.ok((sampledColor || "").includes("RGB("), "eyedropper reports the RGB triplet");
    assert.ok((sampledColor || "").includes("X ") && (sampledColor || "").includes(", Y "),
      "eyedropper reports one-based preview coordinates");
    assert.equal(await imagePage.locator("#sampleColor").getAttribute("aria-pressed"), "false",
      "eyedropper is a one-shot preview action");
    const neutralTonePixel = await imagePage.locator("#preview").evaluate(canvas =>
      Array.from(canvas.getContext("2d").getImageData(1024, 768, 1, 1).data));
    await imagePage.locator("#autoTone").click();
    assert.equal(await imagePage.locator("#sampleColorReadout").isVisible(), false,
      "a changed preview invalidates the previous eyedropper result");
    const autoToneSettings = await imagePage.evaluate(() => ({
      brightness: Number(document.querySelector("#brightness").value),
      contrast: Number(document.querySelector("#contrast").value),
      pixel: Array.from(document.querySelector("#preview").getContext("2d").getImageData(1024, 768, 1, 1).data)
    }));
    assert.ok(autoToneSettings.brightness !== 100 || autoToneSettings.contrast !== 100,
      "Auto tone must derive non-neutral settings from the local source pixels");
    assert.notDeepEqual(autoToneSettings.pixel.slice(0, 3), neutralTonePixel.slice(0, 3),
      "Auto tone must change actual preview pixels");
    await imagePage.locator("#undo").click();
    assert.equal(await imagePage.locator("#brightness").inputValue(), "100");
    assert.equal(await imagePage.locator("#contrast").inputValue(), "100",
      "undo restores both tone controls as one edit");
    await imagePage.locator("#redo").click();
    assert.equal(Number(await imagePage.locator("#brightness").inputValue()), autoToneSettings.brightness);
    assert.equal(Number(await imagePage.locator("#contrast").inputValue()), autoToneSettings.contrast);
    await imagePage.locator("#undo").click();
    const baselineVignettePixels = await imagePage.locator("#preview").evaluate(canvas => {
      const context = canvas.getContext("2d");
      const sample = (x, y) => [...context.getImageData(x, y, 1, 1).data];
      const luma = pixel => 0.2126 * pixel[0] + 0.7152 * pixel[1] + 0.0722 * pixel[2];
      return { center: luma(sample(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2))),
        corner: luma(sample(2, 2)) };
    });
    await imagePage.locator("#vignette").evaluate(input => {
      input.value = "80";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const vignettePixels = await imagePage.locator("#preview").evaluate(canvas => {
      const context = canvas.getContext("2d");
      const sample = (x, y) => [...context.getImageData(x, y, 1, 1).data];
      const luma = pixel => 0.2126 * pixel[0] + 0.7152 * pixel[1] + 0.0722 * pixel[2];
      return { center: luma(sample(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2))),
        corner: luma(sample(2, 2)) };
    });
    const cornerDrop = baselineVignettePixels.corner - vignettePixels.corner;
    const centerDrop = baselineVignettePixels.center - vignettePixels.center;
    assert.ok(cornerDrop > centerDrop + 10,
      "vignette must darken corners more than the center: " + JSON.stringify({ baselineVignettePixels, vignettePixels, cornerDrop, centerDrop }));
    await imagePage.locator("#undo").click();
    assert.equal(await imagePage.locator("#vignette").inputValue(), "0", "undo restores the unvignetted image");
    await imagePage.locator("#redo").click();
    assert.equal(await imagePage.locator("#vignette").inputValue(), "80", "redo restores vignette strength");
    const neutralHue = await imagePage.locator("#preview").evaluate(canvas => Array.from(canvas.getContext("2d").getImageData(1024, 768, 1, 1).data));
    await imagePage.locator("#hue").evaluate(input => {
      input.value = "90";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const rotatedHue = await imagePage.locator("#preview").evaluate(canvas => Array.from(canvas.getContext("2d").getImageData(1024, 768, 1, 1).data));
    assert.notDeepEqual(rotatedHue.slice(0, 3), neutralHue.slice(0, 3), "hue rotation must change actual preview pixels");
    await imagePage.locator("#undo").click();
    assert.equal(await imagePage.locator("#hue").inputValue(), "0", "undo restores neutral hue");
    await imagePage.locator("#redo").click();
    assert.equal(await imagePage.locator("#hue").inputValue(), "90", "redo restores hue rotation");
    const neutralWarmth = await imagePage.locator("#preview").evaluate(canvas => Array.from(canvas.getContext("2d").getImageData(1024, 768, 1, 1).data));
    await imagePage.locator("#warmth").evaluate(input => {
      input.value = "40";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const warmPixel = await imagePage.locator("#preview").evaluate(canvas => Array.from(canvas.getContext("2d").getImageData(1024, 768, 1, 1).data));
    assert.notDeepEqual(warmPixel.slice(0, 3), neutralWarmth.slice(0, 3), "warmth must change actual preview pixels");
    await imagePage.locator("#undo").click();
    assert.equal(await imagePage.locator("#warmth").inputValue(), "0", "undo restores neutral warmth");
    await imagePage.locator("#redo").click();
    assert.equal(await imagePage.locator("#warmth").inputValue(), "40", "redo restores the warmth effect");
    await imagePage.locator("#brightness").evaluate((input) => {
      input.value = "115";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await imagePage.locator("#undo").click();
    await imagePage.locator("#redo").click();
    await imagePage.locator("#exportSize").selectOption("2048");
    await imagePage.locator("#exportFilename").fill("Studio / Portrait: Final.png");
    const [imageDownload] = await Promise.all([
      imagePage.waitForEvent("download", { timeout: 30000 }),
      imagePage.locator("#download").click()
    ]);
    assert.equal(imageDownload.suggestedFilename(), "Studio-Portrait-Final.png",
      "Image Studio must sanitize a custom export filename and retain the real extension");
    const imageDownloadPath = await imageDownload.path();
    assert.ok(imageDownloadPath && (await stat(imageDownloadPath)).size > 0, "Image Studio export must create a non-empty file");
    const exportedImage = await readFile(imageDownloadPath);
    const vignetteExportPixels = await imagePage.evaluate(async base64 => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const probe = document.createElement("canvas");
      probe.width = bitmap.width; probe.height = bitmap.height;
      const context = probe.getContext("2d");
      context.drawImage(bitmap, 0, 0);
      const luma = (x, y) => {
        const pixel = context.getImageData(x, y, 1, 1).data;
        return 0.2126 * pixel[0] + 0.7152 * pixel[1] + 0.0722 * pixel[2];
      };
      const result = { center: luma(Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2)),
        corner: luma(2, 2) };
      bitmap.close();
      return result;
    }, exportedImage.toString("base64"));
    assert.ok(vignetteExportPixels.corner < vignetteExportPixels.center,
      "full-resolution export must retain the vignette effect: " + JSON.stringify(vignetteExportPixels));
    assert.deepEqual(
      { width: exportedImage.readUInt32BE(16), height: exportedImage.readUInt32BE(20) },
      { width: 2048, height: 1536 },
      "Image export must honor the selected 2048 px maximum edge"
    );
    const dimensions = await imagePage.locator("#preview").evaluate((canvas) => ({ width: canvas.width, height: canvas.height }));
    assert.deepEqual(dimensions, { width: 2048, height: 1536 });
    await imagePage.locator("#straightenAngle").evaluate(input => {
      input.value = "45";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.deepEqual(await imagePage.locator("#preview").evaluate(canvas => ({ width: canvas.width, height: canvas.height })),
      { width: 2048, height: 2048 }, "45-degree straightening must expand the preview without clipping the source bounds");
    await imagePage.locator("#exportSize").selectOption("original");
    const [straightenDownload] = await Promise.all([
      imagePage.waitForEvent("download", { timeout: 30000 }),
      imagePage.locator("#download").click()
    ]);
    const straightenPath = await straightenDownload.path();
    const straightenBytes = await readFile(straightenPath);
    assert.deepEqual({ width: straightenBytes.readUInt32BE(16), height: straightenBytes.readUInt32BE(20) },
      { width: 4950, height: 4950 }, "straighten export must contain the complete rotated source at full output geometry");
    await imagePage.locator("#undo").click();
    assert.equal(await imagePage.locator("#straightenAngle").inputValue(), "0", "undo restores the zero-degree straighten value");
    await imagePage.locator("#redo").click();
    assert.equal(await imagePage.locator("#straightenAngle").inputValue(), "45", "redo restores the 45-degree straighten value");
    await imagePage.locator("#undo").click();
    await imagePage.locator("#exportSize").selectOption("2048");
    console.log(JSON.stringify({ check: "image-straighten-45-degree-preview-export", width: 4950, height: 4950 }));
    await imagePage.locator("#cropRatio").selectOption("0.5625");
    const verticalCrop = await imagePage.locator("#preview").evaluate((canvas) => ({ width: canvas.width, height: canvas.height }));
    assert.deepEqual(verticalCrop, { width: 1152, height: 2048 }, "9:16 social crop must preserve the vertical aspect ratio within the preview budget");
    await imagePage.locator("#undo").click();
    assert.deepEqual(await imagePage.locator("#preview").evaluate((canvas) => ({ width: canvas.width, height: canvas.height })), { width: 2048, height: 1536 });
    await imagePage.locator("#redo").click();
    assert.deepEqual(await imagePage.locator("#preview").evaluate((canvas) => ({ width: canvas.width, height: canvas.height })), { width: 1152, height: 2048 });
    const cropPixel = () => imagePage.locator("#preview").evaluate((canvas) => {
      const context = canvas.getContext("2d");
      return Array.from(context.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data);
    });
    const luma = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const centeredCropPixel = await cropPixel();
    const setCropPosition = (value) => imagePage.locator("#cropX").evaluate((input, next) => {
      input.value = String(next);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
    await setCropPosition(0);
    const leftCropPixel = await cropPixel();
    const cropProbe = {
      selectedPosition: await imagePage.locator("#cropX").inputValue(),
      centerLuma: luma(centeredCropPixel),
      leftLuma: luma(leftCropPixel)
    };
    console.log(JSON.stringify({ check: "image-crop-position-probe", ...cropProbe }));
    assert.ok(cropProbe.leftLuma < cropProbe.centerLuma,
      "horizontal crop position 0 must select the left side of the source image: " + JSON.stringify(cropProbe));
    await imagePage.locator("#undo").click();
    assert.equal(await imagePage.locator("#cropX").inputValue(), "50",
      "undo restores the centered crop position");
    await imagePage.locator("#redo").click();
    assert.equal(await imagePage.locator("#cropX").inputValue(), "0",
      "redo restores the left crop position");
    await setCropPosition(100);
    const rightCropPixel = await cropPixel();
    assert.ok(luma(rightCropPixel) > luma(leftCropPixel),
      "horizontal crop position 100 must select the right side of the source image");
    await setCropPosition(50);
    await imagePage.locator("#preview").scrollIntoViewIfNeeded();
    const cropCanvasBox = await imagePage.locator("#preview").boundingBox();
    assert.ok(cropCanvasBox && cropCanvasBox.width > 0, "cropped preview must expose a draggable canvas");
    assert.equal(await imagePage.locator("#preview").getAttribute("data-crop-draggable"), "true");
    const dragStartX = cropCanvasBox.x + cropCanvasBox.width / 2;
    const dragStartY = cropCanvasBox.y + cropCanvasBox.height / 2;
    const dragHitTarget = await imagePage.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id || null,
      { x: dragStartX, y: dragStartY });
    assert.equal(dragHitTarget, "preview", "pointer coordinates must target the visible crop canvas");
    await imagePage.mouse.move(dragStartX, dragStartY);
    await imagePage.mouse.down();
    assert.equal(await imagePage.locator("#preview").getAttribute("data-crop-dragging"), "true",
      "pointerdown on the cropped preview must begin a drag");
    await imagePage.mouse.move(dragStartX + Math.max(18, cropCanvasBox.width * 0.08), dragStartY, { steps: 4 });
    const draggedCropX = Number(await imagePage.locator("#cropX").inputValue());
    console.log(JSON.stringify({ check: "image-crop-pointer-drag", draggedCropX,
      cropX: await imagePage.locator("#cropX").inputValue(), dragging: await imagePage.locator("#preview").getAttribute("data-crop-dragging") }));
    assert.ok(draggedCropX < 50, "dragging the preview right must pan the crop toward the left side of the source");
    await imagePage.mouse.up();
    await imagePage.locator("#undo").click();
    assert.equal(await imagePage.locator("#cropX").inputValue(), "50", "one drag must be one undoable crop edit");
    await imagePage.locator("#redo").click();
    assert.equal(Number(await imagePage.locator("#cropX").inputValue()), draggedCropX, "redo restores the dragged crop position");

    // Custom crop ratios must affect the real preview/export and remain undoable.
    await imagePage.locator("#cropRatio").selectOption("custom");
    assert.equal(await imagePage.locator("#customCropControls").isVisible(), true);
    const initialCustomRatio = [
      await imagePage.locator("#customCropWidth").inputValue(),
      await imagePage.locator("#customCropHeight").inputValue()
    ];
    await imagePage.locator("#customCropWidth").fill("9");
    await imagePage.locator("#customCropHeight").fill("16");
    await imagePage.waitForFunction(() => document.querySelector("#customCropSummary")?.textContent === "9:16");
    assert.deepEqual(await imagePage.locator("#preview").evaluate(canvas => ({ width: canvas.width, height: canvas.height })),
      { width: 1152, height: 2048 }, "custom 9:16 crop must render at the preview memory cap");
    await imagePage.locator("#undo").click();
    await imagePage.locator("#undo").click();
    assert.deepEqual(
      [await imagePage.locator("#customCropWidth").inputValue(), await imagePage.locator("#customCropHeight").inputValue()],
      initialCustomRatio, "undo must restore the custom ratio that was active before editing"
    );
    await imagePage.locator("#redo").click();
    await imagePage.locator("#redo").click();
    assert.deepEqual(
      [await imagePage.locator("#customCropWidth").inputValue(), await imagePage.locator("#customCropHeight").inputValue()],
      ["9", "16"], "redo must restore the custom 9:16 ratio"
    );
    await imagePage.locator("#exportSize").selectOption("original");
    const [customCropDownload] = await Promise.all([
      imagePage.waitForEvent("download", { timeout: 30000 }),
      imagePage.locator("#download").click()
    ]);
    const customCropPath = await customCropDownload.path();
    const customCropBytes = await readFile(customCropPath);
    assert.deepEqual(
      { width: customCropBytes.readUInt32BE(16), height: customCropBytes.readUInt32BE(20) },
      { width: 1688, height: 3000 },
      "custom crop export must use the original source resolution and requested aspect ratio"
    );
    console.log(JSON.stringify({ check: "image-custom-9x16-crop-undo-redo-export", width: 1688, height: 3000,
      preview: await imagePage.locator("#preview").evaluate(canvas => ({ width: canvas.width, height: canvas.height })) }));
    await imagePage.waitForTimeout(250);
    const pssAfterImageExport = chromiumPssMiB();
    const heapAfterLargeImage = await imagePage.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
    console.log(JSON.stringify({
      check: "image-12mp-import-edit-undo-redo-export",
      previewBitmap: previewBudget,
      cropPositionLuma: { left: luma(leftCropPixel), center: luma(centeredCropPixel), right: luma(rightCropPixel) },
      inputBytes: largePng.length,
      exportBytes: (await stat(imageDownloadPath)).size,
      chromiumRssBeforeMiB: rssBeforeImage,
      chromiumRssPeakMiB: imagePeakRss,
      chromiumPssBeforeMiB: pssBeforeImage,
      chromiumPssPeakMiB: imagePeakPss,
      chromiumPssAfterExportMiB: pssAfterImageExport,
      jsHeapAfterImportBytes: heapAfterLargeImage
    }));
    const transparentPngBase64 = await imagePage.evaluate(async () => {
      const source = document.createElement("canvas");
      source.width = 64;
      source.height = 64;
      const blob = await new Promise((resolve, reject) => {
        source.toBlob(value => value ? resolve(value) : reject(new Error("Transparent PNG fixture encoding failed")), "image/png");
      });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      return btoa(binary);
    });
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-transparent-background.png",
      mimeType: "image/png",
      buffer: Buffer.from(transparentPngBase64, "base64")
    });
    await imagePage.waitForFunction(() => {
      const canvas = document.querySelector("#preview");
      return canvas && !canvas.hidden && canvas.width === 64 && canvas.height === 64;
    }, null, { timeout: 30000 });
    await imagePage.locator("#exportFormat").selectOption("image/jpeg");
    await imagePage.locator("#jpegBackground").evaluate(input => {
      input.value = "#ff0000";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(await imagePage.locator("#jpegBackgroundField").isVisible(), true,
      "JPEG background color control must be visible only for JPEG export");
    const jpegPickerStyle = await imagePage.locator("#jpegBackground").evaluate(input => {
      const style = getComputedStyle(input);
      return { display: style.display, width: style.width, minHeight: style.minHeight };
    });
    assert.equal(jpegPickerStyle.display, "block");
    assert.ok(parseFloat(jpegPickerStyle.width) > 200 && parseFloat(jpegPickerStyle.minHeight) >= 38,
      "JPEG color picker must use the full-width editor control style: " + JSON.stringify(jpegPickerStyle));
    const [jpegBackgroundDownload] = await Promise.all([
      imagePage.waitForEvent("download", { timeout: 30000 }),
      imagePage.locator("#download").click()
    ]);
    const jpegBackgroundPath = await jpegBackgroundDownload.path();
    assert.ok(jpegBackgroundPath && (await stat(jpegBackgroundPath)).size > 0,
      "custom JPEG background export must create a non-empty file");
    const jpegBackgroundPixel = await imagePage.evaluate(async base64 => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      context.drawImage(bitmap, 0, 0);
      const pixel = [...context.getImageData(0, 0, 1, 1).data];
      bitmap.close();
      return { width: canvas.width, height: canvas.height, pixel };
    }, (await readFile(jpegBackgroundPath)).toString("base64"));
    assert.ok(jpegBackgroundPixel.pixel[0] > 220 && jpegBackgroundPixel.pixel[1] < 40 &&
      jpegBackgroundPixel.pixel[2] < 40, "transparent source pixels must use the selected red JPEG background: " + JSON.stringify(jpegBackgroundPixel));
    console.log(JSON.stringify({ check: "image-jpeg-custom-background-export", ...jpegBackgroundPixel }));
    const clippingPng = await makeClippingPng(imagePage);
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-clipping-analysis.png",
      mimeType: "image/png",
      buffer: clippingPng
    });
    await imagePage.waitForFunction(() => {
      const canvas = document.querySelector("#preview");
      return canvas && !canvas.hidden && canvas.width === 128 && canvas.height === 96;
    }, null, { timeout: 30000 });
    const clippingPixelBefore = await imagePage.locator("#preview").evaluate(canvas =>
      Array.from(canvas.getContext("2d").getImageData(16, 48, 1, 1).data));
    const undoDisabledBeforeClipping = await imagePage.locator("#undo").isDisabled();
    await imagePage.locator("#analyzeClipping").click();
    const clippingReport = await imagePage.locator("#clippingReport").textContent();
    assert.match(clippingReport, /Bayangan terpotong: 25\.0%/);
    assert.match(clippingReport, /Sorotan terpotong: 25\.0%/);
    assert.equal(await imagePage.locator("#undo").isDisabled(), undoDisabledBeforeClipping,
      "clipping analysis must not create an edit-history entry");
    const clippingPixelAfter = await imagePage.locator("#preview").evaluate(canvas =>
      Array.from(canvas.getContext("2d").getImageData(16, 48, 1, 1).data));
    assert.deepEqual(clippingPixelAfter, clippingPixelBefore,
      "clipping analysis must not modify the visible preview pixels");
    assert.equal(await imagePage.locator("#clippingOverlay").isVisible(), true,
      "clipping analysis must show its independent preview overlay");
    assert.equal(await imagePage.locator("#analyzeClipping").getAttribute("aria-pressed"), "true");
    const clippingOverlayStats = await imagePage.locator("#clippingOverlay").evaluate(canvas => {
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let shadows = 0, highlights = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] > 0 && data[index] < 120 && data[index + 2] > 180) shadows++;
        if (data[index + 3] > 0 && data[index] > 180 && data[index + 1] < 120) highlights++;
      }
      return { width: canvas.width, height: canvas.height, shadows, highlights };
    });
    assert.ok(clippingOverlayStats.shadows > 0 && clippingOverlayStats.highlights > 0,
      "the overlay must identify both shadow and highlight clipping pixels");
    await imagePage.locator("#analyzeClipping").click();
    assert.equal(await imagePage.locator("#clippingOverlay").isVisible(), false,
      "the clipping overlay must be dismissible without changing the photo");
    await imagePage.locator("#analyzeHistogram").click();
    assert.equal(await imagePage.locator("#histogramCanvas").isVisible(), true,
      "the RGB histogram must be rendered from the current preview sample");
    const histogramPixels = await imagePage.locator("#histogramCanvas").evaluate(canvas => {
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let painted = 0;
      for (let index = 3; index < data.length; index += 4) if (data[index] > 0) painted++;
      let luminancePixels = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (data[index] > 220 && data[index + 1] > 220 && data[index + 2] > 220 && data[index + 3] > 0) luminancePixels++;
      }
      return { width: canvas.width, height: canvas.height, painted, luminancePixels };
    });
    assert.deepEqual({ width: histogramPixels.width, height: histogramPixels.height }, { width: 256, height: 96 });
    assert.ok(histogramPixels.painted > 0, "RGB and luminance histogram must draw visible channel bars");
    assert.ok(histogramPixels.luminancePixels > 0, "the separate luminance row must be visible in the rendered histogram");
    assert.match(await imagePage.locator("#histogramSummary").textContent() || "", /piksel · 64 bin per kanal RGB \+ luminance/);
    assert.equal(await imagePage.locator("#undo").isDisabled(), undoDisabledBeforeClipping,
      "histogram analysis must not create an edit-history entry");
    console.log(JSON.stringify({ check: "image-rgb-luminance-histogram-local-preview-only", ...histogramPixels,
      summary: await imagePage.locator("#histogramSummary").textContent() }));
    await imagePage.locator("#brightness").evaluate(input => {
      input.value = "110";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.match(await imagePage.locator("#clippingReport").textContent(), /jalankan analisis ulang/i,
      "an edit must invalidate the previous clipping report");
    assert.equal(await imagePage.locator("#histogramCanvas").isVisible(), false,
      "an edit must hide the stale histogram");
    assert.match(await imagePage.locator("#histogramSummary").textContent() || "", /jalankan ulang histogram/i,
      "an edit must require a fresh histogram sample");
    await imagePage.locator("#analyzeClipping").click();
    assert.match(await imagePage.locator("#clippingReport").textContent(), /Bayangan terpotong: 25\.0%/,
      "re-running the analysis must inspect the latest rendered preview");
    console.log(JSON.stringify({ check: "image-clipping-analysis-preview-only", report: await imagePage.locator("#clippingReport").textContent() }));
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-synthetic-small.png",
      mimeType: "image/png",
      buffer: smallPng
    });
    await imagePage.waitForFunction(() => {
      const canvas = document.querySelector("#preview");
      return canvas && !canvas.hidden && canvas.width === 128 && canvas.height === 96;
    }, null, { timeout: 30000 });
    await imagePage.waitForTimeout(1200);
    console.log(JSON.stringify({
      check: "image-large-to-small-source-replacement",
      chromiumRssAfterReplacementMiB: chromiumRssMiB(),
      chromiumPssAfterReplacementMiB: chromiumPssMiB(),
      jsHeapAfterReplacementBytes: await imagePage.evaluate(() => performance.memory?.usedJSHeapSize ?? null)
    }));
    const repeatedImagePss = [];
    for (let cycle = 1; cycle <= 3; cycle++) {
      await imagePage.locator("#photo").setInputFiles({
        name: "zero-repeat-" + cycle + "-12mp.png",
        mimeType: "image/png",
        buffer: largePng
      });
      await imagePage.waitForFunction(() => {
        const canvas = document.querySelector("#preview");
        return canvas && !canvas.hidden && canvas.width === 2048 && canvas.height === 1536;
      }, null, { timeout: 30000 });
      await imagePage.locator("#brightness").evaluate(input => {
        input.value = "105";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await imagePage.locator("#photo").setInputFiles({
        name: "zero-repeat-small-" + cycle + ".png",
        mimeType: "image/png",
        buffer: smallPng
      });
      await imagePage.waitForFunction(() => {
        const canvas = document.querySelector("#preview");
        return canvas && !canvas.hidden && canvas.width === 128 && canvas.height === 96;
      }, null, { timeout: 30000 });
      await imagePage.waitForTimeout(700);
      repeatedImagePss.push({ cycle, rssMiB: chromiumRssMiB(), pssMiB: chromiumPssMiB(),
        heapBytes: await imagePage.evaluate(() => performance.memory?.usedJSHeapSize ?? null) });
    }
    console.log(JSON.stringify({ check: "image-three-repeat-import-edit-replace-cycles", samples: repeatedImagePss }));
    const nearLimitPng = await makeSolidPng(imagePage, 6324, 6324);
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-near-40mp.png", mimeType: "image/png", buffer: nearLimitPng
    });
    await imagePage.waitForFunction(() => {
      const canvas = document.querySelector("#preview");
      return canvas && !canvas.hidden && canvas.width <= 2048 && canvas.height <= 2048;
    }, null, { timeout: 45000 });
    console.log(JSON.stringify({ check: "image-near-40mp-accepted", sourcePixels: 6324 * 6324,
      inputBytes: nearLimitPng.length, preview: await imagePage.locator("#preview").evaluate(c => ({width:c.width,height:c.height})),
      rssMiB: chromiumRssMiB(), pssMiB: chromiumPssMiB() }));
    const overPixelLimitPng = await makeSolidPng(imagePage, 6325, 6325);
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-over-40mp.png", mimeType: "image/png", buffer: overPixelLimitPng
    });
    await imagePage.waitForFunction(() => document.querySelector("#status")?.textContent.includes("maksimal 40 megapiksel"));
    assert.equal(await imagePage.locator("#preview").isVisible(), false,
      "images above 40 MP must be rejected without retaining the previous preview");
    console.log(JSON.stringify({ check: "image-over-40mp-rejected", sourcePixels: 6325 * 6325, inputBytes: overPixelLimitPng.length }));
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-recovery-small-before-30mb.png", mimeType: "image/png", buffer: smallPng
    });
    await imagePage.waitForFunction(() => {
      const canvas = document.querySelector("#preview");
      return canvas && !canvas.hidden && canvas.width === 128 && canvas.height === 96;
    }, null, { timeout: 30000 });
    const exactLimitImage = Buffer.concat([smallPng, Buffer.alloc(30 * 1024 * 1024 - smallPng.length)]);
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-exactly-30mb.png", mimeType: "image/png", buffer: exactLimitImage
    });
    await imagePage.waitForFunction(() => {
      const canvas = document.querySelector("#preview");
      return canvas && !canvas.hidden && canvas.width === 128 && canvas.height === 96;
    }, null, { timeout: 30000 });
    assert.equal(exactLimitImage.length, 30 * 1024 * 1024);
    console.log(JSON.stringify({ check: "image-exactly-30mb-accepted", fileBytes: exactLimitImage.length }));
    const oversizedImage = Buffer.alloc(30 * 1024 * 1024 + 1);
    await imagePage.locator("#photo").setInputFiles({
      name: "zero-over-30mb.png", mimeType: "image/png", buffer: oversizedImage
    });
    await imagePage.waitForFunction(() => document.querySelector("#status")?.textContent.includes("melebihi batas 30 MB"));
    assert.equal(await imagePage.locator("#preview").isVisible(), true,
      "over-30 MB replacement must be rejected while preserving the current valid preview");
    console.log(JSON.stringify({ check: "image-over-30mb-rejected", fileBytes: oversizedImage.length }));
    assert.equal(await imagePage.locator("#preview").isVisible(), true,
      "Image Studio must preserve the valid preview and remain usable after rejecting an oversized replacement");
    await imagePage.locator("#brightness").evaluate(input => {
      input.value = "110";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.equal(await imagePage.locator("#undo").isEnabled(), true,
      "Image Studio edit history must remain usable after rejecting an oversized replacement");
  } finally {
    clearInterval(imageSampler);
    clearInterval(imagePssSampler);
  }
  assert.deepEqual(await imagePage.evaluate(() => window.__zeroCspViolations), [], "Image Studio must not emit CSP violations");
  await imagePage.close();
  await new Promise((resolve) => setTimeout(resolve, 1200));
  console.log(JSON.stringify({ check: "image-page-closed-memory-sample", chromiumRssAfterCloseMiB: chromiumRssMiB(), chromiumPssAfterCloseMiB: chromiumPssMiB() }));

  // Video Studio with a browser-generated 1080p WebM file, trim, and real MediaRecorder export.
  const videoPage = await desktop.newPage();
  await videoPage.addInitScript(() => {
    window.__zeroAudioParamTrace = [];
    window.__zeroVideoEventTrace = [];
    window.__zeroRecorderTrace = [];
    window.__zeroAudioContextTrace = [];
    window.__zeroPresentedFrameTrace = [];
    window.__zeroCaptureStreamTrace = [];
    const originalCanvasCaptureStream = HTMLCanvasElement.prototype.captureStream;
    if (typeof originalCanvasCaptureStream === "function") {
      HTMLCanvasElement.prototype.captureStream = function (frameRate) {
        const stream = originalCanvasCaptureStream.call(this, frameRate);
        window.__zeroCaptureStreamTrace.push({
          requestedFrameRate: frameRate,
          videoTrackSettings: stream.getVideoTracks().map(track => track.getSettings())
        });
        return stream;
      };
    }
    const frameCallbackPrototype = HTMLVideoElement.prototype;
    const originalRequestVideoFrameCallback = frameCallbackPrototype.requestVideoFrameCallback;
    if (typeof originalRequestVideoFrameCallback === "function" && !originalRequestVideoFrameCallback.__zeroFrameTracePatched) {
      const wrappedRequestVideoFrameCallback = function (callback) {
        return originalRequestVideoFrameCallback.call(this, (now, metadata) => {
          if (window.__zeroPresentedFrameTrace.length < 240) {
            const contexts = window.__zeroAudioContexts || [];
            window.__zeroPresentedFrameTrace.push({
              metadataMediaTime: Number.isFinite(metadata?.mediaTime) ? Number(metadata.mediaTime.toFixed(5)) : null,
              currentTime: Number(this.currentTime.toFixed(5)),
              playbackRate: Number(this.playbackRate.toFixed(4)),
              audioCurrentTime: contexts[0] ? Number(contexts[0].currentTime.toFixed(5)) : null,
              performanceTime: Number(performance.now().toFixed(2))
            });
          }
          callback.call(this, now, metadata);
        });
      };
      Object.defineProperty(wrappedRequestVideoFrameCallback, "__zeroFrameTracePatched", { value: true });
      frameCallbackPrototype.requestVideoFrameCallback = wrappedRequestVideoFrameCallback;
    }
    window.__zeroAudioContexts = [];
    const recorderPrototype = MediaRecorder.prototype;
    if (!recorderPrototype.__zeroRecorderTracePatched) {
      for (const method of ["start", "pause", "resume", "stop"]) {
        const original = recorderPrototype[method];
        if (typeof original !== "function") continue;
        recorderPrototype[method] = function (...args) {
          window.__zeroRecorderTrace.push({
            method, state: this.state, performanceTime: Number(performance.now().toFixed(3))
          });
          return original.apply(this, args);
        };
      }
      Object.defineProperty(recorderPrototype, "__zeroRecorderTracePatched", { value: true });
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const audioParamContexts = new WeakMap();
    if (AudioContextClass?.prototype) {
      const originalCreateGain = AudioContextClass.prototype.createGain;
      if (typeof originalCreateGain === "function") {
        AudioContextClass.prototype.createGain = function (...args) {
          const node = originalCreateGain.apply(this, args);
          audioParamContexts.set(node.gain, this);
          if (!window.__zeroAudioContexts.includes(this)) window.__zeroAudioContexts.push(this);
          return node;
        };
      }
      for (const method of ["suspend", "resume"]) {
        const original = AudioContextClass.prototype[method];
        if (typeof original !== "function" || original.__zeroClockTracePatched) continue;
        const wrapped = function (...args) {
          const before = Number(this.currentTime.toFixed(5));
          const startedAt = performance.now();
          return Promise.resolve(original.apply(this, args)).then(result => {
            window.__zeroAudioContextTrace.push({
              method, before, after: Number(this.currentTime.toFixed(5)), state: this.state,
              performanceTime: Number(performance.now().toFixed(2)),
              elapsedMs: Number((performance.now() - startedAt).toFixed(2))
            });
            return result;
          });
        };
        Object.defineProperty(wrapped, "__zeroClockTracePatched", { value: true });
        AudioContextClass.prototype[method] = wrapped;
      }
    }
    if (typeof AudioParam !== "undefined") {
      for (const method of ["cancelScheduledValues", "setValueAtTime", "setTargetAtTime", "linearRampToValueAtTime"]) {
        const original = AudioParam.prototype[method];
        if (typeof original !== "function") continue;
        AudioParam.prototype[method] = function(...args) {
          const context = audioParamContexts.get(this);
          const preview = document.querySelector("#preview");
          window.__zeroAudioParamTrace.push({
            method,
            args: args.map(value => typeof value === "number" ? Number(value.toFixed(5)) : String(value)),
            value: Number(this.value.toFixed(5)),
            audioCurrentTime: context ? Number(context.currentTime.toFixed(5)) : null,
            mediaTime: preview && Number.isFinite(preview.currentTime) ? Number(preview.currentTime.toFixed(5)) : null,
            performanceTime: Number(performance.now().toFixed(2)),
            stack: String(new Error().stack || "").split("\\n").slice(1, 5)
          });
          return original.apply(this, args);
        };
      }
    }
    document.addEventListener("DOMContentLoaded", () => {
      const preview = document.querySelector("#preview");
      if (!preview) return;
      for (const type of ["play", "playing", "waiting", "stalled", "timeupdate", "pause", "ended"]) {
        preview.addEventListener(type, () => window.__zeroVideoEventTrace.push({
          type, currentTime: Number(preview.currentTime.toFixed(5)), paused: preview.paused,
          performanceTime: Number(performance.now().toFixed(2))
        }));
      }
    }, { once: true });
  });
  watch(videoPage, "desktop-video-studio");
  const videoResponse = await videoPage.goto(base + "/video-editor.html", { waitUntil: "domcontentloaded", timeout: 45000 });
  assert.equal(videoResponse?.status(), 200);
  assert.equal(await videoPage.locator("#exportResolution").inputValue(), "1920", "Video Studio defaults to a 1080p long-edge cap");
  assert.equal(await videoPage.locator("#exportFrameRate").inputValue(), "30", "Video Studio defaults to a 30 fps capture target");
  assert.deepEqual(calculateVideoExportDimensions(2160, 3840, 1920), { width: 1080, height: 1920, scale: 0.5 },
    "portrait exports must cap the long edge instead of incorrectly capping width only");
  const webm = await makeWebm(videoPage);
  assert.ok(webm.size > 0, "Synthetic WebM source must contain media bytes");
  const mediaTempDir = await mkdtemp(join(tmpdir(), "zero-browser-media-"));
  const rawWebmPath = join(mediaTempDir, "recorded.webm");
  const finiteWebmPath = join(mediaTempDir, "recorded-with-duration.webm");
  await writeFile(rawWebmPath, Buffer.from(webm.base64, "base64"));
  const ffmpegPath = execFileSync("which", ["ffmpeg"], { encoding: "utf8" }).trim();
  assert.ok(ffmpegPath, "Playwright FFmpeg binary must be installed");
  execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-y", "-i", rawWebmPath, "-c", "copy", finiteWebmPath], { stdio: "pipe" });
  const finiteWebm = await readFile(finiteWebmPath);
  assert.ok(finiteWebm.length > 0, "Remuxed WebM must contain media bytes and duration metadata");
  const longWebmPath = join(mediaTempDir, "synthetic-60s.webm");
  execFileSync(ffmpegPath, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "color=c=#263044:s=640x360:r=10",
    "-t", "60", "-an", "-c:v", "libvpx", "-deadline", "realtime",
    "-cpu-used", "8", "-b:v", "180k", longWebmPath
  ], { stdio: "pipe" });
  const longWebm = await readFile(longWebmPath);
  assert.ok(longWebm.length > 0, "60-second synthetic WebM must be generated");
  const audioWebmPath = join(mediaTempDir, "synthetic-av.webm");
  execFileSync(ffmpegPath, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "color=c=#263044:s=320x180:r=15",
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
    "-t", "1.2", "-shortest", "-c:v", "libvpx", "-deadline", "realtime",
    "-cpu-used", "8", "-b:v", "160k", "-c:a", "libopus", "-b:a", "48k", audioWebmPath
  ], { stdio: "pipe" });
  assert.ok((await stat(audioWebmPath)).size > 0, "synthetic audio-video WebM fixture must be generated");
  // Isolate the encoded fade-out from multi-clip pause/resume transitions.
  // This page has exactly one audio/video source, so exportTimeline never pauses
  // or resumes MediaRecorder between clips.
  const isolatedFadePage = await desktop.newPage();
  await isolatedFadePage.addInitScript(() => {
    window.__zeroAudioParamTrace=[];
    window.__zeroVideoEventTrace=[];
    window.__zeroRecorderTrace=[];
    window.__zeroGainNodes=[];
    window.__zeroGainSamples=[];
    window.__zeroDestinationMonitors=[];
    window.__zeroDestinationSamples=[];
    window.__zeroRevokedObjectUrls=[];
    const originalRevokeObjectURL=URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL=function(url) {
      window.__zeroRevokedObjectUrls.push(String(url));
      return originalRevokeObjectURL(url);
    };
    const audioParamContexts=new WeakMap();
    const AudioContextClass=window.AudioContext||window.webkitAudioContext;
    if(AudioContextClass?.prototype&&typeof AudioContextClass.prototype.createGain==="function") {
      const createGain=AudioContextClass.prototype.createGain;
      AudioContextClass.prototype.createGain=function(...args) {
        const node=createGain.apply(this,args);
        audioParamContexts.set(node.gain,this);
        const analyser=this.createAnalyser();
        analyser.fftSize=256;
        analyser.smoothingTimeConstant=0;
        const monitorGain=createGain.apply(this,[]);
        monitorGain.gain.value=0;
        node.connect(analyser);
        analyser.connect(monitorGain);
        monitorGain.connect(this.destination);
        window.__zeroGainNodes.push({gain:node.gain,context:this,analyser,buffer:new Float32Array(analyser.fftSize)});
        return node;
      };
    }
    if(AudioContextClass?.prototype&&typeof AudioContextClass.prototype.createMediaStreamDestination==="function") {
      const createMediaStreamDestination=AudioContextClass.prototype.createMediaStreamDestination;
      AudioContextClass.prototype.createMediaStreamDestination=function(...args) {
        const destination=createMediaStreamDestination.apply(this,args);
        try {
          const source=this.createMediaStreamSource(destination.stream);
          const analyser=this.createAnalyser();
          analyser.fftSize=256;
          analyser.smoothingTimeConstant=0;
          source.connect(analyser);
          window.__zeroDestinationMonitors.push({
            stream:destination.stream,analyser,buffer:new Float32Array(analyser.fftSize),context:this
          });
        } catch (error) {
          window.__zeroDestinationMonitorError=String(error?.message||error);
        }
        return destination;
      };
    }
    if(typeof AudioParam!=="undefined") {
      for(const method of ["cancelScheduledValues","setValueAtTime","setTargetAtTime","linearRampToValueAtTime","setValueCurveAtTime"]) {
        const original=AudioParam.prototype[method];
        if(typeof original!=="function")continue;
        AudioParam.prototype[method]=function(...args) {
          const context=audioParamContexts.get(this);
          const preview=document.querySelector("#preview");
          window.__zeroAudioParamTrace.push({
            method,args:args.map(value=>typeof value==="number"?Number(value.toFixed(5)):ArrayBuffer.isView(value)?{length:value.length,first:Number(value[0].toFixed(5)),last:Number(value[value.length-1].toFixed(5))}:String(value)),
            audioCurrentTime:context?Number(context.currentTime.toFixed(5)):null,
            mediaTime:preview&&Number.isFinite(preview.currentTime)?Number(preview.currentTime.toFixed(5)):null,
            performanceTime:Number(performance.now().toFixed(2))
          });
          return original.apply(this,args);
        };
      }
    }
    if(typeof MediaRecorder!=="undefined") {
      for(const method of ["start","pause","resume","stop"]) {
        const original=MediaRecorder.prototype[method];
        if(typeof original!=="function")continue;
        MediaRecorder.prototype[method]=function(...args) {
          const audioTracks=this.stream?.getAudioTracks?.().map(track=>({
            id:track.id,readyState:track.readyState,muted:track.muted,enabled:track.enabled
          }))||[];
          window.__zeroRecorderTrace.push({method,state:this.state,performanceTime:Number(performance.now().toFixed(2)),audioTracks});
          return original.apply(this,args);
        };
      }
    }
    document.addEventListener("DOMContentLoaded",()=>{
      const preview=document.querySelector("#preview");
      if(!preview)return;
      for(const type of ["play","playing","waiting","stalled","timeupdate","pause","ended"]) {
        preview.addEventListener(type,()=>window.__zeroVideoEventTrace.push({
          type,currentTime:Number(preview.currentTime.toFixed(5)),paused:preview.paused,
          performanceTime:Number(performance.now().toFixed(2))
        }));
      }
      const sampleGain = () => {
        if (preview.paused) return;
        for (const {gain,context,analyser,buffer} of window.__zeroGainNodes) {
          analyser.getFloatTimeDomainData(buffer);
          let sumSquares=0;
          for (const sample of buffer) sumSquares+=sample*sample;
          const rms=Math.sqrt(sumSquares/buffer.length);
          const db=rms>0?Number((20*Math.log10(rms)).toFixed(2)):-120;
          const value=Number(gain.value);
          window.__zeroGainSamples.push({
            mediaTime:Number(preview.currentTime.toFixed(5)),
            audioTime:Number(context.currentTime.toFixed(5)),
            gain:Number.isFinite(value)?Number(value.toFixed(5)):null,
            rms:Number(rms.toFixed(6)),db,state:context.state
          });
        }
        if (window.__zeroGainSamples.length > 1000) window.__zeroGainSamples.splice(0,window.__zeroGainSamples.length-1000);
        for (const {stream,analyser,buffer,context} of window.__zeroDestinationMonitors) {
          analyser.getFloatTimeDomainData(buffer);
          let sumSquares=0;
          for (const sample of buffer) sumSquares+=sample*sample;
          const rms=Math.sqrt(sumSquares/buffer.length);
          const db=rms>0?Number((20*Math.log10(rms)).toFixed(2)):-120;
          window.__zeroDestinationSamples.push({
            mediaTime:Number(preview.currentTime.toFixed(5)),
            audioTime:Number(context.currentTime.toFixed(5)),
            rms:Number(rms.toFixed(6)),db,
            tracks:stream.getAudioTracks().map(track=>({readyState:track.readyState,muted:track.muted,enabled:track.enabled}))
          });
        }
        if (window.__zeroDestinationSamples.length > 1000) window.__zeroDestinationSamples.splice(0,window.__zeroDestinationSamples.length-1000);
        requestAnimationFrame(sampleGain);
      };
      preview.addEventListener("playing",()=>requestAnimationFrame(sampleGain));
    },{once:true});
  });
  watch(isolatedFadePage, "desktop-video-single-clip-fade-out");
  const isolatedFadeResponse = await isolatedFadePage.goto(base + "/video-editor.html", {
    waitUntil: "domcontentloaded", timeout: 45000
  });
  assert.equal(isolatedFadeResponse?.status(), 200);
  await isolatedFadePage.locator("#videoFile").setInputFiles({
    name: "zero-isolated-fade-out.webm",
    mimeType: "video/webm",
    buffer: await readFile(audioWebmPath)
  });
  await isolatedFadePage.waitForFunction(() => {
    const preview = document.querySelector("#preview");
    return preview && !preview.hidden && preview.readyState >= 1 &&
      Number.isFinite(preview.duration) && preview.duration >= 1;
  }, null, { timeout: 30000 });
  assert.equal(await isolatedFadePage.locator("#clipList li").count(), 1,
    "isolated fade-out fixture must contain exactly one clip");
  for (const [id, value] of [["startExact", "0.05"], ["endExact", "0.55"], ["fadeIn", "0.15"], ["fadeOut", "0.15"]]) {
    await isolatedFadePage.locator("#" + id).evaluate((input, next) => {
      input.value = next;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
    assert.equal(await isolatedFadePage.locator("#" + id).inputValue(), value,
      "isolated single-clip fixture must apply " + id);
  }
  assert.equal(await isolatedFadePage.locator("#includeAudio").isChecked(), true);
  const [isolatedFadeDownload] = await Promise.all([
    isolatedFadePage.waitForEvent("download", { timeout: 45000 }),
    isolatedFadePage.locator("#export").click()
  ]);
  const isolatedFadePath = await isolatedFadeDownload.path();
  assert.ok(isolatedFadePath && (await stat(isolatedFadePath)).size > 0,
    "single-clip fade-out export must create a real WebM file");
  const isolatedFfprobePath = execFileSync("which", ["ffprobe"], { encoding: "utf8" }).trim();
  const isolatedMediaInfo = JSON.parse(execFileSync(isolatedFfprobePath, [
    "-v", "error", "-show_packets", "-select_streams", "a:0",
    "-show_entries", "format=start_time,duration:stream=index,codec_type,codec_name,start_time,duration:packet=pts_time,dts_time,duration_time",
    "-of", "json", isolatedFadePath
  ], { encoding: "utf8" }));
  const isolatedAudioBounds = getEncodedAudioBounds(isolatedMediaInfo);
  const isolatedFormatDuration = Number(isolatedMediaInfo.format?.duration || 0);
  assert.ok(isolatedFormatDuration + 0.02 >= isolatedAudioBounds.end,
    "WebM container duration must cover the encoded audio packet tail: " +
    JSON.stringify({ formatDuration: isolatedFormatDuration, audioBounds: isolatedAudioBounds }));
  const isolatedAudioStart = isolatedAudioBounds.start;
  const isolatedAudioDuration = isolatedAudioBounds.duration;
  assert.ok(Number.isFinite(isolatedAudioDuration) && isolatedAudioDuration > 0.35,
    "single-clip encoded audio packets must expose their actual duration: " + JSON.stringify(isolatedMediaInfo));
  const isolatedHeadStart=isolatedAudioStart+0.01;
  const isolatedMiddleStart=isolatedAudioStart+0.2;
  const isolatedTailStart=isolatedAudioBounds.end-0.05;
  const isolatedPacketCoverage = {
    head: getEncodedAudioPacketCoverage(isolatedMediaInfo, isolatedHeadStart, 0.04),
    middle: getEncodedAudioPacketCoverage(isolatedMediaInfo, isolatedMiddleStart, 0.06),
    tail: getEncodedAudioPacketCoverage(isolatedMediaInfo, isolatedTailStart, 0.035)
  };
  for (const [label, coverage] of Object.entries(isolatedPacketCoverage)) {
    assert.ok(coverage.coveredSeconds > 0,
      "single-clip " + label + " fade window must overlap encoded audio packets: " + JSON.stringify({ coverage, isolatedAudioBounds }));
  }
  console.log(JSON.stringify({ check: "single-clip-audio-packet-coverage", isolatedAudioBounds, isolatedPacketCoverage }));
  const isolatedHeadDb=meanVolumeDb(ffmpegPath,isolatedFadePath,isolatedHeadStart,0.04,isolatedAudioBounds.start);
  const isolatedMiddleDb=meanVolumeDb(ffmpegPath,isolatedFadePath,isolatedMiddleStart,0.06,isolatedAudioBounds.start);
  const isolatedTailDb=meanVolumeDb(ffmpegPath,isolatedFadePath,isolatedTailStart,0.035,isolatedAudioBounds.start);
  const isolatedSchedulerTrace=await isolatedFadePage.evaluate(()=>({
    audioParams:window.__zeroAudioParamTrace.slice(-40),
    videoEvents:window.__zeroVideoEventTrace,
    recorder:window.__zeroRecorderTrace,
    gainSamples:window.__zeroGainSamples.slice(-100),
    destinationSamples:window.__zeroDestinationSamples.slice(-100),
    destinationMonitorError:window.__zeroDestinationMonitorError||null,
    destinationTracks:window.__zeroDestinationMonitors.map(({stream})=>stream.getAudioTracks().map(track=>({
      id:track.id,readyState:track.readyState,muted:track.muted,enabled:track.enabled,settings:track.getSettings()
    })))
  }));
  const primeValueIndex=isolatedSchedulerTrace.audioParams.findIndex(entry=>entry.method==="setValueAtTime"&&Number(entry.args[0])===0);
  const primeValueEntry=primeValueIndex>=0?isolatedSchedulerTrace.audioParams[primeValueIndex]:null;
  const envelopeStartIndex=isolatedSchedulerTrace.audioParams.findIndex((entry,index)=>index>primeValueIndex&&
    entry.method==="setValueAtTime"&&Number(entry.args[0])===0&&Number(entry.args[1])>Number(primeValueEntry?.args[1]));
  const envelopeStartEntry=envelopeStartIndex>=0?isolatedSchedulerTrace.audioParams[envelopeStartIndex]:null;
  const noTargetAutomationBeforeEnvelope=envelopeStartIndex>=0&&
    !isolatedSchedulerTrace.audioParams.slice(0,envelopeStartIndex).some(entry=>entry.method==="setTargetAtTime");
  const primedValuePreserved=Boolean(primeValueEntry&&envelopeStartEntry&&envelopeStartIndex>primeValueIndex&&
    noTargetAutomationBeforeEnvelope&&
    !isolatedSchedulerTrace.audioParams.slice(primeValueIndex+1,envelopeStartIndex).some(entry=>entry.method==="cancelScheduledValues"));
  const rampEvents=isolatedSchedulerTrace.audioParams.filter(entry=>entry.method==="linearRampToValueAtTime");
  const fadeEnvelopeScheduled=primedValuePreserved&&rampEvents.some(entry=>Number(entry.args[0])>0)&&
    rampEvents.some(entry=>Number(entry.args[0])===0&&Number(entry.args[1])>Number(envelopeStartEntry.args[1]));
  const liveHeadSample=isolatedSchedulerTrace.gainSamples.filter(sample=>sample.mediaTime>=0.09&&sample.mediaTime<=0.12).at(-1)||null;
  const liveMiddleSample=isolatedSchedulerTrace.gainSamples.filter(sample=>sample.mediaTime>=0.23&&sample.mediaTime<=0.27).at(-1)||null;
  const finalGainSample=isolatedSchedulerTrace.gainSamples.filter(sample=>sample.mediaTime>=0.5).at(-1)||null;
  const liveFadeInAttenuationDb=liveHeadSample&&liveMiddleSample?Number((liveMiddleSample.db-liveHeadSample.db).toFixed(2)):null;
  const liveFadeOutAttenuationDb=finalGainSample&&liveMiddleSample?Number((liveMiddleSample.db-finalGainSample.db).toFixed(2)):null;
  const destinationHeadSample=isolatedSchedulerTrace.destinationSamples.filter(sample=>sample.mediaTime>=0.09&&sample.mediaTime<=0.12).at(-1)||null;
  const destinationMiddleSample=isolatedSchedulerTrace.destinationSamples.filter(sample=>sample.mediaTime>=0.23&&sample.mediaTime<=0.27).at(-1)||null;
  const destinationTailSample=isolatedSchedulerTrace.destinationSamples.filter(sample=>sample.mediaTime>=0.5).at(-1)||null;
  const destinationFadeInAttenuationDb=destinationHeadSample&&destinationMiddleSample?
    Number((destinationMiddleSample.db-destinationHeadSample.db).toFixed(2)):null;
  const destinationFadeOutAttenuationDb=destinationTailSample&&destinationMiddleSample?
    Number((destinationMiddleSample.db-destinationTailSample.db).toFixed(2)):null;
  const recorderStartEntry=isolatedSchedulerTrace.recorder.find(entry=>entry.method==="start");
  const firstPlayingEntry=isolatedSchedulerTrace.videoEvents.find(entry=>entry.type==="playing");
  const recorderStartedBeforePlaying=Boolean(recorderStartEntry&&firstPlayingEntry&&
    recorderStartEntry.performanceTime<=firstPlayingEntry.performanceTime);
  const destinationTrackIds=isolatedSchedulerTrace.destinationTracks.flat().map(track=>track.id);
  const recorderTrackIds=recorderStartEntry?.audioTracks?.map(track=>track.id)||[];
  const recorderUsesDestinationTrack=destinationTrackIds.some(id=>recorderTrackIds.includes(id));
  const gainEnvelopeValidated=Number.isFinite(liveFadeInAttenuationDb)&&liveFadeInAttenuationDb>=6&&
    Number.isFinite(liveFadeOutAttenuationDb)&&liveFadeOutAttenuationDb>=6;
  console.log(JSON.stringify({
    check:"video-single-clip-encoded-audio-fades",clipCount:1,
    audioStart:isolatedAudioStart,audioDuration:isolatedAudioDuration,audioEnd:isolatedAudioBounds.end,
    formatDuration:isolatedFormatDuration,
    encodedStreams:isolatedMediaInfo.streams.map(stream=>({
      index:stream.index,codecType:stream.codec_type,codecName:stream.codec_name,
      startTime:stream.start_time,duration:stream.duration
    })),
    headWindow:{start:isolatedHeadStart,duration:0.04,meanDb:isolatedHeadDb},
    middleWindow:{start:isolatedMiddleStart,duration:0.06,meanDb:isolatedMiddleDb},
    tailWindow:{start:isolatedTailStart,duration:0.035,meanDb:isolatedTailDb},
    fadeInAttenuationDb:Number((isolatedMiddleDb-isolatedHeadDb).toFixed(2)),
    fadeOutAttenuationDb:Number((isolatedMiddleDb-isolatedTailDb).toFixed(2)),
    fadeEnvelopeScheduled,primedValuePreserved,noTargetAutomationBeforeEnvelope,liveFadeInAttenuationDb,liveFadeOutAttenuationDb,
    destinationFadeInAttenuationDb,destinationFadeOutAttenuationDb,destinationHeadSample,destinationMiddleSample,destinationTailSample,
    recorderStartedBeforePlaying,recorderUsesDestinationTrack,recorderStartEntry,firstPlayingEntry,
    destinationTrackIds,recorderTrackIds,
    gainEnvelopeValidated,liveHeadSample,liveMiddleSample,finalGainSample,schedulerTrace:isolatedSchedulerTrace
  }));
  assert.ok(fadeEnvelopeScheduled,"playing must schedule explicit linear ramps through the fade-out endpoint");
  assert.ok(recorderStartedBeforePlaying,
    "MediaRecorder must be active before the media element emits its first playing event");
  assert.ok(recorderUsesDestinationTrack,
    "the MediaRecorder stream must include the same audio track that receives the Web Audio gain envelope");
  assert.ok(gainEnvelopeValidated,"live GainNode output must attenuate both fade edges by at least 6 dB: "+JSON.stringify({liveHeadSample,liveMiddleSample,finalGainSample,liveFadeInAttenuationDb,liveFadeOutAttenuationDb}));
  assert.ok(isolatedHeadDb<isolatedMiddleDb-6,"encoded fade-in must attenuate by at least 6 dB: "+isolatedHeadDb+" vs "+isolatedMiddleDb);
  assert.ok(isolatedTailDb<isolatedMiddleDb-6,"encoded fade-out must attenuate by at least 6 dB: "+isolatedTailDb+" vs "+isolatedMiddleDb);

  const sourceUrlBeforeDuplicate=await isolatedFadePage.locator("#preview").evaluate(preview=>preview.currentSrc);
  const isolatedRows=isolatedFadePage.locator("#clipList li");
  await isolatedRows.nth(0).getByRole("button",{name:/Duplikat/}).click();
  assert.equal(await isolatedFadePage.locator("#clipList li").count(),2);
  assert.match(await isolatedRows.nth(1).locator(".video-clip-select").textContent()||"",/\(salinan\)/);
  assert.equal(await isolatedFadePage.locator("#preview").evaluate(preview=>preview.currentSrc),sourceUrlBeforeDuplicate);
  await isolatedRows.nth(0).getByRole("button",{name:/Hapus/}).click();
  assert.equal(await isolatedFadePage.locator("#clipList li").count(),1);
  const retainedSource=await isolatedFadePage.evaluate(url=>{
    const preview=document.querySelector("#preview");
    return {
      source:preview?.currentSrc||"",duration:preview?.duration,readyState:preview?.readyState,
      revoked:window.__zeroRevokedObjectUrls.includes(url)
    };
  },sourceUrlBeforeDuplicate);
  assert.equal(retainedSource.source,sourceUrlBeforeDuplicate);
  assert.equal(retainedSource.revoked,false,"shared Blob URL must not be revoked while a duplicate still references it");
  assert.ok(Number.isFinite(retainedSource.duration)&&retainedSource.readyState>=1,"shared Blob URL remains valid while duplicate references it");
  await isolatedRows.nth(0).getByRole("button",{name:/Hapus/}).click();
  assert.equal(await isolatedFadePage.locator("#clipList li").count(),0);
  await isolatedFadePage.waitForFunction(()=>{
    const preview=document.querySelector("#preview");
    return preview&&!preview.hasAttribute("src")&&preview.readyState===0;
  });
  const finalSourceState=await isolatedFadePage.evaluate(url=>{
    const preview=document.querySelector("#preview");
    return {revoked:window.__zeroRevokedObjectUrls.includes(url),hasSrc:preview.hasAttribute("src"),readyState:preview.readyState,networkState:preview.networkState};
  },sourceUrlBeforeDuplicate);
  assert.equal(finalSourceState.revoked,true,"the shared Blob URL must be revoked after its final timeline reference is removed");
  assert.equal(finalSourceState.hasSrc,false);
  assert.equal(finalSourceState.readyState,0);
  console.log(JSON.stringify({check:"video-duplicate-shared-blob-lifecycle",originalSource:sourceUrlBeforeDuplicate,remainingClipCount:0,...finalSourceState}));
  await isolatedFadePage.close();

  const rssBeforeVideo = chromiumRssMiB();
  const pssBeforeVideo = chromiumPssMiB();
  let videoPeakRss = rssBeforeVideo ?? 0;
  let videoPeakPss = pssBeforeVideo;
  const videoSampler = setInterval(() => {
    videoPeakRss = Math.max(videoPeakRss, chromiumRssMiB() ?? 0);
  }, 75);
  const videoPssSampler = setInterval(() => {
    const sample = chromiumPssMiB();
    if (sample !== null) videoPeakPss = Math.max(videoPeakPss ?? 0, sample);
  }, 250);
  try {
    await videoPage.locator("#videoFile").setInputFiles({
      name: "zero-synthetic-1080p.webm",
      mimeType: "video/webm",
      buffer: finiteWebm
    });
    try {
      await videoPage.waitForFunction(() => {
        const video = document.querySelector("#preview");
        return video && !video.hidden && Number.isFinite(video.duration) && video.duration > 0.5;
      }, null, { timeout: 30000 });
    } catch (error) {
      const diagnostic = await videoPage.evaluate(() => {
        const video = document.querySelector("#preview");
        return {
          hidden: video?.hidden,
          duration: video?.duration,
          readyState: video?.readyState,
          networkState: video?.networkState,
          errorCode: video?.error?.code ?? null,
          errorMessage: video?.error?.message ?? null,
          status: document.querySelector("#status")?.textContent,
          source: video?.currentSrc || video?.src,
          cspViolations: window.__zeroCspViolations
        };
      });
      throw new Error("Video metadata did not become ready: " + JSON.stringify(diagnostic) + "; " + error.message);
    }
    const duration = await videoPage.locator("#preview").evaluate((video) => video.duration);
    console.log(JSON.stringify({ check: "video-fixture-duration", durationSeconds: duration }));
    assert.ok(duration > 0.8, "synthetic source must be long enough to test two playhead trim points");
    await videoPage.locator("#playbackRate").selectOption("1.5");
    assert.equal(await videoPage.locator("#preview").evaluate(video => video.playbackRate), 1.5,
      "playback speed selector must update the local preview rate");
    await videoPage.locator("#playbackRate").selectOption("1");
    assert.equal(await videoPage.locator("#preview").evaluate(video => video.playbackRate), 1,
      "normal playback speed must be restored before the trim setup");
    const seekVideo = (target) => videoPage.locator("#preview").evaluate((video, time) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Video seek timed out at " + time)), 10000);
      video.addEventListener("seeked", () => { clearTimeout(timer); resolve(); }, { once: true });
      video.currentTime = time;
    }), target);
    await seekVideo(0.25);
    await videoPage.locator("#setStartFromPlayhead").click();
    assert.equal(await videoPage.locator("#startExact").inputValue(), "0.25");
    await seekVideo(0.75);
    await videoPage.locator("#setEndFromPlayhead").click();
    assert.equal(await videoPage.locator("#endExact").inputValue(), "0.75");
    const clipText = await videoPage.locator("#clipDuration").textContent();
    assert.match(clipText || "", /Durasi klip: 0\.50 detik/);
    await seekVideo(0);
    await videoPage.locator("#startExact").fill("0.01");
    await videoPage.locator("#endExact").fill("0.75");
    const preciseClipText = await videoPage.locator("#clipDuration").textContent();
    assert.match(preciseClipText || "", /Durasi klip: 0\.74 detik/);
    const seekedAt = videoPage.locator("#preview").evaluate((video) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Export did not seek to the 10 ms trim boundary")), 5000);
      video.addEventListener("seeked", () => { clearTimeout(timer); resolve(video.currentTime); }, { once: true });
    }));
    await videoPage.locator("#playbackRate").selectOption("1.5");
    const sourceExportDimensions = await videoPage.locator("#preview").evaluate(video => ({ width: video.videoWidth, height: video.videoHeight }));
    const expectedExportDimensions = calculateVideoExportDimensions(sourceExportDimensions.width, sourceExportDimensions.height, 1280);
    await videoPage.locator("#exportResolution").selectOption("1280");
    await videoPage.locator("#exportFilename").fill("Travel / Bali: Final.mp4");
    assert.equal(await videoPage.locator("#exportFilenamePreview").textContent(), "Travel-Bali-Final.webm",
      "Video Studio must preview the exact sanitized filename before export");
    // Attach a rejection handler immediately so a preceding assertion remains the
    // reported failure if the page is closed during test cleanup.
    const videoDownloadPromise = videoPage.waitForEvent("download", { timeout: 45000 })
      .then(download => ({ download }), error => ({ downloadError: error }));
    await videoPage.locator("#export").click();
    try {
      await videoPage.waitForFunction(() => document.querySelector("#playbackRate")?.disabled === true,
        null, { timeout: 5000 });
    } catch (error) {
      const status = await videoPage.locator("#status").textContent().catch(() => "status unavailable");
      throw new Error(`Video export did not lock controls; status=${status}; ${error.message}`);
    }
    assert.equal(await videoPage.locator("#playbackRate").isDisabled(), true,
      "playback speed must lock while the export stream is being captured");
    assert.equal(await videoPage.locator("#exportResolution").isDisabled(), true,
      "export resolution must lock while the canvas capture stream is being recorded");
    assert.equal(await videoPage.locator("#exportFilename").isDisabled(), true,
      "export filename must lock so the saved name cannot change mid-render");
    const actualSeekTime = await seekedAt;
    assert.ok(Math.abs(actualSeekTime - 0.01) <= 0.005, "Video export must seek to the requested 0.01-second start, not silently begin at zero");
    const downloadResult = await videoDownloadPromise;
    if (downloadResult.downloadError) throw downloadResult.downloadError;
    const videoDownload = downloadResult.download;
    assert.equal(videoDownload.suggestedFilename(), "Travel-Bali-Final.webm",
      "download must use the sanitized custom WebM filename");
    assert.equal(await videoPage.locator("#playbackRate").isEnabled(), true,
      "playback speed control must unlock after export completes");
    assert.equal(await videoPage.locator("#exportResolution").isEnabled(), true,
      "export resolution control must unlock after export completes");
    assert.equal(await videoPage.locator("#exportFilename").isEnabled(), true,
      "export filename control must unlock after export completes");
    const videoDownloadPath = await videoDownload.path();
    assert.ok(videoDownloadPath && (await stat(videoDownloadPath)).size > 0, "Video Studio export must create a non-empty WebM file");
    const exportedVideo = await readFile(videoDownloadPath);
    assert.deepEqual([...exportedVideo.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], "Video export must be a valid EBML/WebM container");
    const exportedMetadata = await videoPage.evaluate(async (base64) => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: "video/webm" });
      const url = URL.createObjectURL(blob);
      const probe = document.createElement("video");
      probe.preload = "metadata";
      try {
        return await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("Exported WebM metadata timed out")), 10000);
          probe.onloadedmetadata = () => {
            clearTimeout(timer);
            resolve({ duration: probe.duration, readyState: probe.readyState, width: probe.videoWidth, height: probe.videoHeight });
          };
          probe.onerror = () => {
            clearTimeout(timer);
            reject(new Error("Exported WebM metadata could not be decoded"));
          };
          probe.src = url;
        });
      } finally {
        probe.pause();
        probe.removeAttribute("src");
        probe.load();
        URL.revokeObjectURL(url);
      }
    }, exportedVideo.toString("base64"));
    assert.ok(Number.isFinite(exportedMetadata.duration) && exportedMetadata.duration > 0.35 && exportedMetadata.duration < 0.8,
      "exported WebM must expose a finite duration shortened by the selected 1.5× playback speed");
    assert.deepEqual({ width: exportedMetadata.width, height: exportedMetadata.height },
      { width: expectedExportDimensions.width, height: expectedExportDimensions.height },
      "exported WebM must use the selected long-edge resolution while preserving source orientation");
    const retainedClipCount = await videoPage.locator("#clipList li").count();
    await videoPage.locator("#videoFile").setInputFiles({
      name: "zero-invalid-media.webm", mimeType: "video/webm", buffer: Buffer.from("not a WebM media container")
    });
    await videoPage.waitForFunction(() => {
      const message = document.querySelector("#status")?.textContent || "";
      return message.includes("codec tidak didukung") || message.includes("Timeout saat membaca metadata video");
    }, null, { timeout: 20000 });
    assert.equal(await videoPage.locator("#clipList li").count(), retainedClipCount,
      "a failed metadata probe must preserve the existing timeline clip");
    assert.ok(await videoPage.locator("#preview").evaluate(video => Number.isFinite(video.duration) && video.duration > 0.5),
      "a failed replacement must not detach the currently selected video");
    console.log(JSON.stringify({ check: "video-invalid-media-probe-fails-without-losing-current-timeline",
      retainedClipCount, status: await videoPage.locator("#status").textContent() }));
    await videoPage.locator("#videoFile").setInputFiles({
      name: "zero-synthetic-60s.webm", mimeType: "video/webm", buffer: longWebm
    });
    await videoPage.waitForFunction(() => {
      const video = document.querySelector("#preview");
      return video && !video.hidden && Number.isFinite(video.duration) && video.duration >= 59.5;
    }, null, { timeout: 45000 });
    const longDuration = await videoPage.locator("#preview").evaluate(video => video.duration);
    for (const [id, value] of [["startExact", "0.00"], ["endExact", "1.00"]]) {
      await videoPage.locator("#" + id).evaluate((input, next) => {
        input.value = next;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, value);
    }
    const longClipDurationText = await videoPage.locator("#clipDuration").textContent();
    console.log(JSON.stringify({ check: "video-60s-trim-range", start: await videoPage.locator("#startExact").inputValue(),
      end: await videoPage.locator("#endExact").inputValue(), clipDuration: longClipDurationText }));
    assert.match(longClipDurationText || "", /Durasi klip: 1\.00 detik/);
    console.log(JSON.stringify({ check: "video-60s-source-metadata-trim", durationSeconds: longDuration, inputBytes: longWebm.length }));
    const [longDownload] = await Promise.all([
      videoPage.waitForEvent("download", { timeout: 45000 }),
      videoPage.locator("#export").click()
    ]);
    const longExportPath = await longDownload.path();
    assert.ok(longExportPath && (await stat(longExportPath)).size > 0,
      "60-second source with a 1-second trim must export successfully");
    console.log(JSON.stringify({ check: "video-long-source-one-second-export", outputBytes: (await stat(longExportPath)).size }));

    // Add two distinct sources, reorder them, trim both, verify sequential preview,
    // then decode the real multi-clip WebM with FFmpeg/ffprobe.
    await videoPage.locator("#playbackRate").selectOption("1");
    const addClipChooserPromise = videoPage.waitForEvent("filechooser");
    await videoPage.locator("#addClip").click();
    const addClipChooser = await addClipChooserPromise;
    await addClipChooser.setFiles({
      name: "zero-second-scene.webm", mimeType: "video/webm", buffer: finiteWebm
    });
    try {
      await videoPage.waitForFunction(() => document.querySelectorAll("#clipList li").length === 2, null, { timeout: 30000 });
    } catch (error) {
      const state = await videoPage.evaluate(() => ({
        clipCount: document.querySelectorAll("#clipList li").length,
        status: document.querySelector("#status")?.textContent,
        source: document.querySelector("#preview")?.currentSrc,
        duration: document.querySelector("#preview")?.duration
      })).catch(() => ({ status: "page unavailable" }));
      throw new Error(`Appending a second local clip failed: ${JSON.stringify(state)}; ${error.message}`);
    }
    const rows = videoPage.locator("#clipList li");
    const firstName = await rows.nth(0).locator(".video-clip-select").textContent();
    const secondName = await rows.nth(1).locator(".video-clip-select").textContent();
    assert.match(firstName || "", /synthetic-60s/);
    assert.match(secondName || "", /second-scene/);
    const secondRowBox = await rows.nth(1).boundingBox();
    assert.ok(secondRowBox, "second clip row must have a measurable drop target");
    await rows.nth(0).locator(".video-clip-drag").dragTo(rows.nth(1), {
      targetPosition: { x: 12, y: Math.max(1, Math.floor(secondRowBox.height * 0.8)) }
    });
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /second-scene/,
      "dragging the first clip after the second row must reorder the playback sequence");
    await rows.nth(1).locator(".video-clip-drag").dragTo(rows.nth(0), { targetPosition: { x: 12, y: 1 } });
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /synthetic-60s/,
      "dragging the original first clip before the second row restores the initial order");
    await clickClipSelect(rows.nth(1).locator(".video-clip-select"));
    await videoPage.keyboard.press("Alt+ArrowUp");
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /second-scene/,
      "Alt+ArrowUp moves the selected clip earlier in the sequence");
    await videoPage.keyboard.press("Alt+ArrowDown");
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /synthetic-60s/,
      "Alt+ArrowDown restores the original sequence");
    await videoPage.keyboard.press("Alt+Home");
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /second-scene/,
      "Alt+Home moves the selected clip to the start of the timeline");
    await videoPage.keyboard.press("Alt+End");
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /synthetic-60s/,
      "Alt+End moves the selected clip to the end of the timeline");
    await videoPage.keyboard.press("[");
    assert.equal(await rows.nth(0).locator(".video-clip-select").getAttribute("aria-pressed"), "true",
      "[ selects the previous clip without changing timeline order");
    await videoPage.keyboard.press("]");
    assert.equal(await rows.nth(1).locator(".video-clip-select").getAttribute("aria-pressed"), "true",
      "] selects the next clip without changing timeline order");
    await rows.nth(0).getByRole("button", { name: /Turunkan/ }).click();
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /second-scene/,
      "timeline reorder changes the playback sequence");
    await rows.nth(1).getByRole("button", { name: /Naikkan/ }).click();
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /synthetic-60s/);
    await videoPage.keyboard.press("Control+d");
    assert.equal(await rows.count(), 3, "Ctrl+D duplicates the selected timeline clip");
    assert.equal(await rows.filter({ hasText: "(salinan)" }).count(), 1, "the duplicate is inserted immediately after the selected source clip");
    await videoPage.keyboard.press("Delete");
    assert.equal(await rows.count(), 2, "Delete removes the selected duplicate from the timeline");
    assert.equal(await rows.filter({ hasText: "(salinan)" }).count(), 0, "the selected duplicate is removed without leaving a stale row");

    const trimClip = async (name, start, end) => {
      await clickClipSelect(videoPage.locator(".video-clip-select").filter({ hasText: name }));
      await videoPage.locator("#startExact").fill(start);
      await videoPage.locator("#startExact").press("Tab");
      await videoPage.locator("#endExact").fill(end);
      await videoPage.locator("#endExact").press("Tab");
      assert.equal(await videoPage.locator("#startExact").inputValue(), start);
      assert.equal(await videoPage.locator("#endExact").inputValue(), end);
    };
    await trimClip("synthetic-60s", "0.05", "0.25");
    await trimClip("second-scene", "0.05", "0.25");
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /0\.20 dtk/);
    assert.match(await rows.nth(1).locator(".video-clip-select").textContent() || "", /0\.20 dtk/);
    assert.match(await videoPage.locator("#timelineDuration").textContent() || "", /Total timeline: 0\.40 dtk/);

    await clickClipSelect(rows.nth(0).locator(".video-clip-select"));
    await videoPage.locator("#playbackRate").selectOption("1.5");
    assert.match(await rows.nth(0).locator(".video-clip-select").textContent() || "", /1\.5×/);
    await clickClipSelect(rows.nth(1).locator(".video-clip-select"));
    await videoPage.locator("#playbackRate").selectOption("0.5");
    assert.match(await rows.nth(1).locator(".video-clip-select").textContent() || "", /0\.5×/);
    assert.match(await videoPage.locator("#timelineDuration").textContent() || "", /Total timeline: 0\.53 dtk/,
      "timeline duration must combine each clip's independent playback speed");
    assert.match(await videoPage.locator("#timelineDuration").textContent() || "", /Total timeline: 0\.53 dtk/);
    try {
      await videoPage.waitForFunction(() => {
        const preview = document.querySelector("#preview");
        return preview && preview.readyState >= 1 && preview.currentSrc && preview.currentSrc === preview.src &&
          Math.abs(preview.playbackRate - 0.5) < 0.001;
      }, null, { timeout: 15000 });
    } catch (error) {
      const state = await videoPage.locator("#preview").evaluate(preview => ({
        readyState: preview.readyState, src: preview.src, currentSrc: preview.currentSrc,
        playbackRate: preview.playbackRate, currentTime: preview.currentTime
      })).catch(() => ({ unavailable: true }));
      throw new Error(`Selected second clip did not finish loading before sequence QA: ${JSON.stringify(state)}; ${error.message}`);
    }

    const sourceOrder = await videoPage.evaluate(async () => {
      const rows = [...document.querySelectorAll("#clipList li")];
      const urls = [];
      for (const row of rows) {
        const preview = document.querySelector("#preview");
        const previousSource = preview.currentSrc;
        const loaded = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("Timeline clip metadata did not load")), 10000);
          const ready = () => {
            if (preview.readyState >= 1 && preview.currentSrc && preview.currentSrc !== previousSource) {
              clearTimeout(timer); preview.removeEventListener("loadedmetadata", ready); resolve();
            }
          };
          preview.addEventListener("loadedmetadata", ready);
          ready();
        });
        row.querySelector(".video-clip-select").click();
        await loaded;
        urls.push(preview.currentSrc);
      }
      window.__zeroTimelinePlayingSources = [];
      const preview = document.querySelector("#preview");
      preview.addEventListener("playing", () => {
        if (window.__zeroTimelinePlayingSources.at(-1) !== preview.currentSrc) window.__zeroTimelinePlayingSources.push(preview.currentSrc);
      });
      rows[0].querySelector(".video-clip-select").click();
      return urls;
    });
    assert.equal(sourceOrder.length, 2);
    const multiClipDownloadPromise = videoPage.waitForEvent("download", { timeout: 45000 })
      .then(download => ({ download }), error => ({ downloadError: error }));
    await videoPage.locator("#previewClip").click();
    try {
      await videoPage.waitForFunction(() => (window.__zeroTimelinePlayingSources || []).length >= 2, null, { timeout: 15000 });
    } catch (error) {
      const playbackState = await videoPage.evaluate(() => ({
        playedSources: window.__zeroTimelinePlayingSources || [],
        source: document.querySelector("#preview")?.currentSrc,
        currentTime: document.querySelector("#preview")?.currentTime,
        status: document.querySelector("#status")?.textContent
      })).catch(() => ({ status: "page unavailable" }));
      throw new Error(`Timeline preview did not reach the next clip: ${JSON.stringify(playbackState)}; ${error.message}`);
    }
    const playedSources = await videoPage.evaluate(() => window.__zeroTimelinePlayingSources.slice(0, 2));
    assert.deepEqual(playedSources, sourceOrder, "timeline preview must play each selected source in order");
    const [multiDownloadResult] = await Promise.all([
      multiClipDownloadPromise,
      videoPage.locator("#export").click()
    ]);
    if (multiDownloadResult.downloadError) throw multiDownloadResult.downloadError;
    const multiClipDownload = multiDownloadResult.download;
    const multiClipPath = await multiClipDownload.path();
    assert.ok(multiClipPath && (await stat(multiClipPath)).size > 0, "multi-clip export must create a non-empty file");
    const multiClipBytes = await readFile(multiClipPath);
    assert.deepEqual([...multiClipBytes.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], "multi-clip export must be a WebM/EBML container");
    const ffprobePath = execFileSync("which", ["ffprobe"], { encoding: "utf8" }).trim();
    const mediaInfo = JSON.parse(execFileSync(ffprobePath, ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,start_time,duration", "-of", "json", multiClipPath], { encoding: "utf8" }));
    const videoStream = mediaInfo.streams?.find(stream => stream.codec_type === "video");
    const renderedDuration = Number(mediaInfo.format?.duration);
    assert.ok(videoStream && /^vp[89]$/.test(videoStream.codec_name), "export must contain a decodable VP8/VP9 video stream");
    const expectedSpeedAdjustedDuration = 0.2 / 1.5 + 0.2 / 0.5;
    const expectedAudioContainerDuration = calculateTimelineExportDurationMs([
      { start: 0, end: 0.2, playbackRate: 1.5 },
      { start: 0, end: 0.2, playbackRate: 0.5 }
    ], { includeAudio: true }) / 1000;
    assert.ok(Number.isFinite(renderedDuration) && Math.abs(renderedDuration - expectedAudioContainerDuration) <= 0.15,
      "export duration must honor each clip's independent playback speed within real-time frame tolerance: " +
      JSON.stringify({ renderedDuration, expectedSpeedAdjustedDuration, format: mediaInfo.format, streams: mediaInfo.streams }));
    execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-i", multiClipPath, "-f", "null", "-"], { stdio: "pipe" });
    console.log(JSON.stringify({ check: "multi-clip-timeline-preview-and-decodable-export", order: playedSources,
      durationSeconds: renderedDuration, codec: videoStream.codec_name, outputBytes: multiClipBytes.length }));
    await clickClipSelect(rows.nth(0).locator(".video-clip-select"));
    await videoPage.locator("#playbackRate").selectOption("1");
    await clickClipSelect(rows.nth(1).locator(".video-clip-select"));
    await videoPage.locator("#playbackRate").selectOption("1");
    assert.match(await videoPage.locator("#timelineDuration").textContent() || "", /Total timeline: 0\.40 dtk/);
    await videoPage.locator("#previewClip").click();
    await rows.nth(1).getByRole("button", { name: /Hapus/ }).click();
    assert.equal(await videoPage.locator("#clipList li").count(), 1, "delete removes a clip from the timeline and revokes its source");
    assert.match(await videoPage.locator("#clipList li .video-clip-select").textContent() || "", /synthetic-60s/,
      "deleting the active clip selects the remaining timeline clip");
    await videoPage.evaluate(() => {
      const video = document.querySelector("#preview");
      window.__zeroReplayAfterDelete = false;
      video.addEventListener("playing", () => { window.__zeroReplayAfterDelete = true; }, { once: true });
    });
    await videoPage.locator("#previewClip").click();
    await videoPage.waitForFunction(() => window.__zeroReplayAfterDelete === true, null, { timeout: 10000 });

    console.log(JSON.stringify({
      check: "video-selected-720p-preview-trim-export",
      inputBytes: finiteWebm.length,
      originalMediaRecorderBytes: webm.size,
      inputDurationSeconds: Number(duration.toFixed(2)),
      exportBytes: (await stat(videoDownloadPath)).size,
      exportedDurationSeconds: exportedMetadata.duration,
      sourceDimensions: sourceExportDimensions,
      exportedDimensions: { width: exportedMetadata.width, height: exportedMetadata.height },
      chromiumRssBeforeMiB: rssBeforeVideo,
      chromiumRssPeakMiB: videoPeakRss,
      chromiumPssBeforeMiB: pssBeforeVideo,
      chromiumPssPeakMiB: videoPeakPss
    }));

    const splitSourceUrl = await videoPage.evaluate(() => {
      const video = document.querySelector("#preview");
      window.__zeroRevokedObjectUrls = [];
      const originalRevoke = URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL = url => {
        window.__zeroRevokedObjectUrls.push(url);
        return originalRevoke(url);
      };
      return video.currentSrc;
    });
    assert.match(splitSourceUrl, /^blob:/, "split test must use a local Blob URL");
    await videoPage.locator(".video-clip-select").filter({ hasText: "synthetic-60s" }).click();
    await videoPage.locator("#preview").evaluate(video => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Video seek before split timed out")), 5000);
      video.addEventListener("seeked", () => { clearTimeout(timer); resolve(); }, { once: true });
      video.currentTime = 0.15;
    }));
    await videoPage.locator("#splitAtPlayhead").click();
    await videoPage.waitForFunction(() => document.querySelectorAll("#clipList li").length === 2, null, { timeout: 10000 });
    const splitRows = videoPage.locator("#clipList li");
    assert.match(await splitRows.nth(0).locator(".video-clip-select").textContent() || "", /0\.10 dtk/);
    assert.match(await splitRows.nth(1).locator(".video-clip-select").textContent() || "", /bagian 2.*0\.10 dtk/);
    assert.match(await videoPage.locator("#timelineDuration").textContent() || "", /Total timeline: 0\.20 dtk/,
      "splitting a clip preserves the total edited duration");
    await splitRows.nth(0).getByRole("button", { name: /Hapus/ }).click();
    const afterFirstSplitDelete = await videoPage.evaluate(sourceUrl => ({
      currentSrc: document.querySelector("#preview")?.currentSrc,
      revoked: window.__zeroRevokedObjectUrls.includes(sourceUrl),
      count: document.querySelectorAll("#clipList li").length
    }), splitSourceUrl);
    assert.equal(afterFirstSplitDelete.count, 1);
    assert.equal(afterFirstSplitDelete.currentSrc, splitSourceUrl,
      "deleting one split segment must keep the shared source available to the remaining segment");
    assert.equal(afterFirstSplitDelete.revoked, false,
      "a shared Blob URL must not be revoked while another timeline segment still references it");
    await videoPage.evaluate(() => {
      window.__zeroSplitSegmentPlayed = false;
      document.querySelector("#preview").addEventListener("playing", () => { window.__zeroSplitSegmentPlayed = true; }, { once: true });
    });
    await videoPage.locator("#previewClip").click();
    await videoPage.waitForFunction(() => window.__zeroSplitSegmentPlayed === true, null, { timeout: 10000 });
    await videoPage.locator("#preview").evaluate(video => video.pause());
    console.log(JSON.stringify({ check: "video-split-at-playhead-shared-source-lifecycle", sourceRetainedAfterFirstDelete: true,
      remainingClipCount: afterFirstSplitDelete.count, totalDurationSeconds: 0.1 }));

  } finally {
    clearInterval(videoSampler);
    clearInterval(videoPssSampler);
  }
  const oversizedVideoPath = join(mediaTempDir, "zero-over-200mb.webm");
  const oversizedVideoBytes = 200 * 1024 * 1024 + 1;
  await writeFile(oversizedVideoPath, Buffer.alloc(0));
  await truncate(oversizedVideoPath, oversizedVideoBytes);
  await videoPage.locator("#videoFile").setInputFiles(oversizedVideoPath);
  await videoPage.waitForFunction(() => document.querySelector("#status")?.textContent.includes("melebihi batas 200 MB"));
  assert.equal(await videoPage.locator("#preview").isVisible(), true,
    "rejecting an oversized replacement must preserve the already-loaded video preview");
  console.log(JSON.stringify({ check: "video-over-200mb-rejected-with-current-source-preserved", fileBytes: (await stat(oversizedVideoPath)).size }));
  await videoPage.locator("#reset").click();
  assert.equal(await videoPage.locator("#export").isEnabled(), true,
    "Video Studio controls must remain usable after oversized-file rejection");
  await videoPage.locator("#startExact").fill("0.05");
  await videoPage.locator("#startExact").press("Tab");
  await videoPage.locator("#endExact").fill("0.25");
  await videoPage.locator("#endExact").press("Tab");
  const audioChooserPromise = videoPage.waitForEvent("filechooser");
  await videoPage.locator("#addClip").click();
  const audioChooser = await audioChooserPromise;
  await audioChooser.setFiles(audioWebmPath);
  await videoPage.waitForFunction(() => document.querySelectorAll("#clipList li").length === 2, null, { timeout: 30000 });
  await videoPage.locator(".video-clip-select").filter({ hasText: "synthetic-av" }).click();
  const clipMuteToggle = videoPage.locator("#toggleClipMute");
  assert.equal(await clipMuteToggle.getAttribute("aria-pressed"), "false", "a new clip must start unmuted");
  assert.equal(await videoPage.locator("#clipVolumeDb").textContent(), "0.0 dB", "full source level is 0 dB");
  await clipMuteToggle.click();
  assert.equal(await clipMuteToggle.getAttribute("aria-pressed"), "true", "the selected clip mute toggle must enter its pressed state");
  assert.equal(await videoPage.locator("#clipVolume").inputValue(), "100", "muting must preserve the configured volume level");
  assert.equal(await videoPage.locator("#clipVolumeDb").textContent(), "−∞ dB", "mute must report effective silence without changing saved gain");
  await clipMuteToggle.click();
  assert.equal(await clipMuteToggle.getAttribute("aria-pressed"), "false", "unmuting must restore the selected clip audio");
  assert.equal(await videoPage.locator("#clipVolume").inputValue(), "100", "unmuting must restore the previous volume without rewriting it");
  assert.equal(await videoPage.locator("#clipVolumeDb").textContent(), "0.0 dB");
  await videoPage.locator("#startExact").fill("0.05");
  await videoPage.locator("#startExact").press("Tab");
  await videoPage.locator("#endExact").fill("0.55");
  await videoPage.locator("#endExact").press("Tab");
  await videoPage.locator("#clipVolume").evaluate(input => {
    input.value = "0";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.equal(await videoPage.locator("#clipVolume").inputValue(), "0",
    "the first audio clip can be muted independently");
  assert.equal(await videoPage.locator("#clipVolumeDb").textContent(), "−∞ dB",
    "zero source gain must display negative infinity decibels");
  const secondAudioChooserPromise = videoPage.waitForEvent("filechooser");
  await videoPage.locator("#addClip").click();
  const secondAudioChooser = await secondAudioChooserPromise;
  await secondAudioChooser.setFiles({
    name: "synthetic-av-second.webm", mimeType: "video/webm", buffer: await readFile(audioWebmPath)
  });
  await videoPage.waitForFunction(() => document.querySelectorAll("#clipList li").length === 3, null, { timeout: 30000 });
  const audioRows = videoPage.locator("#clipList li");
  await audioRows.nth(2).locator(".video-clip-select").click();
  await videoPage.locator("#startExact").fill("0.05");
  await videoPage.locator("#startExact").press("Tab");
  await videoPage.locator("#endExact").fill("0.55");
  await videoPage.locator("#endExact").press("Tab");
  assert.equal(await videoPage.locator("#clipVolume").inputValue(), "100",
    "a newly added clip starts at full volume");
  assert.equal(await videoPage.locator("#clipVolumeDb").textContent(), "0.0 dB",
    "a newly added clip reports its full-scale gain");
  await audioRows.nth(1).locator(".video-clip-select").click();
  assert.equal(await videoPage.locator("#clipVolume").inputValue(), "0",
    "each clip retains its own volume when selection changes");
  await audioRows.nth(2).locator(".video-clip-select").click();
  assert.equal(await videoPage.locator("#clipVolume").inputValue(), "100");
  for (const [id, value] of [["fadeIn", "0.15"], ["fadeOut", "0.15"]]) {
    await videoPage.locator("#" + id).evaluate((input, nextValue) => {
      input.value = nextValue;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
    assert.equal(await videoPage.locator("#" + id).inputValue(), value, id + " must store its per-clip duration");
  }
  await audioRows.nth(1).locator(".video-clip-select").click();
  assert.equal(await videoPage.locator("#fadeIn").inputValue(), "0", "new muted clip has no fade-in");
  await audioRows.nth(2).locator(".video-clip-select").click();
  assert.equal(await videoPage.locator("#fadeIn").inputValue(), "0.15", "fade settings remain isolated per clip");
  assert.match(await audioRows.nth(2).textContent(), /Fade 0\.15\/0\.15 s/, "timeline row must retain both per-clip fade values");
  assert.equal(await videoPage.locator("#includeAudio").isChecked(), true, "audio is included by default");
  await videoPage.evaluate(() => {
    window.__zeroAudioParamTrace = [];
    window.__zeroVideoEventTrace = [];
    window.__zeroRecorderTrace = [];
    window.__zeroAudioContextTrace = [];
  });
  await videoPage.locator("#exportFrameRate").selectOption("24");
  const audioDownloadPromise = videoPage.waitForEvent("download", { timeout: 45000 });
  await videoPage.locator("#export").click();
  await videoPage.waitForFunction(() => document.querySelector("#clipVolume")?.disabled === true,
    null, { timeout: 5000 });
  assert.equal(await videoPage.locator("#exportFrameRate").isDisabled(), true,
    "frame-rate selection must lock during export");
  assert.equal(await videoPage.locator("#clipVolume").isDisabled(), true,
    "per-clip volume must lock while export is in progress");
  assert.equal(await videoPage.locator("#fadeIn").isDisabled(), true, "fade controls must lock during export");
  assert.equal(await videoPage.locator("#fadeOut").isDisabled(), true, "fade controls must lock during export");
  const [audioIncludedDownload] = await Promise.all([audioDownloadPromise]);
  const audioIncludedPath = await audioIncludedDownload.path();
  const firstCaptureTrace = await videoPage.evaluate(() => window.__zeroCaptureStreamTrace.at(-1));
  assert.equal(firstCaptureTrace?.requestedFrameRate, 24, "24 fps selection must reach canvas captureStream");
  assert.ok(Math.abs(Number(firstCaptureTrace?.videoTrackSettings?.[0]?.frameRate) - 24) <= 1,
    "captured video track must report the requested 24 fps target: " + JSON.stringify(firstCaptureTrace));
  const schedulerTrace = await videoPage.evaluate(() => ({
    audioParams: (window.__zeroAudioParamTrace || []).slice(-100),
    presentedFrames: (window.__zeroPresentedFrameTrace || []).slice(-100),
    mediaEvents: (window.__zeroVideoEventTrace || []).slice(-80),
    recorderEvents: (window.__zeroRecorderTrace || []).slice(-40),
    audioContextTransitions: (window.__zeroAudioContextTrace || []).slice(-20),
    audioBaseLatency: Number(window.__zeroAudioContexts?.[0]?.baseLatency || 0)
  }));
  console.log(JSON.stringify({ check: "video-audio-scheduler-trace", ...schedulerTrace }));
  const recorderTransitions = schedulerTrace.recorderEvents.map(event => event.method);
  assert.deepEqual(recorderTransitions, ["start", "pause", "resume", "pause", "resume", "stop"],
    "MediaRecorder must start on the first playing event and pause/resume only across clip transitions");
  const exportEnvelopeRamps = schedulerTrace.audioParams.filter(event =>
    event.method === "linearRampToValueAtTime");
  assert.ok(exportEnvelopeRamps.length >= 3,
    "export must schedule explicit fade-in, plateau, and fade-out breakpoints: " + JSON.stringify(exportEnvelopeRamps));
  assert.ok(exportEnvelopeRamps.some(event => event.args?.[0] === 1),
    "the export envelope must reach the selected clip volume");
  assert.equal(exportEnvelopeRamps.at(-1)?.args?.[0], 0,
    "the final export ramp must end at silence");
  const audioContextTransitions = schedulerTrace.audioContextTransitions;
  assert.deepEqual(audioContextTransitions.map(event => event.method), ["suspend", "resume", "suspend", "resume"],
    "the Web Audio clock must stop and restart around both recorder gaps");
  for (let index = 0; index < 2; index += 1) {
    const suspended = audioContextTransitions[index * 2];
    const resumed = audioContextTransitions[index * 2 + 1];
    assert.equal(suspended.state, "suspended", "AudioContext must be suspended between clips");
    assert.equal(resumed.state, "running", "AudioContext must be running before the next clip");
    assert.ok(Math.abs(resumed.before - suspended.after) <= 0.02,
      "AudioContext currentTime must remain frozen while MediaRecorder is paused: " +
      JSON.stringify({ suspended, resumed }));
    assert.ok(suspended.performanceTime >= schedulerTrace.recorderEvents[index * 2 + 1].performanceTime);
    assert.ok(resumed.performanceTime <= schedulerTrace.recorderEvents[index * 2 + 2].performanceTime + 5,
      "AudioContext must resume before MediaRecorder resumes on the next playing event");
  }
  const ffprobePath = execFileSync("which", ["ffprobe"], { encoding: "utf8" }).trim();
  const audioVideoTiming = JSON.parse(execFileSync(ffprobePath, ["-v", "error", "-show_entries", "format=start_time,duration:stream=codec_type,start_time,duration,time_base,avg_frame_rate,r_frame_rate", "-of", "json", audioIncludedPath], { encoding: "utf8" }));
  const audioPacketInfo = JSON.parse(execFileSync(ffprobePath, ["-v", "error", "-show_packets", "-select_streams", "a:0", "-show_entries", "format=start_time,duration:stream=codec_type,start_time,duration:packet=pts_time,dts_time,duration_time", "-of", "json", audioIncludedPath], { encoding: "utf8" }));
  console.log(JSON.stringify({
    check: "video-export-audio-video-track-timing",
    format: audioVideoTiming.format,
    streams: (audioVideoTiming.streams || []).map(stream => ({
      codecType: stream.codec_type, startTime: stream.start_time, duration: stream.duration, timeBase: stream.time_base
    }))
  }));
  const audioIncludedInfo = JSON.parse(execFileSync(ffprobePath, ["-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "json", audioIncludedPath], { encoding: "utf8" }));
  assert.ok(audioIncludedInfo.streams?.some(stream => stream.codec_type === "audio"),
    "default WebM export must retain the source audio track");
  execFileSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-xerror", "-i", audioIncludedPath,
    "-map", "0:a:0", "-f", "null", "-"], { stdio: "pipe" });
  // Derive measurement offsets from the real ordered timeline. Fixed absolute
  // offsets silently drift when earlier test clips or playback rates change.
  function parseTimelineClipTiming(text) {
    const match = String(text).match(/·\s*([0-9]+(?:\.[0-9]+)?)\s*dtk\s*·\s*([0-9]+(?:\.[0-9]+)?)×/);
    assert.ok(match, "timeline row must expose duration and playback rate: " + text);
    const duration = Number(match[1]), playbackRate = Number(match[2]);
    assert.ok(Number.isFinite(duration) && duration > 0 && Number.isFinite(playbackRate) && playbackRate > 0);
    return { duration, playbackRate, outputDuration: duration / playbackRate };
  }
  const audioClipTimings = await Promise.all([0, 1, 2].map(async index =>
    parseTimelineClipTiming(await audioRows.nth(index).locator(".video-clip-select").textContent())
  ));
  const [recorderStartEvent, firstPauseEvent, firstResumeEvent, secondPauseEvent, secondResumeEvent, recorderStopEvent] = schedulerTrace.recorderEvents;
  const recorderPrefixSeconds = (
    firstPauseEvent.performanceTime - recorderStartEvent.performanceTime +
    secondPauseEvent.performanceTime - firstResumeEvent.performanceTime
  ) / 1000;
  const fadeClipDuration = (recorderStopEvent.performanceTime - secondResumeEvent.performanceTime) / 1000;
  const recorderActiveDurationSeconds = recorderPrefixSeconds + fadeClipDuration;
  const expectedExportDurationMs = calculateTimelineExportDurationMs(
    audioClipTimings.map(item => ({ start: 0, end: item.duration, playbackRate: item.playbackRate })),
    { includeAudio: true, audioBaseLatency: schedulerTrace.audioBaseLatency }
  );
  const encodedAudioBounds = getEncodedAudioBounds(audioPacketInfo);
  const readVideoFrameTimes = path => {
    const decoded = JSON.parse(execFileSync(ffprobePath, [
      "-v", "error", "-select_streams", "v:0", "-show_frames",
      "-show_entries", "frame=best_effort_timestamp_time", "-of", "json", path
    ], { encoding: "utf8" }));
    return (decoded.frames || []).map(frame => Number(frame.best_effort_timestamp_time)).filter(Number.isFinite);
  };
  const assertMonotonicVideoFrames = (path, label) => {
    const times = readVideoFrameTimes(path);
    assert.ok(times.length >= 5, label + " must contain decoded video frames");
    for (let index = 1; index < times.length; index++) {
      assert.ok(times[index] > times[index - 1], label + " frame timestamps must increase strictly");
    }
    assert.ok(times.at(-1) - times[0] >= 0.5, label + " must span the expected timeline");
    return times;
  };
  // MediaRecorder may produce variable-rate WebM; avg_frame_rate can be 0/0.
  // The capture track's getSettings() above is the target-rate proof; here we
  // verify that the encoded file contains a valid, monotonic presentation timeline.
  const audioVideoFrameTimes = assertMonotonicVideoFrames(audioIncludedPath, "24 fps target audio export");
  const formatDurationSeconds = Number(audioVideoTiming.format?.duration);
  const expectedTimelineDurationSeconds = audioClipTimings.reduce((sum, item) => sum + item.outputDuration, 0);
  assert.ok(Number.isFinite(formatDurationSeconds) &&
    Math.abs(formatDurationSeconds - expectedExportDurationMs / 1000) < 0.025,
    "WebM Duration metadata must include the edited timeline and one bounded audio encoder tail: " +
    JSON.stringify({ formatDurationSeconds, expectedExportDurationMs, audioBaseLatency: schedulerTrace.audioBaseLatency }));
  assert.ok(formatDurationSeconds + 0.02 >= encodedAudioBounds.end,
    "WebM container duration must cover the encoded audio packet tail: " +
    JSON.stringify({ formatDurationSeconds, encodedAudioBounds }));
  const theoreticalFadeClipStart = audioClipTimings.slice(0, 2).reduce((sum, item) => sum + item.outputDuration, 0);
  const fadeClipTiming = audioClipTimings[2];
  const audioStreamStartTime = Number(audioVideoTiming.streams.find(stream => stream.codec_type === "audio")?.start_time || 0);
  const videoStreamStartTime = Number(audioVideoTiming.streams.find(stream => stream.codec_type === "video")?.start_time || 0);
  const audioTrackOffsetSeconds = audioStreamStartTime - videoStreamStartTime;
  const fadeClipStart = recorderPrefixSeconds + audioTrackOffsetSeconds;
  const fadeInSeconds = Number(await videoPage.locator("#fadeIn").inputValue());
  const fadeOutSeconds = Number(await videoPage.locator("#fadeOut").inputValue());
  const fadePlateauSeconds = fadeClipTiming.duration - fadeInSeconds - fadeOutSeconds;
  assert.ok(fadePlateauSeconds > 0.06, "synthetic fade fixture must contain a measurable full-volume plateau");
  const fadeHeadStart = fadeClipStart + fadeInSeconds * 0.1 / fadeClipTiming.playbackRate;
  const fadeHeadDuration = Math.min(0.06, fadeInSeconds * 0.4 / fadeClipTiming.playbackRate);
  const fadeMiddleDuration = Math.min(0.06, fadePlateauSeconds * 0.5 / fadeClipTiming.playbackRate);
  const fadeMiddleStart = fadeClipStart +
    (fadeInSeconds + fadePlateauSeconds / 2 - fadeMiddleDuration * fadeClipTiming.playbackRate / 2) /
    fadeClipTiming.playbackRate;
  // Measure the final 70–85% of fade-out: enough attenuation to verify the export,
  // while staying ahead of the near-silent tail where Opus DTX may omit packets.
  const fadeTailStart = fadeClipStart +
    (fadeClipTiming.duration - fadeOutSeconds * 0.3) / fadeClipTiming.playbackRate;
  const fadeTailDuration = Math.min(0.04, fadeOutSeconds * 0.15 / fadeClipTiming.playbackRate);
  const fadeClipOutputEnd = fadeClipStart + fadeClipDuration;
  console.log(JSON.stringify({
    check: "fade-tail-packet-window",
    encodedAudioBounds,
    fadeTailStart,
    fadeTailDuration,
    coverage: getEncodedAudioPacketCoverage(audioPacketInfo, fadeTailStart, fadeTailDuration)
  }));
  const audioPacketCoverage = {
    muted: getEncodedAudioPacketCoverage(audioPacketInfo, 0.45, 0.2),
    audible: getEncodedAudioPacketCoverage(audioPacketInfo, 0.75, 0.35),
    fadeHead: getEncodedAudioPacketCoverage(audioPacketInfo, fadeHeadStart, fadeHeadDuration),
    fadeMiddle: getEncodedAudioPacketCoverage(audioPacketInfo, fadeMiddleStart, fadeMiddleDuration),
    fadeTail: getEncodedAudioPacketCoverage(audioPacketInfo, fadeTailStart, fadeTailDuration)
  };
  for (const [label, coverage] of Object.entries(audioPacketCoverage)) {
    if (label === "muted") continue;
    assert.ok(coverage.ratio >= 0.8,
      label + " measurement window must be covered by encoded audio packets: " + JSON.stringify(coverage));
    assert.ok(coverage.start >= encodedAudioBounds.start - 0.02 && coverage.end <= encodedAudioBounds.end + 0.02,
      label + " measurement window must remain within the encoded audio packet bounds: " + JSON.stringify({ coverage, encodedAudioBounds }));
  }
  for (const [label, start, duration] of [
    ["fade-in", fadeHeadStart, fadeHeadDuration],
    ["middle", fadeMiddleStart, fadeMiddleDuration],
    ["fade-out", fadeTailStart, fadeTailDuration]
  ]) {
    assert.ok(duration > 0 && start >= fadeClipStart && start + duration <= fadeClipOutputEnd + 1e-6,
      label + " audio measurement must stay inside the selected clip: " + JSON.stringify({ start, duration, fadeClipStart, fadeClipOutputEnd }));
  }
  // Sample well inside the muted segment, away from the gain ramp at its boundary.
  // Opus may omit packets for a fully muted segment (DTX). Treat an empty
  // packet window as digital silence only for this explicitly muted clip;
  // audible and fade windows above must have encoded packet coverage.
  const mutedClipMeanDb = meanVolumeDb(ffmpegPath, audioIncludedPath, 0.45, 0.2, encodedAudioBounds.start);
  const audibleClipMeanDb = meanVolumeDb(ffmpegPath, audioIncludedPath, 0.75, 0.35, encodedAudioBounds.start);
  const fadeHeadMeanDb = meanVolumeDb(ffmpegPath, audioIncludedPath, fadeHeadStart, fadeHeadDuration, encodedAudioBounds.start);
  const fadeMiddleMeanDb = meanVolumeDb(ffmpegPath, audioIncludedPath, fadeMiddleStart, fadeMiddleDuration, encodedAudioBounds.start);
  const fadeTailMeanDb = meanVolumeDb(ffmpegPath, audioIncludedPath, fadeTailStart, fadeTailDuration, encodedAudioBounds.start);
  console.log(JSON.stringify({
    check: "video-per-clip-audio-volume-and-fades-export",
    mutedClipMeanDb, audibleClipMeanDb, fadeHeadMeanDb, fadeMiddleMeanDb, fadeTailMeanDb, audioPacketCoverage,
    fadeMeasurementWindows: { theoreticalFadeClipStart, fadeClipStart, fadeClipDuration, fadeClipOutputEnd, audioTrackOffsetSeconds, recorderActiveDurationSeconds, formatDurationSeconds, fadeHeadStart, fadeHeadDuration, fadeMiddleStart, fadeMiddleDuration, fadeTailStart, fadeTailDuration }
  }));
  assert.ok(mutedClipMeanDb < -55,
    "the 0% clip must render near-silence in its own timeline segment: " + mutedClipMeanDb + " dB");
  assert.ok(audibleClipMeanDb > -40,
    "the 100% clip must retain audible source audio in its own segment: " + audibleClipMeanDb + " dB");
  assert.ok(fadeHeadMeanDb < fadeMiddleMeanDb - 6,
    "fade-in must reduce the first part of the clip by at least 6 dB: " + fadeHeadMeanDb + " vs " + fadeMiddleMeanDb);
  assert.ok(fadeTailMeanDb < fadeMiddleMeanDb - 6,
    "fade-out must reduce the final part of the clip by at least 6 dB: " + fadeTailMeanDb + " vs " + fadeMiddleMeanDb);
  await videoPage.waitForFunction(() => !document.querySelector("#includeAudio")?.disabled);
  await videoPage.locator("#includeAudio").uncheck();
  await videoPage.locator("#exportFrameRate").selectOption("60");
  assert.equal(await videoPage.locator("#includeAudio").isChecked(), false);
  const [mutedExportDownload] = await Promise.all([
    videoPage.waitForEvent("download", { timeout: 45000 }),
    videoPage.locator("#export").click()
  ]);
  const mutedExportPath = await mutedExportDownload.path();
  const secondCaptureTrace = await videoPage.evaluate(() => window.__zeroCaptureStreamTrace.at(-1));
  assert.equal(secondCaptureTrace?.requestedFrameRate, 60, "60 fps selection must reach canvas captureStream");
  assert.ok(Math.abs(Number(secondCaptureTrace?.videoTrackSettings?.[0]?.frameRate) - 60) <= 1,
    "captured video track must report the requested 60 fps target: " + JSON.stringify(secondCaptureTrace));
  const mutedVideoFrameTimes = assertMonotonicVideoFrames(mutedExportPath, "60 fps target silent export");
  assert.ok(mutedVideoFrameTimes.length >= audioVideoFrameTimes.length,
    "the 60 fps target should not produce fewer decoded frames than the 24 fps target for the same timeline");
  const mutedExportInfo = JSON.parse(execFileSync(ffprobePath, ["-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "json", mutedExportPath], { encoding: "utf8" }));
  assert.ok(mutedExportInfo.streams?.some(stream => stream.codec_type === "video"),
    "audio-free export must retain its video track");
  assert.equal(mutedExportInfo.streams?.some(stream => stream.codec_type === "audio"), false,
    "unchecked audio option must produce a WebM without an audio track");
  console.log(JSON.stringify({ check: "video-webm-audio-include-and-mute-export",
    includedStreams: audioIncludedInfo.streams, mutedStreams: mutedExportInfo.streams }));
  const failurePage = await desktop.newPage();
  await failurePage.addInitScript(() => {
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: class {
        static isTypeSupported() { return true; }
        constructor() { throw new Error("synthetic recorder constructor failure"); }
      }
    });
  });
  watch(failurePage, "video-export-failure-recovery");
  await failurePage.goto(base + "/video-editor.html", { waitUntil: "domcontentloaded", timeout: 45000 });
  await failurePage.locator("#videoFile").setInputFiles({
    name: "zero-failure-recovery.webm", mimeType: "video/webm", buffer: finiteWebm
  });
  await failurePage.waitForFunction(() => {
    const video = document.querySelector("#preview");
    return video && !video.hidden && Number.isFinite(video.duration) && video.duration > 0.5;
  }, null, { timeout: 30000 });
  await failurePage.locator("#export").click();
  await failurePage.waitForFunction(() => document.querySelector("#status")?.textContent.includes("synthetic recorder constructor failure"));
  assert.equal(await failurePage.locator("#export").isEnabled(), true,
    "export control must unlock after a failed recorder constructor");
  assert.equal(await failurePage.locator("#preview").isVisible(), true,
    "source preview must remain available after export failure");
  await failurePage.locator("#reset").click();
  assert.equal(await failurePage.locator("#reset").isEnabled(), true,
    "editor controls must recover after export failure");
  assert.deepEqual(await failurePage.evaluate(() => window.__zeroCspViolations), [],
    "export failure recovery must not emit CSP violations");
  console.log(JSON.stringify({ check: "video-export-failure-recovery", status: await failurePage.locator("#status").textContent(),
    exportEnabled: await failurePage.locator("#export").isEnabled(), sourcePreviewVisible: await failurePage.locator("#preview").isVisible() }));
  await failurePage.close();
  assert.deepEqual(await videoPage.evaluate(() => window.__zeroCspViolations), [], "Video Studio must not emit CSP violations");
  await videoPage.close();
  await new Promise((resolve) => setTimeout(resolve, 1200));
  console.log(JSON.stringify({ check: "video-page-closed-memory-sample", chromiumRssAfterCloseMiB: chromiumRssMiB(), chromiumPssAfterCloseMiB: chromiumPssMiB() }));

  // Mobile emulation at two common phone widths.
  for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
    const mobile = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    for (const path of ["/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"]) {
      await checkPage(mobile, path, "mobile-" + viewport.width + "x" + viewport.height);
    }
    await mobile.close();
  }

  assert.deepEqual(failures, [], "No uncaught JavaScript errors should occur: " + failures.join("; "));
  console.log("PASS Chromium desktop/mobile browser QA, synthetic large-media import/edit/export, CSP runtime checks, and RSS sampling.");
} finally {
  await desktop.close();
  await browser.close();
}
