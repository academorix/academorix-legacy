/*
 * The accent gate (UI standard L22): an academy accent that cannot hold the contrast the accent
 * family needs is REFUSED when it is set, with the reason; it is never moved silently. The family is
 * what assets/css/controls.css draws with, in both modes:
 *   key face        `accent-foreground` on `accent` (4.5:1)
 *   soft fill       `accent-soft-foreground` on `accent-soft` (4.5:1)
 *   key ledge       `--key-edge` on the page and on the card (3:1): light = the keyline (the accent),
 *                   dark = the accent mixed 55% toward black
 *   mark on soft    the mark (`--mark`, the link) on `accent-soft` (3:1, light): the readable accent
 *                   that sits on a lit fill (a check, a tick). It is not the selected ring: that is
 *                   `--lit-edge`, an accent tint mixed into the fill (the UI standard "Selected / current"),
 *                   which is not a contrast edge and is not gated
 * Dark-mode edges are NOT gated here: controls.css draws the dark key ledge as a 55% mix toward black,
 * which reaches 3:1 only for the lime baseline (every other accent measures about 1.6 to 2.9), so
 * refusing on it would refuse every academy. That needs a controls.css change (owed to the theming owner).
 * The formulas mirror compute.ts and controls.css (test/accent-gate.test.ts pins both to the baseline).
 * `computeTheme` keeps its own gate as a last safety net; a theme that passes here needs none of it.
 */

import { contrastRatio, toOklch, type Oklch } from "./color";
import { pairMin } from "./contrast";
import { accentFamily, deriveAccent, linkFor, type AccentFamily } from "./derive";
import { baselineTokens } from "./compute";
import type { Finding } from "./findings";
import { normaliseColor, type TenantThemeInput } from "./input";
import type { ColorMode } from "./tokens";

const MODES: readonly ColorMode[] = ["light", "dark"];

const dim = (c: Oklch, p: number): Oklch => ({ ...c, l: c.l * p, c: c.c * p });

interface Check {
  what: string;
  ratio: number;
  min: number;
}

function checksFor(
  face: AccentFamily,
  edgeBase: AccentFamily,
  mode: ColorMode,
  edges: boolean,
): Check[] {
  const base = baselineTokens(mode);
  const page = toOklch(base.background);
  const card = toOklch(base.surface);
  const edge = mode === "light" ? edgeBase.base : dim(face.base, 0.55);
  // The mark (the link) in light mode; dark edges are not gated (above), so its dark value is unused.
  const mark = mode === "light" ? linkFor(edgeBase.base, mode) : dim(face.base, 0.82);
  // Every threshold comes from the declared PAIRS (contrast.ts), never a number of its own here.
  const edgeChecks: Check[] = [
    {
      what: "key ledge on the page",
      ratio: contrastRatio(edge, page),
      min: pairMin("keyline", "background"),
    },
    {
      what: "key ledge on the card",
      ratio: contrastRatio(edge, card),
      min: pairMin("keyline", "surface"),
    },
    {
      what: "mark on soft fill",
      ratio: contrastRatio(mark, face.soft),
      min: pairMin("mark", "accent-soft"),
    },
  ];
  return [
    {
      what: "key text on key face",
      ratio: contrastRatio(face.foreground, face.base),
      min: pairMin("accent-foreground", "accent"),
    },
    {
      what: "text on soft fill",
      ratio: contrastRatio(face.softForeground, face.soft),
      min: pairMin("accent-soft-foreground", "accent-soft"),
    },
    ...(mode === "dark" || !edges ? [] : edgeChecks),
  ];
}

/**
 * Errors (`CONTRAST_UNRESOLVABLE`, severity error, resolved false) for every accent-family pair the
 * academy's colours cannot hold; `expected` = the ratio needed, `actual` = what it reaches.
 * Empty for no colours, or colours that parse badly (validateTenantTheme reports those).
 */
export function accentGateFindings(input: TenantThemeInput | null): Finding[] {
  if (!input) return [];
  const p = normaliseColor(input.primary);
  const a = normaliseColor(input.accent);
  const primary = p ? toOklch(p) : null;
  const accent = a ? toOklch(a) : primary ? deriveAccent(primary) : null;
  if (!primary && !accent) return [];
  const out: Finding[] = [];
  for (const mode of MODES) {
    // The key's face and fills follow the primary; the keyline (light ledge) the accent.
    const face = primary ? accentFamily(primary, mode) : null;
    const edge = accent ? accentFamily(accent, mode) : null;
    // Only what the academy set is judged: a derived accent (none given) is not refused, and the
    // primary's family is judged on its text pairs (its ledge is the accent's, below).
    const runs: ["primary" | "accent", AccentFamily, boolean][] = [];
    if (face) runs.push(["primary", face, false]);
    if (edge && a) runs.push(["accent", edge, true]);
    for (const [subject, f, edges] of runs)
      for (const c of checksFor(f, f, mode, edges))
        if (c.ratio < c.min)
          out.push({
            code: "CONTRAST_UNRESOLVABLE",
            subject,
            severity: "error",
            mode,
            expected: `${c.min}:1 ${c.what}`,
            actual: (Math.floor(c.ratio * 100) / 100).toString(),
            resolved: false,
          });
  }
  return out;
}
