// The lime budget of the Help Centre (style v2, owner approved 29 Nov 2026; STYLE-PROPOSAL "Lime
// budget per view"): lime means go, on or chosen, so one article view holds the current tab, the
// current page, one chosen control, at most one lime key and the AI mark, and lime stays under 3 %
// of it. The share is measured the way the v2 boards were (the boards' lime measure): every second
// pixel each way counts as lime at HSV hue 70 to 105 degrees with saturation at least 0.15 and value
// at least 0.80, which takes in the chosen tint (rgb 221 250 193) and the solid key (rgb 181 255 86)
// and leaves out the Paper ground, the dark `mark` green and the dark theme's olive tints.
//
// Pure: a PNG in, a number out (no browser, no file system), so the tests and the box run it; only
// scripts/lime-check.mjs --site opens pages, where a browser is.
import { inflateSync } from "node:zlib";

/** The most lime one article view may hold, in percent. */
export const LIME_BUDGET = 3;

/** The view the site check captures: the first screen of an article on a desktop. */
export const LIME_VIEWPORT = { width: 1440, height: 900 };

/** Every `step`-th pixel each way is read, as the boards' measure samples at 50 %. */
export const LIME_STEP = 2;

/** True when one pixel counts as lime (HSV hue 70 to 105 degrees, saturation ≥ 0.15, value ≥ 0.80). */
export function isLime(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  // value ≥ 0.80 of 255
  if (max < 204) return false;
  const d = max - min;
  if (d / max < 0.15) return false;
  let hue;
  if (max === r) hue = 60 * (((g - b) / d) % 6);
  else if (max === g) hue = 60 * ((b - r) / d + 2);
  else hue = 60 * ((r - g) / d + 4);
  if (hue < 0) hue += 360;
  return hue >= 70 && hue <= 105;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** Samples per pixel by PNG colour type: grey, RGB, palette, grey + alpha, RGBA. */
const CHANNELS = new Map([
  [0, 1],
  [2, 3],
  [3, 1],
  [4, 2],
  [6, 4],
]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * Decodes an 8-bit, non-interlaced PNG (what Playwright and the board renders write) into its
 * unfiltered samples. Anything else is refused with a sentence, never measured wrongly.
 */
export function decodePng(buffer) {
  const buf = Buffer.from(buffer);
  if (!SIGNATURE.every((byte, i) => buf[i] === byte)) throw new Error("not a PNG picture");
  let offset = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = -1;
  let interlace = 0;
  let palette;
  const data = [];
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const kind = buf.toString("latin1", offset + 4, offset + 8);
    const body = buf.subarray(offset + 8, offset + 8 + length);
    if (kind === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      type = body[9];
      interlace = body[12];
    } else if (kind === "PLTE") palette = body;
    else if (kind === "IDAT") data.push(body);
    else if (kind === "IEND") break;
    offset += 12 + length;
  }
  const channels = CHANNELS.get(type);
  if (depth !== 8 || channels === undefined) {
    throw new Error(`PNG colour type ${type} at ${depth} bits: only 8-bit pictures are measured`);
  }
  if (interlace !== 0) throw new Error("an interlaced PNG is not measured");
  if (type === 3 && palette === undefined) throw new Error("a palette PNG without its palette");
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) throw new Error("the PNG's picture data is cut short");
  const samples = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = y * (stride + 1) + 1;
    const out = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? samples[out + x - channels] : 0;
      const b = y > 0 ? samples[out - stride + x] : 0;
      const c = x >= channels && y > 0 ? samples[out - stride + x - channels] : 0;
      const v = raw[line + x];
      if (filter === 0) samples[out + x] = v;
      else if (filter === 1) samples[out + x] = v + a;
      else if (filter === 2) samples[out + x] = v + b;
      else if (filter === 3) samples[out + x] = v + ((a + b) >> 1);
      else if (filter === 4) samples[out + x] = v + paeth(a, b, c);
      else throw new Error(`PNG row ${y} has an unknown filter ${filter}`);
    }
  }
  return { width, height, type, channels, palette, samples };
}

/** One pixel as [r, g, b, alpha]. */
function pixel(picture, x, y) {
  const { width, type, channels, palette, samples } = picture;
  const i = (y * width + x) * channels;
  if (type === 2) return [samples[i], samples[i + 1], samples[i + 2], 255];
  if (type === 6) return [samples[i], samples[i + 1], samples[i + 2], samples[i + 3]];
  if (type === 3 && palette !== undefined) {
    const p = samples[i] * 3;
    return [palette[p], palette[p + 1], palette[p + 2], 255];
  }
  const grey = samples[i];
  return [grey, grey, grey, type === 4 ? samples[i + 1] : 255];
}

/** The lime share of a PNG picture, in percent of the pixels read (a see-through pixel never counts). */
export function limeShare(buffer, step = LIME_STEP) {
  const picture = decodePng(buffer);
  let read = 0;
  let lime = 0;
  for (let y = 0; y < picture.height; y += step) {
    for (let x = 0; x < picture.width; x += step) {
      read++;
      const [r, g, b, alpha] = pixel(picture, x, y);
      if (alpha >= 128 && isLime(r, g, b)) lime++;
    }
  }
  return read === 0 ? 0 : (100 * lime) / read;
}

/**
 * The article views the site check opens, from the content files (paths under content/docs, such as
 * `academorix/schedule/sessions.mdx` and `academorix/schedule/sessions.ar.mdx`): the English page in
 * light and dark, every translation in light (the Arabic reference board is light). The home has its
 * own budget (one lime key, the product map's glyphs on Night) and is left out.
 */
export function limeViews(files) {
  const views = [];
  for (const file of [...files].sort()) {
    const match = /^(.*?)(?:\.([a-z]{2}))?\.mdx$/.exec(file.split("\\").join("/"));
    if (!match) continue;
    const [, stem, lang = "en"] = match;
    const parts = stem.split("/");
    if (parts.at(-1) === "index") parts.pop();
    if (parts.length === 0) continue;
    const path = `/${lang}/${parts.join("/")}`;
    for (const mode of lang === "en" ? ["light", "dark"] : ["light"])
      views.push({ path, lang, mode });
  }
  return views;
}

/** The file a kept capture is saved as: `en-dark-academorix-schedule-sessions.png`. */
export function limeCaptureName(view) {
  return `${view.lang}-${view.mode}-${view.path.split("/").slice(2).join("-")}.png`;
}
