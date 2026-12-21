import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getEncodedAudioBounds } from "./helpers/ffprobe-audio.mjs";
import { ACCEPTED_VIDEO_TYPES, AUDIO_CAPTURE_TAIL_PADDING_MS, MAX_VIDEO_BYTES, VideoTimeline, buildAudioFadeAutomation, buildAudioFadeCurve, calculateTimelineExportDurationMs, calculateTimelineDropIndex, calculateVideoExportDimensions, validateVideoExportFrameRate, isLocalBlobUrl, probeVideoMetadata, sanitizeVideoExportFilename, validateVideoFile, formatClipVolumeDb } from "../web/cloudflare/video-timeline-core.mjs";

const html = readFileSync(new URL("../web/cloudflare/video-editor.html", import.meta.url), "utf8");
const editor = readFileSync(new URL("../web/cloudflare/video-timeline.mjs", import.meta.url), "utf8");
const browserQa = readFileSync(new URL("./browser-qa.mjs", import.meta.url), "utf8");

function clip(name, duration = 4) {
  const file = { name };
  return { file, name, url: `blob:https://ziro.test/${encodeURIComponent(name)}`, duration };
}

function fakeProbeVideo(duration = 2) {
  const listeners = new Map();
  return {
    duration,
    preload: "",
    muted: false,
    src: "",
    loadCalls: 0,
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    dispatch(type) { for (const callback of [...(listeners.get(type) || [])]) callback({ type }); },
    listenerCount(type) { return listeners.get(type)?.size || 0; },
    pause() { this.paused = true; },
    removeAttribute(name) { if (name === "src") this.src = ""; },
    load() { this.loadCalls += 1; }
  };
}


test("encoded WebM audio bounds use packet timestamps when stream duration is unavailable", () => {
  const bounds = getEncodedAudioBounds({
    streams: [{ codec_type: "audio", start_time: "N/A", duration: "N/A" }],
    format: { start_time: "0.000000", duration: "0.500000" },
    packets: [
      { pts_time: "0.000000", duration_time: "0.020000" },
      { pts_time: "0.020000", duration_time: "0.020000" },
      { pts_time: "0.480000", duration_time: "0.020000" }
    ]
  });
  assert.deepEqual(bounds, { start: 0, end: 0.5, duration: 0.5 });
});

test("encoded audio packet bounds retain the final packet even when the WebM duration is shorter", () => {
  const bounds = getEncodedAudioBounds({
    streams: [{ codec_type: "audio", start_time: "0.015000", duration: "N/A" }],
    format: { start_time: "0.000000", duration: "0.530000" },
    packets: [{ pts_time: "0.595000", duration_time: "0.020000" }]
  });
  assert.deepEqual(bounds, { start: 0.015, end: 0.615, duration: 0.6 });
});

test("encoded WebM audio bounds fall back to stream or container duration when packets are absent", () => {
  assert.deepEqual(getEncodedAudioBounds({
    streams: [{ codec_type: "audio", start_time: "0.025000", duration: "0.475000" }],
    format: { duration: "0.500000" }
  }), { start: 0.025, end: 0.5, duration: 0.475 });
  assert.deepEqual(getEncodedAudioBounds({
    streams: [{ codec_type: "audio", start_time: "N/A", duration: "N/A" }],
    format: { start_time: "0.000000", duration: "0.500000" }
  }), { start: 0, end: 0.5, duration: 0.5 });
});

test("encoded audio bounds reject missing audio streams and unusable timing", () => {
  assert.throws(() => getEncodedAudioBounds({ streams: [], format: { duration: "0.5" } }), TypeError);
  assert.throws(() => getEncodedAudioBounds({
    streams: [{ codec_type: "audio", start_time: "N/A", duration: "N/A" }],
    format: { start_time: "N/A", duration: "N/A" },
    packets: [{ pts_time: "N/A", duration_time: "N/A" }]
  }), RangeError);
});

test("video export dimensions cap the longest edge for portrait and landscape without upscaling", () => {
  assert.deepEqual(calculateVideoExportDimensions(3840, 2160, 1920),
    { width: 1920, height: 1080, scale: 0.5 });
  assert.deepEqual(calculateVideoExportDimensions(2160, 3840, 1920),
    { width: 1080, height: 1920, scale: 0.5 });
  assert.deepEqual(calculateVideoExportDimensions(3840, 2160, 1280),
    { width: 1280, height: 720, scale: 1 / 3 });
  assert.deepEqual(calculateVideoExportDimensions(640, 360, 1920),
    { width: 640, height: 360, scale: 1 }, "small sources must never be upscaled");
  assert.throws(() => calculateVideoExportDimensions(0, 1080, 1920), RangeError);
  assert.throws(() => calculateVideoExportDimensions(1920, 1080, 1080), RangeError);
});

test("video export frame-rate validation accepts only 24, 30, or 60 fps", () => {
  for (const frameRate of [24, 30, 60]) assert.equal(validateVideoExportFrameRate(frameRate), frameRate);
  for (const frameRate of [0, 23, 25, 29.97, 50, 120, NaN, Infinity, "30"]) {
    assert.throws(() => validateVideoExportFrameRate(frameRate), RangeError, String(frameRate));
  }
});

test("VideoTimeline moveTo repositions a clip absolutely while preserving the order of other clips", () => {
  const timeline = new VideoTimeline();
  const first = timeline.add(clip("move-first.webm"));
  const second = timeline.add(clip("move-second.webm"));
  const third = timeline.add(clip("move-third.webm"));
  const fourth = timeline.add(clip("move-fourth.webm"));
  assert.equal(timeline.moveTo(third.id, 0), true);
  assert.deepEqual(timeline.snapshot().map(item => item.id), [third.id, first.id, second.id, fourth.id]);
  assert.equal(timeline.moveTo(third.id, 3), true);
  assert.deepEqual(timeline.snapshot().map(item => item.id), [first.id, second.id, fourth.id, third.id]);
  assert.equal(timeline.moveTo(third.id, 3), false, "moving to the current index is a no-op");
  assert.equal(timeline.moveTo("missing", 0), false);
  for (const index of [-1, 4, 1.5, NaN, Infinity]) assert.equal(timeline.moveTo(third.id, index), false);
});

test("timeline drop index accounts for source removal and before/after targets", () => {
  assert.equal(calculateTimelineDropIndex(0, 2, false, 4), 1, "dropping before a later row compensates for source removal");
  assert.equal(calculateTimelineDropIndex(0, 2, true, 4), 2, "dropping after a later row lands after the target");
  assert.equal(calculateTimelineDropIndex(3, 0, false, 4), 0, "dropping before an earlier row moves to its index");
  assert.equal(calculateTimelineDropIndex(3, 0, true, 4), 1, "dropping after an earlier row lands immediately after it");
  assert.equal(calculateTimelineDropIndex(2, 2, false, 4), 2, "dropping on itself is a no-op");
  assert.equal(calculateTimelineDropIndex(2, 2, true, 4), 2, "dropping after itself is a no-op");
  for (const args of [[-1, 0, false, 4], [0, 4, false, 4], [0, 0, 0, 4], [0, 0, false, 0], [0, 0, false, 1.5]]) {
    assert.equal(calculateTimelineDropIndex(...args), -1, "invalid drag coordinates are rejected");
  }
});

