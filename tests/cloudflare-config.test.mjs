import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const routerWorkflow = readFileSync(new URL("../.github/workflows/router-tests.yml", import.meta.url), "utf8");
const browserWorkflow = readFileSync(new URL("../.github/workflows/browser-qa.yml", import.meta.url), "utf8");

test("Cloudflare Worker config serves static assets through the hardened Worker", () => {
  for (const expected of [
    'name = "zero-creative-studio"',
    'main = "src/cloudflare/worker.js"',
    'previews = {}',
    '[assets]',
    'directory = "./web/cloudflare"',
    'binding = "ASSETS"',
    'run_worker_first = true'
  ]) assert.ok(wrangler.includes(expected), "wrangler.toml must contain " + expected);
});

test("Cloudflare deploy and preview scripts use the pinned local Wrangler dependency", () => {
  assert.equal(pkg.scripts.test, "node --test");
  assert.equal(pkg.scripts.build, "wrangler deploy --dry-run");
  assert.equal(pkg.scripts.deploy, "wrangler deploy");
  assert.equal(pkg.scripts.preview, "wrangler preview");
  assert.equal(pkg.devDependencies.wrangler, "4.170.0");
  const minimum = pkg.devDependencies.wrangler.match(/\d+\.\d+\.\d+/)?.[0];
  assert.ok(minimum, "Wrangler dependency must declare a version");
  const [major, minor] = minimum.split(".").map(Number);
  assert.ok(major > 4 || (major === 4 && minor >= 135),
    "Worker Preview requires Wrangler 4.135.0 or newer");
  assert.equal(pkg.engines.node, ">=22.12.0");
});

test("Browser QA waits for the current Image and Video Preview assets", () => {
  for (const marker of [
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/editor.html"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/video-editor.html"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/studio.css"',
    'grep -Fq \'id="cropX"\' /tmp/zero-editor.html',
    'grep -Fq \'.editor-field input[type=color]{display:block;width:100%;min-height:38px\' /tmp/zero-studio.css',
    'grep -Fq \'id="jpegBackground"\' /tmp/zero-editor.html',
    "targetContext.fillStyle=backgroundColor",
    "MAX_PREVIEW_EDGE=2048",
    "const MAX_WEBM_HEADER_BYTES = 1024 * 1024;",
    "video.playbackRate=Number(playbackRateSelect.value)",
    "kecepatan yang dipilih memengaruhi durasi hasil",
    "Ekspor selesai. Metadata durasi WebM berhasil diperbarui.",
    "PR Preview did not serve the expected Image/Video revision"
  ]) assert.ok(browserWorkflow.includes(marker), "Browser QA must wait for " + marker);
});

test("Android emulator installs the Ubuntu PulseAudio runtime dependency", () => {
  assert.ok(browserWorkflow.includes("sudo apt-get install -y libpulse0"));
  assert.equal(browserWorkflow.includes("libpulse0t64"), false);
});

test("Cloudflare Preview smoke checks Image and Video media lifecycle regressions", () => {
  for (const marker of [
    'if(compareButton.getAttribute("aria-pressed")==="true"&&!render())return',
    'id="cropX"',
    'id="cropY"',
    'id="jpegBackground"',
    'id="jpegBackgroundField"',
    'backgroundColor="#ffffff"',
    "targetContext.fillStyle=backgroundColor",
    'id="playbackRate"',
    'PLAYBACK_RATES=["0.5","0.75","1","1.25","1.5","2"]',
    "kecepatan yang dipilih memengaruhi durasi hasil",
    "video.playbackRate=Number(playbackRateSelect.value)",
    "function syncCropPositionControls(geometry)",
    "cropOffsetX*scaleX",
    "File foto kosong dan tidak dapat diproses.",
    "loadSequence=0",
    "if(sequence!==loadSequence||objectUrl!==url)return",
    "function releaseSource()",
    "const MAX_WEBM_HEADER_BYTES = 1024 * 1024;",
    "blob.slice(0, scanLength).arrayBuffer()",
    "Ekspor selesai. Metadata durasi WebM berhasil diperbarui.",
    'id="exportSize"',
    "function getExportDimensions()",
    "MAX_PREVIEW_EDGE=2048",
    "Pratinjau dibatasi hingga 2048 px untuk menghemat memori; ekspor tetap dirender dari gambar sumber.",
    "function drawEditedImage(",
    'id="startExact"',
    'id="endExact"',
    'id="clipDuration"',
    "function applyExactRange(which)",
    'setRecording(true);say("Menyiapkan ekspor dan mengunci sumber video…");video.pause();await waitForSeek(from);',
    "Durasi video terlalu singkat atau tidak dapat dibaca.",
    'video.onerror=null;video.removeAttribute("src");video.load();releaseSource();fileInput.value="";'
  ]) assert.ok(routerWorkflow.includes(marker), "Preview smoke must check " + marker);
});

test("repository ignores Wrangler output and local environment secrets", () => {
  const gitignore = readFileSync(new URL("../.gitignore", import.meta.url), "utf8");
  for (const expected of [".wrangler/", ".dev.vars*", ".env.*", "!.env.example"]) {
    assert.ok(gitignore.includes(expected), ".gitignore must contain " + expected);
  }
});

test("README tool list uses real Markdown line breaks", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(readme.includes("\\n- **Prompt Studio:**"), false);
  assert.ok(readme.includes("Codec support depends on browser.\n- **Prompt Studio:**"));
});
