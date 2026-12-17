export function meanPcmDb(pcm, startSeconds, durationSeconds, sampleRate = 48000) {
  if (!pcm || typeof pcm.byteLength !== "number") throw new TypeError("PCM audio buffer is required.");
  if (!Number.isFinite(startSeconds) || startSeconds < 0 ||
      !Number.isFinite(durationSeconds) || durationSeconds <= 0 ||
      !Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError("PCM measurement window and sample rate must be valid.");
  }
  const bytes = pcm instanceof Uint8Array ? pcm : new Uint8Array(pcm);
  if (bytes.byteLength % 2 !== 0) throw new RangeError("16-bit PCM buffer must contain complete samples.");
  const totalSamples = bytes.byteLength / 2;
  const startIndex = Math.floor(startSeconds * sampleRate);
  const endIndex = Math.min(totalSamples, Math.ceil((startSeconds + durationSeconds) * sampleRate));
  if (startIndex >= totalSamples || endIndex <= startIndex) {
    throw new RangeError("PCM measurement window contains no decoded samples.");
  }
  let sumAbsolute = 0;
  for (let index = startIndex; index < endIndex; index++) {
    const offset = index * 2;
    const unsigned = bytes[offset] | (bytes[offset + 1] << 8);
    const signed = unsigned >= 0x8000 ? unsigned - 0x10000 : unsigned;
    sumAbsolute += Math.abs(signed / 32768);
  }
  const sampleCount = endIndex - startIndex;
  const meanAbsolute = sumAbsolute / sampleCount;
  return {
    sampleCount,
    meanVolumeDb: meanAbsolute === 0 ? -Infinity : 20 * Math.log10(meanAbsolute)
  };
}