test("Video Studio exposes, validates, and locks the selected export frame rate", () => {
  assert.match(html, /id="exportFrameRate"/);
  for (const value of ["24", "30", "60"]) assert.ok(html.includes(`<option value="${value}"`));
  assert.ok(editor.includes('validateVideoExportFrameRate(Number($("exportFrameRate").value))'));
  assert.ok(editor.includes("videoStream = canvas.captureStream(frameRate)"));
  assert.match(editor, /"exportFrameRate"/);
});

test("Video Studio exposes absolute timeline reorder shortcuts", () => {
  assert.match(html, /Alt\+Home Alt\+End/);
  assert.match(html, /Alt\+Home\/End/);
  assert.ok(editor.includes('key === "home" || key === "end"'));
  assert.ok(editor.includes("timeline.moveTo(selectedId, targetIndex)"));
});

test("Video Studio exposes accessible pointer drag-and-drop timeline reordering", () => {
  assert.match(html, /Seret pegangan ⋮⋮ untuk mengurutkan dengan mouse/);
  assert.ok(editor.includes('className = "video-clip-drag"'));
  assert.ok(editor.includes("dragHandle.draggable = true"));
  assert.ok(editor.includes('row.addEventListener("dragover"'));
  assert.ok(editor.includes('row.addEventListener("drop"'));
  assert.ok(editor.includes("calculateTimelineDropIndex(sourceIndex, targetIndex, afterTarget, timeline.clips.length)"));
  assert.ok(editor.includes("timeline.moveTo(sourceId, dropIndex)"));
});

test("Video Studio exposes adjacent clip selection shortcuts", () => {
  assert.match(html, /aria-keyshortcuts="[^"]*\[ \]"/);
  assert.match(html, /\[ untuk klip sebelumnya dan \] untuk klip berikutnya/);
  assert.ok(editor.includes('key === "[" || key === "]"'));
  assert.ok(editor.includes('selectClip(timeline.clips[nextIndex].id, true)'));
  assert.ok(editor.includes('key === "[" ? "Klip sebelumnya dipilih." : "Klip berikutnya dipilih."'));
});

test("Video Studio exposes and locks the selected export resolution", () => {
  assert.match(html, /id="exportResolution"/);
  assert.match(html, /option value="1920" selected/);
  assert.match(html, /option value="1280"/);
  assert.ok(editor.includes('calculateVideoExportDimensions(sourceWidth, sourceHeight, Number($("exportResolution").value))'));
  assert.match(editor, /"exportResolution"/);
});

test("Video Studio schedules a complete fade envelope on playback and supports clip duplication", () => {
  assert.ok(editor.includes("function scheduleExportAudioOnPlaying(clip)"));
  assert.ok(editor.includes("return scheduleClipAudio(clip, video.currentTime, { preserveCurrentValue: true })"));
  assert.ok(editor.includes("if (volume === 0 || exportAudioEnabled) gainNode.gain.setValueAtTime(volume, now)"));
  assert.ok(editor.includes("scheduleExportAudioOnPlaying(activeExportClip)"));
  assert.doesNotMatch(editor,/applyExportAudioAtMediaTime|buildAudioFadeAutomationWindow/);
  assert.ok(editor.includes("function duplicateTimelineClip(clipId)"));
  assert.ok(editor.includes("timeline.duplicate(clipId)"));
  assert.ok(editor.includes('textContent = "Duplikat"'));
  assert.ok(editor.includes("row.append(dragHandle, select, up, down, duplicate, remove)"));
  assert.ok(html.includes('id="fadeIn"')&&html.includes('id="fadeOut"'));
});

test("per-clip volume gain is displayed in decibels without changing stored volume", () => {
  assert.equal(formatClipVolumeDb(1), "0.0 dB");
  assert.equal(formatClipVolumeDb(0.5), "-6.0 dB");
  assert.equal(formatClipVolumeDb(0.25), "-12.0 dB");
  assert.equal(formatClipVolumeDb(0), "−∞ dB");
  assert.equal(formatClipVolumeDb(0.75, true), "−∞ dB");
  assert.throws(() => formatClipVolumeDb(-0.1), RangeError);
  assert.throws(() => formatClipVolumeDb(1.1), RangeError);
  assert.throws(() => formatClipVolumeDb(0.5, "true"), TypeError);
  assert.match(html, /id="clipVolumeDb"/);
  assert.ok(editor.includes("formatClipVolumeDb(percent / 100, Boolean(clip.muted))"));
});

test("per-clip mute silences preview/export envelopes without overwriting the saved volume", () => {
  const timeline = new VideoTimeline();
  const source = timeline.add(clip("mute-scene.webm", 4));
  timeline.setVolume(source.id, 0.42);
  timeline.setAudioFades(source.id, 0.2, 0.2);
  assert.equal(source.muted, false, "new clips start unmuted");
  timeline.setMuted(source.id, true);
  assert.equal(source.muted, true);
  assert.equal(source.volume, 0.42, "muting must not overwrite the configured volume");
  assert.ok([...buildAudioFadeCurve(source).values].every(value => value === 0),
    "a muted clip must remain silent throughout its fade curve");
  assert.ok(buildAudioFadeAutomation(source).points.every(point => point.gain === 0),
    "export automation must remain silent while muted");
  const duplicate = timeline.duplicate(source.id);
  assert.equal(duplicate.muted, true, "duplicates preserve mute state");
  assert.equal(duplicate.volume, 0.42);
  timeline.setMuted(duplicate.id, false);
  assert.equal(duplicate.muted, false);
  assert.equal(duplicate.volume, 0.42, "unmuting restores the previously selected level");
  assert.equal(source.muted, true, "mute state remains isolated between clips");
  const split = timeline.split(duplicate.id, 2);
  assert.equal(split.first.muted, false);
  assert.equal(split.second.muted, false, "split segments inherit the source mute state");
  assert.throws(() => timeline.setMuted(source.id, "true"), TypeError);
  assert.throws(() => timeline.setMuted("missing", true), RangeError);
  assert.throws(() => buildAudioFadeCurve({ ...source, muted: "yes" }), RangeError,
    "invalid mute state must not be accepted by audio rendering");
});

test("Video Studio exposes a selected-clip mute control and keeps the stored volume level", () => {
  assert.match(html, /id="toggleClipMute"/);
  assert.ok(editor.includes("timeline.setMuted(clip.id, !clip.muted)"));
  assert.ok(editor.includes('muteButton.setAttribute("aria-pressed", String(Boolean(clip.muted)))'));
  assert.ok(editor.includes('clip.muted === true ? 0 :'));
  assert.ok(editor.includes('clip.muted ? "MUTE · tersimpan "'));
});

