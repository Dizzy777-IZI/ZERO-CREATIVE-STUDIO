export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const ACCEPTED_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
export const VIDEO_PLAYBACK_RATES = new Set([0.5, 0.75, 1, 1.25, 1.5, 2]);
export const MAX_AUDIO_FADE_SECONDS = 10;
export const AUDIO_CAPTURE_TAIL_PADDING_MS = 200;
export const VIDEO_EXPORT_MAX_EDGES = new Set([1280, 1920]);
export const VIDEO_EXPORT_FRAME_RATES = new Set([24, 30, 60]);

export function calculateVideoExportDimensions(sourceWidth, sourceHeight, maxEdge = 1920) {
  if (!Number.isSafeInteger(sourceWidth) || !Number.isSafeInteger(sourceHeight) ||
      sourceWidth < 2 || sourceHeight < 2) {
    throw new RangeError("Dimensi sumber video harus berupa bilangan bulat minimal 2 px.");
  }
  if (!VIDEO_EXPORT_MAX_EDGES.has(maxEdge)) {
    throw new RangeError("Resolusi ekspor harus menggunakan batas sisi 1280 atau 1920 px.");
  }
  const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(2, Math.floor(sourceWidth * scale / 2) * 2);
  const height = Math.max(2, Math.floor(sourceHeight * scale / 2) * 2);
  return { width, height, scale };
}

export function validateVideoExportFrameRate(frameRate) {
  if (!VIDEO_EXPORT_FRAME_RATES.has(frameRate)) {
    throw new RangeError("Frame rate ekspor harus 24, 30, atau 60 fps.");
  }
  return frameRate;
}

export function calculateTimelineExportDurationMs(clips, { includeAudio = false, audioBaseLatency = 0 } = {}) {
  if (!Array.isArray(clips) || clips.length === 0) throw new TypeError("Timeline ekspor harus berisi setidaknya satu klip.");
  if (typeof includeAudio !== "boolean") throw new TypeError("Status audio ekspor tidak valid.");
  if (!Number.isFinite(audioBaseLatency) || audioBaseLatency < 0) throw new RangeError("Latensi audio dasar tidak valid.");
  const durationSeconds = clips.reduce((total, clip) => {
    const start = clip?.start;
    const end = clip?.end;
    const playbackRate = clip?.playbackRate === undefined ? 1 : clip.playbackRate;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < 0.01 ||
        !VIDEO_PLAYBACK_RATES.has(playbackRate)) {
      throw new RangeError("Rentang atau kecepatan klip untuk durasi ekspor tidak valid.");
    }
    return total + (end - start) / playbackRate;
  }, 0);
  const audioPaddingMs = includeAudio
    ? Math.max(AUDIO_CAPTURE_TAIL_PADDING_MS, Math.ceil(audioBaseLatency * 1000) + 100)
    : 0;
  return Math.ceil(durationSeconds * 1000 + audioPaddingMs);
}

