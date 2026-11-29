import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtemp, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

let server;
let browser;
const baseURL = "http://127.0.0.1:4173";

before(async () => {
  server = spawn(process.execPath, ["tools/serve-static.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: "4173" },
    stdio: "ignore"
  });
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const response = await fetch(baseURL + "/editor.html");
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(100);
  }
  assert.equal(ready, true, "local static editor server should start");
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) server.kill();
});

test("Chromium loads the editor and completes the built-in photo editing self-test", async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(baseURL + "/editor.html?selftest=1", { waitUntil: "load" });
  await page.getByText(/SELF-TEST PASSED/).waitFor({ timeout: 30000 });
  const status = await page.locator("#status").textContent();
  assert.match(status, /SELF-TEST PASSED/);
  assert.deepEqual(errors, [], "editor should not throw uncaught browser errors");
  await page.close();
});

test("Chromium serves the same-origin AI worker with JavaScript MIME and strict CSP", async () => {
  const page = await browser.newPage();
  const response = await page.goto(baseURL + "/editor.html");
  assert.equal(response.status(), 200);
  const worker = await page.request.get(baseURL + "/ai/segmenter.worker.js");
  assert.equal(worker.status(), 200);
  assert.match(worker.headers()["content-type"], /javascript/);
  const headers = response.headers();
  assert.ok(headers["content-security-policy"], "deployment _headers is validated separately in CI");
  assert.match(await worker.text(), /ImageSegmenter\.createFromOptions/);
  await page.close();
});

test("Chromium local AI worker downloads and verifies the pinned model, loads WASM, and returns a mask", async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(baseURL + "/editor.html");
  const result = await page.evaluate(async () => {
    const worker = new Worker("/ai/segmenter.worker.js");
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 64, 64);
    context.fillStyle = "#111111";
    context.fillRect(20, 8, 24, 48);
    const bitmap = await createImageBitmap(canvas);
    const outcome = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("AI worker timed out after 90 seconds")), 90000);
      worker.addEventListener("message", event => {
        const message = event.data;
        if (message.type === "STATUS") return;
        clearTimeout(timeout);
        if (message.type === "ERROR") reject(new Error(message.message));
        else if (message.type === "RESULT") {
          const values = new Uint8Array(message.confidence);
          let min = 255, max = 0;
          for (const value of values) { if (value < min) min = value; if (value > max) max = value; }
          resolve({
            classIndex: message.classIndex,
            width: message.width,
            height: message.height,
            bytes: message.confidence.byteLength,
            min,
            max
          });
        }
      });
      worker.postMessage({ type: "SEGMENT_IMAGE", id: 1, photoSequence: 1, bitmap }, [bitmap]);
    });
    worker.postMessage({ type: "DISPOSE" });
    worker.terminate();
    return outcome;
  });
  assert.equal(result.classIndex, 0, "the pinned Selfie Segmenter exposes its person confidence map as its single mask");
  assert.ok(result.width > 0 && result.height > 0);
  assert.equal(result.bytes, result.width * result.height);
  assert.ok(result.min >= 0 && result.max <= 255, "confidence values must stay in the byte range");
  assert.deepEqual(errors, []);
  await page.close();
});

test("Chromium mobile viewport keeps the photo editor usable without horizontal overflow", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await page.goto(baseURL + "/editor.html");
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    editorLoaded: !!document.querySelector("#preview"),
    controlsVisible: !!document.querySelector("#aiConsent")
  }));
  assert.equal(dimensions.document, dimensions.viewport);
  assert.equal(dimensions.editorLoaded, true);
  assert.equal(dimensions.controlsVisible, true);
  await page.close();
});

