import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Builder, Browser } from "selenium-webdriver";
import safari from "selenium-webdriver/safari.js";

const base = (process.env.ZERO_PREVIEW_URL || "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const server = process.env.SAFARI_WEBDRIVER_URL || "http://127.0.0.1:4444";
const routes = ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"];
let driver;
let startupError = null;

// Do not pre-open Safari: safaridriver must create and own its isolated automation window.
for (let attempt = 1; attempt <= 3 && !driver; attempt++) {
  try {
    driver = await new Builder()
      .usingServer(server)
      .forBrowser(Browser.SAFARI)
      .setSafariOptions(new safari.Options())
      .build();
  } catch (error) {
    startupError = error;
    console.warn(`Safari WebDriver session attempt ${attempt}/3 failed: ${error.message}`);
    if (attempt < 3) {
      try { execFileSync("pkill", ["-9", "-x", "Safari"], { stdio: "ignore", timeout: 5000 }); } catch {}
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
}
if (!driver) {
  throw new Error("Native Safari WebDriver could not create a session after three attempts: " + startupError?.message);
}

try {
  await driver.manage().setTimeouts({ pageLoad: 45000, script: 15000, implicit: 0 });
  for (const size of [{ width: 1366, height: 768 }, { width: 1024, height: 768 }]) {
    await driver.manage().window().setRect({ x: 0, y: 0, ...size });
    for (const route of routes) {
      const label = `Safari ${size.width}x${size.height} ${route}`;
      await driver.get(base + route);
      const result = await driver.executeScript(() => {
        const main = document.querySelector("main");
        return {
          title: document.title,
          width: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          mainVisible: Boolean(main && main.getClientRects().length),
          selectsVisible: [...document.querySelectorAll("select")].filter(el => !el.closest("[hidden]"))
            .every(el => el.getClientRects().length > 0 && getComputedStyle(el).display !== "none"),
          timelineShortcuts: document.querySelector("#timeline")?.getAttribute("aria-keyshortcuts") || ""
        };
      });
      console.log(JSON.stringify({ browser: "Safari", viewport: size, route, result }));
      assert.ok(result.mainVisible, label + " main content must be visible");
      assert.ok(result.scrollWidth <= result.width + 1, label + " horizontal overflow");
      assert.ok(result.selectsVisible, label + " native select not visible");
      if (route === "/video-editor.html") {
        assert.ok(result.timelineShortcuts.includes("[") && result.timelineShortcuts.includes("]"),
          label + " adjacent clip keyboard shortcuts must be exposed");
      }
      const responseDiagnostics = await driver.executeAsyncScript(done => {
        fetch(location.href, { method: "GET", cache: "no-store", redirect: "follow" })
          .then(async response => done({
            status: response.status,
            url: response.url,
            contentType: response.headers.get("content-type") || "",
            csp: response.headers.get("content-security-policy") || ""
          }))
          .catch(error => done({ error: String(error), url: location.href }));
      });
      console.log(JSON.stringify({ browser: "Safari", viewport: size, route, responseDiagnostics }));
      assert.equal(responseDiagnostics.error, undefined, label + " GET diagnostic fetch failed");
      assert.equal(responseDiagnostics.status, 200, label + " GET response status");
      assert.ok(responseDiagnostics.contentType.includes("text/html"), label + " GET content-type is not HTML");
      const cspHeader = responseDiagnostics.csp || "";
      assert.ok(cspHeader.includes("style-src-attr 'none'"), label + " strict CSP header missing on GET response");
      assert.ok(cspHeader.includes("script-src 'self'"), label + " script-src policy missing");
      assert.ok(cspHeader.includes("nonce-"), label + " per-response script nonce missing");
      assert.ok(!cspHeader.includes("unsafe-inline"), label + " CSP must not allow unsafe-inline");
    }
  }
  console.log("PASS native Safari desktop route/layout/CSP smoke via WebDriver.");
} finally {
  if (driver) await driver.quit();
}
