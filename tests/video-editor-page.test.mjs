import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCEPTED_VIDEO_TYPES, MAX_VIDEO_BYTES, VideoTimeline, validateVideoFile } from "../web/cloudflare/video-timeline-core.mjs";

const html = readFileSync(new URL("../web/cloudflare/video-editor.html", import.meta.url), "utf8");
const editor = readFileSync(new URL("../web/cloudflare/video-timeline.mjs", import.meta.url), "utf8");

function clip(name, duration = 4) {
  const file = { name };
  return { file, name, url: `blob:${name}`, duration };
}

test("Video Studio exposes a local multi-clip timeline and accessible controls", () => {
  for (const id of ["videoFile", "preview", "timeline", "clipList", "timelineDuration", "addClip", "start", "end", "startExact", "endExact", "previewClip", "export"]) {
    assert.ok(html.includes(`id="${id}"`), `missing ${id}`);
  }
  assert.match(html, /type="module" src="\.\/video-timeline\.mjs"/);
  assert.match(html, /aria-label="Daftar klip"/);
  assert.match(html, /video diproses langsung di browser/i);
  assert.doesNotMatch(html + editor, /\bfetch\s*\(|XMLHttpRequest|https?:\/\//i);
  assert.match(editor, /fileInput\.addEventListener\("cancel"/,
    "cancelling Add Clip must not leave the next import in append mode");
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

test("timeline supports reorder, remove, and replacement while preserving stable clip identity", () => {
  const timeline = new VideoTimeline();
  const first = timeline.add(clip("first.webm"));
  const second = timeline.add(clip("second.webm"));
  const third = timeline.add(clip("third.webm"));
  assert.equal(timeline.move(third.id, -1), true);
  assert.deepEqual(timeline.snapshot().map(item => item.name), ["first.webm", "third.webm", "second.webm"]);
  assert.equal(timeline.move(first.id, -1), false);
  const { previous, replacement } = timeline.replace(third.id, clip("replacement.webm", 8));
  assert.equal(previous.url, "blob:third.webm");
  assert.equal(replacement.id, third.id);
  assert.deepEqual(timeline.snapshot().map(item => item.name), ["first.webm", "replacement.webm", "second.webm"]);
  assert.equal(timeline.remove(first.id).name, "first.webm");
  assert.equal(timeline.remove("missing"), null);
});

test("trim boundaries reject empty, reversed, non-finite, and out-of-source ranges", () => {
  const timeline = new VideoTimeline();
  const item = timeline.add(clip("trim.webm", 3.5));
  for (const range of [[0, 0], [2, 1], [-0.1, 1], [0, 3.51], [NaN, 1], [0, Infinity]]) {
    assert.throws(() => timeline.trim(item.id, ...range), RangeError);
  }
  assert.equal(timeline.trim(item.id, 0.01, 3.5).end, 3.5);
  assert.throws(() => timeline.add(clip("tiny.webm", 0.009)), TypeError);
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
  assert.match(editor, /setTrimFromPlayhead/);
  assert.match(editor, /video\.currentTime >= clip\.end/);
  assert.match(editor, /await waitForMetadata\(clip\)[\s\S]*?await seekVideo\(clip\.start\)[\s\S]*?await video\.play\(\)/);
  assert.match(editor, /canvas\.captureStream\(30\)/);
  assert.match(editor, /new MediaRecorder\(videoStream, \{ mimeType: mime \}\)/);
  assert.match(editor, /ziro-video-timeline\.webm/);
  assert.match(editor, /drawImage\(video/);
  assert.match(editor, /mediaSource\.connect\(audioDestination\)/);
  assert.match(editor, /Ekspor gagal dan berkas tidak dibuat/);
});

test("export locks edits, releases capture resources, and never uploads media", () => {
  assert.match(editor, /setLocked\(true\)/);
  assert.match(editor, /setLocked\(false\)/);
  assert.match(editor, /exportStream\.getTracks\(\)\.forEach/);
  assert.match(editor, /requestAnimationFrame\(pump\)/);
  assert.match(editor, /URL\.revokeObjectURL\(url\)/);
  assert.doesNotMatch(editor, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/);
});
