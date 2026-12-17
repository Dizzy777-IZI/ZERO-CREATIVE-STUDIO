import assert from "node:assert/strict";
import { test } from "node:test";
import { getEncodedAudioBounds, getEncodedAudioPacketCoverage } from "./helpers/ffprobe-audio.mjs";

test("encoded audio bounds prefer packet timestamps when WebM stream duration is unavailable", () => {
  const bounds = getEncodedAudioBounds({
    format: { start_time: "0.000000", duration: "N/A" },
    streams: [{ codec_type: "audio", start_time: "0.023000", duration: "N/A" }],
    packets: [
      { pts_time: "0.023000", duration_time: "0.020000" },
      { pts_time: "0.043000", duration_time: "0.020000" },
      { pts_time: "0.063000", duration_time: "0.020000" }
    ]
  });
  assert.equal(bounds.start, 0.023);
  assert.equal(bounds.end, 0.083);
  assert.ok(Math.abs(bounds.duration - 0.06) < 1e-12);
});

test("encoded audio packet coverage merges overlapping packets and clips to the requested window", () => {
  const coverage = getEncodedAudioPacketCoverage({
    packets: [
      { pts_time: "0.000", duration_time: "0.040" },
      { pts_time: "0.020", duration_time: "0.040" },
      { pts_time: "0.080", duration_time: "0.020" }
    ]
  }, 0.01, 0.1);
  assert.ok(Math.abs(coverage.coveredSeconds - 0.07) < 1e-12);
  assert.ok(Math.abs(coverage.ratio - 0.7) < 1e-12);
});

test("encoded audio packet coverage reports gaps instead of treating the outer bounds as continuous", () => {
  const coverage = getEncodedAudioPacketCoverage({
    packets: [
      { pts_time: "0.000", duration_time: "0.020" },
      { pts_time: "0.080", duration_time: "0.020" }
    ]
  }, 0, 0.1);
  assert.ok(Math.abs(coverage.coveredSeconds - 0.04) < 1e-12);
  assert.ok(Math.abs(coverage.ratio - 0.4) < 1e-12);
});

test("encoded audio packet coverage returns zero when no valid packets overlap", () => {
  const coverage = getEncodedAudioPacketCoverage({
    packets: [{ pts_time: "1.000", duration_time: "0.020" }]
  }, 0, 0.5);
  assert.equal(coverage.coveredSeconds, 0);
  assert.equal(coverage.ratio, 0);
});

test("encoded audio packet coverage rejects invalid measurement windows", () => {
  assert.throws(() => getEncodedAudioPacketCoverage({}, -0.1, 0.2), RangeError);
  assert.throws(() => getEncodedAudioPacketCoverage({}, 0, 0), RangeError);
  assert.throws(() => getEncodedAudioPacketCoverage({}, 0, NaN), RangeError);
});