export function buildAudioFadeCurve(clip, sourceTime = clip?.start, sampleCount = 65) {
  if (!clip || !Number.isFinite(clip.start) || !Number.isFinite(clip.end) ||
      clip.start < 0 || clip.end - clip.start < 0.01) {
    throw new RangeError("Rentang klip untuk kurva audio tidak valid.");
  }
  if (!Number.isInteger(sampleCount) || sampleCount < 2 || sampleCount > 4096) {
    throw new RangeError("Jumlah sampel kurva audio harus berupa bilangan bulat 2–4096.");
  }
  const playbackRate = clip.playbackRate === undefined ? 1 : clip.playbackRate;
  const requestedVolume = clip.volume === undefined ? 1 : clip.volume;
  const muted = clip.muted === undefined ? false : clip.muted;
  const volume = muted ? 0 : requestedVolume;
  const fadeIn = clip.fadeIn === undefined ? 0 : clip.fadeIn;
  const fadeOut = clip.fadeOut === undefined ? 0 : clip.fadeOut;
  if (typeof playbackRate !== "number" || !VIDEO_PLAYBACK_RATES.has(playbackRate) ||
      typeof muted !== "boolean" || !Number.isFinite(requestedVolume) || requestedVolume < 0 || requestedVolume > 1 ||
      !Number.isFinite(fadeIn) || !Number.isFinite(fadeOut) ||
      fadeIn < 0 || fadeOut < 0 || fadeIn > MAX_AUDIO_FADE_SECONDS ||
      fadeOut > MAX_AUDIO_FADE_SECONDS || fadeIn + fadeOut > clip.end - clip.start + 1e-9) {
    throw new RangeError("Pengaturan volume, kecepatan, atau fade klip tidak valid.");
  }

  const requestedTime = Number(sourceTime);
  const currentTime = Math.min(clip.end, Math.max(clip.start,
    Number.isFinite(requestedTime) ? requestedTime : clip.start));
  const remainingSource = Math.max(0, clip.end - currentTime);
  const values = new Float32Array(sampleCount);
  if (remainingSource > 0) {
    for (let index = 0; index < sampleCount; index += 1) {
      const time = currentTime + remainingSource * index / (sampleCount - 1);
      let envelope = 1;
      if (fadeIn > 0) envelope = Math.min(envelope, (time - clip.start) / fadeIn);
      if (fadeOut > 0) envelope = Math.min(envelope, (clip.end - time) / fadeOut);
      values[index] = volume * Math.min(1, Math.max(0, envelope));
    }
  }
  return {
    values,
    durationSeconds: remainingSource / playbackRate,
    hasFade: fadeIn > 0 || fadeOut > 0,
    sourceStart: currentTime,
    playbackRate,
    volume
  };
}

export function buildAudioFadeAutomation(clip, sourceTime = clip?.start) {
  const { sourceStart, playbackRate, volume } = buildAudioFadeCurve(clip, sourceTime, 2);
  const points = [];
  const addPoint = (timeSeconds, gain) => {
    const point = { timeSeconds, gain };
    const previous = points.at(-1);
    if (previous && Math.abs(previous.timeSeconds - timeSeconds) < 1e-9) {
      previous.gain = gain;
    } else {
      points.push(point);
    }
  };
  const remaining = Math.max(0, clip.end - sourceStart);
  let initialEnvelope = 1;
  if (clip.fadeIn > 0) initialEnvelope = Math.min(initialEnvelope, (sourceStart - clip.start) / clip.fadeIn);
  if (clip.fadeOut > 0) initialEnvelope = Math.min(initialEnvelope, remaining / clip.fadeOut);
  addPoint(0, volume * Math.min(1, Math.max(0, initialEnvelope)));
  if (clip.fadeIn > 0 && sourceStart < clip.start + clip.fadeIn) {
    addPoint((clip.start + clip.fadeIn - sourceStart) / playbackRate, volume);
  }
  if (clip.fadeOut > 0) {
    const fadeOutStart = clip.end - clip.fadeOut;
    if (sourceStart < fadeOutStart) addPoint((fadeOutStart - sourceStart) / playbackRate, volume);
    addPoint(remaining / playbackRate, 0);
  } else if (remaining > 0) {
    addPoint(remaining / playbackRate, volume);
  }
  return { points, durationSeconds: remaining / playbackRate, sourceStart, playbackRate, volume };
}

export function sanitizeVideoExportFilename(value) {
  const name = String(value ?? "").normalize("NFKC").trim()
    .replace(/\.(?:webm|mp4|mov)$/i, "")
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  const deviceName = name.split(".")[0];
  return name && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(deviceName)
    ? name
    : "ziro-video-timeline";
}

export function validateVideoFile(file, maxBytes = MAX_VIDEO_BYTES) {
  if (!file || typeof file !== "object") throw new TypeError("Pilih satu file video.");
  if (!ACCEPTED_VIDEO_TYPES.has(file.type)) throw new TypeError("Format tidak didukung. Pilih MP4, WebM, atau MOV.");
  if (!Number.isSafeInteger(file.size) || file.size < 0) throw new RangeError("Ukuran file tidak valid.");
  if (file.size === 0) throw new RangeError("File video kosong.");
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || file.size > maxBytes) throw new RangeError("File melebihi batas 200 MB.");
  return true;
}

