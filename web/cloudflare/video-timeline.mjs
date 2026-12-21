import { ACCEPTED_VIDEO_TYPES, MAX_AUDIO_FADE_SECONDS, MAX_VIDEO_BYTES, VideoTimeline, buildAudioFadeAutomation, buildAudioFadeCurve, calculateTimelineExportDurationMs, calculateTimelineDropIndex, calculateVideoExportDimensions, validateVideoExportFrameRate, probeVideoMetadata, sanitizeVideoExportFilename, validateVideoFile, formatClipVolumeDb } from "./video-timeline-core.mjs"
export { VideoTimeline, validateVideoFile };

const timeline = new VideoTimeline();
const $ = id => document.getElementById(id);
const video = $("preview");
const fileInput = $("videoFile");
const clipList = $("clipList");
const exportButton = $("export");
const exportFilenameInput = $("exportFilename");
const exportFilenamePreview = $("exportFilenamePreview");
let selectedId = null;
let draggedClipId = null;
let importMode = "replace";
let loadingSequence = 0;
let playbackSequence = 0;
let playingTimeline = false;
let recording = false;
let transitionInProgress = false;
let audioContext = null;
let mediaSource = null;
let audioDestination = null;
let gainNode = null;
let exportStream = null;
let activeRecorder = null;
let frameRequest = 0;
let audioFrameRequestId = 0;
let audioFrameRequestType = "";
let audioFrameSequence = 0;
let activeExportClip = null;
let exportAudioEnabled = false;
let sourceObjectUrls = new Set();