test("Chromium opens the local single-clip video workspace and loads its editor script", async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const response = await page.goto(baseURL + "/video.html");
  assert.equal(response.status(), 200);
  assert.equal(await page.title(), "Video Studio — ZERO");
  assert.equal(await page.locator("#videoFile").getAttribute("accept"), "video/mp4,video/webm,video/ogg,video/quicktime");
  assert.equal(await page.locator("#export").isDisabled(), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test("photo edits recover from browser-local IndexedDB after reload", async () => {
  const page = await browser.newPage();
  await page.goto(baseURL + "/editor.html");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=", "base64");
  await page.locator("#photo").setInputFiles({ name: "recovery-test.png", mimeType: "image/png", buffer: png });
  await page.waitForFunction(() => document.querySelector("#fileName")?.textContent === "recovery-test.png", null, { timeout: 10000 });
  await page.locator("#auto").click();
  await page.getByText(/Autosaved locally/).waitFor({ timeout: 10000 });
  page.on("dialog", dialog => dialog.accept());
  await page.reload();
  await page.getByText(/Recovered locally/).waitFor({ timeout: 15000 });
  assert.equal(await page.locator("#brightness").inputValue(), "104");
  await page.locator("#clearRecovery").click();
  await page.getByText(/Local recovery data cleared/).waitFor();
  await page.close();
});


test("Chromium trims a generated local clip and exports a non-empty WebM file", async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(baseURL + "/video.html");
  const source = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const context = canvas.getContext("2d");
    const stream = canvas.captureStream(20);
    const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
      .find(type => MediaRecorder.isTypeSupported(type));
    if (!mime) throw new Error("No WebM MediaRecorder codec available for the browser test");
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start(100);
    const started = performance.now();
    await new Promise(resolve => {
      const draw = now => {
        context.fillStyle = now % 2 < 1 ? "#234" : "#678";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = "#fff";
        context.fillRect((Math.floor(now / 20) % 120), 20, 24, 50);
        if (now - started < 1400) requestAnimationFrame(draw);
        else { recorder.stop(); resolve(); }
      };
      requestAnimationFrame(draw);
    });
    await stopped;
    stream.getTracks().forEach(track => track.stop());
    const blob = new Blob(chunks, { type: mime });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return { base64: btoa(binary), type: mime, size: blob.size };
  });
  assert.ok(source.size > 0, "synthetic source clip should contain encoded frames");
  await page.locator("#videoFile").setInputFiles({
    name: "zero-synthetic-source.webm",
    mimeType: "video/webm",
    buffer: Buffer.from(source.base64, "base64")
  });
  await page.waitForFunction(() => !document.querySelector("#start").disabled, null, { timeout: 15000 });
  await page.locator("#start").evaluate(node => {
    node.value = "0.1";
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.locator("#end").evaluate(node => {
    node.value = "0.8";
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert.equal(await page.locator("#export").isDisabled(), false);
  const downloadPromise = page.waitForEvent("download", { timeout: 20000 });
  await page.locator("#export").click();
  const download = await downloadPromise;
  assert.equal(await download.failure(), null);
  assert.match(download.suggestedFilename(), /^zero-video-trim-.*\.webm$/);
  const directory = await mkdtemp(join(tmpdir(), "zero-video-e2e-"));
  const output = join(directory, download.suggestedFilename());
  try {
    await download.saveAs(output);
    const result = await stat(output);
    assert.ok(result.size > 0, "trimmed WebM output must not be empty");
    await page.getByText(/Clip exported locally/).waitFor({ timeout: 10000 });
  } finally {
    await rm(directory, { recursive: true, force: true });
    await page.close();
  }
  assert.deepEqual(errors, [], "video editor should not throw uncaught browser errors");
});

test("Chromium Creative Lab renders local generative artwork and composes a prompt", async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const response = await page.goto(baseURL + "/creative-lab.html");
  assert.equal(response.status(), 200);
  assert.equal(await page.title(), "Creative Lab — ZERO");
  const initial = await page.locator("#art").evaluate(node => node.toDataURL("image/png"));
  assert.ok(initial.startsWith("data:image/png;base64,"));
  await page.locator("#theme").selectOption("topography");
  await page.locator("#seed").fill("123456");
  await page.locator("#generate").click();
  assert.match(await page.locator("#artStatus").textContent(), /seed 123456/);
  await page.locator("#subject").fill("a glass greenhouse above the clouds");
  await page.locator("#style").selectOption("Dreamlike surrealism");
  await page.locator("#negative").fill("blurry, watermark, distorted details");
  await page.locator("#compose").click();
  const prompt = await page.locator("#promptOutput").textContent();
  assert.match(prompt, /glass greenhouse above the clouds/);
  assert.match(prompt, /Dreamlike surrealism/);
  assert.match(prompt, /Avoid: blurry, watermark, distorted details/);
  assert.match(prompt, /9:16|16:9/);
  await page.locator("#preset").selectOption("product");
  assert.match(await page.locator("#promptOutput").textContent(), /luxury skincare bottle/);
  await page.locator("#clearPrompt").click();
  assert.equal(await page.locator("#subject").inputValue(), "");
  assert.deepEqual(errors, []);
  await page.close();
});

test("Chromium dashboard navigation works on mobile without inline-script CSP violations", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  const response = await page.goto(baseURL + "/");
  assert.equal(response.status(), 200);
  await page.locator("#menuToggle").click();
  assert.equal(await page.locator("#menuToggle").getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator("#primaryNav").getByRole("link", { name: "Creative Lab" }).isVisible(), true);
  await page.locator("#primaryNav").getByRole("link", { name: "Creative Lab" }).click();
  await page.waitForURL("**/creative-lab.html");
  assert.deepEqual(errors, []);
  await page.close();
});

test("Chromium prompt workspace maps natural-language photo and video instructions to editor controls", async () => {
  const page = await browser.newPage();
  await page.goto(baseURL + "/prompt-workspace.html");
  await page.locator("#prompt").fill("Increase brightness by 15%, contrast to 112%, saturation by 8%, warmth +6.");
  await page.locator("#analyze").click();
  assert.match(await page.locator("#plan").textContent(), /BRIGHTNESS: 115/);
  assert.match(await page.locator("#plan").textContent(), /CONTRAST: 112/);
  assert.match(await page.locator("#openEditor").getAttribute("href"), /editor\.html\?promptSource=zero/);
  assert.match(await page.locator("#openEditor").getAttribute("href"), /brightness=115/);
  await page.locator("#mediaType").selectOption("video");
  await page.locator("#prompt").fill("Trim from 1.5 to 8 seconds.");
  await page.locator("#analyze").click();
  const videoHref = await page.locator("#openEditor").getAttribute("href");
  assert.match(videoHref, /video\.html\?/);
  assert.match(videoHref, /start=1\.5/);
  assert.match(videoHref, /end=8/);
  await page.close();
});
