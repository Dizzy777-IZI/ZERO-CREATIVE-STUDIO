import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { findFirstRunAction, isFirstRunUiActive, shouldSendFirstRunFallback } from "./android-onboarding.mjs";

function adb(args, options = {}) {
  return execFileSync("adb", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options
  }).trim();
}

async function gotoWithDnsRetry(page, url, options, label) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await page.goto(url, options);
    } catch (error) {
      const message = String(error?.message || error);
      if (!message.includes("ERR_NAME_NOT_RESOLVED") || attempt === 3) {
        throw new Error(label + " navigation failed after " + attempt + " attempt(s): " + message);
      }
      console.warn("ANDROID_DNS_RETRY " + JSON.stringify({ label, attempt, message }));
      await page.waitForTimeout(attempt * 2000);
    }
  }
  throw new Error(label + " navigation exhausted DNS retries");
}

function chromeState(stage) {
  const state = {
    stage,
    adbState: adb(["get-state"]),
    bootCompleted: adb(["shell", "getprop", "sys.boot_completed"]),
    androidVersion: adb(["shell", "getprop", "ro.build.version.release"]),
    apiLevel: adb(["shell", "getprop", "ro.build.version.sdk"]),
    chromePackage: adb(["shell", "pm", "path", "com.android.chrome"]),
    chromeProcesses: adb(["shell", "sh", "-c", "ps -A | grep -E 'com\\.android\\.chrome($|:)' || true"]),
    resumedActivity: adb(["shell", "dumpsys", "activity", "activities"])
      .split("\n")
      .filter(line => /mResumedActivity|topResumedActivity/.test(line))
      .slice(-3)
  };
  console.log("ANDROID_CHROME_STATE " + JSON.stringify(state));
  return state;
}


function readAndroidUiHierarchy() {
  adb(["shell", "uiautomator", "dump", "/sdcard/zero-window.xml"], { timeout: 10000 });
  return adb(["shell", "cat", "/sdcard/zero-window.xml"], { timeout: 10000 })
    .replaceAll("&amp;", "&");
}

function tapAndroidUiText(text, hierarchy = readAndroidUiHierarchy()) {
  const node = hierarchy.match(new RegExp('<node\\b(?=[^>]*\\b(?:text|content-desc)="' + text +
    '")[^>]*\\bbounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"[^>]*/?>', "i"));
  if (!node) return false;
  const [, left, top, right, bottom] = node;
  const x = Math.round((Number(left) + Number(right)) / 2);
  const y = Math.round((Number(top) + Number(bottom)) / 2);
  adb(["shell", "input", "tap", String(x), String(y)]);
  console.log("ANDROID_UI_TAP " + text);
  return true;
}

async function enableChromeRemoteDebuggingCommandLine() {
  const onboardingDismissed = await dismissChromeFirstRunUi();
  assert.ok(onboardingDismissed, "Chrome first-run onboarding must be dismissed before opening chrome://flags");
  const flagsUrl = "chrome://flags/#enable-command-line-on-non-rooted-devices";
  adb(["shell", "am", "force-stop", "com.android.chrome"]);
  adb(["shell", "am", "start", "-a", "android.intent.action.VIEW", "-n", component, "-d", flagsUrl]);

  let hierarchy = "";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try { hierarchy = readAndroidUiHierarchy(); } catch {}
    if (/Enable command line on non-rooted devices/i.test(hierarchy)) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.match(hierarchy, /Enable command line on non-rooted devices/i,
    "Chrome flags must expose the command-line option needed for remote debugging");

  assert.ok(tapAndroidUiText("Default", hierarchy),
    "Chrome command-line flag must expose its current setting");
  let optionHierarchy = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try { optionHierarchy = readAndroidUiHierarchy(); } catch {}
    if (/content-desc="Enabled"|text="Enabled"/i.test(optionHierarchy)) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.ok(tapAndroidUiText("Enabled", optionHierarchy),
    "Chrome command-line flag setting must allow enabling remote debugging");

  adb(["shell", "sh", "-c", "printf '%s\\n' '_ --remote-debugging-port=9222' > /data/local/tmp/chrome-command-line"]);
  let relaunchHierarchy = "";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try { relaunchHierarchy = readAndroidUiHierarchy(); } catch {}
    if (/Relaunch/i.test(relaunchHierarchy)) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (tapAndroidUiText("Relaunch", relaunchHierarchy)) {
    await new Promise(resolve => setTimeout(resolve, 3000));
  }

  adb(["shell", "am", "force-stop", "com.android.chrome"]);
  adb(["shell", "am", "start", "-n", component]);
  console.log("ANDROID_CHROME_REMOTE_DEBUGGING_FLAG enabled for this ephemeral emulator only");
}

assert.equal(adb(["get-state"]), "device", "Android emulator must be visible to ADB");
assert.equal(adb(["shell", "getprop", "sys.boot_completed"]), "1", "Android must finish booting");
assert.ok(adb(["shell", "pm", "path", "com.android.chrome"]).includes("package:"),
  "Chrome package must be installed");