export function isLocalBlobUrl(value, expectedOrigin = globalThis.location?.origin) {
  if (typeof value !== "string") return false;
  let parsed;
  try { parsed = new URL(value); } catch { return false; }
  if (parsed.protocol !== "blob:" || parsed.origin === "null") return false;
  return typeof expectedOrigin !== "string" || parsed.origin === expectedOrigin;
}

export function probeVideoMetadata(file, options = {}) {
  const {
    createObjectURL = value => URL.createObjectURL(value),
    revokeObjectURL = url => URL.revokeObjectURL(url),
    createVideo = () => document.createElement("video"),
    timeoutMs = 15000,
    expectedOrigin = globalThis.location?.origin,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout
  } = options;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError("Batas waktu pembacaan metadata harus lebih dari nol.");
  }

  return new Promise((resolve, reject) => {
    let url = null;
    let video = null;
    let timer = null;
    let settled = false;

    const cleanup = releaseUrl => {
      if (timer !== null) {
        try { clearTimeoutFn(timer); } catch {}
        timer = null;
      }
      if (video) {
        try { video.removeEventListener("loadedmetadata", onLoaded); } catch {}
        try { video.removeEventListener("error", onError); } catch {}
        try { video.pause?.(); } catch {}
        try {
          video.removeAttribute?.("src");
          video.load?.();
        } catch {}
      }
      if (releaseUrl && url) {
        try { revokeObjectURL(url); } catch {}
      }
    };

    const finish = error => {
      if (settled) return;
      settled = true;
      const duration = video?.duration;
      if (!error && (!Number.isFinite(duration) || duration < 0.01)) {
        error = new RangeError("Durasi video minimal 0,01 detik.");
      }
      cleanup(Boolean(error));
      if (error) reject(error);
      else resolve({ url, duration });
    };

    const onLoaded = () => finish();
    const onError = () => finish(new Error("Browser tidak dapat membaca video ini atau codec tidak didukung."));

    try {
      url = createObjectURL(file);
      if (!isLocalBlobUrl(url, expectedOrigin)) throw new TypeError("Browser gagal membuat URL blob lokal dengan origin yang valid untuk video.");
      video = createVideo();
      if (!video || typeof video.addEventListener !== "function") {
        throw new TypeError("Elemen video tidak tersedia untuk membaca metadata.");
      }
      video.preload = "metadata";
      video.muted = true;
      video.addEventListener("loadedmetadata", onLoaded);
      video.addEventListener("error", onError);
      timer = setTimeoutFn(
        () => finish(new Error("Timeout saat membaca metadata video. Coba file lain atau codec yang didukung browser.")),
        timeoutMs
      );
      video.src = url;
    } catch (error) {
      finish(error);
    }
  });
}

export function formatClipVolumeDb(volume, muted = false) {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError("Volume klip harus berupa angka antara 0 dan 1.");
  }
  if (typeof muted !== "boolean") throw new TypeError("Status mute harus berupa boolean.");
  if (muted || volume === 0) return "−∞ dB";
  return (20 * Math.log10(volume)).toFixed(1) + " dB";
}

export function calculateTimelineDropIndex(sourceIndex,targetIndex,afterTarget,length){
  if(!Number.isInteger(length)||length<1||!Number.isInteger(sourceIndex)||!Number.isInteger(targetIndex)||sourceIndex<0||targetIndex<0||sourceIndex>=length||targetIndex>=length||typeof afterTarget!=="boolean")return -1;
  const insertionIndex=targetIndex+(afterTarget?1:0);
  const finalIndex=insertionIndex-(sourceIndex<insertionIndex?1:0);
  return Math.max(0,Math.min(length-1,finalIndex));
}

export class VideoTimeline {
  constructor() {
    this.clips = [];
    this.sequence = 0;
  }

