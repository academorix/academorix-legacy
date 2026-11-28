/**
 * How a live screen fits its box where the art does not end at the board's frame (owner, 25 Nov,
 * ACA-2290: "pictures shown in full; shadows and gradients that fade smoothly into the page; no hard
 * edges").
 *
 * - `reach`: how far the art runs past the board's frame, in board px, as [top, right, bottom, left]
 *   (physical: a captured screen keeps its own direction). The box grows by it and the screen moves in
 *   by it, so a card stack or a phone that hangs past the frame is shown whole and takes its room in
 *   the page: nothing overlaps the next section and nothing runs off the page edge. The screen's root
 *   is then open (`[data-reach]`, styles/land/enter.css).
 * - `fade`: the edges where the board itself crops the art (a console window that runs on below the
 *   hero): the crop fades into the ground around it (`--ld-fade-to`, the page background unless the
 *   host says otherwise) instead of ending in a straight line. A tray's screen fades at its foot and
 *   far side without being listed here.
 *
 * Measured at 1440 px with the box open (`.axl` overflow visible): the bounding box of everything the
 * root's own clip hid, nested clips kept. Re-measure when a shot is re-grabbed (lane land-reframe).
 */
export type LiveShotFit = {
  reach?: readonly [top: number, right: number, bottom: number, left: number];
  fade?: readonly ("b" | "r" | "l")[];
};

export const LIVE_SHOT_FIT: Readonly<Record<string, LiveShotFit>> = {
  // whole art past the frame; centred heroes keep the composition centred: the side reach is given on both sides
  "tours-run/app-hero": { reach: [0, 56, 136, 56] },
  "tours-run/app-hero-phone": { reach: [0, 0, 138, 0] },
  "tours-run/coach-hero": { reach: [16, 59, 0, 59] },
  "tours-run/coach-hero-phone": { reach: [6, 0, 0, 0] },
  // Card Studio's panel (880 px at 0.78 from 40 px) ends 27 px past the frame: shown whole, so "Who
  // sees what" is never cut (owner round 4)
  "tours-run/coach-card": { reach: [0, 27, 0, 0] },
  "tours-run/coach-card-phone": { reach: [0, 0, 20, 0] },
  "tours-run/fin-hero": { reach: [0, 0, 10, 0] },
  "tours-grow/apps-hero": { reach: [0, 20, 4, 0] },
  "tours-grow/marketing-hero": { reach: [0, 0, 43, 0] },
  "tours-grow/reports-hero-phone": { reach: [0, 0, 30, 0] },
  "tours-grow/setup-hero": { reach: [0, 0, 0, 7] },
  "tours-grow/shop-hero-phone": { reach: [0, 6, 0, 0] },
  // the board cuts the site's window at its right edge: the page shows it whole (tours-grow.css, ACA-2305)
  "tours-grow/websites-hero": { reach: [0, 100, 24, 18] },
  "tours-grow/websites-hero-phone": { reach: [0, 0, 32, 5] },
  // crops the board draws: a console window under a centred hero, a phone or card the board cuts
  "modules/front-desk-hero": { fade: ["b"] },
  "modules/schedule-hero": { fade: ["b"] },
  "tours-run/msg-hero": { fade: ["r"] },
  "tours-run/app-case": { fade: ["b"] },
  "tours-run/coach-case": { fade: ["b"] },
};

/**
 * The smallest scale a capability page's frame is drawn at (PAGE-TYPES 7.2 and 7.6, landing B1 board
 * parity): a frame is re-cropped, never shrunk past the point where it stops being read. The screens'
 * common text is 12 px, so at 0.92 it renders at 11 px or more, on a phone too. A frame wider than its
 * box at this scale keeps its natural start edge and its first line (PAGE-TYPES 21.2) and is cut at its
 * inline end and its foot by the box; the box reserves the cropped height, so nothing moves.
 */
export const FRAME_FLOOR = 0.92;

/**
 * Screens that stand whole in their panel at any size (ui.md 5e "Mockups on the capability pages" 6,
 * owner round 4): a figure's card or drawer is never cut at its foot or its end, so these shrink
 * instead of being cropped by `FRAME_FLOOR`. Names, or a prefix ending in "-".
 */
const WHOLE: readonly string[] = [
  "modules/branches-settings-",
  "modules/branches-rollups-2",
  "modules/branches-rollups-3",
  "modules/branches-staff",
  "modules/branches-switch-",
  "modules/schedule-spaces-",
  "modules/front-desk-door-",
  "modules/front-desk-approvals-",
  "modules/staff-credentials-",
  "tours-run/pay-billing-",
  "tours-grow/setup-import-",
  "tours-grow/websites-overview-",
];

/** The floor a screen is drawn at in a capability frame: none for a screen that stands whole. */
export function frameFloor(name: string): number | undefined {
  const whole = WHOLE.some((w) => (w.endsWith("-") ? name.startsWith(w) : name === w));
  return whole ? undefined : FRAME_FLOOR;
}
