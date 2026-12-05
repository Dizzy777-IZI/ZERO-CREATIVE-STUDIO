import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";

const html = readFileSync(new URL("../web/cloudflare/video-editor.html", import.meta.url), "utf8");
function extractInlineScript(markup) {
  const opening = markup.indexOf("<script>");
  if (opening < 0) return null;
  const contentStart = opening + "<script>".length;
  const closing = markup.indexOf("</script>", contentStart);
  return closing < 0 ? null : markup.slice(contentStart, closing);
}

const script = extractInlineScript(html);

test("video editor keeps media local and enforces input size", () => {
  assert.match(html, /diproses langsung di browser/i);
  assert.match(html, /200\s*\*\s*1024\s*\*\s*1024/);
  assert.match(html, /URL\.createObjectURL/);
  assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|https?:\/\//i);
});

test("video editor trim sliders preserve decimal steps and export controls exist", () => {
  assert.match(html, /id="start" type="range" min="0" max="1" step="0\.01"/);
  assert.match(html, /id="end" type="range" min="0" max="1" step="0\.01"/);
  assert.match(html, /id="startExact" class="editor-select" type="number"/);
  assert.match(html, /id="endExact" class="editor-select" type="number"/);
  for (const id of ["videoFile", "preview", "start", "end", "startExact", "endExact", "clipDuration", "previewClip", "reset", "export"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /MediaRecorder/);
  assert.match(html, /ziro-video-clip\.webm/);
});

test("importing a replacement video clears the previous trim preview boundary", () => {
  assert.match(script, /const sequence=\+\+loadSequence;video\.pause\(\);video\.playbackRate=1;playbackRateSelect\.value="1";video\.ontimeupdate=null;video\.onloadedmetadata=null;video\.onerror=null;video\.removeAttribute\("src"\);video\.load\(\);releaseSource\(\);video\.hidden=true;empty\.hidden=false;controls\.hidden=true;/);
  assert.match(script, /if\(sequence!==loadSequence\|\|objectUrl!==url\)return/);
  assert.match(script, /function releaseSource\(\)/);
  assert.match(script, /if\(!file\.size\)\{say\("File video kosong dan tidak dapat diproses\."/);
  assert.match(script, /video\.hidden=false;empty\.hidden=true;controls\.hidden=false;clampRange\(\)/);
  assert.match(script, /video\.onerror=\(\)=>\{if\(sequence!==loadSequence\|\|objectUrl!==url\)return;video\.hidden=true;empty\.hidden=false;controls\.hidden=true;video\.onerror=null;video\.removeAttribute\("src"\);video\.load\(\);releaseSource\(\);fileInput\.value="";/);
});

function runVideoEditorImportFlow() {
  const ids = ["videoFile", "preview", "controls", "empty", "status", "start", "end", "startExact", "endExact", "clipDuration", "startValue", "endValue", "playbackRate", "setStartFromPlayhead", "setEndFromPlayhead", "export", "previewClip", "reset"];
  const elements = Object.fromEntries(ids.map((id) => [id, {
    id, hidden: false, disabled: false, value: "0", files: [], listeners: {},
    addEventListener(type, callback) { this.listeners[type] = callback; },
    removeAttribute(name) { delete this[name]; },
    load() { this.loadCalls = (this.loadCalls || 0) + 1; },
    pause() {},
    addEventListenerToMedia() {},
    removeEventListener() {}
  }]));
  const video = elements.preview;
  elements.playbackRate.value = "1";
  video.playbackRate = 1;
  video.duration = 0;
  video.currentTime = 0;
  video.addEventListener = () => {};
  video.removeEventListener = () => {};
  const revoked = [];
  const fakeURL = {
    createObjectURL(file) { return "blob:" + file.name; },
    revokeObjectURL(url) { revoked.push(url); }
  };
  const windowListeners = {};
  new Script(script).runInNewContext({
    document: { getElementById(id) { return elements[id]; } },
    URL: fakeURL,
    window: { addEventListener(type, callback) { windowListeners[type] = callback; } },
    setTimeout() {}
  });
  return { elements, revoked, windowListeners };
}

function runVideoEditorExportLockFlow({ startTime = 2, endTime = 5, currentTime = 0 } = {}) {
  const ids = ["videoFile", "preview", "controls", "empty", "status", "start", "end", "startExact", "endExact", "clipDuration", "startValue", "endValue", "playbackRate", "setStartFromPlayhead", "setEndFromPlayhead", "export", "previewClip", "reset"];
  const elements = Object.fromEntries(ids.map((id) => [id, {
    id, hidden: false, disabled: false, value: "0", files: [], listeners: {},
    addEventListener(type, callback) { this.listeners[type] = callback; },
    removeAttribute(name) { delete this[name]; },
    load() {}, pause() {}, play() { return Promise.resolve(); }
  }]));
  const video = elements.preview;
  elements.playbackRate.value = "1";
  video.playbackRate = 1;
  const mediaListeners = {};
  let captureStreamCalls = 0;
  video.duration = 10;
  video.currentTime = currentTime;
  video.controls = true;
  video.addEventListener = (type, callback) => { (mediaListeners[type] ||= []).push(callback); };
  video.removeEventListener = (type, callback) => {
    mediaListeners[type] = (mediaListeners[type] || []).filter((item) => item !== callback);
  };
  video.captureStream = () => {
    captureStreamCalls++;
    return { getTracks() { return [{ stop() {} }]; } };
  };
  elements.start.value = String(startTime);
  elements.end.value = String(endTime);
  elements.start.max = "10";
  elements.end.max = "10";
  elements.startExact.value = Number(startTime).toFixed(2);
  elements.endExact.value = Number(endTime).toFixed(2);

  class FakeMediaRecorder {
    static isTypeSupported() { return true; }
    constructor(stream, options) { this.stream = stream; this.options = options; this.state = "inactive"; }
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; }
  }

  const windowListeners = {};
  new Script(script).runInNewContext({
    document: { getElementById(id) { return elements[id]; } },
    URL: { revokeObjectURL() {} },
    window: { addEventListener(type, callback) { windowListeners[type] = callback; } },
    MediaRecorder: FakeMediaRecorder,
    performance: { now() { return 1000; } },
    setTimeout() { return 1; },
    clearTimeout() {}
  });
  return { elements, video, mediaListeners, windowListeners, get captureStreamCalls() { return captureStreamCalls; } };
}

test("replacing a video releases the old source and hides stale controls until metadata is ready", () => {
  const { elements, revoked } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.files = [{ name: "first.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  assert.equal(video.src, "blob:first.mp4");
  video.duration = 5;
  video.onloadedmetadata();
  assert.equal(video.hidden, false);
  assert.equal(elements.controls.hidden, false);

  input.files = [{ name: "second.webm", type: "video/webm", size: 200 }];
  input.listeners.change();
  assert.deepEqual(revoked, ["blob:first.mp4"]);
  assert.equal(video.src, "blob:second.webm");
  assert.equal(video.hidden, true, "old frame must not remain visible while replacement loads");
  assert.equal(elements.empty.hidden, false);
  assert.equal(elements.controls.hidden, true, "old trim range must not be usable for the new file");
  assert.equal(elements.status.textContent, "Memuat video secara lokal…");

  video.duration = 10;
  video.onloadedmetadata();
  assert.equal(video.hidden, false);
  assert.equal(elements.empty.hidden, true);
  assert.equal(elements.controls.hidden, false);
  assert.equal(elements.start.max, 10);
  assert.equal(elements.end.max, 10);
});

test("stale metadata and error events cannot change a newer video selection", () => {
  const { elements, revoked } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.files = [{ name: "first.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  const staleMetadata = video.onloadedmetadata;
  const staleError = video.onerror;

  input.files = [{ name: "second.webm", type: "video/webm", size: 200 }];
  input.listeners.change();
  const currentMetadata = video.onloadedmetadata;
  assert.deepEqual(revoked, ["blob:first.mp4"]);
  assert.equal(video.hidden, true);
  assert.equal(elements.controls.hidden, true);

  video.duration = 5;
  staleMetadata();
  staleError();
  assert.equal(video.src, "blob:second.webm", "stale callbacks must not replace the current source");
  assert.equal(video.hidden, true, "stale metadata must not reveal the previous frame");
  assert.equal(elements.controls.hidden, true, "stale metadata must not enable old trim controls");
  assert.equal(elements.status.textContent, "Memuat video secara lokal…", "stale errors must not overwrite current status");
  assert.deepEqual(revoked, ["blob:first.mp4"], "stale errors must not revoke the current object URL");

  video.duration = 10;
  currentMetadata();
  assert.equal(video.hidden, false);
  assert.equal(elements.controls.hidden, false);
  assert.equal(elements.start.max, 10);
  assert.equal(elements.end.max, 10);
});

test("video decode errors clear the failed source and allow selecting the same file again", () => {
  const { elements, revoked } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.value = "selected-file";
  input.files = [{ name: "unsupported-codec.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  assert.equal(video.src, "blob:unsupported-codec.mp4");
  assert.equal(video.loadCalls, 1, "initial import resets the previous media element");

  video.onerror();
  assert.deepEqual(revoked, ["blob:unsupported-codec.mp4"]);
  assert.equal(video.src, undefined, "failed Blob URL is removed from the media element");
  assert.equal(video.loadCalls, 2, "load() releases the failed media resource");
  assert.equal(input.value, "", "the same file can be selected again after failure");
  assert.equal(video.hidden, true);
  assert.equal(elements.empty.hidden, false);
  assert.equal(elements.controls.hidden, true);
  assert.equal(elements.status.textContent, "Browser tidak dapat membuka video ini atau codec tidak didukung.");
});

test("invalid video metadata releases the local object URL", () => {
  const { elements, revoked } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.value = "selected-file";
  input.files = [{ name: "invalid.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  video.duration = 0;
  video.onloadedmetadata();
  assert.deepEqual(revoked, ["blob:invalid.mp4"]);
  assert.equal(input.value, "", "the rejected file can be selected again");
  assert.equal(video.hidden, true);
  assert.equal(elements.empty.hidden, false);
  assert.equal(elements.controls.hidden, true);
  assert.equal(elements.status.textContent, "Durasi video terlalu singkat atau tidak dapat dibaca.");
  assert.equal(video.onerror, null);
});

test("precise trim fields synchronize with sliders and keep a non-empty bounded clip", () => {
  const { elements } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.files = [{ name: "precise.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  video.duration = 10;
  video.onloadedmetadata();

  elements.startExact.value = "2.35";
  elements.startExact.listeners.change();
  assert.equal(elements.start.value, "2.35");
  assert.equal(elements.startValue.textContent, "2.4");
  assert.equal(elements.clipDuration.textContent, "Durasi klip: 7.65 detik");

  elements.endExact.value = "12.00";
  elements.endExact.listeners.change();
  assert.equal(elements.end.value, "10", "exact input cannot exceed the loaded media duration");
  assert.equal(elements.clipDuration.textContent, "Durasi klip: 7.65 detik");

  elements.endExact.value = "2.35";
  elements.endExact.listeners.change();
  assert.equal(elements.start.value, "2.34", "end cannot collapse the clip to zero duration");
  assert.equal(elements.end.value, "2.35");
  assert.equal(elements.clipDuration.textContent, "Durasi klip: 0.01 detik");

  elements.end.value = "4.56";
  elements.end.listeners.input();
  assert.equal(elements.endExact.value, "4.56", "slider updates the exact numeric field");
  assert.equal(elements.clipDuration.textContent, "Durasi klip: 2.22 detik");

  elements.startExact.value = "";
  elements.startExact.listeners.change();
  assert.equal(elements.startExact.value, "2.34", "invalid empty input restores the last valid value");
  assert.match(elements.status.textContent, /angka yang valid/);
});

test("playhead buttons set precise trim points and keep the selected range valid", () => {
  const { elements } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.files = [{ name: "playhead.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  video.duration = 10;
  video.onloadedmetadata();

  video.currentTime = 1.237;
  elements.setStartFromPlayhead.listeners.click();
  assert.equal(elements.startExact.value, "1.24");
  assert.equal(elements.start.value, "1.24");
  assert.match(elements.status.textContent, /Titik mulai diatur/);

  video.currentTime = 2.789;
  elements.setEndFromPlayhead.listeners.click();
  assert.equal(elements.endExact.value, "2.79");
  assert.equal(elements.end.value, "2.79");
  assert.equal(elements.clipDuration.textContent, "Durasi klip: 1.55 detik");
  assert.match(elements.status.textContent, /Titik akhir diatur/);
});

test("video editor rejects clips shorter than the minimum trim precision", () => {
  const { elements, revoked } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.files = [{ name: "too-short.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  video.duration = 0.005;
  video.onloadedmetadata();
  assert.deepEqual(revoked, ["blob:too-short.mp4"]);
  assert.equal(video.hidden, true);
  assert.equal(elements.controls.hidden, true);
  assert.equal(elements.status.textContent, "Durasi video terlalu singkat atau tidak dapat dibaca.");
});

test("playback speed changes the local preview and resets when a new source is loaded", () => {
  const { elements } = runVideoEditorImportFlow();
  const input = elements.videoFile, video = elements.preview;
  input.files = [{ name: "speed-first.mp4", type: "video/mp4", size: 100 }];
  input.listeners.change();
  video.duration = 10;
  video.onloadedmetadata();

  elements.playbackRate.value = "1.5";
  elements.playbackRate.listeners.change();
  assert.equal(video.playbackRate, 1.5);
  assert.equal(elements.status.textContent, "Kecepatan 1,5× digunakan untuk pratinjau dan ekspor.");

  input.files = [{ name: "speed-second.webm", type: "video/webm", size: 100 }];
  input.listeners.change();
  assert.equal(elements.playbackRate.value, "1", "a replacement source starts at normal speed");
  assert.equal(video.playbackRate, 1, "a replacement source must not inherit the previous clip's rate");
});

test("video editor JavaScript parses", () => {
  assert.ok(script, "inline editor script exists");
  assert.doesNotThrow(() => new Script(script));
});

test("video export locks the source before awaiting seek and ignores duplicate export clicks", async () => {
  const flow = runVideoEditorExportLockFlow();
  const { elements, video, mediaListeners, windowListeners } = flow;
  elements.playbackRate.value = "1.5";
  elements.playbackRate.listeners.change();
  const firstExport = elements.export.listeners.click();

  assert.equal(elements.export.disabled, true);
  assert.equal(elements.videoFile.disabled, true, "source replacement is locked during the initial seek");
  assert.equal(elements.start.disabled, true);
  assert.equal(elements.end.disabled, true);
  assert.equal(elements.startExact.disabled, true);
  assert.equal(elements.endExact.disabled, true);
  assert.equal(elements.playbackRate.disabled, true, "playback speed cannot change after export begins");
  assert.equal(elements.setStartFromPlayhead.disabled, true);
  assert.equal(elements.setEndFromPlayhead.disabled, true);
  assert.equal(elements.previewClip.disabled, true);
  assert.equal(elements.reset.disabled, true);
  assert.equal(video.controls, false);
  assert.equal((mediaListeners.seeked || []).length, 1, "the first export is waiting for one seek");

  const duplicateExport = elements.export.listeners.click();
  await duplicateExport;
  assert.equal((mediaListeners.seeked || []).length, 1, "a second click cannot start another pending seek");

  mediaListeners.seeked[0]();
  await firstExport;
  assert.equal(flow.captureStreamCalls, 1, "only one recording stream is created");
  assert.equal(video.playbackRate, 1.5, "the selected playback speed remains active for the export stream");
  assert.equal(elements.export.disabled, true, "controls remain locked while recording");

  windowListeners.beforeunload();
  assert.equal(elements.export.disabled, false, "cleanup releases the export lock");
  assert.equal(elements.videoFile.disabled, false);
  assert.equal(elements.playbackRate.disabled, false, "playback speed is restored after export cleanup");
  assert.equal(video.controls, true);
});

test("a 0.01-second start boundary seeks instead of being mistaken for a no-op", async () => {
  const flow = runVideoEditorExportLockFlow({ startTime: 0.01, endTime: 1, currentTime: 0 });
  const pendingExport = flow.elements.export.listeners.click();
  assert.equal(flow.video.currentTime, 0.01, "a 10 ms trim start must seek from the initial zero position");
  assert.equal((flow.mediaListeners.seeked || []).length, 1, "the export waits for the requested boundary seek");
  flow.mediaListeners.seeked[0]();
  await pendingExport;
  assert.equal(flow.captureStreamCalls, 1);
});

test("seek listener handles no-op, timeout and failed seek", () => {
  assert.match(script, /function waitForSeek\(target\)/);
  assert.match(script, /const MAX_BYTES=200\*1024\*1024,SEEK_EPSILON_SECONDS=0\.001/);
  assert.match(script, /Math\.abs\(video\.currentTime-target\)<SEEK_EPSILON_SECONDS/);
  assert.ok(script.indexOf('video.addEventListener("seeked",onSeeked') < script.indexOf("video.currentTime=target"));
  assert.match(script, /Seek timeout/);
  assert.match(script, /Video gagal melakukan seek/);
});

test("recorder error does not unlock the editor before recorder stop", () => {
  const errorStart = script.indexOf("recorder.onerror=");
  const stopStart = script.indexOf("recorder.onstop=", errorStart);
  assert.ok(errorStart >= 0 && stopStart > errorStart);
  const errorHandler = script.slice(errorStart, stopStart);
  assert.match(errorHandler, /recorder\.stop\(\)/);
  assert.doesNotMatch(errorHandler, /catch\{\}cleanupExport\(\)/);
  assert.match(script, /let awaitingStop=false;[\s\S]*?if\(!awaitingStop\)cleanupExport\(\)/);
  assert.match(script, /function cleanupExport\(\)/);
  assert.match(script, /activeStream\.getTracks\(\)\.forEach/);
  assert.match(script, /chunks\.some\(chunk=>chunk\.size>0\)/);
  assert.match(script, /if\(!blob\.size\)/);
});

test("WebM duration helper inserts duration metadata using the stream timecode scale", async () => {
  const match = script.match(/async function addWebmDuration\(blob, durationMs\) \{[\s\S]*?\n\}/);
  assert.ok(match, "WebM duration helper exists");
  const sandbox = { Blob, Uint8Array, DataView, Number, Math };
  runInNewContext(match[0] + "\nglobalThis.addWebmDuration = addWebmDuration;", sandbox);

  // Minimal EBML Segment + Info containing TimecodeScale = 2,000,000 ns.
  const sample = new Blob([Uint8Array.from([
    0x18,0x53,0x80,0x67, 0x01,0xff,0xff,0xff,0xff,0xff,0xff,0xff,
    0x15,0x49,0xa9,0x66, 0x87,
    0x2a,0xd7,0xb1, 0x83, 0x1e,0x84,0x80
  ])], { type: "video/webm" });
  const output = await sandbox.addWebmDuration(sample, 1500);
  const bytes = new Uint8Array(await output.arrayBuffer());
  let durationIndex = -1;
  for (let i = 0; i <= bytes.length - 11; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89 && bytes[i + 2] === 0x88) {
      durationIndex = i;
      break;
    }
  }
  assert.ok(durationIndex >= 0, "Duration EBML element was added");
  assert.equal(new DataView(bytes.buffer).getFloat64(durationIndex + 3, false), 750);
  assert.equal(bytes[16], 0x92, "Info size was increased to include Duration");
});

test("WebM duration helper reads only a bounded header and keeps the media payload in Blob slices", async () => {
  const match = script.match(/async function addWebmDuration\(blob, durationMs\) \{[\s\S]*?\n\}/);
  assert.ok(match, "WebM duration helper exists");
  const sandbox = { Blob, Uint8Array, DataView, Number, Math };
  runInNewContext(match[0] + "\nglobalThis.addWebmDuration = addWebmDuration;", sandbox);
  const header = Uint8Array.from([
    0x18,0x53,0x80,0x67, 0x01,0xff,0xff,0xff,0xff,0xff,0xff,0xff,
    0x15,0x49,0xa9,0x66, 0x87,
    0x2a,0xd7,0xb1, 0x83, 0x1e,0x84,0x80
  ]);
  const source = new Blob([header, new Uint8Array(4 * 1024 * 1024)], { type: "video/webm" });
  const originalArrayBuffer = Blob.prototype.arrayBuffer;
  const reads = [];
  let output;
  try {
    Blob.prototype.arrayBuffer = function () {
      reads.push(this.size);
      return originalArrayBuffer.call(this);
    };
    output = await sandbox.addWebmDuration(source, 1500);
  } finally {
    Blob.prototype.arrayBuffer = originalArrayBuffer;
  }
  assert.deepEqual(reads, [1024 * 1024], "only the bounded metadata prefix is materialized");
  assert.equal(output.size, source.size + 11, "the large media payload is preserved with only the Duration element added");
  const prefix = new Uint8Array(await output.slice(0, 40).arrayBuffer());
  let durationIndex = -1;
  for (let i = 0; i <= prefix.length - 11; i++) {
    if (prefix[i] === 0x44 && prefix[i + 1] === 0x89 && prefix[i + 2] === 0x88) {
      durationIndex = i;
      break;
    }
  }
  assert.ok(durationIndex >= 0, "the output header contains the new Duration element");
  assert.equal(new Uint8Array(await output.slice(-16).arrayBuffer()).length, 16,
    "the tail remains readable after Blob-slice composition");
});

test("WebM duration helper replaces an existing Duration without changing file size", async () => {
  const match = script.match(/async function addWebmDuration\(blob, durationMs\) \{[\s\S]*?\n\}/);
  const sandbox = { Blob, Uint8Array, DataView, Number, Math };
  runInNewContext(match[0] + "\nglobalThis.addWebmDuration = addWebmDuration;", sandbox);
  const header = Uint8Array.from([
    0x18,0x53,0x80,0x67, 0x01,0xff,0xff,0xff,0xff,0xff,0xff,0xff,
    0x15,0x49,0xa9,0x66, 0x92,
    0x2a,0xd7,0xb1, 0x83, 0x1e,0x84,0x80,
    0x44,0x89,0x88, 0,0,0,0,0,0,0,0
  ]);
  const sample = new Blob([header, new Uint8Array(1024 * 1024)], { type: "video/webm" });
  const output = await sandbox.addWebmDuration(sample, 1500);
  assert.equal(output.size, sample.size, "replacing Duration does not grow the file");
  const bytes = new Uint8Array(await output.slice(0, 64).arrayBuffer());
  let durationIndex = -1;
  for (let i = 0; i <= bytes.length - 11; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89 && bytes[i + 2] === 0x88) {
      durationIndex = i;
      break;
    }
  }
  assert.ok(durationIndex >= 0);
  assert.equal(new DataView(bytes.buffer).getFloat64(durationIndex + 3, false), 750);
});

test("WebM helper leaves unrecognized blobs unchanged", async () => {
  const match = script.match(/async function addWebmDuration\(blob, durationMs\) \{[\s\S]*?\n\}/);
  const sandbox = { Blob, Uint8Array, DataView, Number, Math };
  runInNewContext(match[0] + "\nglobalThis.addWebmDuration = addWebmDuration;", sandbox);
  const source = new Blob([Uint8Array.from([1,2,3,4])], { type: "video/webm" });
  const output = await sandbox.addWebmDuration(source, 1200);
  assert.equal(output, source);
});

test("export cleanup revokes the recording stream and does not claim empty output succeeded", () => {
  assert.match(script, /activeStream=null/);
  assert.match(script, /track\.stop\(\)/);
  assert.match(script, /Ekspor gagal: browser tidak menghasilkan data video/);
  assert.match(script, /Ekspor selesai\. Metadata durasi WebM berhasil diperbarui/);
});

test("video editor uses the shared workspace shell and an accessible preview", () => {
  assert.match(html, /href="\.\/studio\.css"/);
  assert.match(html, /class="shell"/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /class="inspector video-editor-inspector"/);
  assert.match(html, /id="preview" class="editor-video" controls playsinline aria-label="Pratinjau video"/);
  assert.match(html, /id="playbackRate" class="editor-select"/);
  assert.match(html, /value="1.5">1,5×/);
  assert.match(html, /kecepatan yang dipilih memengaruhi durasi hasil/);
  assert.match(html, /class="skip-link"/);
});

test("video editor revokes the active source URL on page exit", () => {
  const { elements, revoked, windowListeners } = runVideoEditorImportFlow();
  const input = elements.videoFile;
  input.files = [{ name: "exit-test.mp4", type: "video/mp4", size: 128 }];
  input.listeners.change();
  assert.equal(elements.preview.src, "blob:exit-test.mp4");
  windowListeners.beforeunload();
  assert.deepEqual(revoked, ["blob:exit-test.mp4"]);
  assert.equal(elements.preview.src, undefined, "page exit detaches the media source before cleanup");
});
