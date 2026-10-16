/**
 * Figentra file contract:
 * Purpose: pure helpers for scripts/render.mjs — composition id → out/<lang>/<format>/<name>.(mp4|png), and the
 *          `render:one` argument matcher. Kept apart so they are unit-tested without a browser.
 * Scope: apps/reels scripts.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { join } from "node:path";

const FORMATS = {
  "1080x1920": "9x16",
  "1080x1350": "4x5",
  "1080x1080": "1x1",
  "1920x1080": "16x9",
};

/**
 * `FeatureReel-f01-one-system-en` (1080×1920, 690 frames) → `<root>/out/en/9x16/FeatureReel-f01-one-system.mp4`.
 * Throws when the id has no `-en` / `-ar` segment or the size is not a campaign format.
 */
export function outputPath(root, { id, width, height, durationInFrames }) {
  const parts = id.split("-");
  const i = parts.findLastIndex((p) => p === "en" || p === "ar");
  if (i < 0) throw new Error(`composition id without a language segment: ${id}`);
  const format = FORMATS[`${width}x${height}`];
  if (!format) throw new Error(`${id}: ${width}x${height} is not a campaign format`);
  const name = [...parts.slice(0, i), ...parts.slice(i + 1)].join("-");
  return join(root, "out", parts[i], format, `${name}.${durationInFrames === 1 ? "png" : "mp4"}`);
}

/**
 * `render:one` arguments → a RegExp over composition ids. `[key…, lang]`: the last argument is the language.
 * `one FeatureReel f01-one-system en` · `one FeatureCarousel f01-one-system ar` (all 5 slides) · `one Countdown en`.
 */
export function matcher(comp, rest) {
  const args = [...rest];
  const lang = args.pop();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const key = args.length ? `${esc(args.join("-"))}-` : "(?:[^]*-)?";
  return new RegExp(`^${esc(comp)}-${key}${esc(lang ?? "")}(?:-\\d+)?$`);
}