test("timeline duplicates a clip after its source and preserves local media and edit settings", () => {
  const timeline=new VideoTimeline();
  const source=timeline.add(clip("scene.webm",5));
  timeline.trim(source.id,0.25,3.75);
  timeline.setVolume(source.id,0.42);
  timeline.setPlaybackRate(source.id,1.5);
  timeline.setAudioFades(source.id,0.25,0.5);
  const duplicate=timeline.duplicate(source.id);
  assert.notEqual(duplicate.id,source.id);
  assert.equal(duplicate.name,"scene.webm (salinan)");
  assert.equal(duplicate.file,source.file);
  assert.equal(duplicate.url,source.url);
  assert.deepEqual([duplicate.start,duplicate.end,duplicate.volume,duplicate.playbackRate,duplicate.fadeIn,duplicate.fadeOut],
    [source.start,source.end,source.volume,source.playbackRate,source.fadeIn,source.fadeOut]);
  assert.deepEqual(timeline.clips.map(item=>item.id),[source.id,duplicate.id]);
  timeline.setVolume(duplicate.id,0.2);
  assert.equal(source.volume,0.42);
  assert.equal(timeline.remove(source.id),source);
  assert.equal(timeline.clips[0],duplicate);
  assert.throws(()=>timeline.duplicate("missing"),RangeError);
});

test("video export suspends the Web Audio clock whenever MediaRecorder pauses between clips", () => {
  const recorderPause = editor.indexOf('recorder.pause();');
  const audioSuspend = editor.indexOf('await audioContext.suspend()', recorderPause);
  const metadata = editor.indexOf('await waitForMetadata(clip)', audioSuspend);
  const seek = editor.indexOf('await seekVideo(clip.start)', metadata);
  const audioResume = editor.indexOf('await audioContext.resume()', seek);
  const prime = editor.indexOf('if (includeAudio) primeClipAudio(clip)', audioResume);
  const play = editor.indexOf('await Promise.race([video.play(), recorderFailure])', prime);
  assert.ok(recorderPause >= 0 && audioSuspend > recorderPause,
    "the AudioContext clock must suspend after the recorder pauses");
  assert.ok(metadata > audioSuspend && seek > metadata && audioResume > seek && prime > audioResume && play > prime,
    "the AudioContext must resume after media preparation and before the next clip starts");
  assert.match(editor, /if \(includeAudio && audioContext\?\.state === "running"\) await audioContext\.suspend\(\)/);
  assert.match(editor, /if \(includeAudio && audioContext\?\.state === "suspended"\) await audioContext\.resume\(\)/);
});

test("timeline rejects non-local or non-Blob media URLs before storing a clip", () => {
  const timeline = new VideoTimeline();
  for (const url of ["https://example.com/video.mp4", "javascript:alert(1)", "data:video/mp4;base64,AAAA", "", null, 7]) {
    assert.throws(() => timeline.add({ ...clip("unsafe.webm"), url }), TypeError, String(url));
  }
  assert.equal(timeline.clips.length, 0, "rejected sources must not mutate the timeline");
  assert.equal(timeline.add(clip("local.webm")).url, "blob:https://ziro.test/local.webm");
});

test("timeline adds clips in order and reports the sum of their trimmed durations", () => {
  const timeline = new VideoTimeline();
  const first = timeline.add(clip("intro.webm", 4));
  const second = timeline.add(clip("scene.webm", 7));
  timeline.trim(first.id, 0.25, 1.75);
  timeline.trim(second.id, 2, 5.5);
  assert.deepEqual(timeline.snapshot().map(item => item.name), ["intro.webm", "scene.webm"]);
  assert.equal(timeline.totalDuration(), 5);
  assert.equal(timeline.totalDuration(0, 2), 2.5);
});

test("playback rate is stored per clip, affects timeline duration, and survives split", () => {
  const timeline = new VideoTimeline();
  const first = timeline.add(clip("slow-scene.webm", 4));
  const second = timeline.add(clip("fast-scene.webm", 6));
  timeline.trim(first.id, 0, 2);
  timeline.trim(second.id, 0, 3);
  assert.equal(first.playbackRate, 1);
  assert.equal(second.playbackRate, 1);
  timeline.setPlaybackRate(first.id, 2);
  timeline.setPlaybackRate(second.id, 0.5);
  assert.equal(timeline.totalDuration(), 7, "each clip contributes its own speed-adjusted duration");
  assert.equal(timeline.totalDuration(0, 2), 2.5, "the explicit legacy override remains supported");
  const split = timeline.split(first.id, 1);
  assert.equal(split.first.playbackRate, 2);
  assert.equal(split.second.playbackRate, 2, "split segments inherit their source clip speed");
  assert.equal(timeline.totalDuration(), 7, "splitting preserves effective timeline duration");
  const snapshot = timeline.snapshot();
  snapshot[0].playbackRate = 1;
  assert.equal(split.first.playbackRate, 2, "snapshot edits cannot mutate clip speed");
  for (const invalid of [0, 0.25, 1.1, 2.5, NaN, Infinity, "1.5"]) {
    assert.throws(() => timeline.setPlaybackRate(first.id, invalid), RangeError);
  }
  assert.throws(() => timeline.setPlaybackRate("missing", 1), RangeError);
  const replacement = timeline.replace(second.id, clip("replacement-speed.webm")).replacement;
  assert.equal(replacement.playbackRate, 1, "replacing a clip resets playback speed to normal");
});

test("timeline supports reorder, remove, and replacement while preserving stable clip identity", () => {
  const timeline = new VideoTimeline();
  const first = timeline.add(clip("first.webm"));
  const second = timeline.add(clip("second.webm"));
  const third = timeline.add(clip("third.webm"));
  assert.equal(timeline.move(third.id, -1), true);
  assert.deepEqual(timeline.snapshot().map(item => item.name), ["first.webm", "third.webm", "second.webm"]);
  assert.equal(timeline.move(first.id, -1), false);
  const { previous, replacement } = timeline.replace(third.id, clip("replacement.webm", 8));
  assert.equal(previous.url, "blob:https://ziro.test/third.webm");
  assert.equal(replacement.id, third.id);
  assert.deepEqual(timeline.snapshot().map(item => item.name), ["first.webm", "replacement.webm", "second.webm"]);
  assert.equal(timeline.remove(first.id).name, "first.webm");
  assert.equal(timeline.remove("missing"), null);
});

test("trim boundaries reject empty, reversed, non-finite, and out-of-source ranges", () => {
  const timeline = new VideoTimeline();
  const item = timeline.add(clip("trim.webm", 3.5));
  for (const range of [[0, 0], [2, 1], [-0.1, 1], [-0.004, 1], [0, 3.51], [0, 3.504], [NaN, 1], [0, Infinity]]) {
    assert.throws(() => timeline.trim(item.id, ...range), RangeError);
  }
  assert.equal(timeline.trim(item.id, 0.01, 3.5).end, 3.5);
  assert.throws(() => timeline.add(clip("tiny.webm", 0.009)), TypeError);
});