  add(clip) {
    if (!clip || !clip.file || !isLocalBlobUrl(clip.url) || !Number.isFinite(clip.duration) || clip.duration < 0.01) {
      throw new TypeError("Klip harus memiliki file, URL lokal, dan durasi minimal 0,01 detik.");
    }
    const item = {
      id: `clip-${++this.sequence}`,
      file: clip.file,
      url: clip.url,
      name: String(clip.name || clip.file.name || `Klip ${this.sequence}`),
      duration: clip.duration,
      start: 0,
      end: Math.floor(clip.duration * 100) / 100,
      volume: 1,
      muted: false,
      playbackRate: 1,
      fadeIn: 0,
      fadeOut: 0
    };
    this.clips.push(item);
    return item;
  }

  duplicate(id) {
    const index = this.clips.findIndex(item => item.id === id);
    if (index < 0) throw new RangeError("Klip tidak ditemukan.");
    const source = this.clips[index];
    const duplicate = { ...source, id: `clip-${++this.sequence}`, name: `${source.name} (salinan)` };
    this.clips.splice(index + 1, 0, duplicate);
    return duplicate;
  }

  replace(id, clip) {
    const index = this.clips.findIndex(item => item.id === id);
    if (index < 0) throw new RangeError("Klip tidak ditemukan.");
    const previous = this.clips[index];
    const replacement = this.add(clip);
    this.clips.pop();
    replacement.id = previous.id;
    this.clips[index] = replacement;
    return { previous, replacement };
  }

  remove(id) {
    const index = this.clips.findIndex(item => item.id === id);
    if (index < 0) return null;
    return this.clips.splice(index, 1)[0];
  }

  move(id, offset) {
    const index = this.clips.findIndex(item => item.id === id);
    const target = index + offset;
    if (index < 0 || !Number.isInteger(offset) || offset === 0 || target < 0 || target >= this.clips.length) return false;
    [this.clips[index], this.clips[target]] = [this.clips[target], this.clips[index]];
    return true;
  }

  moveTo(id, targetIndex) {
    const currentIndex = this.clips.findIndex(item => item.id === id);
    if (currentIndex < 0 || !Number.isInteger(targetIndex) ||
        targetIndex < 0 || targetIndex >= this.clips.length || targetIndex === currentIndex) return false;
    const [clip] = this.clips.splice(currentIndex, 1);
    this.clips.splice(targetIndex, 0, clip);
    return true;
  }

  trim(id, start, end) {
    const clip = this.clips.find(item => item.id === id);
    if (!clip) throw new RangeError("Klip tidak ditemukan.");
    const rawFrom = Number(start);
    const rawTo = Number(end);
    if (!Number.isFinite(rawFrom) || !Number.isFinite(rawTo) ||
        rawFrom < 0 || rawTo > clip.duration || rawTo - rawFrom < 0.01) {
      throw new RangeError("Rentang trim harus berdurasi minimal 0,01 detik dan berada di dalam sumber.");
    }
    const from = Math.round(rawFrom * 100) / 100;
    const to = Math.round(rawTo * 100) / 100;
    if (from < 0 || to > clip.duration || to - from < 0.01) {
      throw new RangeError("Rentang trim harus berdurasi minimal 0,01 detik dan berada di dalam sumber.");
    }
    clip.start = from;
    clip.end = to;
    const duration = to - from;
    clip.fadeIn = Math.min(clip.fadeIn ?? 0, duration);
    clip.fadeOut = Math.min(clip.fadeOut ?? 0, Math.max(0, duration - clip.fadeIn));
    return clip;
  }

