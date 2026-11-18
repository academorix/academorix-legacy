/*
 * Animated board export (row 12.34): the board's frames played back into a video (MP4 where
 * the browser's MediaRecorder can, else WebM) or a looping GIF. Each moment is the same
 * SurfaceSvg markup the SVG export uses, rasterised onto an offscreen canvas — no library.
 */

import { safeName } from "./export";

/** Video containers to try, best first; the extension follows the one the browser takes. */
const VIDEO_TYPES = [
  ["video/mp4;codecs=avc1", "mp4"],
  ["video/mp4", "mp4"],
  ["video/webm;codecs=vp9", "webm"],
  ["video/webm", "webm"],
] as const;

export function pickVideoType(
  isSupported: (type: string) => boolean,
): { type: string; ext: "mp4" | "webm" } | null {
  const hit = VIDEO_TYPES.find(([type]) => isSupported(type));
  return hit ? { type: hit[0], ext: hit[1] } : null;
}

/** Sample times (ms) from 0 to the end inclusive, `fps` per second; a still board is one frame. */
export function frameTimes(durationMs: number, fps: number): number[] {
  const step = 1000 / fps;
  const n = Math.max(1, Math.ceil(durationMs / step) + 1);
  return Array.from({ length: n }, (_, i) => Math.min(durationMs, Math.round(i * step)));
}

/** The SVG with explicit width / height (an Image of a viewBox-only SVG has no size in Firefox). */
export function sizedSvg(svg: string, width: number): { markup: string; w: number; h: number } {
  const vb = /viewBox="([-\d.\s]+)"/.exec(svg)?.[1]?.trim().split(/\s+/).map(Number);
  const aspect = vb && vb[2]! > 0 && vb[3]! > 0 ? vb[3]! / vb[2]! : 9 / 16;
  const w = Math.round(width);
  // Even dimensions: H.264 encoders reject odd ones.
  const h = Math.round((w * aspect) / 2) * 2;
  return { markup: svg.replace(/^<svg/, `<svg width="${w}" height="${h}"`), w, h };
}

// --- GIF (GIF89a, 216-colour web-safe palette, LZW) ------------------------------------------

/** RGBA pixels → web-safe palette indices (r·36 + g·6 + b, each channel in 0…5). */
export function toWebSafe(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++)
    out[j] =
      Math.round(rgba[i]! / 51) * 36 +
      Math.round(rgba[i + 1]! / 51) * 6 +
      Math.round(rgba[i + 2]! / 51);
  return out;
}

/** GIF LZW: variable-width codes, clear + restart when the 4096-entry table fills. */
export function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let next = eoi + 1;
  let table = new Map<number, number>();
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  const emit = (code: number) => {
    acc |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes.push(acc & 0xff);
      acc >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  if (!indices.length) {
    emit(eoi);
    if (bits) bytes.push(acc & 0xff);
    return Uint8Array.from(bytes);
  }
  let prefix = indices[0]!;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]!;
    const key = (prefix << 8) | k;
    const hit = table.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      table = new Map();
      codeSize = minCodeSize + 1;
      next = eoi + 1;
    } else {
      if (next >= 1 << codeSize) codeSize++;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits) bytes.push(acc & 0xff);
  return Uint8Array.from(bytes);
}

const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];

/** Builds a looping GIF from full frames of palette indices (`toWebSafe`). */
export function encodeGif(
  frames: readonly Uint8Array[],
  width: number,
  height: number,
  delayMs: number,
): Uint8Array<ArrayBuffer> {
  const parts: (number[] | Uint8Array)[] = [];
  parts.push([...new TextEncoder().encode("GIF89a"), ...u16(width), ...u16(height), 0xf7, 0, 0]);
  const palette = new Uint8Array(256 * 3);
  for (let i = 0; i < 216; i++) {
    palette[i * 3] = Math.floor(i / 36) * 51;
    palette[i * 3 + 1] = (Math.floor(i / 6) % 6) * 51;
    palette[i * 3 + 2] = (i % 6) * 51;
  }
  parts.push(palette);
  // NETSCAPE2.0: loop forever.
  parts.push([0x21, 0xff, 0x0b, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, 0, 0, 0]);
  const delay = Math.max(2, Math.round(delayMs / 10));
  for (const frame of frames) {
    parts.push([0x21, 0xf9, 4, 0, ...u16(delay), 0, 0]);
    parts.push([0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0, 8]);
    const data = lzwEncode(frame);
    for (let i = 0; i < data.length; i += 255) {
      const block = data.subarray(i, i + 255);
      parts.push([block.length], block);
    }
    parts.push([0]);
  }
  parts.push([0x3b]);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// --- browser side ---------------------------------------------------------------------------

function loadSvg(markup: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener("load", () => {
      URL.revokeObjectURL(url);
      resolve(img);
    });
    img.addEventListener("error", () => {
      URL.revokeObjectURL(url);
      reject(new Error("svg_render_failed"));
    });
    img.src = url;
  });
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface AnimationSource {
  /** The board's SVG markup at `ms` into the playback. */
  svgAt(ms: number): string;
  durationMs: number;
  title: string;
}

/** Plays the board into MediaRecorder in real time; false when the browser can't record. */
export async function exportVideo(src: AnimationSource, width = 1280, fps = 30): Promise<boolean> {
  const picked =
    typeof MediaRecorder === "undefined"
      ? null
      : pickVideoType((t) => MediaRecorder.isTypeSupported(t));
  if (!picked) return false;
  const first = sizedSvg(src.svgAt(0), width);
  const canvas = document.createElement("canvas");
  canvas.width = first.w;
  canvas.height = first.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const draw = async (ms: number) =>
    ctx.drawImage(await loadSvg(sizedSvg(src.svgAt(ms), width).markup), 0, 0);
  await draw(0);
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType: picked.type });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  recorder.start();
  // Wall-clock playback: the recorder timestamps frames as they are drawn.
  const start = performance.now();
  for (;;) {
    const ms = performance.now() - start;
    await draw(Math.min(ms, src.durationMs));
    if (ms >= src.durationMs) break;
    await new Promise((r) => requestAnimationFrame(r));
  }
  // Hold the last frame briefly so players don't cut the final position.
  await new Promise((r) => setTimeout(r, 500));
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  download(
    new Blob(chunks, { type: picked.type.split(";")[0] }),
    `${safeName(src.title)}.${picked.ext}`,
  );
  return true;
}

/** Samples the board at `fps` and writes a looping GIF (smaller and lower-colour than video). */
export async function exportGif(src: AnimationSource, width = 640, fps = 10): Promise<void> {
  const first = sizedSvg(src.svgAt(0), width);
  const canvas = document.createElement("canvas");
  canvas.width = first.w;
  canvas.height = first.h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const frames: Uint8Array[] = [];
  for (const ms of frameTimes(src.durationMs, fps)) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, first.w, first.h);
    ctx.drawImage(await loadSvg(sizedSvg(src.svgAt(ms), width).markup), 0, 0);
    frames.push(toWebSafe(ctx.getImageData(0, 0, first.w, first.h).data));
  }
  const gif = encodeGif(frames, first.w, first.h, 1000 / fps);
  download(new Blob([gif], { type: "image/gif" }), `${safeName(src.title)}.gif`);
}
