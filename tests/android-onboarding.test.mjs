import assert from "node:assert/strict";
import { test } from "node:test";
import { findFirstRunAction, isFirstRunUiActive, shouldSendFirstRunFallback } from "./android-onboarding.mjs";

test("first-run action matching tolerates whitespace and case differences", () => {
  const hierarchy = '<node text="  use without an account  " content-desc="" bounds="[10,20][110,60]"/>';
  assert.deepEqual(findFirstRunAction(hierarchy), {
    label: "Use without an account",
    bounds: [10, 20, 110, 60]
  });
});

test("first-run fallback Enter is available only once while FirstRunActivity is resumed", () => {
  assert.equal(shouldSendFirstRunFallback("com.android.chrome/FirstRunActivity", false), true);
  assert.equal(shouldSendFirstRunFallback("com.android.chrome/FirstRunActivity", true), false);
  assert.equal(shouldSendFirstRunFallback("com.android.chrome/Main", false), false);
  assert.equal(shouldSendFirstRunFallback("", false), false);
});

test("main Chrome activity with no actionable onboarding screen is considered ready", () => {
  assert.equal(isFirstRunUiActive('<node text="Chrome" bounds="[0,0][10,10]"/>', "com.android.chrome/Main"), false);
});