const component = adb([
  "shell", "cmd", "package", "resolve-activity", "--brief",
  "-a", "android.intent.action.MAIN",
  "-c", "android.intent.category.LAUNCHER",
  "-p", "com.android.chrome"
]).split("\n").filter(line => line.includes("/")).at(-1);
assert.ok(component, "Android package manager must resolve Chrome's launcher activity");

const launch = adb(["shell", "am", "start", "-n", component], { timeout: 15000 });
console.log("ANDROID_CHROME_LAUNCH " + launch.replace(/\s+/g, " ").trim());

function dismissFirstRunUi(hierarchy) {
  let xml = hierarchy;
  if (!xml) {
    try { xml = readAndroidUiHierarchy(); }
    catch (error) {
      console.log("ANDROID_FIRST_RUN_UI hierarchy unavailable: " + error.message);
      return false;
    }
  }
  const action = findFirstRunAction(xml);
  if (!action) return false;
  const [left, top, right, bottom] = action.bounds;
  const x = Math.round((left + right) / 2);
  const y = Math.round((top + bottom) / 2);
  adb(["shell", "input", "tap", String(x), String(y)]);
  console.log("ANDROID_FIRST_RUN_UI selected=" + action.label);
  return true;
}

async function currentResumedActivity() {
  return adb(["shell", "dumpsys", "activity", "activities"])
    .split("\n")
    .filter(line => /mResumedActivity|topResumedActivity/.test(line))
    .slice(-3)
    .join("\n");
}

async function dismissChromeFirstRunUi() {
  for (let attempt = 1; attempt <= 12; attempt += 1) {
    let hierarchy;
    try { hierarchy = readAndroidUiHierarchy(); }
    catch (error) {
      console.warn("ANDROID_FIRST_RUN_UI retry " + attempt + ": " + error.message);
      await new Promise(resolve => setTimeout(resolve, 800));
      continue;
    }
    const resumed = await currentResumedActivity();
    if (!isFirstRunUiActive(hierarchy, resumed)) {
      console.log("ANDROID_FIRST_RUN_UI dismissed; no actionable onboarding screen remains");
      return true;
    }
    if (dismissFirstRunUi(hierarchy)) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      continue;
    }
    if (shouldSendFirstRunFallback(resumed, firstRunFallbackKeySent)) {
      adb(["shell", "input", "keyevent", "66"]);
      firstRunFallbackKeySent = true;
      console.log("ANDROID_FIRST_RUN_UI fallback=enter-after-ready");
      await new Promise(resolve => setTimeout(resolve, 1200));
      continue;
    }
    await new Promise(resolve => setTimeout(resolve, 800));
  }
  try {
    const hierarchy = readAndroidUiHierarchy();
    const resumed = await currentResumedActivity();
    const stillActive = isFirstRunUiActive(hierarchy, resumed);
    if (stillActive) {
      console.error("ANDROID_FIRST_RUN_UI_STILL_ACTIVE " + JSON.stringify({
        resumedActivity: resumed,
        hierarchy: hierarchy.slice(0, 16000)
      }));
      try {
        const screenshot = execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 16 * 1024 * 1024 });
        writeFileSync("/tmp/zero-android-emulator.png", screenshot);
        console.log("ANDROID_FAILURE_SCREENSHOT captured");
      } catch (error) {
        console.error("Android onboarding screenshot failed: " + error.message);
      }
    }
    return !stillActive;
  } catch (error) {
    console.error("ANDROID_FIRST_RUN_UI final diagnostics failed: " + error.message);
    return false;
  }
}

let ready = false;
let firstRunFallbackKeySent = false;
for (let attempt = 1; attempt <= 30; attempt += 1) {
  const state = chromeState("startup-" + attempt);
  const foreground = state.resumedActivity.join(" ");
  if (state.chromeProcesses.includes("com.android.chrome") &&
      /com\.android\.chrome/.test(foreground) && !/FirstRunActivity/.test(foreground)) {
    if (dismissFirstRunUi()) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      continue;
    }
    ready = true;
    break;
  }
  if (/FirstRunActivity/.test(foreground)) {
    let hierarchy = "";
    try { hierarchy = readAndroidUiHierarchy(); } catch {}
    if (findFirstRunAction(hierarchy)) {
      dismissFirstRunUi(hierarchy);
    } else if (!firstRunFallbackKeySent && attempt >= 5) {
      // Some Chrome first-run screens expose a focused primary action without
      // a stable accessibility label. Activate it once, then verify the
      // resumed activity rather than assuming the key press succeeded.
      adb(["shell", "input", "keyevent", "66"]);
      firstRunFallbackKeySent = true;
      console.log("ANDROID_FIRST_RUN_UI fallback=enter");
    }
  } else if (!state.chromeProcesses.includes("com.android.chrome") && attempt % 3 === 0) {
    const relaunch = adb(["shell", "am", "start", "-n", component], { timeout: 15000 });
    console.log("ANDROID_CHROME_RELAUNCH " + relaunch.replace(/\s+/g, " ").trim());
  }
  await new Promise(resolve => setTimeout(resolve, 3000));
}