function say(message) { $("status").textContent = message; }
function updateExportFilenamePreview() {
  if (!exportFilenameInput || !exportFilenamePreview) return;
  exportFilenamePreview.textContent = sanitizeVideoExportFilename(exportFilenameInput.value) + ".webm";
}
if (exportFilenameInput) {
  exportFilenameInput.addEventListener("input", updateExportFilenamePreview);
  updateExportFilenamePreview();
}
function selectedClip() { return timeline.clips.find(clip => clip.id === selectedId) || null; }
function safeName(name) { return String(name).replace(/[\u0000-\u001f\\/:*?"<>|]+/g, "_").slice(0, 100) || "video"; }

function releaseSourceUrl(url) {
  if (!url || timeline.clips.some(clip => clip.url === url)) return false;
  if (!sourceObjectUrls.delete(url)) return false;
  URL.revokeObjectURL(url);
  return true;
}

function applyClipVolume(clip) {
  if (!clip) return;
  const volume = clip.muted === true ? 0 : Number.isFinite(clip.volume) ? Math.min(1, Math.max(0, clip.volume)) : 1;
  if (gainNode && audioContext && audioContext.state !== "closed") {
    const now = audioContext.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    if (volume === 0 || exportAudioEnabled) gainNode.gain.setValueAtTime(volume, now);
    else gainNode.gain.setTargetAtTime(volume, now, 0.02);
    video.volume = 1;
  } else video.volume = volume;
}

function primeClipAudio(clip) {
  if (!clip || !gainNode || !audioContext || audioContext.state === "closed") return false;
  const volume = clip.muted === true ? 0 : Number.isFinite(clip.volume) ? Math.min(1, Math.max(0, clip.volume)) : 1;
  const currentTime = Math.min(clip.end, Math.max(clip.start, Number(video.currentTime) || clip.start));
  const elapsedSource = Math.max(0, currentTime - clip.start);
  const remainingSource = Math.max(0, clip.end - currentTime);
  let envelope = 1;
  if ((clip.fadeIn ?? 0) > 0) envelope = Math.min(envelope, elapsedSource / clip.fadeIn);
  if ((clip.fadeOut ?? 0) > 0) envelope = Math.min(envelope, remainingSource / clip.fadeOut);
  const now = audioContext.currentTime;
  gainNode.gain.cancelScheduledValues(now);
  gainNode.gain.setValueAtTime(volume * Math.min(1, Math.max(0, envelope)), now);
  return true;
}

function scheduleClipAudio(clip, sourceTime = video.currentTime, { preserveCurrentValue = false } = {}) {
  if (!clip || !gainNode || !audioContext || audioContext.state === "closed") return false;
  const { points, durationSeconds, volume } = buildAudioFadeAutomation(clip, sourceTime);
  const now = audioContext.currentTime;
  const gain = gainNode.gain;
  if (!preserveCurrentValue) gain.cancelScheduledValues(now);
  if (durationSeconds <= 0) { gain.setValueAtTime(0, now); return true; }
  if (!(clip.fadeIn > 0) && !(clip.fadeOut > 0)) {
    if (volume === 0) gain.setValueAtTime(0, now);
    else gain.setTargetAtTime(volume, now, 0.02);
    return true;
  }
  // Schedule explicit source-clock breakpoints. Each endpoint remains an
  // ordinary automation event, including the final silence after fade-out.
  const curveStart = now + 0.005;
  gain.setValueAtTime(points[0].gain, curveStart);
  for (const point of points.slice(1)) {
    const time = curveStart + point.timeSeconds;
    gain.linearRampToValueAtTime(point.gain, time);
  }
  return true;
}

function scheduleExportAudioOnPlaying(clip) {
  if (!clip || (!(clip.fadeIn > 0) && !(clip.fadeOut > 0))) return false;
  // primeClipAudio sets an explicit value before playback, ending any earlier
  // volume target automation. Preserve that point: cancelling it again here
  // would allow the old target to resume after the fade curve ends.
  return scheduleClipAudio(clip, video.currentTime, { preserveCurrentValue: true });
}

function cancelPendingAudioFrame() {
  audioFrameSequence++;
  if (audioFrameRequestId) {
    if (audioFrameRequestType === "video") video.cancelVideoFrameCallback?.(audioFrameRequestId);
    else cancelAnimationFrame(audioFrameRequestId);
  }
  audioFrameRequestId = 0;
  audioFrameRequestType = "";
}

function scheduleAudioOnPresentedFrame(clip) {
  if (!clip || (!(clip.fadeIn > 0) && !(clip.fadeOut > 0))) return;
  cancelPendingAudioFrame();
  const sequence = audioFrameSequence;
  const apply = sourceTime => {
    if (sequence !== audioFrameSequence || video.paused || recording) return;
    if (selectedId === clip.id) schedulePreviewAudio(clip, sourceTime);
  };
  if (typeof video.requestVideoFrameCallback === "function") {
    audioFrameRequestType = "video";
    audioFrameRequestId = video.requestVideoFrameCallback((_, metadata) => {
      audioFrameRequestId = 0;
      audioFrameRequestType = "";
      const sourceTime = Number.isFinite(metadata?.mediaTime) ? metadata.mediaTime : video.currentTime;
      apply(sourceTime);
    });
    return;
  }
  const initialTime = video.currentTime;
  const deadline = performance.now() + 500;
  const poll = () => {
    if (sequence !== audioFrameSequence || video.paused) {
      audioFrameRequestId = 0;
      audioFrameRequestType = "";
      return;
    }
    const currentTime = video.currentTime;
    if (currentTime > initialTime + 0.001 || performance.now() >= deadline) {
      audioFrameRequestId = 0;
      audioFrameRequestType = "";
      apply(currentTime);
      return;
    }
    audioFrameRequestType = "animation";
    audioFrameRequestId = requestAnimationFrame(poll);
  };
  poll();
}

function schedulePreviewAudio(clip, sourceTime) {
  if (!clip || (!(clip.fadeIn > 0) && !(clip.fadeOut > 0))) return;
  try {
    const tracks = ensureAudioGraph();
    if (!tracks?.length) throw new Error("AudioContext tidak tersedia untuk fade audio.");
    if (audioContext.state === "running") {
      scheduleClipAudio(clip, sourceTime);
      return;
    }
    const now = audioContext.currentTime;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(0, now);
    audioContext.resume().then(() => {
      if (audioContext.state === "running" && !recording && selectedId === clip.id && !video.paused) {
        scheduleAudioOnPresentedFrame(clip);
      }
    }).catch(error => say("Fade audio pratinjau tidak dapat dijalankan: " + error.message));
  } catch (error) {
    say("Fade audio membutuhkan Web Audio API: " + error.message);
  }
}

function updateDuration() {
  $("timelineDuration").textContent = `Total timeline: ${timeline.totalDuration().toFixed(2)} dtk`;
}

function renderTimeline() {
  clipList.replaceChildren();
  timeline.clips.forEach((clip, index) => {
    const row = document.createElement("li");
    row.className = "video-clip-row" + (clip.id === selectedId ? " is-selected" : "");
    row.dataset.clipId = clip.id;
    const dragHandle = document.createElement("button");
    dragHandle.type = "button";
    dragHandle.className = "video-clip-drag";
    dragHandle.textContent = "⋮⋮";
    dragHandle.title = "Seret untuk mengurutkan";
    dragHandle.setAttribute("aria-label", `Seret ${clip.name} untuk mengurutkan`);
    dragHandle.draggable = true;
    dragHandle.disabled = recording;
    dragHandle.addEventListener("dragstart", event => {
      if (recording) { event.preventDefault(); return; }
      draggedClipId = clip.id;
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", clip.id);
      }
      row.classList.add("is-dragging");
    });
    dragHandle.addEventListener("dragend", () => {
      draggedClipId = null;
      for (const item of clipList.querySelectorAll(".video-clip-row")) {
        item.classList.remove("is-dragging");
        delete item.dataset.dropPosition;
      }
    });
    row.addEventListener("dragover", event => {
      if (recording || !draggedClipId || draggedClipId === clip.id) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const rect = row.getBoundingClientRect();
      row.dataset.dropPosition = event.clientY >= rect.top + rect.height / 2 ? "after" : "before";
    });
    row.addEventListener("dragleave", event => {
      if (!row.contains(event.relatedTarget)) delete row.dataset.dropPosition;
    });
    row.addEventListener("drop", event => {
      if (recording || !draggedClipId) return;
      event.preventDefault();
      const sourceId = draggedClipId;
      const sourceIndex = timeline.clips.findIndex(item => item.id === sourceId);
      const targetIndex = timeline.clips.findIndex(item => item.id === clip.id);
      const rect = row.getBoundingClientRect();
      const afterTarget = row.dataset.dropPosition
        ? row.dataset.dropPosition === "after"
        : event.clientY >= rect.top + rect.height / 2;
      const dropIndex = calculateTimelineDropIndex(sourceIndex, targetIndex, afterTarget, timeline.clips.length);
      draggedClipId = null;
      delete row.dataset.dropPosition;
      if (dropIndex < 0 || !timeline.moveTo(sourceId, dropIndex)) return;
      renderTimeline();
      updateDuration();
      say("Urutan klip diperbarui dengan drag-and-drop.");
    });
    const select = document.createElement("button");
    select.type = "button";
    select.className = "video-clip-select";
    select.textContent = String(index + 1) + ". " + clip.name + " · " + (clip.end - clip.start).toFixed(2) + " dtk · " + (clip.playbackRate ?? 1) + "× · Audio " + (clip.muted ? "MUTE · tersimpan " + Math.round((clip.volume ?? 1) * 100) + "%" : Math.round((clip.volume ?? 1) * 100) + "%") + " · Fade " + (clip.fadeIn ?? 0).toFixed(2) + "/" + (clip.fadeOut ?? 0).toFixed(2) + " s";
    select.setAttribute("aria-pressed", String(clip.id === selectedId));
    select.addEventListener("click", () => selectClip(clip.id, true));
    const up = document.createElement("button");
    up.type = "button"; up.textContent = "↑"; up.setAttribute("aria-label", `Naikkan ${clip.name}`); up.disabled = index === 0 || recording;
    up.addEventListener("click", () => { timeline.move(clip.id, -1); renderTimeline(); updateDuration(); });
    const down = document.createElement("button");
    down.type = "button"; down.textContent = "↓"; down.setAttribute("aria-label", `Turunkan ${clip.name}`); down.disabled = index === timeline.clips.length - 1 || recording;
    down.addEventListener("click", () => { timeline.move(clip.id, 1); renderTimeline(); updateDuration(); });
    const duplicate = document.createElement("button");
    duplicate.type = "button"; duplicate.textContent = "Duplikat";
    duplicate.setAttribute("aria-label", `Duplikat ${clip.name}`); duplicate.disabled = recording;
    duplicate.addEventListener("click", () => duplicateTimelineClip(clip.id));
    const remove = document.createElement("button");
    remove.type = "button"; remove.textContent = "Hapus"; remove.setAttribute("aria-label", `Hapus ${clip.name}`); remove.disabled = recording;
    remove.addEventListener("click", () => removeClip(clip.id));
    row.append(dragHandle, select, up, down, duplicate, remove);
    clipList.append(row);
  });
  $("timeline").hidden = timeline.clips.length === 0;
  $("controls").hidden = timeline.clips.length === 0;
  $("empty").hidden = timeline.clips.length > 0;
  video.hidden = timeline.clips.length === 0;
  $("addClip").disabled = recording;
  exportButton.disabled = recording || timeline.clips.length === 0;
  const splitButton = $("splitAtPlayhead");
  if (splitButton) splitButton.disabled = recording || !selectedClip();
  updateDuration();
}


function duplicateTimelineClip(clipId) {
  if (recording) return null;
  const source = timeline.clips.find(clip => clip.id === clipId);
  if (!source) return null;
  const duplicate = timeline.duplicate(clipId);
  playingTimeline = false;
  transitionInProgress = false;
  playbackSequence++;
  selectedId = duplicate.id;
  syncTrimFields(duplicate);
  renderTimeline();
  loadClip(duplicate, { time: duplicate.start });
  say(`Klip ${source.name} diduplikasi. Sumber media lokal digunakan bersama.`);
  return duplicate;
}

function syncTrimFields(clip) {
  if (!clip) return;
  const max = String(Math.floor(clip.duration * 100) / 100);
  for (const id of ["start", "end", "startExact", "endExact"]) $(id).max = max;
  $("start").value = String(clip.start); $("startExact").value = clip.start.toFixed(2);
  $("end").value = String(clip.end); $("endExact").value = clip.end.toFixed(2);
  $("startValue").textContent = clip.start.toFixed(1); $("endValue").textContent = clip.end.toFixed(1);
  $("clipDuration").textContent = `Durasi klip: ${(clip.end - clip.start).toFixed(2)} detik`;
  const volumePercent = Math.round((clip.volume ?? 1) * 100);
  const volumeControl = $("clipVolume");
  const volumeLabel = $("clipVolumeValue");
  if (volumeControl) volumeControl.value = String(volumePercent);
  if (volumeLabel) volumeLabel.textContent = volumePercent + "%";
  const volumeDbLabel = $("clipVolumeDb");
  if (volumeDbLabel) volumeDbLabel.textContent = formatClipVolumeDb(clip.volume ?? 1, Boolean(clip.muted));
  const playbackRateControl = $("playbackRate");
  if (playbackRateControl) playbackRateControl.value = String(clip.playbackRate ?? 1);
  const fadeInControl = $("fadeIn"), fadeOutControl = $("fadeOut");
  const clipDuration = clip.end - clip.start;
  if (fadeInControl) { fadeInControl.max = String(Math.min(MAX_AUDIO_FADE_SECONDS, clipDuration)); fadeInControl.value = String(clip.fadeIn ?? 0); }
  if (fadeOutControl) { fadeOutControl.max = String(Math.min(MAX_AUDIO_FADE_SECONDS, Math.max(0, clipDuration - (clip.fadeIn ?? 0)))); fadeOutControl.value = String(clip.fadeOut ?? 0); }
  const muteButton = $("toggleClipMute");
  if (muteButton) {
    muteButton.textContent = clip.muted ? "Aktifkan audio" : "Bisukan klip";
    muteButton.setAttribute("aria-pressed", String(Boolean(clip.muted)));
    muteButton.disabled = recording;
  }
  const fadeInLabel = $("fadeInValue"), fadeOutLabel = $("fadeOutValue");
  if (fadeInLabel) fadeInLabel.textContent = (clip.fadeIn ?? 0).toFixed(2) + " s";
  if (fadeOutLabel) fadeOutLabel.textContent = (clip.fadeOut ?? 0).toFixed(2) + " s";
  applyClipVolume(clip);
}

function loadClip(clip, { time = clip.start, autoplay = false, token = ++loadingSequence } = {}) {
  video.pause();
  if (video.src !== clip.url) {
    video.src = clip.url;
    video.load();
  }
  const ready = () => {
    if (token !== loadingSequence || selectedId !== clip.id && !recording) return;
    applyClipVolume(clip);
    video.currentTime = Math.min(clip.end, Math.max(clip.start, time));
    video.playbackRate = Number.isFinite(clip.playbackRate) ? clip.playbackRate : 1;
    if (autoplay) { playingTimeline = true; transitionInProgress = false; video.play().catch(() => say("Tekan play untuk melanjutkan pratinjau timeline.")); }
  };
  if (video.readyState >= 1 && video.src === clip.url) ready();
  else {
    video.addEventListener("loadedmetadata", ready, { once: true });
    video.addEventListener("error", () => { if (token === loadingSequence) { playingTimeline = false; transitionInProgress = false; say(`Gagal membuka klip ${clip.name}; codec mungkin tidak didukung.`); } }, { once: true });
  }
}

function selectClip(id, seekToStart = false) {
  const clip = timeline.clips.find(item => item.id === id);
  if (!clip || recording) return;
  playingTimeline = false; transitionInProgress = false; playbackSequence++;
  selectedId = id;
  syncTrimFields(clip); renderTimeline();
  loadClip(clip, { time: seekToStart ? clip.start : Math.max(clip.start, Math.min(video.currentTime, clip.end)) });
}

async function probeFile(file) {
  const metadata = await probeVideoMetadata(file, {
    createVideo: () => document.createElement("video")
  });
  sourceObjectUrls.add(metadata.url);
  return metadata;
}

async function importFile(file, mode) {
  if (!file) return;
  try { validateVideoFile(file, MAX_VIDEO_BYTES); }
  catch (error) { say(error.message); return; }
  say("Memeriksa metadata video secara lokal…");
  let unclaimedUrl = null;
  try {
    const meta = await probeFile(file);
    unclaimedUrl = meta.url;
    const current = selectedClip();
    let clip;
    if (mode === "replace" && current) {
      const result = timeline.replace(current.id, { file, url: meta.url, duration: meta.duration, name: file.name });
      releaseSourceUrl(result.previous.url);
      clip = result.replacement;
    } else clip = timeline.add({ file, url: meta.url, duration: meta.duration, name: file.name });
    unclaimedUrl = null;
    selectedId = clip.id; syncTrimFields(clip); renderTimeline(); loadClip(clip, { time: clip.start });
    say(`${clip.name} siap dan tetap berada di perangkat ini.`);
  } catch (error) {
    if (unclaimedUrl) { URL.revokeObjectURL(unclaimedUrl); sourceObjectUrls.delete(unclaimedUrl); }
    say(error.message || "Video gagal dimuat.");
  }
}

function removeClip(id) {
  const wasSelected = selectedId === id;
  if (wasSelected) {
    playingTimeline = false; transitionInProgress = false; playbackSequence++; loadingSequence++;
    video.pause();
  }
  const removed = timeline.remove(id);
  if (!removed) return;
  releaseSourceUrl(removed.url);
  if (wasSelected) {
    const fallback = timeline.clips[Math.min(timeline.clips.length - 1, 0)];
    selectedId = fallback?.id || null;
    if (fallback) { syncTrimFields(fallback); loadClip(fallback); }
    else { video.pause(); video.removeAttribute("src"); video.load(); }
  }
  renderTimeline(); say("Klip dihapus dari timeline.");
}

function applyTrim(which) {
  const clip = selectedClip(); if (!clip) return;
  const start = Number($("startExact").value), end = Number($("endExact").value);
  try { timeline.trim(clip.id, which === "start" ? start : Number($("start").value), which === "end" ? end : Number($("end").value)); }
  catch (error) { say(error.message); syncTrimFields(clip); return; }
  syncTrimFields(clip); renderTimeline();
}

function splitSelectedAtPlayhead() {
  const clip = selectedClip();
  if (!clip || recording) return;
  const playhead = Number(video.currentTime);
  if (!Number.isFinite(playhead)) { say("Posisi playhead belum tersedia."); return; }
  try {
    const result = timeline.split(clip.id, playhead);
    playingTimeline = false; transitionInProgress = false; playbackSequence++; loadingSequence++;
    video.pause();
    selectedId = result.second.id;
    syncTrimFields(result.second);
    renderTimeline();
    loadClip(result.second, { time: result.second.start });
    say(`Klip dibagi pada ${result.second.start.toFixed(2)} detik. Kedua bagian tetap memakai sumber lokal yang sama.`);
  } catch (error) {
    say(error.message);
  }
}

function setTrimFromPlayhead(which) {
  const clip = selectedClip();
  if (!clip || !Number.isFinite(video.currentTime)) { say("Posisi playhead belum tersedia."); return; }
  const value = Math.min(clip.duration, Math.max(0, Math.round(video.currentTime * 100) / 100)).toFixed(2);
  if (which === "start") { $("startExact").value = value; $("start").value = value; }
  else { $("endExact").value = value; $("end").value = value; }
  applyTrim(which);
}

async function nextTimelineClip({ autoplay = true } = {}) {
  const index = timeline.clips.findIndex(clip => clip.id === selectedId);
  const next = timeline.clips[index + 1];
  if (!next) { playingTimeline = false; transitionInProgress = false; video.pause(); return; }
  playingTimeline = false; transitionInProgress = true; selectedId = next.id; syncTrimFields(next); renderTimeline();
  const token = ++loadingSequence;
  loadClip(next, { time: next.start, autoplay, token });
}

function handleTimelineTime() {
  if (!playingTimeline || recording || transitionInProgress) return;
  const clip = selectedClip();
  if (clip && video.currentTime >= clip.end - 0.015) nextTimelineClip();
}

function setLocked(value) {
  recording = value;
  ["videoFile", "start", "end", "startExact", "endExact", "playbackRate", "clipVolume", "toggleClipMute", "fadeIn", "fadeOut", "previewClip", "reset", "addClip", "includeAudio", "exportResolution", "exportFrameRate", "exportFilename", "splitAtPlayhead"].forEach(id => { const control = $(id); if (control) control.disabled = value; });
  renderTimeline();
}

function waitForMetadata(clip) {
  if (video.src === clip.url && video.readyState >= 1) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("Timeout saat membuka sumber klip.")), 15000);
    const finish = error => {
      clearTimeout(timer); video.removeEventListener("loadedmetadata", loaded); video.removeEventListener("error", failed);
      error ? reject(error) : resolve();
    };
    const loaded = () => finish(); const failed = () => finish(new Error(`Gagal memuat ${clip.name}.`));
    video.addEventListener("loadedmetadata", loaded, { once: true }); video.addEventListener("error", failed, { once: true });
    video.src = clip.url; video.load();
  });
}

