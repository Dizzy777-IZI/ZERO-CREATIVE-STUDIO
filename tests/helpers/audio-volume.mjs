export function parseVolumeResult(result, label = "audio") {
  const stderr = String(result?.stderr ?? "");
  if (result?.status !== 0) {
    throw new Error("FFmpeg " + label + " volume analysis failed: " + (stderr || "process did not exit successfully"));
  }
  const sampleMatch = stderr.match(/\bn_samples:\s*(\d+)\b/i);
  if (!sampleMatch) throw new Error("FFmpeg " + label + " output did not report decoded audio samples: " + stderr);
  const sampleCount = Number(sampleMatch[1]);
  if (sampleCount === 0) return { sampleCount: 0, meanVolumeDb: null };
  const volumeMatch = stderr.match(/mean_volume:\s*(-?inf|[-\d.]+)\s*dB/i);
  if (!volumeMatch) throw new Error("FFmpeg " + label + " output did not report mean volume: " + stderr);
  return {
    sampleCount,
    meanVolumeDb: volumeMatch[1].toLowerCase() === "-inf" ? -Infinity : Number(volumeMatch[1])
  };
}

export function resolveVolumeMeasurement(timestampResult, seekResults = []) {
  const timestamp = parseVolumeResult(timestampResult, "timestamp-trimmed");
  if (timestamp.sampleCount > 0) return { ...timestamp, method: "timestamp-trimmed" };
  const attempts = [];
  for (const attempt of seekResults) {
    const measurement = parseVolumeResult(attempt.result, attempt.label);
    attempts.push({ method: attempt.method || attempt.label, sampleCount: measurement.sampleCount });
    if (measurement.sampleCount > 0) return { ...measurement, method: attempt.method || attempt.label };
  }
  throw new RangeError("No decoded audio samples in timestamp-trimmed or seek-based windows: " + JSON.stringify({
    timestampTrimmed: timestamp.sampleCount,
    seekAttempts: attempts
  }));
}
