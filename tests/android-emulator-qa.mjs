import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const base = (process.env.ZERO_PREVIEW_URL || "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const routes = ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"];
// Start Chrome with an explicit DevTools port so the emulator exposes a stable CDP endpoint.
execFileSync("adb", ["shell", "sh", "-c", "echo '_ --remote-debugging-port=9222 --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line && chmod 755 /data/local/tmp/chrome-command-line"], { stdio: "inherit" });
execFileSync("adb", ["shell", "am", "force-stop", "com.android.chrome"], { stdio: "inherit" });
execFileSync("adb", ["shell", "monkey", "-p", "com.android.chrome", "1"], { stdio: "inherit" });
execFileSync("adb", ["forward", "tcp:9222", "localabstract:chrome_devtools_remote"], { stdio: "inherit" });
let devtoolsReady = false;
for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    const response = await fetch("http://127.0.0.1:9222/json/version", { signal: AbortSignal.timeout(2000) });
    if (response.ok) { devtoolsReady = true; break; }
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 3000));
}
assert.ok(devtoolsReady, "Android Chrome DevTools endpoint did not become ready");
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