if (!ready) {
  try {
    console.error("ANDROID_ACTIVITY_DIAGNOSTICS\n" +
      adb(["shell", "dumpsys", "activity", "activities"]).split("\n").slice(-120).join("\n"));
    console.error("ANDROID_CHROME_LOGCAT\n" +
      adb(["logcat", "-d", "-t", "1200"]).split("\n")
        .filter(line => /AndroidRuntime|FATAL EXCEPTION|chrom(e|ium)|ActivityTaskManager/.test(line))
        .slice(-250).join("\n"));
  } catch (error) {
    console.error("Android diagnostics collection failed: " + error.message);
  }
  try {
    const hierarchy = readAndroidUiHierarchy();
    console.error("ANDROID_UI_HIERARCHY\n" + hierarchy.slice(0, 20000));
  } catch (error) {
    console.error("Android UI hierarchy capture failed: " + error.message);
  }
  try {
    const screenshot = execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 16 * 1024 * 1024 });
    writeFileSync("/tmp/zero-android-emulator.png", screenshot);
    console.log("ANDROID_FAILURE_SCREENSHOT captured");
  } catch (error) {
    console.error("Android screenshot capture failed: " + error.message);
  }
}
assert.ok(ready, "Chrome process must start and become the resumed foreground Android activity");
const onboardingDismissed = await dismissChromeFirstRunUi();
assert.ok(onboardingDismissed,
  "Chrome first-run onboarding must be dismissed before opening chrome://flags or connecting DevTools");

// Exercise the actual Android Chrome renderer against every public workspace route.
const base = (process.env.ZERO_PREVIEW_URL ||
  "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const routes = ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"];
adb(["forward", "tcp:9222", "localabstract:chrome_devtools_remote"]);

async function waitForDevTools(attempts) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch("http://127.0.0.1:9222/json/version");
      if (response.ok) {
        const metadata = await response.json();
        console.log("ANDROID_CHROME_DEVTOOLS " + JSON.stringify({
          Browser: metadata.Browser,
          ProtocolVersion: metadata["Protocol-Version"]
        }));
        return true;
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return false;
}

let devtoolsReady = await waitForDevTools(8);
if (!devtoolsReady) {
  await enableChromeRemoteDebuggingCommandLine();
  adb(["forward", "tcp:9222", "localabstract:chrome_devtools_remote"]);
  devtoolsReady = await waitForDevTools(30);
}
assert.ok(devtoolsReady, "Android Chrome DevTools socket must become available");

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
try {
  const context = browser.contexts()[0];
  assert.ok(context, "Android Chrome must expose its default browser context");
  const page = await context.newPage();
  page.on("pageerror", error => {
    throw new Error("Android Chrome uncaught page error: " + error.message);
  });
  await page.addInitScript(() => {
    window.__zeroCspViolations = [];
    document.addEventListener("securitypolicyviolation", event => {
      window.__zeroCspViolations.push({
        directive: event.violatedDirective,
        blockedURI: event.blockedURI,
        sourceFile: event.sourceFile,
        lineNumber: event.lineNumber,
        sample: event.sample
      });
    });
  });

  for (const route of routes) {
    const label = "Android Chrome " + route;
    const response = await gotoWithDnsRetry(page, base + route, {
      waitUntil: "domcontentloaded",
      timeout: 45000
    }, label);
    assert.equal(response?.status(), 200, label + " must return HTTP 200");
    await page.locator("main").waitFor({ state: "visible", timeout: 15000 });
    const result = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      mainCount: document.querySelectorAll("main").length,
      title: document.title,
      mainVisible: Boolean(document.querySelector("main")?.getClientRects().length),
      csp: window.__zeroCspViolations,
      inlineStyleNodes: document.querySelectorAll("[style]").length,
      selectCount: document.querySelectorAll("select").length,
      visibleSelectsUsable: [...document.querySelectorAll("select")]
        .filter(element => !element.closest("[hidden]"))
        .every(element => element.getClientRects().length > 0 &&
          getComputedStyle(element).display !== "none")
    }));
    console.log("ANDROID_ROUTE_RESULT " + JSON.stringify({ route, status: response.status(), ...result }));
    assert.equal(result.mainCount, 1, label + " must expose exactly one main landmark");
    assert.ok(result.mainVisible, label + " must expose visible main content");
    assert.ok(result.scrollWidth <= result.width + 1,
      label + " has horizontal overflow: " + JSON.stringify(result));
    assert.ok(result.visibleSelectsUsable, label + " has an unusable visible select control");
    assert.deepEqual(result.csp, [], label + " emitted unexpected CSP violations");
    assert.equal(result.inlineStyleNodes, 0, label + " must not add inline style attributes");
  }

  await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 45000 });
  const screenshot = await page.screenshot({ type: "png", fullPage: false });
  assert.ok(screenshot.length > 1000, "Android Chrome route screenshot must be captured");
  writeFileSync("/tmp/zero-android-emulator.png", screenshot);
  await page.close();
} finally {
  await browser.close();
  adb(["forward", "--remove", "tcp:9222"]);
}
console.log("PASS Android Chrome rendered all five workspace routes with layout, native-select and strict-CSP checks.");