function seekVideo(seconds) {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - seconds) < 0.005) { resolve(); return; }
    const timer = setTimeout(() => finish(new Error("Seek klip ekspor timeout.")), 10000);
    const finish = error => { clearTimeout(timer); video.removeEventListener("seeked", done); video.removeEventListener("error", fail); error ? reject(error) : resolve(); };
    const done = () => finish(); const fail = () => finish(new Error("Seek klip gagal."));
    video.addEventListener("seeked", done, { once: true }); video.addEventListener("error", fail, { once: true });
    video.currentTime = seconds;
  });
}

function ensureAudioGraph() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContext) {
    audioContext = new AudioContextClass();
    mediaSource = audioContext.createMediaElementSource(video);
    audioDestination = audioContext.createMediaStreamDestination();
    gainNode = audioContext.createGain();
    gainNode.gain.value = selectedClip()?.volume ?? 1;
    video.volume = 1;
    mediaSource.connect(gainNode);
    gainNode.connect(audioContext.destination);
    gainNode.connect(audioDestination);
  }
  return audioDestination.stream.getAudioTracks();
}

function startRecorderSegment(recorder) {
  const state = recorder.state;
  const eventName = state === "inactive" ? "start" : state === "paused" ? "resume" : null;
  if (!eventName) throw new Error("Perekam lokal tidak berada pada status siap untuk memulai segmen.");

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      recorder.removeEventListener(eventName, onReady);
      recorder.removeEventListener("error", onError);
    };
    const finish = error => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) {
        reject(error);
      } else resolve();
    };
    const onReady = () => finish();
    const onError = event => finish(event.error || new Error("MediaRecorder gagal memulai segmen."));
    const timer = setTimeout(() => finish(new Error("Timeout saat perekam lokal memulai segmen.")), 5000);
    recorder.addEventListener(eventName, onReady, { once: true });
    recorder.addEventListener("error", onError, { once: true });
    // Start/resume capture before playback so the first media frames are not
    // omitted. Container duration is calculated from the edited timeline below.
    try {
      if (state === "inactive") recorder.start(250);
      else recorder.resume();
    } catch (error) {
      finish(error);
    }
  });
}

