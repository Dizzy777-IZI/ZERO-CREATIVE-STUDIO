import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

function adb(args, options = {}) {
  return execFileSync("adb", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options
  }).trim();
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
      .split("\\n")
      .filter(line => /mResumedActivity|topResumedActivity/.test(line))
      .slice(-3)
  };
  console.log("ANDROID_CHROME_STATE " + JSON.stringify(state));
  return state;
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
]).split("\\n").filter(line => line.includes("/")).at(-1);
assert.ok(component, "Android package manager must resolve Chrome's launcher activity");

const launch = adb(["shell", "am", "start", "-W", "-n", component], { timeout: 20000 });
console.log("ANDROID_CHROME_LAUNCH " + launch.replace(/\\s+/g, " ").trim());

let ready = false;
for (let attempt = 1; attempt <= 30; attempt += 1) {
  const state = chromeState("startup-" + attempt);
  const foreground = state.resumedActivity.join(" ");
  if (state.chromeProcesses.includes("com.android.chrome") &&
      /com\\.android\\.chrome/.test(foreground)) {
    ready = true;
    break;
  }
  await new Promise(resolve => setTimeout(resolve, 3000));
}

if (!ready) {
  try {
    console.error("ANDROID_ACTIVITY_DIAGNOSTICS\\n" +
      adb(["shell", "dumpsys", "activity", "activities"]).split("\\n").slice(-120).join("\\n"));
    console.error("ANDROID_CHROME_LOGCAT\\n" +
      adb(["logcat", "-d", "-t", "1200"]).split("\\n")
        .filter(line => /AndroidRuntime|FATAL EXCEPTION|chrom(e|ium)|ActivityTaskManager/.test(line))
        .slice(-250).join("\\n"));
  } catch (error) {
    console.error("Android diagnostics collection failed: " + error.message);
  }
}
assert.ok(ready, "Chrome process must start and become the resumed foreground Android activity");

const screenshot = execFileSync("adb", ["exec-out", "screencap", "-p"], { encoding: "buffer" });
assert.ok(screenshot.length > 1000, "Android Chrome startup screenshot must be captured");
writeFileSync("/tmp/zero-android-emulator.png", screenshot);
console.log("PASS Android emulator device readiness + Chrome foreground startup smoke.");
