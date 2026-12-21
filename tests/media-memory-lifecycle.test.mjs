import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const image = readFileSync(new URL("../web/cloudflare/editor.html", import.meta.url), "utf8");
const video = readFileSync(new URL("../web/cloudflare/video-editor.html", import.meta.url), "utf8");
const videoModule = readFileSync(new URL("../web/cloudflare/video-timeline.mjs", import.meta.url), "utf8");
const videoCore = readFileSync(new URL("../web/cloudflare/video-timeline-core.mjs", import.meta.url), "utf8");

function functionBody(source, name) {
  const start = source.indexOf("function " + name + "(");
  assert.notEqual(start, -1, name + " exists");
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error("Unclosed function: " + name);
}

test("large-image processing has explicit byte and decoded-pixel ceilings", () => {
  assert.match(image, /MAX_BYTES=30\*1024\*1024/);
  assert.match(image, /MAX_PIXELS=40_000_000/);
  assert.match(image, /naturalWidth\*image\.naturalHeight>MAX_PIXELS/);
  assert.match(image, /HISTORY_LIMIT=40/);
  assert.match(image, /MAX_PREVIEW_EDGE=2048/);
  assert.match(image, /function drawEditedImage\(/);
  const imagePixelWriteContexts = [...image.matchAll(/([A-Za-z_$][\w$]*)\.putImageData\s*\(/g)].map(match => match[1]);
  assert.deepEqual(imagePixelWriteContexts, ["sampleContext"],
    "only the bounded diagnostic sample canvas may write false-colour overlay pixels");
  assert.equal((image.match(/getImageData\s*\(/g) || []).length, 4,
    "only bounded Auto tone, clipping analysis, RGB histogram, and a one-pixel eyedropper read preview pixels");
  assert.match(image, /ctx\.getImageData\(x,y,1,1\)/, "the eyedropper reads exactly one rendered preview pixel");
  assert.match(image, /const scale=Math.min\(1,256\/Math.max\(sourceImage\.naturalWidth,sourceImage\.naturalHeight\)\)/);
  assert.match(image, /const scale=Math.min\(1,256\/Math.max\(canvas\.width,canvas\.height\)\)/);
  assert.match(image, /sampleCanvas\.width=width;sampleCanvas\.height=height/);
  assert.equal((image.match(/sampleCanvas\.width=1;sampleCanvas\.height=1/g) || []).length, 3);
});

test("image source replacement and page exit release decoded source and canvas resources", () => {
  const cleanup = functionBody(image, "releaseSource");
  const releaseImage = functionBody(image, "releaseImage");
  assert.match(releaseImage, /image\.onload=null;image\.onerror=null/);
  assert.match(releaseImage, /image\.removeAttribute\("src"\)/);
  assert.match(releaseImage, /typeof image\.close==="function"/);
  assert.match(cleanup, /releaseImage\(sourceImage\);sourceImage=null/);
  assert.match(cleanup, /releaseImage\(pendingImage\);pendingImage=null/);
  assert.match(cleanup, /URL\.revokeObjectURL\(sourceUrl\)/);
  assert.match(image, /releaseSource\(\);invalidateClippingOverlay\(\);renderedGeometry=null;editHistory=\[\].*canvas\.width=1;canvas\.height=1/);
  assert.match(image, /beforeunload[\s\S]*?releaseSource\(\);renderedGeometry=null;canvas\.width=1;canvas\.height=1/);
});

test("video source replacement and deletion release shared Blob URLs only after the final reference", () => {
  assert.match(videoModule, /function releaseSourceUrl\(url\)/);
  assert.match(videoModule, /timeline\.clips\.some\(clip => clip\.url === url\)/);
  assert.match(videoModule, /releaseSourceUrl\(result\.previous\.url\)/);
  assert.match(videoModule, /releaseSourceUrl\(removed\.url\)/);
  assert.match(videoModule, /beforeunload[\s\S]*?URL\.revokeObjectURL\(url\)/);
  assert.match(videoModule, /sourceObjectUrls\.clear\(\)/);
});

test("duplicated timeline clips keep their shared Blob URL alive until the final reference is removed", () => {
  assert.ok(videoModule.includes("function duplicateTimelineClip(clipId)"));
  assert.ok(videoModule.includes("timeline.duplicate(clipId)"));
  const release=functionBody(videoModule,"releaseSourceUrl");
  assert.ok(release.includes("timeline.clips.some(clip => clip.url === url)"),
    "a shared local source is not revoked while another clip references it");
  assert.ok(release.includes("sourceObjectUrls.delete(url)"));
  assert.ok(videoModule.includes("URL.revokeObjectURL(url)"));
});

test("export Blob URLs are revoked after download handoff", () => {
  assert.match(image, /setTimeout\(\(\)=>URL\.revokeObjectURL\(url\),1500\)/);
  assert.match(videoModule, /setTimeout\(\(\) => \{ URL\.revokeObjectURL\(url\); sourceObjectUrls\.delete\(url\); \}, 30000\)/);
});

test("ImageBitmap and VideoFrame are not allocated by the current browser editors", () => {
  assert.doesNotMatch(image + video, /new\s+(?:ImageBitmap|VideoFrame)\b/);
  assert.doesNotMatch(image + video, /createImageBitmap\s*\(/);
});


test("video metadata probing validates a same-origin Blob URL before assigning it to the media element", () => {
  const start = videoCore.indexOf("export function probeVideoMetadata(file, options = {}) {");
  const end = videoCore.indexOf("export class VideoTimeline", start);
  assert.ok(start >= 0 && end > start, "the metadata probe function must be present");
  const probe = videoCore.slice(start, end);
  const validation = probe.indexOf("isLocalBlobUrl(url, expectedOrigin)");
  const assignment = probe.indexOf("video.src = url");
  assert.ok(validation >= 0 && assignment > validation,
    "the only media src assignment must follow local Blob URL and origin validation");
  assert.doesNotMatch(probe, /(?:innerHTML|outerHTML|insertAdjacentHTML)\s*=/,
    "video metadata probing must never reinterpret user-provided text as HTML");
});