test("local media URLs must be browser-generated blob URLs bound to the expected origin", () => {
  assert.equal(isLocalBlobUrl("blob:https://ziro.test/asset", "https://ziro.test"), true);
  assert.equal(isLocalBlobUrl("blob:https://attacker.test/asset", "https://ziro.test"), false);
  assert.equal(isLocalBlobUrl("blob:null/opaque", "https://ziro.test"), false);
  assert.equal(isLocalBlobUrl("javascript:alert(1)", "https://ziro.test"), false);
  assert.equal(isLocalBlobUrl("data:video/mp4;base64,AAAA", "https://ziro.test"), false);
  assert.equal(isLocalBlobUrl(null, "https://ziro.test"), false);
});

test("metadata probing rejects a blob URL from another origin before assigning video.src", async () => {
  const revoked = [];
  const video = fakeProbeVideo(2);
  await assert.rejects(probeVideoMetadata({ name: "foreign.webm" }, {
    createObjectURL: () => "blob:https://attacker.test/foreign",
    revokeObjectURL: url => revoked.push(url),
    createVideo: () => video,
    expectedOrigin: "https://ziro.test"
  }), /origin yang valid/);
  assert.equal(video.src, "", "foreign-origin blob URLs must never reach the media element");
  assert.deepEqual(revoked, ["blob:https://attacker.test/foreign"]);
});

test("video metadata probing resolves valid local metadata and releases the temporary probe element", async () => {
  const video = fakeProbeVideo(2.75);
  const revoked = [];
  const cleared = [];
  const pending = probeVideoMetadata({ name: "local.webm" }, {
    createObjectURL: () => "blob:https://ziro.test/metadata-success",
    revokeObjectURL: url => revoked.push(url),
    createVideo: () => {
      queueMicrotask(() => video.dispatch("loadedmetadata"));
      return video;
    },
    setTimeoutFn: callback => { video.timeoutCallback = callback; return "probe-timer"; },
    clearTimeoutFn: timer => cleared.push(timer)
  });
  const result = await pending;
  assert.deepEqual(result, { url: "blob:https://ziro.test/metadata-success", duration: 2.75 });
  assert.equal(video.preload, "metadata");
  assert.equal(video.muted, true);
  assert.equal(video.src, "", "the probe element must release its temporary source");
  assert.equal(video.loadCalls, 1, "load resets the probe element after metadata is captured");
  assert.equal(video.listenerCount("loadedmetadata"), 0);
  assert.equal(video.listenerCount("error"), 0);
  assert.deepEqual(cleared, ["probe-timer"]);
  assert.deepEqual(revoked, [], "the successful URL remains owned by the timeline");
});

test("video metadata probing rejects non-blob URLs before assigning a media source", async () => {
  const revoked = [];
  await assert.rejects(probeVideoMetadata({ name: "untrusted.webm" }, {
    createObjectURL: () => "javascript:alert(1)",
    revokeObjectURL: url => revoked.push(url),
    createVideo: () => fakeProbeVideo(2)
  }), /URL blob lokal/);
  assert.deepEqual(revoked, ["javascript:alert(1)"]);
});

test("video metadata probing rejects media errors and revokes their local object URL", async () => {
  const video = fakeProbeVideo(2);
  const revoked = [];
  const pending = probeVideoMetadata({ name: "unsupported.webm" }, {
    createObjectURL: () => "blob:https://ziro.test/metadata-error",
    revokeObjectURL: url => revoked.push(url),
    createVideo: () => {
      queueMicrotask(() => video.dispatch("error"));
      return video;
    },
    setTimeoutFn: () => 1,
    clearTimeoutFn() {}
  });
  await assert.rejects(pending, /codec tidak didukung/);
  assert.deepEqual(revoked, ["blob:https://ziro.test/metadata-error"]);
  assert.equal(video.listenerCount("loadedmetadata"), 0);
  assert.equal(video.listenerCount("error"), 0);
});

test("video metadata probing has a bounded timeout and ignores late events", async () => {
  const video = fakeProbeVideo(4);
  const revoked = [];
  let timeoutCallback;
  const pending = probeVideoMetadata({ name: "stalled.webm" }, {
    createObjectURL: () => "blob:https://ziro.test/metadata-timeout",
    revokeObjectURL: url => revoked.push(url),
    createVideo: () => video,
    timeoutMs: 250,
    setTimeoutFn: callback => { timeoutCallback = callback; return 9; },
    clearTimeoutFn() {}
  });
  assert.equal(typeof timeoutCallback, "function");
  timeoutCallback();
  await assert.rejects(pending, /Timeout saat membaca metadata video/);
  video.dispatch("loadedmetadata");
  assert.deepEqual(revoked, ["blob:https://ziro.test/metadata-timeout"], "a late metadata event must not settle or revoke twice");
  assert.equal(video.listenerCount("loadedmetadata"), 0);
  assert.equal(video.listenerCount("error"), 0);
});

test("video metadata probing rejects unusable durations and releases URLs when setup throws", async () => {
  const shortVideo = fakeProbeVideo(0.005);
  const revoked = [];
  const shortPending = probeVideoMetadata({ name: "too-short.webm" }, {
    createObjectURL: () => "blob:https://ziro.test/short",
    revokeObjectURL: url => revoked.push(url),
    createVideo: () => {
      queueMicrotask(() => shortVideo.dispatch("loadedmetadata"));
      return shortVideo;
    },
    setTimeoutFn: () => 1,
    clearTimeoutFn() {}
  });
  await assert.rejects(shortPending, /Durasi video minimal 0,01 detik/);
  await assert.rejects(probeVideoMetadata({ name: "broken.webm" }, {
    createObjectURL: () => "blob:https://ziro.test/setup-failure",
    revokeObjectURL: url => revoked.push(url),
    createVideo: () => { throw new Error("video element unavailable"); },
    setTimeoutFn: () => 1,
    clearTimeoutFn() {}
  }), /video element unavailable/);
  assert.deepEqual(revoked, ["blob:https://ziro.test/short", "blob:https://ziro.test/setup-failure"]);
});

test("video import validates supported MIME types, non-empty content, and the 200 MB ceiling", () => {
  assert.deepEqual([...ACCEPTED_VIDEO_TYPES].sort(), ["video/mp4", "video/quicktime", "video/webm"]);
  assert.equal(MAX_VIDEO_BYTES, 200 * 1024 * 1024);
  assert.equal(validateVideoFile({ type: "video/webm", size: MAX_VIDEO_BYTES }), true);
  assert.throws(() => validateVideoFile({ type: "application/octet-stream", size: 20 }), /Format tidak didukung/);
  assert.throws(() => validateVideoFile({ type: "video/mp4", size: 0 }), /kosong/);
  assert.throws(() => validateVideoFile({ type: "video/mp4", size: MAX_VIDEO_BYTES + 1 }), /200 MB/);
  assert.throws(() => validateVideoFile({ type: "video/mp4", size: 1.5 }), /Ukuran file tidak valid/);
});

