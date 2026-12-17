function finiteNumber(value) {
  if (value === null || value === undefined || value === "") return NaN;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

export function getEncodedAudioBounds(probe) {
  const stream = probe?.streams?.find(item => item?.codec_type === "audio");
  if (!stream) throw new TypeError("Encoded media does not contain an audio stream.");

  const intervals = (Array.isArray(probe?.packets) ? probe.packets : [])
    .map(packet => {
      const start = finiteNumber(packet?.pts_time ?? packet?.dts_time);
      const duration = finiteNumber(packet?.duration_time);
      return Number.isFinite(start) && Number.isFinite(duration) && duration > 0
        ? { start, end: start + duration }
        : null;
    })
    .filter(Boolean);

  if (intervals.length) {
    const packetStart = Math.min(...intervals.map(packet => packet.start));
    const packetEnd = Math.max(...intervals.map(packet => packet.end));
    const streamStart = finiteNumber(stream.start_time);
    const formatStart = finiteNumber(probe?.format?.start_time);
    const start = Number.isFinite(streamStart)
      ? streamStart
      : Number.isFinite(formatStart) ? formatStart : Math.max(0, packetStart);
    if (Number.isFinite(start) && packetEnd > start) {
      return { start, end: packetEnd, duration: packetEnd - start };
    }
  }

  // Some WebM muxers expose packet timestamps but omit stream.duration.
  // Prefer a real stream duration, then the container duration as a fallback.
  const streamStart = finiteNumber(stream.start_time);
  const formatStart = finiteNumber(probe?.format?.start_time);
  const start = Number.isFinite(streamStart)
    ? streamStart
    : Number.isFinite(formatStart) ? formatStart : 0;
  const streamDuration = finiteNumber(stream.duration);
  const formatDuration = finiteNumber(probe?.format?.duration);
  const duration = Number.isFinite(streamDuration) && streamDuration > 0
    ? streamDuration
    : formatDuration;
  if (Number.isFinite(duration) && duration > 0) {
    return { start, end: start + duration, duration };
  }

  throw new RangeError("Encoded audio timestamps do not expose a usable duration.");
}


export function getEncodedAudioPacketCoverage(probe, startSeconds, durationSeconds) {
  if (!Number.isFinite(startSeconds) || startSeconds < 0 ||
      !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new RangeError("Jendela pengukuran audio harus memiliki awal dan durasi yang valid.");
  }
  const windowEnd = startSeconds + durationSeconds;
  const intervals = (Array.isArray(probe?.packets) ? probe.packets : [])
    .map(packet => {
      const start = finiteNumber(packet?.pts_time ?? packet?.dts_time);
      const duration = finiteNumber(packet?.duration_time);
      return Number.isFinite(start) && Number.isFinite(duration) && duration > 0
        ? { start, end: start + duration }
        : null;
    })
    .filter(Boolean)
    .sort((left, right) => left.start - right.start || left.end - right.end);

  let cursor = startSeconds;
  let coveredSeconds = 0;
  for (const interval of intervals) {
    const clippedStart = Math.max(startSeconds, interval.start);
    const clippedEnd = Math.min(windowEnd, interval.end);
    if (clippedEnd <= clippedStart) continue;
    const uncoveredStart = Math.max(cursor, clippedStart);
    if (clippedEnd > uncoveredStart) {
      coveredSeconds += clippedEnd - uncoveredStart;
      cursor = clippedEnd;
    }
  }
  coveredSeconds = Math.min(durationSeconds, coveredSeconds);
  return {
    start: startSeconds,
    end: windowEnd,
    duration: durationSeconds,
    coveredSeconds,
    ratio: coveredSeconds / durationSeconds
  };
}
