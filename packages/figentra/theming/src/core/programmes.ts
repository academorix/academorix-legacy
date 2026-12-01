/*
 * Programme colours and which tag takes a keyline (R1-22; apps/academorix/docs/src/internal/standards/ui.md, "Accent and
 * sport": a tag under 3:1 takes a keyline). The solids are the brand kit's (`--programme-*` in
 * packages/academorix/brand/assets/css/tokens.css; test/signal-not-colour.test.ts pins them to it) and are
 * the same in light and dark. Which programme needs the line is computed here, per mode, against
 * the baseline `surface` the tag sits on, so a change to the surfaces (R1-21 lifted the dark ones,
 * and Combat fell under 3:1 on them) moves the keylines with no one remembering to.
 */

import { contrastRatio, toOklch } from "./color";
import { BASELINE_DECLARED } from "./baseline";
import { completeDerived } from "./derive";
import type { ColorMode } from "./tokens";

export const PROGRAMMES = {
  team: "oklch(0.62 0.14 160)",
  aquatic: "oklch(0.64 0.12 235)",
  individual: "oklch(0.7 0.15 52)",
  academic: "oklch(0.5 0.15 275)",
  combat: "oklch(0.52 0.17 20)",
  youth: "oklch(0.66 0.16 350)",
  elite: "oklch(0.3 0.01 125)",
  community: "oklch(0.6 0.12 305)",
} as const;

export type Programme = keyof typeof PROGRAMMES;
export const PROGRAMME_NAMES = Object.keys(PROGRAMMES) as Programme[];

/** The WCAG 1.4.11 threshold for the edge of a shape. */
export const PROGRAMME_MIN_RATIO = 3;

/** A programme colour's contrast on the baseline `surface` of a mode. */
export function programmeRatio(p: Programme, mode: ColorMode): number {
  const surface = completeDerived(BASELINE_DECLARED[mode], mode).surface;
  return contrastRatio(toOklch(PROGRAMMES[p]), toOklch(surface));
}

/** True when the programme colour is under 3:1 on its ground in this mode: its tag takes the keyline. */
export const needsKeyline = (p: Programme, mode: ColorMode): boolean =>
  programmeRatio(p, mode) < PROGRAMME_MIN_RATIO;
