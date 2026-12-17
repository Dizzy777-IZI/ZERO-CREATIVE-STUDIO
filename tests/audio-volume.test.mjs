import assert from "node:assert/strict";
import { test } from "node:test";
import { parseVolumeResult, resolveVolumeMeasurement } from "./helpers/audio-volume.mjs";

const ffmpeg = (stderr, status = 0) => ({ status, stderr });

test("timestamp-trimmed volume is preferred when decoded samples exist", () => {
  const result = resolveVolumeMeasurement(
    ffmpeg("[Parsed_volumedetect] n_samples: 1920\n[Parsed_volumedetect] mean_volume: -18.5 dB"),
    [{ label: "output-seek-based", result: ffmpeg("[Parsed_volumedetect] n_samples: 960\n[Parsed_volumedetect] mean_volume: -30.0 dB") }]
  );
  assert.equal(result.method, "timestamp-trimmed");
  assert.equal(result.sampleCount, 1920);
  assert.equal(result.meanVolumeDb, -18.5);
});

test("output-seek volume is used only when timestamp trimming decodes zero samples", () => {
  const result = resolveVolumeMeasurement(
    ffmpeg("[Parsed_volumedetect] n_samples: 0"),
    [{ label: "output-seek-based", method: "output-seek-based", result: ffmpeg("[Parsed_volumedetect] n_samples: 960\n[Parsed_volumedetect] mean_volume: -24.0 dB") }]
  );
  assert.equal(result.method, "output-seek-based");
  assert.equal(result.sampleCount, 960);
  assert.equal(result.meanVolumeDb, -24);
});

test("input-seek volume is tried when output seeking also decodes zero samples", () => {
  const result = resolveVolumeMeasurement(
    ffmpeg("[Parsed_volumedetect] n_samples: 0"),
    [
      { label: "output-seek-based", result: ffmpeg("[Parsed_volumedetect] n_samples: 0") },
      { label: "input-seek-based", method: "input-seek-based", result: ffmpeg("[Parsed_volumedetect] n_samples: 480\n[Parsed_volumedetect] mean_volume: -21.0 dB") }
    ]
  );
  assert.equal(result.method, "input-seek-based");
  assert.equal(result.sampleCount, 480);
  assert.equal(result.meanVolumeDb, -21);
});

test("valid digital silence with decoded samples remains negative infinity", () => {
  const result = parseVolumeResult(ffmpeg("[Parsed_volumedetect] n_samples: 480\n[Parsed_volumedetect] mean_volume: -inf dB"));
  assert.equal(result.sampleCount, 480);
  assert.equal(result.meanVolumeDb, -Infinity);
});

test("empty timestamp and all seek windows remain a hard failure", () => {
  assert.throws(() => resolveVolumeMeasurement(
    ffmpeg("[Parsed_volumedetect] n_samples: 0"),
    [
      { label: "output-seek-based", result: ffmpeg("[Parsed_volumedetect] n_samples: 0") },
      { label: "input-seek-based", result: ffmpeg("[Parsed_volumedetect] n_samples: 0") }
    ]
  ), /No decoded audio samples/);
});

test("a failed FFmpeg process is not hidden by a seek fallback", () => {
  assert.throws(() => resolveVolumeMeasurement(
    ffmpeg("decoder failed", 1),
    [{ label: "output-seek-based", result: ffmpeg("[Parsed_volumedetect] n_samples: 960\n[Parsed_volumedetect] mean_volume: -24 dB") }]
  ), /timestamp-trimmed volume analysis failed/);
});

test("missing sample counts are rejected instead of inferred", () => {
  assert.throws(() => parseVolumeResult(ffmpeg("[Parsed_volumedetect] mean_volume: -20 dB")), /did not report decoded audio samples/);
});
