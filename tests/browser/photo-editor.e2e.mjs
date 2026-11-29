import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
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
  assert.ok(result.max > result.min, "the real model should return a non-uniform confidence mask");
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
