import assert from "node:assert/strict";
import { Builder, Browser } from "selenium-webdriver";
import safari from "selenium-webdriver/safari.js";

const base = (process.env.ZERO_PREVIEW_URL || "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const routes = ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"];
const driver = await new Builder().forBrowser(Browser.SAFARI).setSafariOptions(new safari.Options()).build();
const failures = [];
try {
  await driver.manage().setTimeouts({ pageLoad: 45000, script: 15000, implicit: 0 });
  for (const size of [{ width: 1366, height: 768 }, { width: 1024, height: 768 }]) {
    await driver.manage().window().setRect({ x: 0, y: 0, ...size });
    for (const route of routes) {
      const label = `Safari ${size.width}x${size.height} ${route}`;
      await driver.get(base + route);
      const result = await driver.executeScript(() => {
        window.__zeroCspViolations = window.__zeroCspViolations || [];
        if (!window.__zeroCspListenerInstalled) {
          document.addEventListener("securitypolicyviolation", event => window.__zeroCspViolations.push({
            directive: event.violatedDirective, blockedURI: event.blockedURI, sourceFile: event.sourceFile
          }));
          window.__zeroCspListenerInstalled = true;
        }
        const main = document.querySelector("main");
        return {
          title: document.title,
          width: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          mainVisible: Boolean(main && main.getClientRects().length),
          csp: window.__zeroCspViolations,
          selectsVisible: [...document.querySelectorAll("select")].filter(el => !el.closest("[hidden]"))
            .every(el => el.getClientRects().length > 0 && getComputedStyle(el).display !== "none")
        };
      });
      console.log(JSON.stringify({ browser: "Safari", viewport: size, route, result }));
      assert.ok(result.mainVisible, label + " main content must be visible");
      assert.ok(result.scrollWidth <= result.width + 1, label + " horizontal overflow");
      assert.ok(result.selectsVisible, label + " native select not visible");
      assert.deepEqual(result.csp, [], label + " CSP runtime violations");
    }
  }
  console.log("PASS native Safari desktop route/layout/CSP smoke.");
} finally {
  await driver.quit();
}
