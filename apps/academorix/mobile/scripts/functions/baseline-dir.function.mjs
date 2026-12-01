import { join } from "node:path";

/**
 * Where a run's screenshot baselines live (scripts/compare-screenshots.mjs). The default text size
 * keeps the spec 050 layout `<device>/<locale>/<theme>`; the device QA pass (ACA-75) also shoots at
 * the largest accessibility text size, kept apart in `<device>/<locale>/<theme>/largest`.
 */
export const TEXT_SIZES = ["default", "largest"];

/**
 * @param {string} root the baselines folder (`.maestro/baselines`)
 * @param {{ device: string, locale: string, theme: string, textSize?: string }} run
 * @returns {string}
 */
export function baselineDir(root, { device, locale, theme, textSize = "default" }) {
  if (!TEXT_SIZES.includes(textSize)) throw new Error(`unknown text size: ${textSize}`);
  const dir = join(root, device, locale, theme);
  return textSize === "default" ? dir : join(dir, textSize);
}
