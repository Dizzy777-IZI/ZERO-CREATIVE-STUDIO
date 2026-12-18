import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FIRST_RUN_ACTIONS, findFirstRunAction, isFirstRunUiActive } from "./android-onboarding.mjs";

const workflow = readFileSync(new URL("../.github/workflows/browser-qa.yml", import.meta.url), "utf8");
const script = readFileSync(new URL("./android-emulator-qa.mjs", import.meta.url), "utf8");

test("Android emulator verifies host acceleration and avoids runner CPU oversubscription", () => {
  assert.match(workflow, /timeout-minutes: 25/);
  assert.match(workflow, /cores:\s*2/);
  assert.match(workflow, /emulator-options:.*-accel on.*-dns-server 8\.8\.8\.8,8\.8\.4\.4,1\.1\.1\.1,1\.0\.0\.1/);
  assert.match(workflow, /Install Android emulator runtime libraries[\s\S]*apt-get install -y libpulse0/);
  assert.doesNotMatch(workflow, /ldd \/usr\/local\/lib\/android\/sdk\/emulator\/qemu\/linux-x86_64\/qemu-system-x86_64/,
    "Do not run ldd without the emulator bundled-library path; it creates false missing-library failures");
  assert.match(workflow, /pre-emulator-launch-script:[\s\S]*test -x \/usr\/local\/lib\/android\/sdk\/emulator\/emulator[\s\S]*\/usr\/local\/lib\/android\/sdk\/emulator\/emulator -accel-check[\s\S]*\/usr\/local\/lib\/android\/sdk\/platform-tools\/adb version/);
});

test("Android startup check confirms device boot, installed Chrome and foreground activity", () => {
  assert.match(script, /adbState: adb\(\["get-state"\]\)/);
  assert.match(script, /bootCompleted: adb\(\["shell", "getprop", "sys\.boot_completed"\]\)/);
  assert.match(script, /chromePackage: adb\(\["shell", "pm", "path", "com\.android\.chrome"\]\)/);
  assert.match(script, /chromeProcesses:/);
  assert.match(script, /resumedActivity:/);
  assert.match(script, /am", "start", "-n"/);
  assert.doesNotMatch(script, /am", "start", "-W"/,
    "Chrome startup must not block on Android first-run UI");
  assert.match(script, /uiautomator", "dump"/,
    "Android QA must dismiss Chrome first-run screens before waiting for DevTools");
  assert.match(script, /isFirstRunUiActive\(hierarchy, resumed\)/);
  assert.match(script, /findFirstRunAction\(xml\)/);
  assert.match(script, /async function dismissChromeFirstRunUi\(\)/);
  assert.match(script, /const onboardingDismissed = await dismissChromeFirstRunUi\(\)/);
  assert.ok(script.indexOf("await dismissChromeFirstRunUi();") < script.indexOf("const flagsUrl = \"chrome://flags"),
    "Chrome onboarding must be cleared before opening remote-debugging flags");
  assert.match(script, /chrome_devtools_remote/);
});

test("Android onboarding detection ignores stale headers and waits only for an actionable first-run screen", () => {
  const staleWelcomeHeader = '<node text="Welcome to Chrome" bounds="[0,0][300,80]"/>';
  const activeAccountChoice = '<node text="Use without an account" clickable="true" bounds="[80,900][1000,1040]"/>';
  const activeGotIt = '<node text="Got it" clickable="true" bounds="[700,1900][1000,2050]"/>';
  assert.equal(findFirstRunAction(staleWelcomeHeader), null);
  assert.equal(isFirstRunUiActive(staleWelcomeHeader, "com.android.chrome/.Main"), false,
    "non-actionable onboarding copy in the main page must not cause a false failure");
  assert.equal(findFirstRunAction(activeAccountChoice)?.label, "Use without an account");
  assert.equal(isFirstRunUiActive(activeAccountChoice, "com.android.chrome/.Main"), true);
  assert.equal(findFirstRunAction(activeGotIt)?.label, "Got it");
  assert.equal(isFirstRunUiActive("", "com.android.chrome/.firstrun.FirstRunActivity"), true,
    "the dedicated first-run activity remains blocking even when its hierarchy is temporarily empty");
  assert.equal(isFirstRunUiActive("", "com.android.chrome/.Main"), false);
});

test("Android Chrome exercises all workspace routes through its real DevTools renderer", () => {
  assert.match(script, /import \{ chromium \} from "playwright"/);
  assert.match(script, /chrome_devtools_remote/);
  assert.match(script, /connectOverCDP/);
  assert.match(script, /\["\/", "\/studio\.html", "\/editor\.html", "\/video-editor\.html", "\/prompt-studio\.html"\]/);
  assert.match(script, /function gotoWithDnsRetry/);
  assert.match(script, /ERR_NAME_NOT_RESOLVED/);
  assert.match(script, /attempt <= 3/);
  assert.match(script, /response\?\.status\(\)/);
  assert.match(script, /scrollWidth <= result\.width \+ 1/);
  assert.match(script, /mainCount: document\.querySelectorAll\("main"\)\.length/);
  assert.match(script, /page\.screenshot\(\{ type: "png", fullPage: false \}\)/);
  assert.match(script, /visibleSelectsUsable/);
  assert.match(script, /strict-CSP checks/);
  assert.match(script, /enableChromeRemoteDebuggingCommandLine/);
  assert.match(script, /enable-command-line-on-non-rooted-devices/);
  assert.match(script, /remote-debugging-port=9222/);
  assert.match(script, /ephemeral emulator only/);
});

test("Android startup failure preserves a UI hierarchy and screenshot for root-cause diagnosis", () => {
  assert.match(script, /ANDROID_UI_HIERARCHY/);
  assert.match(script, /exec-out", "screencap", "-p"/);
  assert.match(script, /zero-android-emulator\.png/);
});

test("Chrome first-run detector recognizes common consent and guest actions", () => {
  for (const label of ["I agree", "No, thanks", "Continue without an account", "Done", "Start browsing"]) {
    assert.ok(FIRST_RUN_ACTIONS.includes(label), "missing Chrome first-run action: " + label);
    const hierarchy = '<node text="' + label + '" clickable="true" bounds="[10,20][210,80]"/>';
    assert.equal(findFirstRunAction(hierarchy)?.label, label);
  }
  assert.match(script, /firstRunFallbackKeySent/);
  assert.match(script, /keyevent", "66"/);
  assert.match(script, /ANDROID_CHROME_RELAUNCH/);
});