function stopFramePump() { if (frameRequest) cancelAnimationFrame(frameRequest); frameRequest = 0; }

async function exportTimeline() {
  if (recording || !timeline.clips.length) return;
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { say("Browser perlu mendukung MediaRecorder dan canvas captureStream untuk ekspor lokal."); return; }
  const clips = timeline.snapshot();
  const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(type => MediaRecorder.isTypeSupported(type));
  if (!mime) { say("Codec WebM tidak tersedia di browser ini."); return; }
  const sourceWidth = video.videoWidth || 1280;
  const sourceHeight = video.videoHeight || 720;
  let exportDimensions;
  try {
    exportDimensions = calculateVideoExportDimensions(sourceWidth, sourceHeight, Number($("exportResolution").value));
  } catch (error) {
    say("Resolusi ekspor tidak valid: " + error.message);
    return;
  }
  let frameRate;
  try {
    frameRate = validateVideoExportFrameRate(Number($("exportFrameRate").value));
  } catch (error) {
    say("Frame rate ekspor tidak valid: " + error.message);
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = exportDimensions.width;
  canvas.height = exportDimensions.height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) { say("Canvas ekspor tidak tersedia."); return; }

  const includeAudio = $("includeAudio").checked;
  let audioTracks = [];
  setLocked(true); video.controls = false; video.pause(); playingTimeline = false; transitionInProgress = false; playbackSequence++; loadingSequence++;
  exportAudioEnabled = includeAudio;
  try {
    if (includeAudio) {
      audioTracks = ensureAudioGraph() || [];
      if (!audioTracks.length) throw new Error("AudioContext tidak tersedia di browser ini.");
      if (audioContext?.state === "suspended") await audioContext.resume();
    }
  } catch (error) {
    video.controls = true; setLocked(false); exportAudioEnabled = false; activeExportClip = null; cancelPendingAudioFrame();
    say(`Audio lokal tidak dapat disiapkan: ${error.message}`);
    return;
  }
  let videoStream;
  try {
    // Start canvas capture only after the AudioContext clock is running so the
    // independently sourced MediaStream tracks share the same export start.
    videoStream = canvas.captureStream(frameRate);
  } catch (error) {
    video.controls = true; setLocked(false); exportAudioEnabled = false; activeExportClip = null; cancelPendingAudioFrame();
    say(`Stream video tidak dapat disiapkan: ${error.message}`);
    return;
  }
  for (const track of audioTracks) videoStream.addTrack(track);
  exportStream = videoStream;
  const chunks = [];
  let recorder;
  say("Merender seluruh timeline secara lokal. Jangan tutup halaman sampai selesai.");
  const pump = () => {
    if (recording && video.readyState >= 2 && video.videoWidth) {
      context.fillStyle = "#000"; context.fillRect(0, 0, canvas.width, canvas.height);
      const scale = Math.min(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const drawWidth = video.videoWidth * scale, drawHeight = video.videoHeight * scale;
      context.drawImage(video, (canvas.width - drawWidth) / 2, (canvas.height - drawHeight) / 2, drawWidth, drawHeight);
    }
    if (recording) frameRequest = requestAnimationFrame(pump);
  };
  try {
    recorder = new MediaRecorder(videoStream, { mimeType: mime }); activeRecorder = recorder;
    recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
    let failRecording;
    const recorderFailure = new Promise((_, reject) => { failRecording = reject; });
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.onerror = event => {
      failRecording(event.error || new Error("MediaRecorder gagal."));
      if (recorder.state !== "inactive") { try { recorder.stop(); } catch {} }
    };
    frameRequest = requestAnimationFrame(pump);
    for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
      if (clipIndex > 0 && recorder.state === "recording") {
        recorder.pause();
        // MediaRecorder excludes this transition from the output timeline.
        // Freeze the Web Audio clock too, otherwise scheduled gain automation
        // advances while the recorder is paused and the next clip drifts.
        if (includeAudio && audioContext?.state === "running") await audioContext.suspend();
      }
      const clip = clips[clipIndex];
      activeExportClip = clip;
      applyClipVolume(clip);
      await waitForMetadata(clip);
      await seekVideo(clip.start);
      video.playbackRate = Number.isFinite(clip.playbackRate) ? clip.playbackRate : 1;
      if (includeAudio && audioContext?.state === "suspended") await audioContext.resume();
      if (includeAudio) primeClipAudio(clip);
      // Start/resume capture before playback so MediaRecorder cannot miss the
      // first media frames or the beginning of a clip's audio envelope.
      await Promise.race([startRecorderSegment(recorder), recorderFailure]);
      await Promise.race([video.play(), recorderFailure]);
      if (recorder.state !== "recording") throw new Error("Perekam lokal tidak mulai saat video siap diputar.");
      await Promise.race([new Promise((resolve, reject) => {
        let videoFrameCallbackId = 0;
        let animationFrameId = 0;
        const stopWatching = () => {
          if (videoFrameCallbackId) video.cancelVideoFrameCallback?.(videoFrameCallbackId);
          if (animationFrameId) cancelAnimationFrame(animationFrameId);
          videoFrameCallbackId = 0; animationFrameId = 0;
        };
        const timer = setTimeout(() => finish(new Error(`Render ${clip.name} timeout.`)), Math.max(30000, (clip.end - clip.start) * 1000 / (clip.playbackRate ?? 1) + 15000));
        const finish = error => {
          clearTimeout(timer); stopWatching(); video.removeEventListener("ended", ended); video.removeEventListener("error", failed);
          cancelPendingAudioFrame(); video.pause(); error ? reject(error) : resolve();
        };
        const ended = () => finish(); const failed = () => finish(new Error(`Render ${clip.name} gagal.`));
        const checkFrame = (_, metadata) => {
          videoFrameCallbackId = 0;
          // The audio clock follows the media element playback position, not the
          // decoded frame presentation timestamp. Chromium can report a frame
          // mediaTime that jumps ahead of currentTime, causing gain ramps to be
          // scheduled farther into the future than the audio clock actually runs.
          const mediaTime = Number.isFinite(video.currentTime)
            ? video.currentTime
            : Number.isFinite(metadata?.mediaTime) ? metadata.mediaTime : clip.start;
          if (mediaTime >= clip.end - 0.015) finish();
          else videoFrameCallbackId = video.requestVideoFrameCallback(checkFrame);
        };
        const pollFrame = () => {
          animationFrameId = 0;
          if (video.currentTime >= clip.end - 0.015) finish();
          else animationFrameId = requestAnimationFrame(pollFrame);
        };
        video.addEventListener("ended", ended, { once: true }); video.addEventListener("error", failed, { once: true });
        if (typeof video.requestVideoFrameCallback === "function") videoFrameCallbackId = video.requestVideoFrameCallback(checkFrame);
        else animationFrameId = requestAnimationFrame(pollFrame);
      }), recorderFailure]);
      activeExportClip = null;
    }
    video.pause();
    recorder.stop(); await stopped;
    const blob = new Blob(chunks, { type: mime });
    if (!blob.size || !chunks.some(chunk => chunk.size > 0)) throw new Error("Browser tidak menghasilkan data video.");
    const encodedDurationMs = calculateTimelineExportDurationMs(clips, {
      includeAudio,
      audioBaseLatency: audioContext?.baseLatency ?? 0
    });
    const finalBlob = await addWebmDuration(blob, encodedDurationMs);
    const url = URL.createObjectURL(finalBlob); sourceObjectUrls.add(url);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${sanitizeVideoExportFilename($("exportFilename").value)}.webm`; anchor.click();
    setTimeout(() => { URL.revokeObjectURL(url); sourceObjectUrls.delete(url); }, 30000);
    say(`Ekspor selesai: ${clips.length} klip, audio ${includeAudio ? "disertakan" : "dimatikan"}, ${finalBlob.size.toLocaleString("id-ID")} byte WebM. Buka berkas untuk memeriksa hasil.`);
  } catch (error) {
    if (recorder && recorder.state !== "inactive") { try { recorder.stop(); } catch {} }
    say(`Ekspor gagal dan berkas tidak dibuat: ${error.message}`);
  } finally {
    stopFramePump(); cancelPendingAudioFrame(); activeExportClip = null; exportAudioEnabled = false; video.pause(); video.controls = true;
    if (exportStream) { exportStream.getTracks().forEach(track => { if (!audioTracks.includes(track)) track.stop(); }); exportStream = null; }
    activeRecorder = null; setLocked(false);
    const clip = selectedClip(); if (clip) loadClip(clip, { time: clip.start });
  }
}

async function addWebmDuration(blob, durationMs) {
  const bytes = new Uint8Array(await blob.slice(0, Math.min(blob.size, 1024 * 1024)).arrayBuffer());
  const infoId = [0x15, 0x49, 0xa9, 0x66]; let info = -1;
  for (let i = 0; i <= bytes.length - 4; i++) if (infoId.every((byte, offset) => bytes[i + offset] === byte)) { info = i; break; }
  if (info < 0) return blob;
  const readSize = offset => { const first = bytes[offset]; if (!first) return null; let width = 1, marker = 0x80; while (width <= 8 && !(first & marker)) { marker >>= 1; width++; } if (width > 8 || offset + width > bytes.length) return null; let value = first & (marker - 1); for (let i = 1; i < width; i++) value = value * 256 + bytes[offset + i]; return { width, value }; };
  const sizeOffset = info + 4, size = readSize(sizeOffset); if (!size) return blob;
  const payloadStart = sizeOffset + size.width, payloadEnd = payloadStart + size.value; if (payloadEnd > bytes.length) return blob;
  let scale = 1_000_000, durationOffset = -1, durationSize = 0, pos = payloadStart;
  while (pos < payloadEnd) {
    const first = bytes[pos]; if (!first) return blob; let idWidth = 1, marker = 0x80; while (idWidth <= 4 && !(first & marker)) { marker >>= 1; idWidth++; }
    if (idWidth > 4) return blob; let id = 0; for (let i = 0; i < idWidth; i++) id = id * 256 + bytes[pos + i];
    const childSize = readSize(pos + idWidth); if (!childSize) return blob;
    const start = pos + idWidth + childSize.width, end = start + childSize.value; if (end > payloadEnd) return blob;
    if (id === 0x2ad7b1 && childSize.value > 0 && childSize.value <= 8) { scale = 0; for (let i = 0; i < childSize.value; i++) scale = scale * 256 + bytes[start + i]; }
    if (id === 0x4489) { durationOffset = start; durationSize = childSize.value; }
    pos = end;
  }
  const ticks = durationMs * 1_000_000 / scale;
  if (!Number.isFinite(ticks) || ticks <= 0) return blob;
  if (durationOffset >= 0) {
    if (durationSize !== 8) return blob;
    const replacement = new Uint8Array(8); new DataView(replacement.buffer).setFloat64(0, ticks, false);
    return new Blob([blob.slice(0, durationOffset), replacement, blob.slice(durationOffset + 8)], { type: blob.type });
  }
  const element = new Uint8Array(11); element.set([0x44, 0x89, 0x88]); new DataView(element.buffer).setFloat64(3, ticks, false);
  const updated = size.value + element.length; let width = size.width;
  while (updated > 2 ** (7 * width) - 2 && width < 8) width++;
  if (updated > 2 ** (7 * width) - 2) return blob;
  const encoded = new Uint8Array(width); let remaining = updated;
  for (let i = width - 1; i >= 0; i--) { encoded[i] = remaining & 255; remaining = Math.floor(remaining / 256); }
  encoded[0] |= 1 << (8 - width);
  return new Blob([blob.slice(0, sizeOffset), encoded, blob.slice(payloadStart, payloadEnd), element, blob.slice(payloadEnd)], { type: blob.type });
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  importFile(file, importMode);
  fileInput.value = "";
  importMode = "replace";
});
fileInput.addEventListener("cancel", () => {
  importMode = "replace";
  say("Pemilihan dibatalkan. Klip di timeline tidak berubah.");
});
$("addClip").addEventListener("click", () => { importMode = "append"; fileInput.click(); });
$("start").addEventListener("input", () => { $("startExact").value = Number($("start").value).toFixed(2); applyTrim("start"); });
$("end").addEventListener("input", () => { $("endExact").value = Number($("end").value).toFixed(2); applyTrim("end"); });
$("startExact").addEventListener("change", () => { $("start").value = $("startExact").value; applyTrim("start"); });
$("endExact").addEventListener("change", () => { $("end").value = $("endExact").value; applyTrim("end"); });
const clipVolumeControl = $("clipVolume");
if (clipVolumeControl) {
  clipVolumeControl.addEventListener("input", () => {
    const clip = selectedClip();
    if (!clip || recording) return;
    const percent = Number(clipVolumeControl.value);
    try { timeline.setVolume(clip.id, percent / 100); }
    catch (error) { say(error.message); syncTrimFields(clip); return; }
    const volumeLabel = $("clipVolumeValue");
    if (volumeLabel) volumeLabel.textContent = percent + "%";
    const volumeDbLabel = $("clipVolumeDb");
    if (volumeDbLabel) volumeDbLabel.textContent = formatClipVolumeDb(percent / 100, Boolean(clip.muted));
    applyClipVolume(clip);
  });
  clipVolumeControl.addEventListener("change", renderTimeline);
}
const muteButton = $("toggleClipMute");
if (muteButton) {
  muteButton.addEventListener("click", () => {
    const clip = selectedClip();
    if (!clip || recording) return;
    try { timeline.setMuted(clip.id, !clip.muted); }
    catch (error) { say(error.message); syncTrimFields(clip); return; }
    syncTrimFields(clip);
    renderTimeline();
    if (!video.paused) scheduleAudioOnPresentedFrame(clip);
    say(clip.muted
      ? `Audio ${clip.name} dibisukan. Level volume ${Math.round((clip.volume ?? 1) * 100)}% tetap disimpan.`
      : `Audio ${clip.name} diaktifkan kembali pada volume ${Math.round((clip.volume ?? 1) * 100)}%.`);
  });
}
function updateAudioFades() {
  const clip = selectedClip();
  if (!clip || recording) return;
  const duration = clip.end - clip.start;
  const fadeIn = Math.min(MAX_AUDIO_FADE_SECONDS, duration, Math.max(0, Number($("fadeIn").value) || 0));
  const fadeOut = Math.min(MAX_AUDIO_FADE_SECONDS, Math.max(0, duration - fadeIn), Math.max(0, Number($("fadeOut").value) || 0));
  $("fadeIn").value = String(fadeIn);
  $("fadeOut").value = String(fadeOut);
  try { timeline.setAudioFades(clip.id, fadeIn, fadeOut); }
  catch (error) { say(error.message); syncTrimFields(clip); return; }
  syncTrimFields(clip);
  renderTimeline();
  if (!video.paused) scheduleAudioOnPresentedFrame(clip);
  say(`Fade audio ${clip.name}: ${fadeIn.toFixed(2)} s masuk, ${fadeOut.toFixed(2)} s keluar.`);
}
["fadeIn", "fadeOut"].forEach(id => $(id).addEventListener("input", updateAudioFades));
$("playbackRate").addEventListener("change", () => {
  const clip = selectedClip();
  if (!clip || recording) return;
  try { timeline.setPlaybackRate(clip.id, Number($("playbackRate").value)); }
  catch (error) { say(error.message); syncTrimFields(clip); return; }
  video.playbackRate = clip.playbackRate;
  renderTimeline();
  say(`Kecepatan ${clip.name} diatur ke ${clip.playbackRate}×.`);
});
video.addEventListener("timeupdate", handleTimelineTime);
video.addEventListener("ended", () => { if (playingTimeline && !recording) nextTimelineClip(); });
video.addEventListener("play", () => {
  if (recording) return;
  const clip = selectedClip();
  if (!clip) { video.pause(); return; }
  if (!playingTimeline) {
    playingTimeline = true;
    if (video.currentTime < clip.start || video.currentTime >= clip.end) video.currentTime = clip.start;
  }
});
video.addEventListener("playing", () => {
  if (recording) {
    if (exportAudioEnabled && activeExportClip) scheduleExportAudioOnPlaying(activeExportClip);
    return;
  }
  const clip = selectedClip();
  if (clip && (clip.fadeIn > 0 || clip.fadeOut > 0)) scheduleAudioOnPresentedFrame(clip);
});
video.addEventListener("pause", cancelPendingAudioFrame);
$("setStartFromPlayhead").addEventListener("click", () => setTrimFromPlayhead("start"));
$("setEndFromPlayhead").addEventListener("click", () => setTrimFromPlayhead("end"));
$("splitAtPlayhead").addEventListener("click", splitSelectedAtPlayhead);
$("previewClip").addEventListener("click", () => {
  if (!selectedClip() || !timeline.clips.length) return;
  playingTimeline = true; playbackSequence++;
  const token = ++loadingSequence; const clip = selectedClip();
  loadClip(clip, { time: clip.start, autoplay: true, token });
});
$("reset").addEventListener("click", () => { const clip = selectedClip(); if (!clip) return; timeline.trim(clip.id, 0, Math.floor(clip.duration * 100) / 100); syncTrimFields(clip); renderTimeline(); loadClip(clip, { time: 0 }); say("Trim klip aktif dikembalikan ke durasi sumber."); });
exportButton.addEventListener("click", exportTimeline);
function isTextEntryTarget(target) {
  const tag = String(target?.tagName || "").toLowerCase();
  return ["input", "select", "textarea"].includes(tag) || target?.isContentEditable === true;
}
window.addEventListener("keydown", event => {
  if (recording || event.isComposing || event.repeat || event.shiftKey || isTextEntryTarget(event.target)) return;
  const key = String(event.key || "").toLowerCase();
  if (event.altKey) {
    if (event.ctrlKey || event.metaKey || !selectedClip()) return;
    if (key === "home" || key === "end") {
      const targetIndex = key === "home" ? 0 : timeline.clips.length - 1;
      event.preventDefault();
      if (!timeline.moveTo(selectedId, targetIndex)) return;
      renderTimeline();
      updateDuration();
      say(key === "home" ? "Klip dipindahkan ke awal timeline." : "Klip dipindahkan ke akhir timeline.");
      return;
    }
    if (key !== "arrowup" && key !== "arrowdown") return;
    const offset = key === "arrowup" ? -1 : 1;
    event.preventDefault();
    if (!timeline.move(selectedId, offset)) return;
    renderTimeline();
    updateDuration();
    say("Klip dipindahkan ke urutan " + (timeline.clips.findIndex(clip => clip.id === selectedId) + 1) + ".");
    return;
  }
  if (!event.altKey && !event.ctrlKey && !event.metaKey && (key === "[" || key === "]")) {
    const currentIndex = timeline.clips.findIndex(clip => clip.id === selectedId);
    if (currentIndex < 0) return;
    const nextIndex = currentIndex + (key === "[" ? -1 : 1);
    event.preventDefault();
    if (nextIndex < 0 || nextIndex >= timeline.clips.length) return;
    selectClip(timeline.clips[nextIndex].id, true);
    say(key === "[" ? "Klip sebelumnya dipilih." : "Klip berikutnya dipilih.");
    return;
  }
  if ((event.ctrlKey || event.metaKey) && key === "d") {
    if (!selectedClip()) return;
    event.preventDefault();
    duplicateTimelineClip(selectedId);
    return;
  }
  if (!(event.ctrlKey || event.metaKey) && (key === "delete" || key === "backspace")) {
    if (!selectedClip()) return;
    event.preventDefault();
    removeClip(selectedId);
  }
});
window.addEventListener("beforeunload", () => {
  playbackSequence++; loadingSequence++; playingTimeline = false; cancelPendingAudioFrame(); video.pause(); stopFramePump();
  if (activeRecorder && activeRecorder.state !== "inactive") { try { activeRecorder.stop(); } catch {} }
  video.removeAttribute("src"); video.load();
  video.removeAttribute("src"); video.load();
  for (const url of sourceObjectUrls) URL.revokeObjectURL(url);
  sourceObjectUrls.clear();
  if (audioContext && audioContext.state !== "closed") audioContext.close();
});
renderTimeline();
