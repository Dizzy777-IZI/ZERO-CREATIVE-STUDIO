import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const routerWorkflow = readFileSync(new URL("../.github/workflows/router-tests.yml", import.meta.url), "utf8");
const browserWorkflow = readFileSync(new URL("../.github/workflows/browser-qa.yml", import.meta.url), "utf8");

test("Cloudflare Worker config routes HTML through the hardened Worker while static assets bypass request quota", () => {
  for (const expected of [
    'name = "zero-creative-studio"',
    'main = "src/cloudflare/worker.js"',
    'previews = {}',
    '[assets]',
    'directory = "./web/cloudflare"',
    'binding = "ASSETS"',
    'run_worker_first = ["/", "/*.html", "/studio", "/editor", "/video-editor", "/prompt-studio"]'
  ]) assert.ok(wrangler.includes(expected), "wrangler.toml must contain " + expected);
  assert.equal(wrangler.includes("run_worker_first = true"), false,
    "static JS/CSS/image assets must not invoke the Worker unnecessarily");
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

test("Browser QA waits for the current Image and multi-clip Video Preview assets", () => {
  for (const marker of [
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/editor.html"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/video-editor.html"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/video-timeline.mjs"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/video-timeline-core.mjs"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/studio.css"',
    'grep -Fq \'id="cropX"\' /tmp/zero-editor.html',
    'grep -Fq \'.editor-field input[type=color]{display:block;width:100%;min-height:38px\' /tmp/zero-studio.css',
    'grep -Fq \'id="jpegBackground"\' /tmp/zero-editor.html',
    "targetContext.fillStyle=backgroundColor",
    "MAX_PREVIEW_EDGE=2048",
    'grep -Fq \'id="timeline"\' /tmp/zero-video-editor.html',
    'grep -Fq \'canvas.captureStream(30)\' /tmp/zero-video-timeline.mjs',
    'grep -Fq \'export class VideoTimeline\' /tmp/zero-video-timeline-core.mjs',
    "PR Preview did not serve the expected Image/Video revision"
  ]) assert.ok(browserWorkflow.includes(marker), "Browser QA must wait for " + marker);
});

test("Android emulator installs the Ubuntu PulseAudio runtime dependency", () => {
  assert.ok(browserWorkflow.includes("sudo apt-get install -y libpulse0"));
  assert.equal(browserWorkflow.includes("libpulse0t64"), false);
});

test("Cloudflare Preview smoke checks Image and multi-clip Video assets", () => {
  for (const marker of [
    'if(compareButton.getAttribute("aria-pressed")==="true"&&!render())return',
    'id="cropX"',
    'id="cropY"',
    'id="jpegBackground"',
    'id="jpegBackgroundField"',
    'id="hue"',
    'hue-rotate',
    'id="warmth"',
    'tahan tombol Backslash untuk melihat foto asli',
    'function currentEditState(){return {brightness:Number(document.getElementById("brightness").value),contrast:Number(document.getElementById("contrast").value),saturation:Number(document.getElementById("saturation").value),hue:Number(document.getElementById("hue").value),warmth:Number(document.getElementById("warmth").value),vignette:Number(document.getElementById("vignette").value)',
    'backgroundColor="#ffffff"',
    "targetContext.fillStyle=backgroundColor",
    "function syncCropPositionControls(geometry)",
    "cropOffsetX*scaleX",
    "File foto kosong dan tidak dapat diproses.",
    'id="exportSize"',
    'id="customExportSizeField"',
    'id="customExportEdge"',
    'option value="custom">Kustom · Sisi terpanjang',
    "function getExportDimensions()",
    "MAX_PREVIEW_EDGE=2048",
    "Pratinjau dibatasi hingga 2048 px untuk menghemat memori; ekspor tetap dirender dari gambar sumber.",
    "function drawEditedImage(",
    'sepia',
  ]) assert.ok(readFileSync(new URL("../web/cloudflare/editor.html", import.meta.url), "utf8").includes(marker), "Image editor must contain " + marker);
  const videoPage = readFileSync(new URL("../web/cloudflare/video-editor.html", import.meta.url), "utf8");
  for (const marker of ['id="timeline"', 'id="clipList"', 'id="addClip"', 'id="startExact"', 'id="endExact"', 'id="clipDuration"', 'id="splitAtPlayhead"', 'id="playbackRate"', 'Kecepatan klip terpilih', 'id="fadeIn"', 'id="fadeOut"', 'Fade-in audio', 'Fade-out audio']) {
    assert.ok(videoPage.includes(marker), "Video editor must contain " + marker);
  }
  const videoModule = readFileSync(new URL("../web/cloudflare/video-timeline.mjs", import.meta.url), "utf8");
  for (const marker of ["function nextTimelineClip", "gainNode.gain.setValueAtTime(0, now)", "function primeClipAudio(clip)", "const { points, durationSeconds, volume } = buildAudioFadeAutomation(clip, sourceTime)", "gain.setValueAtTime(points[0].gain, now)", "gain.linearRampToValueAtTime(point.gain, at)", "function schedulePreviewAudio(clip, sourceTime)", "function scheduleAudioOnPresentedFrame(clip)", "function applyExportAudioAtMediaTime(clip, sourceTime)", "applyExportAudioAtMediaTime(activeExportClip, mediaTime)", "buildAudioFadeAutomationWindow(clip, mediaTime, nextSourceTime)", "gain.linearRampToValueAtTime(point.gain, now + point.timeSeconds)", "const sourceStep = Math.min(remainingSource, Math.max(0, observedSourceStep))", "video.requestVideoFrameCallback", "Number.isFinite(video.currentTime)", "video.currentTime", "metadata?.mediaTime", "gainNode.gain.setTargetAtTime(volume, now, 0.02)", "function splitSelectedAtPlayhead()", "function releaseSourceUrl(url)", "timeline.split(clip.id, playhead)", "timeline.setPlaybackRate", "clip.playbackRate", "timeline.totalDuration()", "timeline.snapshot()", "canvas.captureStream(30)", "new MediaRecorder(videoStream, { mimeType: mime })", "ziro-video-timeline.webm", "validateVideoFile(file, MAX_VIDEO_BYTES)"]) {
    assert.ok(videoModule.includes(marker), "multi-clip Video Studio module must contain " + marker);
  }
  const videoCore = readFileSync(new URL("../web/cloudflare/video-timeline-core.mjs", import.meta.url), "utf8");
  assert.ok(videoCore.includes("split(id, at)"), "VideoTimeline core must support splitting a clip at the playhead");
  assert.ok(videoCore.includes("setPlaybackRate(id, playbackRate)"), "VideoTimeline core must store validated per-clip speed");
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
  assert.match(readme, /Video Studio \(beta\):[^\n]*\n- \*\*Prompt Studio:/);
});

test("Router Preview smoke gates current Image hue and Video audio fade assets", () => {
  for (const marker of [
    'id="hue"',
    'hue:Number(document.getElementById("hue").value)',
    'hue-rotate',
    'id="fadeIn"',
    'id="fadeOut"',
    'setAudioFades(id, fadeIn, fadeOut)',
    'MAX_AUDIO_FADE_SECONDS',
    'gain.setValueAtTime(points[0].gain, now)',
    'gain.linearRampToValueAtTime(point.gain, at)',
    'function schedulePreviewAudio(clip, sourceTime)',
    'function scheduleAudioOnPresentedFrame(clip)',
    'video.requestVideoFrameCallback',
    'metadata?.mediaTime',
    'function applyExportAudioAtMediaTime(clip, sourceTime)',
    'applyExportAudioAtMediaTime(activeExportClip, mediaTime)',
    'applyExportAudioAtMediaTime(activeExportClip, video.currentTime)',
    'buildAudioFadeAutomationWindow(clip, mediaTime, nextSourceTime)',
    'gain.linearRampToValueAtTime(point.gain, now + point.timeSeconds)',
    'const sourceStep = Math.min(remainingSource, Math.max(0, observedSourceStep))',
    'activeRecorder.start(250)',
    'activeRecorderDurationMs',
    'activeRecorder.resume()',
    'video.requestVideoFrameCallback(checkFrame)'
  ]) assert.ok(routerWorkflow.includes(marker), "router Preview smoke must require " + marker);
});

test("Browser QA Preview gate follows the active-export fade scheduler without cancelling queued branch runs", () => {
  assert.match(browserWorkflow, /on:\s*push:\s*branches:\s*\[feat\/zero-studio-workspace-shell\]\s*pull_request:\s*branches:\s*\[main\]/,
    "Browser QA must run on direct feature-branch pushes and PR updates");
  assert.match(browserWorkflow, /concurrency:\s*group:\s*\$\{\{\s*github\.workflow\s*\}\}-\$\{\{\s*github\.event\.pull_request\.head\.ref\s*\|\|\s*github\.ref_name\s*\}\}\s*cancel-in-progress:\s*false/,
    "Browser QA must preserve active and queued verification runs for a feature branch");
  for (const marker of [
    'id="hue"',
    'id="fadeIn"',
    'id="fadeOut"',
    'function primeClipAudio(clip)',
    'function scheduleAudioOnPresentedFrame(clip)',
    'video.requestVideoFrameCallback',
    'metadata?.mediaTime',
    'function applyExportAudioAtMediaTime(clip, sourceTime)',
    'applyExportAudioAtMediaTime(activeExportClip, mediaTime)',
    'applyExportAudioAtMediaTime(activeExportClip, video.currentTime)',
    'buildAudioFadeAutomationWindow(clip, mediaTime, nextSourceTime)',
    'gain.linearRampToValueAtTime(point.gain, now + point.timeSeconds)',
    'const sourceStep = Math.min(remainingSource, Math.max(0, observedSourceStep))',
    'activeRecorder.start(250)',
    'activeRecorder.resume()',
    'video.requestVideoFrameCallback(checkFrame)',
    'gain.linearRampToValueAtTime(point.gain, at)'
  ]) assert.ok(browserWorkflow.includes(marker), "Browser QA Preview gate must require " + marker);
});
