import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const routerWorkflow = readFileSync(new URL("../.github/workflows/router-tests.yml", import.meta.url), "utf8");
const browserWorkflow = readFileSync(new URL("../.github/workflows/browser-qa.yml", import.meta.url), "utf8");

test("native Safari WebDriver is enabled non-interactively before session creation", () => {
  const start = browserWorkflow.indexOf("  safari-native-qa:");
  const end = browserWorkflow.indexOf("\n  android-emulator-qa:", start);
  assert.ok(start >= 0 && end > start);
  const safariJob = browserWorkflow.slice(start, end);
  assert.ok(safariJob.includes("sudo -n /usr/bin/safaridriver --enable"));
  assert.ok(safariJob.includes("defaults write com.apple.Safari AllowRemoteAutomation -bool true"));
  assert.ok(safariJob.indexOf("safaridriver --enable") < safariJob.indexOf("node tests/safari-native-qa.mjs"));
  assert.doesNotMatch(safariJob, /sudo(?! -n)/);
});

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

test("transitive WebSocket dependency is pinned to a published patched release", () => {
  assert.equal(pkg.overrides.ws, "8.23.3");
});

test("ZAP baseline uses the supported legacy mode with diagnostics when AF summary output is unavailable", () => {
  const start = browserWorkflow.indexOf("  zap-baseline-dast:");
  const zapJob = browserWorkflow.slice(start).split(/\n(?=  [a-z0-9_-]+:\s*$)/)[0];
  assert.ok(zapJob.includes('cmd_options: "-m 2 --autooff -d"'));
  assert.ok(zapJob.includes("fail_action: false"));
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

test("Browser QA waits for the current Image and drag-reorder Video Preview assets", () => {
  for (const marker of [
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/editor.html"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/video-editor.html"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/video-timeline.mjs"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/video-timeline-core.mjs"',
    'curl --silent --show-error --fail --location --max-redirs 5 --max-time 15 "$ZERO_PREVIEW_URL/studio.css"',
    'grep -Fq \'id="cropX"\' /tmp/zero-editor.html',
    'grep -Fq \'id="clippingOverlay"\' /tmp/zero-editor.html',
    'grep -Fq \'id="sampleColor"\' /tmp/zero-editor.html',
    'grep -Fq \'id="sampleColorReadout"\' /tmp/zero-editor.html',
    'grep -Fq \'.video-clip-select{display:block;flex:1 1 calc(100% - 38px);min-width:0;width:calc(100% - 38px);max-width:calc(100% - 38px);margin-bottom:5px;\' /tmp/zero-studio.css',
    'grep -Fq \'Alt+ArrowUp Alt+ArrowDown\' /tmp/zero-video-editor.html',
    'grep -Fq \'timeline.move(selectedId, offset)\' /tmp/zero-video-timeline.mjs',
    'grep -Fq \'className = "video-clip-drag"\' /tmp/zero-video-timeline.mjs',
    'grep -Fq \'calculateTimelineDropIndex\' /tmp/zero-video-timeline.mjs',
    'grep -Fq \'.editor-field input[type=color]{display:block;width:100%;min-height:38px\' /tmp/zero-studio.css',
    'grep -Fq \'id="jpegBackground"\' /tmp/zero-editor.html',
    "targetContext.fillStyle=backgroundColor",
    "MAX_PREVIEW_EDGE=2048",
    'grep -Fq \'id="timeline"\' /tmp/zero-video-editor.html',
    'grep -Fq \'canvas.captureStream(frameRate)\' /tmp/zero-video-timeline.mjs',
    'grep -Fq \'export class VideoTimeline\' /tmp/zero-video-timeline-core.mjs',
    "PR Preview did not serve the expected Image/Video revision"
  ]) assert.ok(browserWorkflow.includes(marker), "Browser QA must wait for " + marker);
});

test("Android emulator installs the Ubuntu PulseAudio runtime dependency", () => {
  assert.ok(browserWorkflow.includes("sudo apt-get install -y libpulse0"));
  assert.equal(browserWorkflow.includes("libpulse0t64"), false);
});

test("Cloudflare Preview smoke checks Image and multi-clip Video assets", () => {
  const imagePage=readFileSync(new URL("../web/cloudflare/editor.html",import.meta.url),"utf8");
  for(const marker of [
    'id="cropX"','id="cropY"','id="clippingOverlay"','Tampilkan overlay clipping','id="jpegBackground"','id="jpegBackgroundField"','id="resetColor"','id="resetComposition"','id="autoTone"','function calculateAutoTone(imageData)',
    'id="hue"','id="warmth"','hue-rotate','sepia','MAX_PREVIEW_EDGE=2048',
    'function currentEditState(){return {brightness:Number(document.getElementById("brightness").value)',
    "function syncCropPositionControls(geometry)","cropOffsetX*scaleX",
    'option value="custom">Kustom · Sisi terpanjang',"function getExportDimensions()",
    "function drawEditedImage("
  ]) assert.ok(imagePage.includes(marker),"Image editor must contain "+marker);
  const videoPage=readFileSync(new URL("../web/cloudflare/video-editor.html",import.meta.url),"utf8");
  for(const marker of ['id="timeline"','id="clipList"','id="addClip"','id="startExact"','id="endExact"',
    'id="splitAtPlayhead"','id="playbackRate"','Alt+ArrowUp Alt+ArrowDown','id="fadeIn"','id="fadeOut"','id="toggleClipMute"','id="exportFrameRate"','Fade-in audio','Fade-out audio']) {
    assert.ok(videoPage.includes(marker),"Video editor must contain "+marker);
  }
  const videoModule=readFileSync(new URL("../web/cloudflare/video-timeline.mjs",import.meta.url),"utf8");
  for(const marker of [
    "function nextTimelineClip","function primeClipAudio(clip)",
    "if (volume === 0 || exportAudioEnabled) gainNode.gain.setValueAtTime(volume, now)",
    "function scheduleClipAudio(clip, sourceTime = video.currentTime, { preserveCurrentValue = false } = {})",
    "if (!preserveCurrentValue) gain.cancelScheduledValues(now)",
    "scheduleClipAudio(clip, video.currentTime, { preserveCurrentValue: true })",
    "const { points, durationSeconds, volume } = buildAudioFadeAutomation(clip, sourceTime)",
    "const curveStart = now + 0.005","gain.setValueAtTime(points[0].gain, curveStart)","gain.linearRampToValueAtTime(point.gain, time)",
    "function schedulePreviewAudio(clip, sourceTime)","function scheduleAudioOnPresentedFrame(clip)",
    "function scheduleExportAudioOnPlaying(clip)","scheduleExportAudioOnPlaying(activeExportClip)",
    "function duplicateTimelineClip(clipId)","timeline.duplicate(clipId)","timeline.move(selectedId, offset)",
    "video.requestVideoFrameCallback","metadata?.mediaTime","gainNode.gain.setTargetAtTime(volume, now, 0.02)",
    "function splitSelectedAtPlayhead()","function releaseSourceUrl(url)","timeline.split(clip.id, playhead)",
    "timeline.setPlaybackRate","clip.playbackRate","timeline.totalDuration()","timeline.snapshot()",
    "canvas.captureStream(frameRate)","new MediaRecorder(videoStream, { mimeType: mime })",
    "sanitizeVideoExportFilename","validateVideoExportFrameRate","validateVideoFile(file, MAX_VIDEO_BYTES)"
  ]) assert.ok(videoModule.includes(marker),"multi-clip Video Studio module must contain "+marker);
  const videoCore=readFileSync(new URL("../web/cloudflare/video-timeline-core.mjs",import.meta.url),"utf8");
  assert.ok(videoCore.includes("duplicate(id)"));
  assert.ok(videoCore.includes("export function validateVideoExportFrameRate"));
  assert.ok(videoCore.includes("split(id, at)"));
  assert.ok(videoCore.includes("setPlaybackRate(id, playbackRate)"));
  assert.ok(videoCore.includes("setMuted(id, muted)"));
  assert.ok(videoCore.includes("ziro-video-timeline"), "invalid export names must fall back to the safe default base name");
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

test("Router Preview smoke gates current Image color reset and Video fade/duplicate assets", () => {
  for(const marker of [
    'id="hue"','id="resetColor"','id="resetComposition"','id="autoTone"','function calculateAutoTone(imageData)','id="centerCrop"','hue:Number(document.getElementById("hue").value)','hue-rotate',
    'id="fadeIn"','id="fadeOut"','id="toggleClipMute"','setAudioFades(id, fadeIn, fadeOut)','MAX_AUDIO_FADE_SECONDS',
    'const curveStart = now + 0.005','gain.setValueAtTime(points[0].gain, curveStart)','gain.linearRampToValueAtTime(point.gain, time)',
    'if (!preserveCurrentValue) gain.cancelScheduledValues(now)',
    'scheduleClipAudio(clip, video.currentTime, { preserveCurrentValue: true })','if (volume === 0 || exportAudioEnabled) gainNode.gain.setValueAtTime(volume, now)',
    'function schedulePreviewAudio(clip, sourceTime)','function scheduleAudioOnPresentedFrame(clip)',
    'function scheduleExportAudioOnPlaying(clip)','scheduleExportAudioOnPlaying(activeExportClip)',
    'function duplicateTimelineClip(clipId)','timeline.duplicate(clipId)',
    'duplicate(id)','function startRecorderSegment(recorder)','calculateTimelineExportDurationMs','video-clip-row{display:flex;flex-wrap:wrap',
    'recorder.resume()','video.requestVideoFrameCallback(checkFrame)'
  ]) assert.ok(routerWorkflow.includes(marker),"router Preview smoke must require "+marker);
});

test("Browser QA Preview gate follows the full-envelope fade scheduler and duplicate clip assets", () => {
  assert.match(browserWorkflow, /on:\s*pull_request:\s*branches:\s*\[main\]/,
    "Browser QA must run through pull-request validation");
  assert.doesNotMatch(browserWorkflow, /on:\s*push:/,
    "Browser QA must not duplicate the pull-request run with a feature-branch push run");
  assert.match(browserWorkflow, /concurrency:\s*group:\s*\$\{\{\s*github\.workflow\s*\}\}-\$\{\{\s*github\.event\.pull_request\.head\.ref\s*\|\|\s*github\.ref_name\s*\}\}\s*cancel-in-progress:\s*true/,
    "Browser QA must cancel superseded verification runs for the same branch");
  for (const marker of [
    'id="resetColor"','id="resetComposition"','id="autoTone"','function calculateAutoTone(imageData)','id="centerCrop"','id="fadeIn"','id="fadeOut"','id="toggleClipMute"',
    'function primeClipAudio(clip)','function scheduleAudioOnPresentedFrame(clip)',
    'function scheduleExportAudioOnPlaying(clip)','scheduleExportAudioOnPlaying(activeExportClip)',
    'function duplicateTimelineClip(clipId)','timeline.duplicate(clipId)',
    'video.requestVideoFrameCallback','metadata?.mediaTime','function startRecorderSegment(recorder)',
    'recorder.resume()','video.requestVideoFrameCallback(checkFrame)','const curveStart = now + 0.005','gain.setValueAtTime(points[0].gain, curveStart)','gain.linearRampToValueAtTime(point.gain, time)',
    'if (!preserveCurrentValue) gain.cancelScheduledValues(now)',
    'scheduleClipAudio(clip, video.currentTime, { preserveCurrentValue: true })','if (volume === 0 || exportAudioEnabled) gainNode.gain.setValueAtTime(volume, now)',
    'video-clip-row{display:flex;flex-wrap:wrap'
  ]) assert.ok(browserWorkflow.includes(marker),"Browser QA Preview gate must require "+marker);
});