test("timeline splits a trimmed clip at the source playhead while preserving volume, identity, and duration", () => {
  const timeline = new VideoTimeline();
  const original = timeline.add(clip("scene.webm", 4));
  timeline.trim(original.id, 0.5, 3.5);
  timeline.setVolume(original.id, 0.4);
  const result = timeline.split(original.id, 2.234);
  assert.equal(result.first, original);
  assert.equal(result.first.id, original.id, "the first segment keeps the original stable identity");
  assert.equal(result.first.start, 0.5);
  assert.equal(result.first.end, 2.23);
  assert.equal(result.second.start, 2.23);
  assert.equal(result.second.end, 3.5);
  assert.equal(result.second.name, "scene.webm (bagian 2)");
  assert.notEqual(result.second.id, result.first.id);
  assert.equal(result.second.url, result.first.url, "both segments share one local source URL");
  assert.equal(result.second.file, result.first.file);
  assert.equal(result.second.volume, 0.4, "per-clip audio level is copied to the second segment");
  assert.deepEqual(timeline.snapshot().map(item => item.id), [result.first.id, result.second.id]);
  assert.equal(timeline.totalDuration(), 3, "splitting does not change total timeline duration");
  const snapshot = timeline.snapshot();
  snapshot[1].start = 0;
  assert.equal(result.second.start, 2.23, "snapshot edits cannot mutate the timeline");
});

test("timeline split rejects boundaries that leave less than one frame step and keeps the source unchanged", () => {
  const timeline = new VideoTimeline();
  const clipItem = timeline.add(clip("guard.webm", 2));
  timeline.trim(clipItem.id, 0.5, 1.5);
  const before = timeline.snapshot();
  for (const position of [NaN, Infinity, 0.5, 0.509, 1.491, 1.5]) {
    assert.throws(() => timeline.split(clipItem.id, position), RangeError);
  }
  assert.deepEqual(timeline.snapshot(), before);
  assert.equal(timeline.split(clipItem.id, 1.234).second.start, 1.23);
});

test("split controls are wired and shared source URLs are revoked only after the final segment is removed", () => {
  assert.match(html, /id="splitAtPlayhead"/);
  assert.match(editor, /function splitSelectedAtPlayhead\(\)/);
  assert.match(editor, /timeline\.split\(clip\.id, playhead\)/);
  assert.match(editor, /function releaseSourceUrl\(url\)[\s\S]*timeline\.clips\.some\(clip => clip\.url === url\)/);
  assert.match(editor, /releaseSourceUrl\(removed\.url\)/);
  assert.match(editor, /"splitAtPlayhead"\]/);
});

test("per-clip volume defaults to full, validates its range, and is isolated in snapshots", () => {
  const timeline = new VideoTimeline();
  const first = timeline.add(clip("quiet.webm"));
  assert.equal(first.volume, 1);
  timeline.setVolume(first.id, 0);
  assert.equal(first.volume, 0);
  timeline.setVolume(first.id, 0.35);
  assert.equal(first.volume, 0.35);
  const snapshot = timeline.snapshot();
  snapshot[0].volume = 1;
  assert.equal(first.volume, 0.35, "snapshot edits must not mutate the timeline");
  for (const invalid of [-0.01, 1.01, NaN, Infinity, "0.5"]) {
    assert.throws(() => timeline.setVolume(first.id, invalid), RangeError);
  }
  assert.throws(() => timeline.setVolume("missing", 0.5), RangeError);
  const replacement = timeline.replace(first.id, clip("replacement.webm")).replacement;
  assert.equal(replacement.volume, 1, "replacing a source resets its volume to the default");
});

