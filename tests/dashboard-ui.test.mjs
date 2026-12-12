import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../web/cloudflare/index.html", import.meta.url), "utf8");
const imageHtml = readFileSync(new URL("../web/cloudflare/editor.html", import.meta.url), "utf8");
const promptHtml = readFileSync(new URL("../web/cloudflare/prompt-studio.html", import.meta.url), "utf8");
const routerWorkflow = readFileSync(new URL("../.github/workflows/router-tests.yml", import.meta.url), "utf8");

test("studio dashboard exposes working local editors and prompt studio", () => {
  for (const path of ["editor.html", "video-editor.html", "prompt-studio.html"]) {
    assert.ok(html.includes('href="./' + path + '"'), "dashboard links to " + path);
  }
  assert.match(html, /Image studio/);
  assert.match(html, /Video studio/);
  assert.match(html, /Prompt studio/);
});

test("dashboard markup contains no literal escaped newlines", () => {
  assert.doesNotMatch(html, /\\n\s*</);
});

test("dashboard communicates actual disabled AI and upload state", () => {
  assert.match(html, /Cloud AI engine/);
  assert.match(html, /Private AI engine/);
  assert.match(html, /Server media upload/);
  assert.match(html, /Disabled/);
  assert.match(html, /No automatic uploads/);
  assert.match(html, /Rp0 mode/);
  assert.match(html, /AI generation/);
});

test("dashboard has responsive navigation and accessible page structure", () => {
  assert.match(html, /<nav class="nav"/);
  assert.match(html, /aria-label="Navigasi utama"/);
  assert.match(html, /@media\(max-width:680px\)/);
  assert.match(html, /<main class="main">/);
  assert.match(html, /repeat\(auto-fit,minmax\(220px,1fr\)\)/);
});


