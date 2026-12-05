import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const base = (process.env.ZERO_PREVIEW_URL || "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const routes = ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"];

function adb(args, options = {}) {
  return execFileSync("adb", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
}

function logDeviceHealth(stage) {
  const health = {
    stage,
    adbState: adb(["get-state"]),
    bootCompleted: adb(["shell", "getprop", "sys.boot_completed"]),
    bootAnimation: adb(["shell", "getprop", "init.svc.bootanim"]),
    androidVersion: adb(["shell", "getprop", "ro.build.version.release"]),
    apiLevel: adb(["shell", "getprop", "ro.build.version.sdk"]),
    cpuOnline: adb(["shell", "cat", "/sys/devices/system/cpu/online"]),
    memory: adb(["shell", "cat", "/proc/meminfo"]).split("\n").slice(0, 3),
    storage: adb(["shell", "df", "-h", "/data"]).split("\n").slice(-1)[0],
    chromePackage: adb(["shell", "pm", "path", "com.android.chrome"], { stdio: ["ignore", "pipe", "pipe"] })
  };
  console.log("ANDROID_DEVICE_HEALTH " + JSON.stringify(health));
  return health;
}

// Confirm ADB/device health independently before attempting to start Chrome.
let deviceReady = false;
for (let attempt = 1; attempt <= 12; attempt += 1) {
  try {
    adb(["wait-for-device"]);
    const state = adb(["get-state"]);
    const boot = adb(["shell", "getprop", "sys.boot_completed"]);
    if (state === "device" && boot === "1") {
      deviceReady = true;
      break;
    }
  } catch (error) {
    console.warn("ADB readiness attempt " + attempt + "/12 failed: " + error.message);
  }
  await new Promise(resolve => setTimeout(resolve, 5000));
}
assert.ok(deviceReady, "Android emulator did not reach ADB device + completed-boot state");
const beforeChrome = logDeviceHealth("before-chrome");
assert.ok(beforeChrome.chromePackage.includes("package:"), "Chrome package is not installed");

// Chrome startup is a separate phase. Collect diagnostics if it fails.
adb(["shell", "sh", "-c", "echo '_ --remote-debugging-port=9222 --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line && chmod 755 /data/local/tmp/chrome-command-line"]);
adb(["shell", "am", "force-stop", "com.android.chrome"]);
try { adb(["forward", "--remove", "tcp:9222"]); } catch {}
adb(["forward", "tcp:9222", "localabstract:chrome_devtools_remote"]);
adb(["shell", "monkey", "-p", "com.android.chrome", "1"]);
let devtoolsReady = false;
for (let attempt = 1; attempt <= 60; attempt += 1) {
  try {
    const response = await fetch("http://127.0.0.1:9222/json/version", { signal: AbortSignal.timeout(2000) });
    if (response.ok) {
      devtoolsReady = true;
      console.log("Chrome DevTools endpoint ready after attempt " + attempt);
      break;
    }
  } catch {}
  if (attempt % 10 === 0) {
    try { logDeviceHealth("chrome-start-attempt-" + attempt); } catch (error) {
      console.warn("Device health snapshot failed: " + error.message);
    }
  }
  await new Promise(resolve => setTimeout(resolve, 3000));
}
if (!devtoolsReady) {
  try {
    console.error("ANDROID_LOGCAT_TAIL\n" + adb(["logcat", "-d", "-t", "1200"]).split("\n").slice(-350).join("\n"));
    logDeviceHealth("chrome-start-failed");
  } catch (error) {
    console.error("Failed to collect final Android diagnostics: " + error.message);
  }
}
assert.ok(devtoolsReady, "Android Chrome DevTools endpoint did not become ready after device preflight");

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
try {
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", error => { throw error; });
  for (const route of routes) {
    const response = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 45000 });
    assert.equal(response?.status(), 200, route + " must return HTTP 200");
    await page.locator("main").waitFor({ state: "visible", timeout: 15000 });
    const result = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      mainVisible: Boolean(document.querySelector("main")?.getClientRects().length),
      selectsVisible: [...document.querySelectorAll("select")].filter(el => !el.closest("[hidden]"))
        .every(el => el.getClientRects().length > 0 && getComputedStyle(el).display !== "none")
    }));
    console.log(JSON.stringify({ browser: "Android Emulator Chrome", route, result }));
    assert.ok(result.mainVisible, route + " main content must be visible");
    assert.ok(result.scrollWidth <= result.width + 1, route + " horizontal overflow");
    assert.ok(result.selectsVisible, route + " native select must remain visible");
  }
  const strictCsp = await page.evaluate(async () => {
    const response = await fetch(location.href, { method: "HEAD", cache: "no-store" });
    return response.headers.get("content-security-policy") || "";
  });
  assert.ok(strictCsp.includes("style-src-attr 'none'"), "strict CSP header missing");
  assert.ok(!strictCsp.includes("unsafe-inline"), "CSP must not allow unsafe-inline");
  await page.screenshot({ path: "/tmp/zero-android-emulator.png", fullPage: true });
  console.log("PASS Android emulator Chrome route/layout/strict-CSP smoke.");
} finally {
  await browser.close();
}
