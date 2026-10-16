/**
 * Figentra file contract:
 * Purpose: the four delivery formats and their safe areas (kit motion.json; 4:5 takes the title-safe default).
 * Scope: apps/reels brand layer.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import motion from "./motion.json";

export type FormatId = "9x16" | "4x5" | "1x1" | "16x9";

export type Format = {
  id: FormatId;
  width: number;
  height: number;
  /** Safe insets in px: content (titles, captions, CTAs) stays inside. */
  safe: { top: number; bottom: number; inline: number };
};

function make(
  id: FormatId,
  width: number,
  height: number,
  title: number,
  top = title,
  bottom = title,
): Format {
  return {
    id,
    width,
    height,
    safe: {
      top: Math.round(height * top),
      bottom: Math.round(height * bottom),
      inline: Math.round(width * title),
    },
  };
}

const s9 = motion.formats["9x16"].safe;
/** 9:16 reels/stories keep the platform zones clear: top 14 %, bottom 20 %. */
export const FORMATS: Record<FormatId, Format> = {
  "9x16": make("9x16", 1080, 1920, s9.title, s9.top, s9.bottom),
  "4x5": make("4x5", 1080, 1350, 0.06),
  "1x1": make("1x1", 1080, 1080, motion.formats["1x1"].safe.title + 0.01),
  "16x9": make("16x9", 1920, 1080, motion.formats["16x9"].safe.title),
};
