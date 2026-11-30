/**
 * The order and timing of the residency maps' entrance (boards LandTrustMap, LandDataResidency):
 * the land wipes in, "Your academy" pops, the arcs draw one after another from it, and each
 * place pops (and its label rises) as its arc arrives. Plain numbers, in milliseconds from the
 * moment the map is in view; the CSS keeps `--mp-draw` equal to `ARC_MS` (`src/styles/land/trust.css`):
 * change a number and its token together. The entrance plays once (`data-motion="rise live"`,
 * the kit's runtime) and shows settled under reduced motion.
 */
import type { CSSProperties } from "react";

/** "Your academy" pops once the land has swept past it. */
export const HOME_MS = 380;
/** Places with no arc pop after the land, 60 ms apart (the board's step). */
export const PLACE_MS = 560;
export const PLACE_STEP = 60;
/** The first arc starts to draw; each next one starts later. */
export const ARC_MS_START = 700;
export const ARC_STEP = 160;
/** How long an arc takes to draw (`--mp-draw`). */
export const ARC_MS = 900;
/** Something that waits for the last arc: the phone's edge chips, the lifted card. */
export const LATE_MS = 1300;

export const arcStart = (i: number) => ARC_MS_START + i * ARC_STEP;
/** A place at the end of arc `i` pops a little before the line has fully arrived. */
export const arcArrive = (i: number) => arcStart(i) + ARC_MS - 120;

/** The delay of one element's entrance, as the CSS variable the entrance rules read. */
export const delay = (ms: number): CSSProperties =>
  ({ "--ed": `${ms}ms` }) as CSSProperties & Record<"--ed", string>;
