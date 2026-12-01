import { color } from "../tokens";

/*
 * The frame's two layouts (apps/academorix/help/src/internal/standards/ui.md 5g.12 "Email", owner 26 Nov: "too much wrapping
 * and containers on the mobile").
 *
 *   - Phone, the default: the inline styles. One surface edge to edge, no page gutter, no card,
 *     no inset, 20 px of padding, a 24 px heading. A client that ignores media queries (some
 *     Gmail apps, Outlook for Windows) gets this, which on a desktop is a plain 600 px column.
 *   - Desktop, from `FRAME_BREAKPOINT`: one centred card on the paper ground, with a hairline and
 *     16 px corners, 32 px of padding and a 28 px heading. Added by the media query below.
 *
 * These classes only lay out. The colours they add on a desktop (the paper ground, the card's
 * hairline) sit on elements that also carry the `ax-page` / `ax-sheet` scheme hooks, and the dark
 * scheme comes after this sheet, so in dark the dark ground and hairline win.
 */
export const FRAME = {
  /** The page ground around the card. */
  page: "axf-page",
  /** The one surface: a card on a desktop. */
  sheet: "axf-sheet",
  /** The header row: branding, left out of the plain-text part (it starts with the message). */
  head: "axf-head",
  /** A row of the surface (header, message, footer): its side padding grows on a desktop. */
  pad: "axf-pad",
  /** The heading: 24 px on a phone, 28 px on a desktop. */
  title: "axf-title",
} as const;

/** Where the desktop card starts (px): the width of the card itself. */
export const FRAME_BREAKPOINT = 600;

/** Side padding of the surface's rows (px): phone, then desktop. */
export const FRAME_PAD = { phone: 20, desktop: 32 } as const;

/** The heading (px): phone, then desktop. */
export const TITLE_SIZE = {
  phone: { size: 24, line: 30 },
  desktop: { size: 28, line: 34 },
} as const;

/** The desktop card, as a media query (static: tokens only). */
export const FRAME_CSS = [
  `@media only screen and (min-width: ${FRAME_BREAKPOINT}px) {`,
  `body, .${FRAME.page} { background-color: ${color.paper} !important; }`,
  `.${FRAME.page} { padding: 32px 16px !important; }`,
  `.${FRAME.sheet} { border: 1px solid ${color.border} !important; border-radius: 16px !important; }`,
  `.${FRAME.pad} { padding-left: ${FRAME_PAD.desktop}px !important; padding-right: ${FRAME_PAD.desktop}px !important; }`,
  `.${FRAME.title} { font-size: ${TITLE_SIZE.desktop.size}px !important; line-height: ${TITLE_SIZE.desktop.line}px !important; }`,
  "}",
].join("\n");
