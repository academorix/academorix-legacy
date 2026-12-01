/**
 * When an entrance may start (apps/academorix/help/src/internal/standards/ui.md rule L23, owner 19 Nov: "make the animation start
 * when the section becomes the center, and then start the motion, not while scrolling, because when
 * I reach the section, I can see no motion"). Pure; the working frames (./live-frame-client) start a tab reel only
 * when its frame is on the stage, and any loop that resumes in the band uses `inEnterBand` too.
 *
 * A frame is ON THE STAGE when:
 * - its own middle is inside the middle band of the screen (35 % to 65 % of its height), or
 * - it is taller than the screen and at least 60 % of it shows, or
 * - it is already mostly on screen above the band (the top of a page, an address jump) : at
 *   least 60 % shows and its middle is still on screen, or
 * - the page cannot scroll further (its end) and at least 60 % of it shows, so a last frame that
 *   can never reach the middle still plays.
 * Whatever scrolls past without ever being on the stage when the scroll settles is NOT used up.
 */

/** The middle band of the screen, as shares of its height. */
export const BAND_START = 0.35;
export const BAND_END = 0.65;
/** How long scrolling must be still before an entrance may start (ms). */
export const SETTLE_MS = 150;
/** The share of a frame that must show when it is taller than the screen, or is not in the band. */
export const SHOWN_SHARE = 0.6;

/** `top` and `height` are the frame's box in the viewport (getBoundingClientRect), `vh` the screen's. */
export function inEnterBand(top: number, height: number, vh: number, atEnd = false): boolean {
  if (!(height > 0) || !(vh > 0)) return false;
  const bottom = top + height;
  const visible = Math.max(0, Math.min(bottom, vh) - Math.max(top, 0));
  if (visible <= 0) return false;
  const middle = top + height / 2;
  if (middle >= vh * BAND_START && middle <= vh * BAND_END) return true;
  const shown = visible >= height * SHOWN_SHARE;
  if (height > vh && shown) return true;
  if (shown && middle > 0 && middle < vh * BAND_START) return true;
  return atEnd && shown;
}
