/**
 * Dependency-free PNG decode/encode + a pixelmatch-equivalent comparison (spec 050, task 9.1).
 * pixelmatch is not in the offline store; this keeps its YIQ colour-distance rule (threshold
 * 0.1 by default) so baselines made either way agree.
 * shortcut: decodes 8-bit, non-interlaced greyscale/RGB/RGBA/palette PNGs only (what simctl
 * and adb screencap write); switch to pixelmatch + pngjs once they are installable.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** @returns {{ width: number, height: number, data: Uint8Array }} RGBA pixels */
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error("not a PNG");
  let pos = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = 0;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString("ascii", pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      type = body[9];
      if (body[12] !== 0) throw new Error("interlaced PNGs are not supported");
    } else if (kind === "PLTE") palette = body;
    else if (kind === "tRNS") trns = body;
    else if (kind === "IDAT") idat.push(body);
    else if (kind === "IEND") break;
    pos += 12 + len;
  }
  if (depth !== 8 || !(type in CHANNELS))
    throw new Error(`unsupported PNG (depth ${depth}, type ${type})`);
  const ch = CHANNELS[type];
  const stride = width * ch;
  const raw = inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = px.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? out[i - ch] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[i] = v & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * ch;
    const d = i * 4;
    if (type === 6) data.set(px.subarray(s, s + 4), d);
    else if (type === 2) data.set([px[s], px[s + 1], px[s + 2], 255], d);
    else if (type === 0) data.set([px[s], px[s], px[s], 255], d);
    else if (type === 4) data.set([px[s], px[s], px[s], px[s + 1]], d);
    else {
      const k = px[s];
      data.set(
        [
          palette[k * 3],
          palette[k * 3 + 1],
          palette[k * 3 + 2],
          trns && k < trns.length ? trns[k] : 255,
        ],
        d,
      );
    }
  }
  return { width, height, data };
}

function chunk(kind, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(kind, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
  return Buffer.concat([head, body, crc]);
}

/** RGBA → PNG (filter 0), for the diff images. */
export function encodePng({ width, height, data }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(
      raw,
      y * (width * 4 + 1) + 1,
    );
  }
  return Buffer.concat([
    SIG,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Masks are fractions of the screen (0–1) so one list works on every device class:
 * `{ "*": [{ x, y, w, h }], "<screenshot name>": [...] }`.
 */
export function maskedAt(masks, name, width, height) {
  const rects = [...(masks["*"] ?? []), ...(masks[name] ?? [])];
  const hit = new Uint8Array(width * height);
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x * width));
    const y0 = Math.max(0, Math.floor(r.y * height));
    const x1 = Math.min(width, Math.ceil((r.x + r.w) * width));
    const y1 = Math.min(height, Math.ceil((r.y + r.h) * height));
    for (let y = y0; y < y1; y++) hit.fill(1, y * width + x0, y * width + x1);
  }
  return hit;
}

// pixelmatch's colour distance: YIQ, alpha-blended over white, squared delta max 35215.
const blend = (c, a) => 255 + ((c - 255) * a) / 255;
function yiqDelta(a, b, i) {
  const r1 = blend(a[i], a[i + 3]);
  const g1 = blend(a[i + 1], a[i + 3]);
  const b1 = blend(a[i + 2], a[i + 3]);
  const r2 = blend(b[i], b[i + 3]);
  const g2 = blend(b[i + 1], b[i + 3]);
  const b2 = blend(b[i + 2], b[i + 3]);
  const y = (r1 - r2) * 0.29889531 + (g1 - g2) * 0.58662247 + (b1 - b2) * 0.11448223;
  const iq = (r1 - r2) * 0.59597799 - (g1 - g2) * 0.2741761 - (b1 - b2) * 0.32180189;
  const q = (r1 - r2) * 0.21147017 - (g1 - g2) * 0.52261711 + (b1 - b2) * 0.31064401;
  return 0.5053 * y * y + 0.299 * iq * iq + 0.1957 * q * q;
}

/**
 * Compares two equal-size RGBA images, ignoring masked pixels.
 * @returns {{ diff: number, total: number, ratio: number, image: { width, height, data } }}
 */
export function compareImages(actual, baseline, mask, threshold = 0.1) {
  if (actual.width !== baseline.width || actual.height !== baseline.height) {
    throw new Error(
      `size ${actual.width}×${actual.height} ≠ baseline ${baseline.width}×${baseline.height}`,
    );
  }
  const max = 35215 * threshold * threshold;
  const n = actual.width * actual.height;
  const out = new Uint8Array(n * 4);
  let diff = 0;
  let total = 0;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (mask[p]) {
      out.set([0, 0, 255, 64], i);
      continue;
    }
    total++;
    if (yiqDelta(actual.data, baseline.data, i) > max) {
      diff++;
      out.set([255, 0, 0, 255], i);
    } else {
      out.set([0, 0, 0, 24], i);
    }
  }
  return {
    diff,
    total,
    ratio: total ? diff / total : 0,
    image: { width: actual.width, height: actual.height, data: out },
  };
}
