import assert from "node:assert/strict";
import { test } from "node:test";
import { meanPcmDb } from "./helpers/audio-volume.mjs";

function pcmFromSamples(values) {
  const buffer = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => buffer.writeInt16LE(value, index * 2));
  return buffer;
}

test("PCM mean level reports approximately 0 dB at full-scale positive samples", () => {
  const result = meanPcmDb(pcmFromSamples([32767, 32767, 32767, 32767]), 0, 0.04, 100);
  assert.equal(result.sampleCount, 4);
  assert.ok(Math.abs(result.meanVolumeDb) < 0.001);
});

test("PCM mean level reports the expected attenuation at half and quarter amplitude", () => {
  const half = meanPcmDb(pcmFromSamples([16384, 16384]), 0, 0.02, 100);
  const quarter = meanPcmDb(pcmFromSamples([8192, 8192]), 0, 0.02, 100);
  assert.ok(Math.abs(half.meanVolumeDb - (-6.02)) < 0.02);
  assert.ok(Math.abs(quarter.meanVolumeDb - (-12.04)) < 0.02);
});

test("PCM mean level treats decoded digital silence as negative infinity", () => {
  const result = meanPcmDb(pcmFromSamples([0, 0, 0, 0]), 0, 0.04, 100);
  assert.equal(result.sampleCount, 4);
  assert.equal(result.meanVolumeDb, -Infinity);
});

test("PCM measurement selects only the requested sample-time window", () => {
  const result = meanPcmDb(pcmFromSamples([32767, 32767, 32767, 32767, 32767, 16384, 16384, 0, 0, 0]), 0.5, 0.2, 10);
  assert.equal(result.sampleCount, 2);
  assert.ok(Math.abs(result.meanVolumeDb - (-6.02)) < 0.02);
});

test("PCM measurement rejects invalid windows, sample rates, empty ranges, and odd byte lengths", () => {
  const pcm = pcmFromSamples([1, 2, 3, 4]);
  assert.throws(() => meanPcmDb(pcm, -0.1, 0.2, 10), RangeError);
  assert.throws(() => meanPcmDb(pcm, 0, 0, 10), RangeError);
  assert.throws(() => meanPcmDb(pcm, 0, 0.2, 0), RangeError);
  assert.throws(() => meanPcmDb(pcm, 10, 1, 10), RangeError);
  assert.throws(() => meanPcmDb(Buffer.from([1, 2, 3]), 0, 0.1, 10), RangeError);
});
