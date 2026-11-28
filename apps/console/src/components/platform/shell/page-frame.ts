/*
 * The frame the console shell draws around every page (pure: no React, no router). One function, so
 * the page behind the settings window sits in exactly the frame it had before the window opened
 * (owner test, 27 Nov 2026; ui.md 5e Overlays, "The page behind an overlay does not move"): the frame
 * depends on the page's own chrome only, never on the address, so opening `/settings/...` over a page
 * changes neither its width, its centring nor its padding.
 */

export interface PageFrameInput {
  /** The page declared the canvas chrome (full-bleed, exactly the viewport under the top bar). */
  canvas: boolean;
  /** A work surface with its page header hidden (W1 to W3). */
  hideCanvasHeader: boolean;
}

/** The page column: centred, at most the content width, with the frame's inline padding. */
export const PAGE_FRAME =
  "mx-auto w-full max-w-content px-[var(--frame-x)] [--frame-x:1rem] sm:[--frame-x:2rem] lg:[--frame-x:3rem] py-5 pb-6 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:py-6";

/** A canvas page: no frame, the full width and height it is given. */
export const CANVAS_FRAME = "flex min-h-0 w-full flex-1 flex-col overflow-hidden";

export function pageFrameClass({ canvas, hideCanvasHeader }: PageFrameInput): string {
  if (!canvas) return PAGE_FRAME;
  return hideCanvasHeader ? `${CANVAS_FRAME} [&_[data-slot=canvas-header]]:hidden` : CANVAS_FRAME;
}