test("unified workspace shell exposes implemented tools and honest capability states", () => {
  const shell = readFileSync(new URL("../web/cloudflare/studio.html", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../web/cloudflare/studio.css", import.meta.url), "utf8");
  for (const path of ["./editor.html", "./video-editor.html", "./prompt-studio.html"]) {
    assert.ok(shell.includes('href="' + path + '"'), "workspace must link to " + path);
  }
  assert.match(shell, /LOKAL · TANPA UNGGAH OTOMATIS/);
  assert.match(shell, /AI generatif[\s\S]*Belum tersedia/);
  assert.match(shell, /Unggah ke server[\s\S]*Nonaktif/);
  assert.match(shell, /Media tetap di browser/);
  assert.match(shell, /beberapa klip[\s\S]*ekspor WebM/);
  assert.doesNotMatch(shell, /memotong satu klip|trim satu klip/i);
  assert.match(styles, /@media\s*\(max-width:\s*680px\)/);
  assert.match(styles, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(shell, /aria-label="Navigasi utama"/);
  assert.match(shell, /aria-current="page"/);
  for (const label of ["Beranda", "Image Studio", "Video Studio", "Prompt Studio", "Ringkasan klasik"]) {
    assert.ok(shell.includes('aria-label="' + label + '"'), "navigation must label " + label);
  }
});

test("workspace home provides clear tool cards and readable responsive navigation", () => {
  const shell = readFileSync(new URL("../web/cloudflare/studio.html", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../web/cloudflare/studio.css", import.meta.url), "utf8");
  assert.match(shell, /class="workspace-tools"/);
  assert.match(shell, /class="workspace-status"/);
  assert.equal((shell.match(/class="workspace-tool"/g) || []).length, 3);
  assert.doesNotMatch(shell, /class="canvas-stage"|Pilih titik awal/);
  assert.ok(styles.includes(".brand-copy,.nav-text{display:block}"), "tablet navigation keeps labels visible");
  assert.ok(styles.includes(".nav{display:flex;width:100%;gap:4px;overflow-x:auto"), "mobile navigation can scroll without hiding tool names");
  assert.ok(styles.includes(".workspace-tools{grid-template-columns:1fr;"), "tool cards stack on mobile");
});


test("all creative tools provide a consistent route back to the unified workspace", () => {
  const photo = readFileSync(new URL("../web/cloudflare/editor.html", import.meta.url), "utf8");
  const video = readFileSync(new URL("../web/cloudflare/video-editor.html", import.meta.url), "utf8");
  const prompt = readFileSync(new URL("../web/cloudflare/prompt-studio.html", import.meta.url), "utf8");
  assert.match(photo, /href="\.\/studio\.html"/);
  assert.match(video, /href="\.\/studio\.html"/);
  assert.match(prompt, /href="\.\/studio\.html"/);
});

test("creative studio controls use Indonesian labels while preserving English prompt output", () => {
  const photo = readFileSync(new URL("../web/cloudflare/editor.html", import.meta.url), "utf8");
  const video = readFileSync(new URL("../web/cloudflare/video-editor.html", import.meta.url), "utf8");
  const prompt = readFileSync(new URL("../web/cloudflare/prompt-studio.html", import.meta.url), "utf8");
  assert.match(photo, /<strong>Pratinjau<\/strong>/);
  assert.match(photo, /<h2>Impor & penyesuaian<\/h2>/);
  assert.match(video, /<strong>Pratinjau<\/strong>/);
  assert.match(video, /<label for="videoFile">Impor video<\/label>/);
  for (const label of ["Prompt gambar", "Prompt video", "Susun prompt", "Muat contoh", "Reset isian", "Salin prompt", "Salin semua"]) {
    assert.ok(prompt.includes(">" + label + "<"), "Prompt Studio exposes Bahasa Indonesia control: " + label);
  }
  assert.match(prompt, /Bahasa Inggris/);
  assert.match(prompt, /parts\.push\("High detail/);
  assert.match(prompt, /parts\.push\("Motion direction:/);
});

test("all local HTML asset and navigation references resolve inside the static workspace", async () => {
  const { readdirSync, existsSync } = await import("node:fs");
  const htmlDirectory = new URL("../web/cloudflare/", import.meta.url);
  const pageNames = readdirSync(htmlDirectory).filter((name) => name.endsWith(".html"));
  assert.ok(pageNames.length > 0, "static workspace contains HTML entry points");

  for (const pageName of pageNames) {
    const pageUrl = new URL(pageName, htmlDirectory);
    const page = readFileSync(pageUrl, "utf8");
    const pattern = /\b(href|src|poster)\s*=\s*["']([^"']+)["']/gi;
    for (const match of page.matchAll(pattern)) {
      const attribute = match[1].toLowerCase();
      const value = match[2].trim();
      if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("//")) continue;
      let target;
      try {
        target = new URL(value, pageUrl);
      } catch {
        assert.fail(pageName + " contains an invalid local " + attribute + " URL: " + value);
      }
      if (target.protocol !== "file:") continue;
      assert.ok(
        target.href.startsWith(htmlDirectory.href),
        pageName + " references a local path outside the static workspace: " + value
      );
      assert.ok(
        existsSync(target),
        pageName + " references a missing local asset: " + value
      );
    }
  }
});

test("static workspace pages keep unique IDs and valid explicit label targets", async () => {
  const { readdirSync } = await import("node:fs");
  const htmlDirectory = new URL("../web/cloudflare/", import.meta.url);
  const pageNames = readdirSync(htmlDirectory).filter((name) => name.endsWith(".html"));

  for (const pageName of pageNames) {
    const page = readFileSync(new URL(pageName, htmlDirectory), "utf8");
    const ids = [...page.matchAll(/\bid=["']([^"']+)["']/gi)].map((match) => match[1]);
    assert.equal(new Set(ids).size, ids.length, pageName + " must not contain duplicate IDs");

    for (const match of page.matchAll(/<label\b[^>]*\bfor=["']([^"']+)["']/gi)) {
      assert.ok(
        ids.includes(match[1]),
        pageName + " has a label pointing to a missing control: " + match[1]
      );
    }
  }
});

test("shared styles preserve the hidden attribute on explicitly displayed media elements", () => {
  const styles = readFileSync(new URL("../web/cloudflare/studio.css", import.meta.url), "utf8");
  assert.match(styles, /\.editor-canvas\{display:block/);
  assert.match(styles, /\.editor-video\{display:block/);
  assert.match(styles, /\.editor-field input\[type=color\]\{display:block;width:100%;min-height:38px/);
  assert.match(styles, /\[hidden\]\s*\{\s*display:\s*none\s*!important\s*;?\s*\}/);
});

test("Preview smoke checks the current Indonesian Prompt Studio status badge", () => {
  assert.match(imageHtml, /option value="custom">Kustom · Rasio sendiri/);
  assert.ok(routerWorkflow.includes("'option value=\"custom\">Kustom · Rasio sendiri'"),
    "Preview smoke keeps its custom crop marker aligned with the localized option");
  assert.doesNotMatch(routerWorkflow, /option value="custom">Custom · Rasio sendiri/);
  assert.match(promptHtml, /LOKAL · TANPA PANGGILAN AI/);
  assert.ok(routerWorkflow.includes("'LOKAL · TANPA PANGGILAN AI'"),
    "Preview smoke keeps its marker aligned with the visible Prompt Studio badge");
  assert.doesNotMatch(routerWorkflow, /LOCAL-ONLY · NO AI CALL/,
    "Preview smoke must not wait for an obsolete English label");
});
