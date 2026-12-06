export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const ACCEPTED_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export function validateVideoFile(file, maxBytes = MAX_VIDEO_BYTES) {
  if (!file || typeof file !== "object") throw new TypeError("Pilih satu file video.");
  if (!ACCEPTED_VIDEO_TYPES.has(file.type)) throw new TypeError("Format tidak didukung. Pilih MP4, WebM, atau MOV.");
  if (!Number.isSafeInteger(file.size) || file.size < 0) throw new RangeError("Ukuran file tidak valid.");
  if (file.size === 0) throw new RangeError("File video kosong.");
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || file.size > maxBytes) throw new RangeError("File melebihi batas 200 MB.");
  return true;
}

export class VideoTimeline {
  constructor() {
    this.clips = [];
    this.sequence = 0;
  }

  add(clip) {
    if (!clip || !clip.file || !clip.url || !Number.isFinite(clip.duration) || clip.duration < 0.01) {
      throw new TypeError("Klip harus memiliki file, URL lokal, dan durasi minimal 0,01 detik.");
    }
    const item = {
      id: `clip-${++this.sequence}`,
      file: clip.file,
      url: clip.url,
      name: String(clip.name || clip.file.name || `Klip ${this.sequence}`),
      duration: clip.duration,
      start: 0,
      end: Math.floor(clip.duration * 100) / 100
    };
    this.clips.push(item);
    return item;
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

  trim(id, start, end) {
    const clip = this.clips.find(item => item.id === id);
    if (!clip) throw new RangeError("Klip tidak ditemukan.");
    const from = Math.round(Number(start) * 100) / 100;
    const to = Math.round(Number(end) * 100) / 100;
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > clip.duration || to - from < 0.01) {
      throw new RangeError("Rentang trim harus berdurasi minimal 0,01 detik dan berada di dalam sumber.");
    }
    clip.start = from;
    clip.end = to;
    return clip;
  }

  totalDuration(fromIndex = 0, playbackRate = 1) {
    if (!Number.isFinite(playbackRate) || playbackRate <= 0) throw new RangeError("Kecepatan pemutaran tidak valid.");
    return this.clips.slice(fromIndex).reduce((total, clip) => total + (clip.end - clip.start) / playbackRate, 0);
  }

  snapshot(fromIndex = 0) {
    return this.clips.slice(fromIndex).map(clip => ({ ...clip }));
  }
}
