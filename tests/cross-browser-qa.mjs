import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const engines = { chromium, firefox, webkit };
const name = process.env.ZERO_BROWSER_ENGINE || "firefox";
const engine = engines[name];
if (!engine) throw new Error("Unsupported browser engine: " + name);
const base = (process.env.ZERO_PREVIEW_URL || "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const browser = await engine.launch({ headless: true });
const routes = ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"];
const failures = [];
try {
  const controlProbe = await browser.newPage();
  await controlProbe.setContent("<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; style-src 'self' 'nonce-probe'\"><style nonce=\"probe\">select,input[type=range]{appearance:none;-webkit-appearance:none}</style><main id=\"probe\"></main>");
  await controlProbe.evaluate(() => {
    window.__probeCsp = [];
    document.addEventListener("securitypolicyviolation", event => {
      window.__probeCsp.push({ directive: event.violatedDirective, blockedURI: event.blockedURI, lineNumber: event.lineNumber });
    });
    const select = document.createElement("select");
    const option = document.createElement("option");
    option.textContent = "One";
    select.append(option);
    const range = document.createElement("input");
    range.type = "range";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Button";
    document.querySelector("#probe").append(select, range, button);
  });
  await controlProbe.waitForTimeout(100);
  const nativeControlProbeViolations = await controlProbe.evaluate(() => window.__probeCsp ?? []);
  const webkitNativeSelectBaseline = nativeControlProbeViolations.filter(item =>
    item.directive === "style-src-attr" && item.blockedURI === "inline"
  ).length;
  console.log(JSON.stringify({ browser: name, check: "native-control-csp-probe", violations: nativeControlProbeViolations }));
  await controlProbe.close();
  for (const viewport of [{ width: 1366, height: 768 }, { width: 360, height: 800 }, { width: 390, height: 844 }]) {
    const mobile = viewport.width !== 1366;
    const context = await browser.newContext({
      viewport,
      isMobile: mobile && name !== "firefox",
      hasTouch: mobile && name !== "firefox",
      deviceScaleFactor: mobile ? 2 : 1
    });
    for (const route of routes) {
      const page = await context.newPage();
      const label = name + " " + viewport.width + "x" + viewport.height + " " + route;
      page.on("pageerror", error => failures.push(label + " pageerror: " + error.message));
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
      const response = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 45000 });
      assert.equal(response?.status(), 200, label + " should return HTTP 200");
      const responseHtml = await response.text();
      const rawStyleAttributes = [...responseHtml.matchAll(/\sstyle\s*=\\s*(["'])(.*?)\\1/gi)]
        .map(match => match[0].slice(0, 180));
      await page.locator("main").waitFor({ state: "visible", timeout: 15000 });
      const result = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        title: document.title,
        mainVisible: Boolean(document.querySelector("main")?.getClientRects().length),
        csp: window.__zeroCspViolations,
        inlineStyleNodes: [...document.querySelectorAll("[style]")].map(element => ({
          tag: element.tagName, id: element.id, className: element.className?.toString?.() || "",
          style: element.getAttribute("style")
        })),
        selectCount: document.querySelectorAll("select").length,
        visibleSelectsUsable: [...document.querySelectorAll("select")].filter(element => !element.closest("[hidden]"))
          .every(element => element.getClientRects().length > 0 && getComputedStyle(element).display !== "none")
      }));
      const nativeSelectQuirk = name === "webkit" && webkitNativeSelectBaseline > 0 &&
        result.csp.length === result.selectCount && result.csp.length > 0 &&
        result.csp.every(item => item.directive === "style-src-attr" && item.blockedURI === "inline" && !item.sourceFile) &&
        rawStyleAttributes.length === 0 && result.inlineStyleNodes.length === 0;
      console.log(JSON.stringify({ browser: name, viewport, route, rawStyleAttributes, nativeSelectQuirk, result }));
      assert.ok(result.mainVisible, label + " should expose visible main content");
      assert.ok(result.scrollWidth <= result.width + 1, label + " has horizontal overflow: " + JSON.stringify(result));
      assert.ok(result.visibleSelectsUsable, label + " has a select control without a visible layout box");
      if (result.csp.length && !nativeSelectQuirk) {
        assert.deepEqual(result.csp, [], label + " emitted unexpected CSP violations");
      }
      await page.close();
    }
    await context.close();
  }
  assert.deepEqual(failures, [], "Uncaught page errors: " + failures.join("; "));
  console.log("PASS " + name + " desktop/mobile-emulation route, layout, and CSP smoke tests.");
} finally {
  await browser.close();
}