test("per-clip volume uses native preview volume and a smoothed GainNode for preview/export", () => {
  assert.match(html, /id="clipVolume" type="range" min="0" max="100" step="1" value="100"/);
  assert.match(editor, /function applyClipVolume\(clip\)/);
  assert.match(editor, /video\.volume = volume/);
  assert.match(editor, /if \(volume === 0 \|\| exportAudioEnabled\) gainNode\.gain\.setValueAtTime\(volume, now\)/);
  assert.match(editor, /else gainNode\.gain\.setTargetAtTime\(volume, now, 0\.02\)/);
  assert.match(editor, /gainNode\.connect\(audioContext\.destination\)/);
  assert.match(editor, /gainNode\.connect\(audioDestination\)/);
  assert.match(editor, /timeline\.setVolume\(clip\.id, percent \/ 100\)/);
  assert.match(editor, /const clipVolumeControl = \$\("clipVolume"\);/);
  assert.match(editor, /if \(control\) control\.disabled = value/,
    "mixed Preview asset versions must not crash when an optional inspector control is absent");
  assert.match(editor, /if \(clipVolumeControl\) \{/,
    "volume event handlers must only bind when the inspector control exists");
  assert.match(editor, /for \(let clipIndex = 0; clipIndex < clips.length; clipIndex \+= 1\) \{[\s\S]*?activeExportClip = clip;\s*applyClipVolume\(clip\)/);
});

test("timeline snapshots are isolated and invalid reorder requests leave ordering untouched", () => {
  const timeline = new VideoTimeline();
  const first = timeline.add(clip("a.webm"));
  const second = timeline.add(clip("b.webm"));
  const snapshot = timeline.snapshot();
  snapshot[0].start = 2;
  assert.equal(timeline.clips[0].start, 0);
  for (const offset of [0, 1.5, NaN, Infinity]) assert.equal(timeline.move(first.id, offset), false);
  assert.deepEqual(timeline.snapshot().map(item => item.id), [first.id, second.id]);
  assert.throws(() => timeline.totalDuration(0, 0), RangeError);
  assert.throws(() => timeline.totalDuration(0, -1), RangeError);
});

test("preview and export traverse the same ordered trim snapshot and export real canvas media", () => {
  assert.match(editor, /timeline\.snapshot\(\)/, "export freezes the ordered edit decision before rendering");
  assert.match(editor, /function nextTimelineClip/);
  assert.match(editor, /video\.addEventListener\("play"/);
  assert.match(editor, /video\.addEventListener\("pause", cancelPendingAudioFrame\)/);
  assert.match(editor, /setTrimFromPlayhead/);
  assert.match(editor, /video\.currentTime >= clip\.end/);
  assert.match(editor, /await waitForMetadata\(clip\)[\s\S]*?await seekVideo\(clip\.start\)[\s\S]*?await Promise\.race\(\[video\.play\(\), recorderFailure\]\)/);
  assert.match(editor, /canvas\.captureStream\(frameRate\)/);
  assert.match(editor, /validateVideoExportFrameRate\(Number\(\$\("exportFrameRate"\)\.value\)\)/);
  assert.match(editor, /new MediaRecorder\(videoStream, \{ mimeType: mime \}\)/);
  assert.match(editor, /sanitizeVideoExportFilename\(\$\("exportFilename"\)\.value\)\}\.webm/);
  assert.match(editor, /drawImage\(video/);
  assert.match(editor, /gainNode\.connect\(audioDestination\)/);
  assert.match(editor, /Ekspor gagal dan berkas tidak dibuat/);
});

test("preview fades use presented frames and export schedules a complete envelope on playing", () => {
  assert.match(editor, /function scheduleAudioOnPresentedFrame\(clip\)/);
  assert.match(editor, /video\.requestVideoFrameCallback\(\(_, metadata\) =>/);
  assert.match(editor, /Number\.isFinite\(metadata\?\.mediaTime\) \? metadata\.mediaTime : video\.currentTime/);
  assert.match(editor, /scheduleClipAudio\(clip, sourceTime\)/);
  assert.match(editor, /const initialTime = video\.currentTime/);
  assert.match(editor, /performance\.now\(\) \+ 500/);
  assert.match(editor, /requestAnimationFrame\(poll\)/, "older browsers use a bounded currentTime-advance fallback");
  assert.match(editor, /function scheduleExportAudioOnPlaying\(clip\)/);
  assert.match(editor, /return scheduleClipAudio\(clip, video\.currentTime, \{ preserveCurrentValue: true \}\)/);
  assert.match(editor, /video\.addEventListener\("playing",[\s\S]*?scheduleExportAudioOnPlaying\(activeExportClip\)/,
    "export schedules one complete fade envelope from the live media clock when playback is ready");
  assert.doesNotMatch(editor, /applyExportAudioAtMediaTime|buildAudioFadeAutomationWindow/);
  assert.match(browserQa, /createMediaStreamDestination/);
  assert.match(browserQa, /__zeroDestinationSamples/);
  assert.match(browserQa, /destinationFadeOutAttenuationDb/);
  assert.match(browserQa, /recorderStartedBeforePlaying/);
  assert.match(browserQa, /aresample=48000:async=1,asetpts=PTS-STARTPTS/);
  assert.match(browserQa, /meanPcmDb\(/);
  assert.match(browserQa, /"-map", "0:a:0"/);
  assert.match(browserQa, /getEncodedAudioPacketCoverage/);
  assert.doesNotMatch(browserQa, /volumedetect|meanVolumeDbSeek/);
  const playHandlerStart = editor.indexOf('video.addEventListener("play"');
  const playingHandlerStart = editor.indexOf('video.addEventListener("playing"', playHandlerStart);
  assert.ok(playHandlerStart >= 0 && playingHandlerStart > playHandlerStart);
  assert.doesNotMatch(editor.slice(playHandlerStart, playingHandlerStart), /scheduleClipAudio|schedulePreviewAudio/,
    "the early play event must not schedule export automation before media is ready");
  assert.doesNotMatch(editor, /await video\.play\(\);[\s\S]{0,180}scheduleClipAudio\(clip, video\.currentTime, \{ preserveCurrentValue: true \}\)/,
    "export must not overwrite its clip-start envelope after playback has advanced");
});

test("WebM duration metadata includes speed-adjusted clip time and one bounded audio encoder tail", () => {
  const clips = [
    { start: 0.05, end: 0.25, playbackRate: 1.5 },
    { start: 0.05, end: 0.25, playbackRate: 0.5 }
  ];
  assert.equal(AUDIO_CAPTURE_TAIL_PADDING_MS, 200);
  assert.equal(calculateTimelineExportDurationMs(clips), 534,
    "video-only duration sums each trimmed clip divided by its own speed without audio padding");
  assert.equal(calculateTimelineExportDurationMs(clips, { includeAudio: true }), 734,
    "audio export includes one 200 ms capture/encoder tail budget, not one per clip");
  assert.equal(calculateTimelineExportDurationMs(clips, { includeAudio: true, audioBaseLatency: 0.02 }), 734,
    "ordinary audio base latency is covered by the bounded encoder tail budget");
  assert.equal(calculateTimelineExportDurationMs(clips, { includeAudio: true, audioBaseLatency: 0.15 }), 784,
    "higher device base latency increases the tail budget without multiplying it by clip count");
  assert.equal(calculateTimelineExportDurationMs([{ start: 0, end: 0.6 }], { includeAudio: true }), 800);
  assert.throws(() => calculateTimelineExportDurationMs([]), TypeError);
  assert.throws(() => calculateTimelineExportDurationMs([{ start: 0, end: 0.2, playbackRate: 1.1 }]), RangeError);
  assert.throws(() => calculateTimelineExportDurationMs(clips, { includeAudio: true, audioBaseLatency: -1 }), RangeError);
  assert.ok(editor.includes("calculateTimelineExportDurationMs(clips, {") && editor.includes("audioBaseLatency: audioContext?.baseLatency ?? 0"));
  assert.doesNotMatch(editor, /activeRecorderDurationMs|activeRecorderSegmentStartedAt/,
    "recorder startup and resume latency must not inflate the edited timeline duration");
});

test("Browser QA validates WebM packet-tail duration after recorder timing is initialized", () => {
  assert.ok(browserQa.includes("const recorderActiveDurationSeconds = recorderPrefixSeconds + fadeClipDuration;"),
    "recorder wall-clock timing remains available to place real audio measurement windows");
  assert.doesNotMatch(browserQa, /assert\.ok\(Math\.abs\(recorderActiveDurationSeconds - expectedTimelineDurationSeconds\)/,
    "recorder start/resume wall-clock overhead must not be mistaken for edited media duration");
  assert.ok(browserQa.includes("getEncodedAudioBounds(audioPacketInfo)"));
  assert.ok(browserQa.includes("formatDurationSeconds + 0.02 >= encodedAudioBounds.end"));
});

test("removing the final clip clears the preview and revokes its shared Blob URL", () => {
  assert.match(editor, /else \{ video\.pause\(\); video\.removeAttribute\("src"\); video\.load\(\); \}/);
  assert.match(browserQa, /__zeroRevokedObjectUrls/);
  assert.match(browserQa, /preview\.readyState===0/);
  assert.match(browserQa, /the shared Blob URL must be revoked after its final timeline reference is removed/);
});

test("video export starts or resumes MediaRecorder before each clip begins playback", () => {
  assert.match(editor, /function startRecorderSegment\(recorder\)/);
  assert.match(editor, /state === "inactive" \? "start" : state === "paused" \? "resume" : null/);
  assert.match(editor, /recorder\.addEventListener\(eventName, onReady, \{ once: true \}\)/);
  const recorderStartCall = editor.indexOf('if (state === "inactive") recorder.start(250);');
  assert.ok(recorderStartCall >= 0, "MediaRecorder must start before the first playback segment");
  const segmentStart = editor.indexOf("await Promise.race([startRecorderSegment(recorder), recorderFailure])");
  const playbackStart = editor.indexOf("await Promise.race([video.play(), recorderFailure])");
  assert.ok(segmentStart >= 0 && playbackStart > segmentStart,
    "the recorder must be active before the media element begins playback");
  const playingStart = editor.indexOf('video.addEventListener("playing"');
  const pauseStart = editor.indexOf('video.addEventListener("pause"', playingStart);
  assert.ok(playingStart >= 0 && pauseStart > playingStart);
  assert.doesNotMatch(editor.slice(playingStart, pauseStart), /activeRecorder\.(?:start|resume)/,
    "the playing event only schedules audio; it must not start capture after playback has begun");
  assert.match(editor, /if \(clipIndex > 0 && recorder\.state === "recording"\) \{\s*recorder\.pause\(\);/);
  assert.match(editor, /video\.requestVideoFrameCallback\(checkFrame\)/);
  assert.match(editor, /video\.cancelVideoFrameCallback\?\.\(videoFrameCallbackId\)/);
  assert.match(editor, /else animationFrameId = requestAnimationFrame\(pollFrame\)/,
    "older browsers retain a frame-by-frame export boundary fallback");
});

test("export aligns canvas capture after AudioContext resume and anchors fades to live media time", () => {
  const resumeIndex = editor.indexOf("await audioContext.resume()");
  const captureIndex = editor.indexOf("videoStream = canvas.captureStream(frameRate)");
  assert.ok(resumeIndex >= 0 && captureIndex > resumeIndex,
    "canvas capture must begin after the optional AudioContext resume so audio/video tracks share the export start");
  const playingStart = editor.indexOf('video.addEventListener("playing"');
  const pauseStart = editor.indexOf('video.addEventListener("pause"', playingStart);
  assert.ok(playingStart >= 0 && pauseStart > playingStart);
  assert.match(editor.slice(playingStart, pauseStart),
    /scheduleExportAudioOnPlaying\(activeExportClip\)/,
    "export fade automation must schedule the full envelope at the actual playing event");
});

test("export audio uses explicit linear-ramp breakpoints and preserves the primed value", () => {
  const start = editor.indexOf("function scheduleClipAudio(");
  const end = editor.indexOf("function scheduleExportAudioOnPlaying(", start);
  assert.ok(start >= 0 && end > start, "the export scheduler must remain a bounded, inspectable unit");
  const scheduler = editor.slice(start, end);
  assert.match(scheduler, /buildAudioFadeAutomation\(clip, sourceTime\)/);
  assert.match(scheduler, /gain\.setValueAtTime\(points\[0\]\.gain, curveStart\)/);
  assert.match(scheduler, /gain\.linearRampToValueAtTime\(point\.gain, time\)/);
  assert.match(scheduler, /if \(!preserveCurrentValue\) gain\.cancelScheduledValues\(now\)/);
  assert.doesNotMatch(scheduler, /setValueCurveAtTime/);
});

test("audio export locks its option before asynchronous AudioContext resume", () => {
  const lockIndex = editor.indexOf("setLocked(true)", editor.indexOf('const includeAudio = $("includeAudio").checked'));
  const resumeIndex = editor.indexOf("await audioContext.resume()", editor.indexOf('const includeAudio = $("includeAudio").checked'));
  assert.ok(lockIndex >= 0 && resumeIndex > lockIndex,
    "duplicate exports and audio-option changes must be blocked before awaiting AudioContext resume");
  assert.match(editor, /video\.controls = true; setLocked\(false\)/,
    "audio setup failure must restore editor controls");
});

test("Video Studio documents and guards keyboard shortcuts for timeline duplication and deletion", () => {
  assert.match(html, /aria-keyshortcuts="Control\+D Meta\+D Delete Backspace Alt\+ArrowUp Alt\+ArrowDown Alt\+Home Alt\+End \[ \]"/);
  assert.match(html, /Pintasan timeline: Ctrl\/Cmd\+D[\s\S]*Alt\+↑\/↓/);
  assert.match(editor, /function isTextEntryTarget\(target\)/);
  assert.match(editor, /window\.addEventListener\("keydown", event =>/);
  assert.match(editor, /duplicateTimelineClip\(selectedId\)/);
  assert.match(editor, /removeClip\(selectedId\)/);
  assert.match(editor, /isTextEntryTarget\(event\.target\)/);
  assert.match(editor, /event\.repeat/);
  assert.match(editor, /if \(recording \|\| event\.isComposing/);
  assert.match(editor, /if \(event\.altKey\)/);
  assert.match(editor, /timeline\.move\(selectedId, offset\)/);
  assert.match(editor, /key === "arrowup" \? -1 : 1/);
});

test("export locks edits, releases capture resources, and never uploads media", () => {
  assert.match(editor, /setLocked\(true\)/);
  assert.match(editor, /setLocked\(false\)/);
  assert.match(editor, /exportStream\.getTracks\(\)\.forEach/);
  assert.match(editor, /requestAnimationFrame\(pump\)/);
  assert.match(editor, /URL\.revokeObjectURL\(url\)/);
  assert.doesNotMatch(editor, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/);
});

test("audio fade curve maps source-time envelopes to output duration and playback speed", () => {
  const timeline = new VideoTimeline();
  const item = timeline.add(clip("fade-curve.webm", 2));
  timeline.trim(item.id, 0.05, 0.55);
  timeline.setAudioFades(item.id, 0.15, 0.15);

  const normal = buildAudioFadeCurve(item, item.start, 65);
  assert.equal(normal.durationSeconds, 0.5);
  assert.equal(normal.hasFade, true);
  assert.equal(normal.values.length, 65);
  assert.equal(normal.values[0], 0, "fade-in begins at silence");
  assert.ok(normal.values[8] < normal.values[32], "fade-in rises toward the plateau");
  assert.equal(normal.values[32], 1, "the middle of the clip reaches the selected volume");
  assert.ok(normal.values[56] < normal.values[32], "fade-out descends before the clip ends");
  assert.equal(normal.values.at(-1), 0, "fade-out ends at silence");

  const resumed = buildAudioFadeCurve(item, 0.2, 65);
  assert.ok(resumed.values[0] > 0, "resuming inside a fade starts at the correct source-time gain");
  assert.equal(resumed.values[0], 1, "the sample after the fade-in reaches full gain");
  assert.ok(Math.abs(resumed.durationSeconds - 0.35) < 1e-9, "remaining output duration is derived from the source-time seek position");

  timeline.setPlaybackRate(item.id, 2);
  const fast = buildAudioFadeCurve(item, item.start, 65);
  assert.equal(fast.durationSeconds, 0.25, "playback speed scales output duration, not source fade positions");
  assert.deepEqual([...fast.values], [...normal.values], "the same source-time envelope is preserved at a different playback speed");

  timeline.setVolume(item.id, 0.4);
  const quieter = buildAudioFadeCurve(item, item.start, 65);
  assert.ok(Math.abs(quieter.values[32] - 0.4) < 1e-6, "per-clip volume multiplies the fade envelope");
  assert.equal(buildAudioFadeCurve(item, item.end).durationSeconds, 0, "a completed clip produces no remaining output interval");
  assert.ok([...buildAudioFadeCurve(item, item.end).values].every(value => value === 0));
  assert.throws(() => buildAudioFadeCurve(item, item.start, 1), RangeError);
  assert.throws(() => buildAudioFadeCurve({ ...item, fadeIn: 0.4, fadeOut: 0.2 }, item.start), RangeError,
    "overlapping fades are rejected instead of producing an ambiguous envelope");
});

test("audio fade automation creates explicit source-clock ramps for fade-in and fade-out", () => {
  const timeline = new VideoTimeline();
  const item = timeline.add(clip("fade-automation.webm", 2));
  timeline.trim(item.id, 0.05, 0.55);
  timeline.setAudioFades(item.id, 0.15, 0.15);
  const full = buildAudioFadeAutomation(item, item.start);
  assert.deepEqual(full.points.map(point => ({ timeSeconds: Number(point.timeSeconds.toFixed(6)), gain: point.gain })), [
    { timeSeconds: 0, gain: 0 },
    { timeSeconds: 0.15, gain: 1 },
    { timeSeconds: 0.35, gain: 1 },
    { timeSeconds: 0.5, gain: 0 }
  ]);
  const resumed = buildAudioFadeAutomation(item, 0.45);
  assert.deepEqual(resumed.points.map(point => ({ timeSeconds: Number(point.timeSeconds.toFixed(6)), gain: Number(point.gain.toFixed(6)) })), [
    { timeSeconds: 0, gain: 0.666667 },
    { timeSeconds: 0.1, gain: 0 }
  ], "resuming inside fade-out must ramp from the current attenuation to silence");
  timeline.setPlaybackRate(item.id, 2);
  const fast = buildAudioFadeAutomation(item, item.start);
  assert.deepEqual(fast.points.map(point => Number(point.timeSeconds.toFixed(6))), [0, 0.075, 0.175, 0.25],
    "automation times follow playback-rate-adjusted output time");
  timeline.setVolume(item.id, 0.4);
  const quiet = buildAudioFadeAutomation(item, item.start);
  assert.deepEqual(quiet.points.map(point => point.gain), [0, 0.4, 0.4, 0]);
});

test("audio fade automation remains bounded and monotonic across supported playback rates and resume points", () => {
  const timeline = new VideoTimeline();
  const item = timeline.add(clip("fade-boundaries.webm", 3));
  timeline.trim(item.id, 0.2, 1.2);
  timeline.setAudioFades(item.id, 0.2, 0.3);
  for (const rate of [0.5, 0.75, 1, 1.25, 1.5, 2]) {
    timeline.setPlaybackRate(item.id, rate);
    for (const sourceTime of [0.2, 0.3, 0.6, 0.9, 1.0, 1.2]) {
      const result = buildAudioFadeAutomation(item, sourceTime);
      assert.ok(result.points.length >= 1);
      assert.equal(result.points[0].timeSeconds, 0);
      assert.ok(result.points.every(point => Number.isFinite(point.timeSeconds) &&
        Number.isFinite(point.gain) && point.timeSeconds >= 0 && point.gain >= 0 && point.gain <= 1));
      assert.ok(result.points.every((point, index) => index === 0 ||
        point.timeSeconds >= result.points[index - 1].timeSeconds));
      assert.ok(result.durationSeconds >= 0);
      assert.ok(result.points.at(-1).timeSeconds <= result.durationSeconds + 1e-9);
      if (sourceTime < item.end) assert.equal(result.points.at(-1).gain, 0);
    }
  }
});

test("Chromium fade verification derives sample windows from actual timeline durations and playback rates", () => {
  assert.match(browserQa, /function parseTimelineClipTiming\(/);
  assert.match(browserQa, /fadeClipStart/);
  assert.match(browserQa, /fadeHeadStart/);
  assert.match(browserQa, /fadeMiddleStart/);
  assert.match(browserQa, /fadeTailStart/);
  assert.match(browserQa, /fadeClipTiming\.duration - fadeOutSeconds \* 0\.3/);
  assert.match(browserQa, /fadeOutSeconds \* 0\.15/);
  assert.match(browserQa, /Opus DTX/);
  assert.match(browserQa, /meanVolumeDb\(ffmpegPath, audioIncludedPath, fadeHeadStart, fadeHeadDuration, encodedAudioBounds\.start\)/);
  assert.doesNotMatch(browserQa, /meanVolumeDb\(ffmpegPath, audioIncludedPath, 1\.02, 0\.06\)/,
    "audio regression checks must not use stale absolute timeline offsets");
});

test("per-clip audio fades validate, clamp on trim, split at the correct edge, and stay isolated", () => {
  const timeline = new VideoTimeline();
  const item = timeline.add(clip("fade-scene.webm", 4));
  assert.deepEqual([item.fadeIn, item.fadeOut], [0, 0], "new clips start without fades");
  timeline.setAudioFades(item.id, 1, 1);
  assert.deepEqual([item.fadeIn, item.fadeOut], [1, 1]);
  timeline.trim(item.id, 0, 1.5);
  assert.deepEqual([item.fadeIn, item.fadeOut], [1, 0.5],
    "shorter trims preserve fade-in first and clamp fade-out to the remaining duration");
  const split = timeline.split(item.id, 0.8);
  assert.deepEqual([split.first.fadeIn, split.first.fadeOut], [0.8, 0],
    "the first segment keeps only the incoming fade, clamped to its duration");
  assert.deepEqual([split.second.fadeIn, split.second.fadeOut], [0, 0.5],
    "the second segment keeps only the outgoing fade");
  const snapshot = timeline.snapshot();
  assert.deepEqual([snapshot[0].fadeIn, snapshot[0].fadeOut], [0.8, 0], "snapshot preserves the per-clip fade envelope");
  snapshot[0].fadeIn = 0;
  assert.equal(split.first.fadeIn, 0.8, "snapshot changes cannot mutate fade settings");
  for (const values of [[-0.01, 0], [0, -0.01], [10.01, 0], [0, 10.01], [NaN, 0], [0, Infinity], [0.6, 1]]) {
    assert.throws(() => timeline.setAudioFades(split.first.id, ...values), RangeError);
  }
  assert.throws(() => timeline.setAudioFades("missing", 0, 0), RangeError);
  const replacement = timeline.replace(split.second.id, clip("replacement-fades.webm")).replacement;
  assert.deepEqual([replacement.fadeIn, replacement.fadeOut], [0, 0],
    "replacing a source resets its fade settings");
});

test("Video Studio previews the sanitized WebM filename before export", () => {
  assert.match(html, /id="exportFilenamePreview"[^>]*aria-live="polite"/);
  assert.match(editor, /function updateExportFilenamePreview\(\)/);
  assert.match(editor, /sanitizeVideoExportFilename\(exportFilenameInput\.value\)/);
  assert.match(editor, /exportFilenameInput\.addEventListener\("input", updateExportFilenamePreview\)/);
});

test("video export filename sanitization strips path characters, known extensions, and reserved device names", () => {
  assert.equal(sanitizeVideoExportFilename("  Travel / Bali: Final.mp4  "), "Travel-Bali-Final");
  assert.equal(sanitizeVideoExportFilename("portrait_take.MOV"), "portrait_take");
  assert.equal(sanitizeVideoExportFilename("CON.webm"), "ziro-video-timeline");
  assert.equal(sanitizeVideoExportFilename("///"), "ziro-video-timeline");
  assert.equal(sanitizeVideoExportFilename(""), "ziro-video-timeline");
  assert.equal(sanitizeVideoExportFilename("A".repeat(120)).length, 80);
  assert.match(html, /id="exportFilename"[^>]*maxlength="80"/);
  assert.match(editor, /sanitizeVideoExportFilename\(\$\("exportFilename"\)\.value\)/);
  assert.match(editor, /"exportFilename"/, "filename control must lock while export is running");
});
