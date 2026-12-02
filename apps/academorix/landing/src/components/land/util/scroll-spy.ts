/**
 * The one rule of a scroll-spy (a contents list, the About chapters' rail): it starts on the first
 * item and moves only with the reader's own scroll (ACA-2816). A spy that reads the window at mount
 * lit the last item at 0 % read on a tall window (a capture, a very large screen) because every
 * heading was already above a line that was a fraction of that height; so the line is capped, and
 * a page that has not been scrolled has read nothing.
 *
 * Pure, so a node test can drive it without a browser.
 */

/** How far down the window the reading line sits, at most (px): a tall window reads like a normal one. */
export const SPY_LINE_CAP = 360;

/**
 * The reading line, in px from the top of the window: `fraction` of its height (a third for an
 * article, a half for the About chapters), never lower than `cap`.
 */
export function spyLine(
  windowHeight: number,
  fraction: number,
  cap: number = SPY_LINE_CAP,
): number {
  return Math.min(Math.max(windowHeight, 0) * fraction, cap);
}

/**
 * The index of the item being read: the last whose top is at or above `line`. Item 0 while the page
 * has not been scrolled (`scrollY` under 1 px: nothing has been read yet) and when none has reached
 * the line.
 */
export function spyIndex(tops: readonly number[], line: number, scrollY: number): number {
  if (!(scrollY >= 1)) return 0;
  let at = 0;
  for (let i = 0; i < tops.length; i++) if (tops[i]! <= line) at = i;
  return at;
}
