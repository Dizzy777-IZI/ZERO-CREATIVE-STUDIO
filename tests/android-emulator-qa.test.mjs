import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/browser-qa.yml", import.meta.url), "utf8");
const script = readFileSync(new URL("./android-emulator-qa.mjs", import.meta.url), "utf8");

test("Android emulator verifies host acceleration and avoids runner CPU oversubscription", () => {
  assert.match(workflow, /timeout-minutes: 25/);
  assert.match(workflow, /cores:\s*2/);
  assert.match(workflow, /emulator-options:.*-accel on/);
  assert.match(workflow, /pre-emulator-launch-script:[\s\S]*emulator -accel-check/);
});

test("Android device health is checked before the separate Chrome launch phase", () => {
  assert.match(script, /adbState: adb\(\["get-state"\]\)/);
  assert.match(script, /cpuPresent:/);
  assert.match(script, /cpuOnline:/);
  assert.match(script, /loadAverage:/);
  assert.ok(
    script.indexOf('logDeviceHealth("before-chrome")') < script.indexOf("function launchChrome()"),
    "ADB and Android system readiness must be verified before Chrome is started"
  );
});

test("Chrome launch is nonblocking, bounded, and has a package-launch fallback", () => {
  assert.match(script, /cmd", "package", "resolve-activity"/);
  assert.match(script, /am", "start", "-W", "-n"/);
  assert.match(script, /timeout: 15000/);
  assert.match(script, /monkey", "-p", "com\.android\.chrome"/);
  assert.match(script, /if \(attempt === 30\)/);
  assert.match(script, /chrome_devtools_remote/);
  assert.equal(script.includes(String.raw`;\\ntry { adb(["forward"`), false, "ADB forwarding statements must be real JavaScript lines, not escaped newline text");
  assert.match(script, /--disable-fre/, "Chrome first-run UI must not block remote debugging");
});
