import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Builder, Browser } from "selenium-webdriver";
import safari from "selenium-webdriver/safari.js";

const base = (process.env.ZERO_PREVIEW_URL || "https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev").replace(/\/+$/, "");
const routes = ["/", "/studio.html", "/editor.html", "/video-editor.html", "/prompt-studio.html"];
let driver;
let webDriverStartupError = null;
for (let attempt = 1; attempt <= 3 && !driver; attempt++) {
  try {
    // Warm the native browser before WebDriver asks Safari's Remote Web Inspector to attach.
    execFileSync("open", ["-a", "Safari"], { stdio: "ignore", timeout: 15000 });
    await new Promise(resolve => setTimeout(resolve, attempt === 1 ? 8000 : 12000));
    driver = await new Builder().forBrowser(Browser.SAFARI).setSafariOptions(new safari.Options()).build();
  } catch (error) {
    console.warn(`Safari WebDriver startup attempt ${attempt}/3 failed: ${error.message}`);
    if (attempt === 3) webDriverStartupError = error;
    else await new Promise(resolve => setTimeout(resolve, 10000));
  }
}

async function runAppleEventsFallback() {
  const script = [
    "on run argv",
    "  set targetUrl to item 1 of argv",
    "  set viewportWidth to (item 2 of argv) as integer",
    "  set viewportHeight to (item 3 of argv) as integer",
    "  tell application \"Safari\"",
    "    activate",
    "    if (count of windows) = 0 then make new document",
    "    set bounds of front window to {0, 0, viewportWidth, viewportHeight}",
    "    set URL of front document to targetUrl",
    "    repeat with attempt from 1 to 45",
    "      delay 1",
    "      try",
    "        set readyState to do JavaScript \"document.readyState\" in front document",
    "        if readyState is \"complete\" then exit repeat",
    "      end try",
    "    end repeat",
    "    set payload to do JavaScript \"JSON.stringify((function(){var main=document.querySelector('main');var selects=Array.prototype.slice.call(document.querySelectorAll('select'));var diagnostics={};try{var xhr=new XMLHttpRequest();xhr.open('GET',location.href,false);xhr.setRequestHeader('Cache-Control','no-cache');xhr.send(null);diagnostics={status:xhr.status,url:xhr.responseURL,contentType:xhr.getResponseHeader('content-type')||'',csp:xhr.getResponseHeader('content-security-policy')||''};}catch(error){diagnostics={error:String(error),url:location.href};}return {title:document.title,width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,mainVisible:!!(main&&main.getClientRects().length),selectsVisible:selects.every(function(el){return !!el.closest('[hidden]')||(el.getClientRects().length>0&&getComputedStyle(el).display!=='none');}),responseDiagnostics:diagnostics};})())\" in front document",
    "    return payload",
    "  end tell",
    "end run"
  ].join("\n");

  for (const size of [{ width: 1366, height: 768 }, { width: 1024, height: 768 }]) {
    for (const route of routes) {
      const label = `Safari Apple Events ${size.width}x${size.height} ${route}`;
      const output = execFileSync("osascript", [
        "-e", script, base + route, String(size.width), String(size.height)
      ], { encoding: "utf8", timeout: 60000 }).trim();
      const result = JSON.parse(output);
      console.log(JSON.stringify({ browser: "Safari", automation: "Apple Events fallback", viewport: size, route, result }));
      assert.ok(result.mainVisible, label + " main content must be visible");
      assert.ok(result.scrollWidth <= result.width + 1, label + " horizontal overflow");
      assert.ok(result.selectsVisible, label + " native select not visible");
      assert.equal(result.responseDiagnostics?.error, undefined, label + " GET diagnostic fetch failed");
      assert.equal(result.responseDiagnostics?.status, 200, label + " GET response status");
      assert.ok(result.responseDiagnostics?.contentType?.includes("text/html"), label + " GET content-type is not HTML");
      const cspHeader = result.responseDiagnostics?.csp || "";
      assert.ok(cspHeader.includes("style-src-attr 'none'"), label + " strict CSP header missing on GET response");
      assert.ok(cspHeader.includes("script-src 'self'"), label + " script-src policy missing");
      assert.ok(cspHeader.includes("nonce-"), label + " per-response script nonce missing");
      assert.ok(!cspHeader.includes("unsafe-inline"), label + " CSP must not allow unsafe-inline");
    }
  }
}

if (!driver) {
  console.warn("Safari WebDriver could not create a session; restarting Safari before the native Apple Events fallback.");
  try { execFileSync("pkill", ["-9", "-x", "Safari"], { stdio: "ignore" }); } catch {}
  await new Promise(resolve => setTimeout(resolve, 2000));
  execFileSync("open", ["-a", "Safari"], { stdio: "ignore", timeout: 15000 });
  await new Promise(resolve => setTimeout(resolve, 8000));
  try {
    await runAppleEventsFallback();
    console.log("PASS native Safari desktop route/layout/CSP smoke via Apple Events fallback; WebDriver session startup remains unavailable.");
  } catch (fallbackError) {
    throw new Error("Safari WebDriver startup failed: " + webDriverStartupError?.message +
      "; native Safari Apple Events fallback failed: " + fallbackError.message);
  }
} else {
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
          csp: document.querySelector("meta[http-equiv='Content-Security-Policy']")?.content || "",
          selectsVisible: [...document.querySelectorAll("select")].filter(el => !el.closest("[hidden]"))
            .every(el => el.getClientRects().length > 0 && getComputedStyle(el).display !== "none")
        };
      });
      console.log(JSON.stringify({ browser: "Safari", viewport: size, route, result }));
      assert.ok(result.mainVisible, label + " main content must be visible");
      assert.ok(result.scrollWidth <= result.width + 1, label + " horizontal overflow");
      assert.ok(result.selectsVisible, label + " native select not visible");
      const responseDiagnostics = await driver.executeAsyncScript(done => {
        fetch(location.href, { method: "GET", cache: "no-store", redirect: "follow" })
          .then(async response => {
            const headers = Object.fromEntries([...response.headers.entries()]);
            done({
              status: response.status,
              url: response.url,
              redirected: response.redirected,
              contentType: response.headers.get("content-type") || "",
              headers,
              csp: response.headers.get("content-security-policy") || ""
            });
          })
          .catch(error => done({ error: String(error), url: location.href }));
      });
      console.log(JSON.stringify({ browser: "Safari", viewport: size, route, responseDiagnostics }));
      assert.equal(responseDiagnostics.error, undefined, label + " GET diagnostic fetch failed");
      assert.equal(responseDiagnostics.status, 200, label + " GET response status");
      assert.ok(responseDiagnostics.contentType.includes("text/html"), label + " GET content-type is not HTML");
      const cspHeader = responseDiagnostics.csp;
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
}