  split(id, at) {
    const index = this.clips.findIndex(item => item.id === id);
    if (index < 0) throw new RangeError("Klip tidak ditemukan.");
    const clip = this.clips[index];
    const rawAt = Number(at);
    if (!Number.isFinite(rawAt) || rawAt - clip.start < 0.01 || clip.end - rawAt < 0.01) {
      throw new RangeError("Posisi pisah harus menyisakan minimal 0,01 detik pada kedua bagian.");
    }
    const boundary = Math.round(rawAt * 100) / 100;
    if (boundary <= clip.start || boundary >= clip.end ||
        boundary - clip.start < 0.01 || clip.end - boundary < 0.01) {
      throw new RangeError("Posisi pisah harus menyisakan minimal 0,01 detik pada kedua bagian.");
    }
    const originalEnd = clip.end;
    const originalFadeIn = clip.fadeIn ?? 0;
    const originalFadeOut = clip.fadeOut ?? 0;
    clip.end = boundary;
    clip.fadeIn = Math.min(originalFadeIn, boundary - clip.start);
    clip.fadeOut = 0;
    const second = {
      ...clip,
      id: `clip-${++this.sequence}`,
      name: `${clip.name} (bagian 2)`,
      start: boundary,
      end: originalEnd,
      fadeIn: 0,
      fadeOut: Math.min(originalFadeOut, originalEnd - boundary)
    };
    this.clips.splice(index + 1, 0, second);
    return { first: clip, second };
  }

  setVolume(id, volume) {
    const clip = this.clips.find(item => item.id === id);
    if (!clip) throw new RangeError("Klip tidak ditemukan.");
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
      throw new RangeError("Volume klip harus berupa angka antara 0 dan 1.");
    }
    clip.volume = Math.round(volume * 100) / 100;
    return clip;
  }

  setMuted(id, muted) {
    const clip = this.clips.find(item => item.id === id);
    if (!clip) throw new RangeError("Klip tidak ditemukan.");
    if (typeof muted !== "boolean") throw new TypeError("Status mute harus berupa boolean.");
    clip.muted = muted;
    return clip;
  }

  setAudioFades(id, fadeIn, fadeOut) {
    const clip = this.clips.find(item => item.id === id);
    if (!clip) throw new RangeError("Klip tidak ditemukan.");
    if (!Number.isFinite(fadeIn) || !Number.isFinite(fadeOut) ||
        fadeIn < 0 || fadeOut < 0 || fadeIn > MAX_AUDIO_FADE_SECONDS || fadeOut > MAX_AUDIO_FADE_SECONDS) {
      throw new RangeError("Fade-in dan fade-out harus berada antara 0 dan 10 detik.");
    }
    const nextIn = Math.round(fadeIn * 100) / 100;
    const nextOut = Math.round(fadeOut * 100) / 100;
    if (nextIn + nextOut > clip.end - clip.start + 1e-9) {
      throw new RangeError("Gabungan fade-in dan fade-out tidak boleh melebihi durasi klip.");
    }
    clip.fadeIn = nextIn;
    clip.fadeOut = nextOut;
    return clip;
  }

  setPlaybackRate(id, playbackRate) {
    const clip = this.clips.find(item => item.id === id);
    if (!clip) throw new RangeError("Klip tidak ditemukan.");
    if (typeof playbackRate !== "number" || !VIDEO_PLAYBACK_RATES.has(playbackRate)) {
      throw new RangeError("Kecepatan klip harus 0,5×, 0,75×, 1×, 1,25×, 1,5×, atau 2×.");
    }
    clip.playbackRate = playbackRate;
    return clip;
  }

  totalDuration(fromIndex = 0, playbackRate) {
    const hasOverride = arguments.length > 1;
    const override = hasOverride ? Number(playbackRate) : null;
    if (hasOverride && (!Number.isFinite(override) || override <= 0)) throw new RangeError("Kecepatan pemutaran tidak valid.");
    return this.clips.slice(fromIndex).reduce((total, clip) => {
      const rate = hasOverride ? override : (Number.isFinite(clip.playbackRate) ? clip.playbackRate : 1);
      if (!Number.isFinite(rate) || rate <= 0) throw new RangeError("Kecepatan klip tidak valid.");
      return total + (clip.end - clip.start) / rate;
    }, 0);
  }

  snapshot(fromIndex = 0) {
    return this.clips.slice(fromIndex).map(clip => ({ ...clip }));
  }
}
