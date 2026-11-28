/*
 * The Contrast Gate (requirement 3): every declared foreground/background pair meets WCAG 2.2
 * AA — 4.5:1 for text, 3:1 for UI components and focus indicators. A failing foreground is
 * walked along its oklch lightness axis (hue, chroma and alpha held) in 0.01 steps for at most
 * 0.35; if that can't pass, the baseline token is used and the pair is reported unresolvable.
 */

import { contrastRatio, formatOklch, round, toOklch, type Oklch } from "./color";
import type { Finding } from "./findings";
import type { ColorMode, TokenMap, TokenName } from "./tokens";

export interface ContrastPair {
  fg: TokenName;
  bg: TokenName;
  /** Required ratio: 4.5 text, 3 UI component / large text. */
  min: 4.5 | 3;
}

const p = (fg: TokenName, bg: TokenName, min: 4.5 | 3 = 4.5): ContrastPair => ({ fg, bg, min });

/** Declared pairs, in gate order (a pair's fg is never a later pair's bg). */
export const PAIRS: readonly ContrastPair[] = [
  p("foreground", "background"),
  p("muted", "background"),
  p("surface-foreground", "surface"),
  p("muted", "surface"),
  p("surface-secondary-foreground", "surface-secondary"),
  p("surface-tertiary-foreground", "surface-tertiary"),
  p("overlay-foreground", "overlay"),
  p("default-foreground", "default"),
  p("segment-foreground", "segment"),
  p("field-foreground", "field-background"),
  p("field-placeholder", "field-background"),
  // The field edge (1 px in the console and Ops, 0 px elsewhere) is a UI component: 3:1 on the
  // page and on the fill (WCAG 1.4.11). Hover and focus edges are the foreground and the focus
  // colour, already gated above and below. The fill separation is enforced in compute
  // (`separateFieldFill`).
  p("field-border", "background", 3),
  p("field-border", "field-background", 3),
  // In the console and Ops the fill is the card (`surface`), not `field-background`: the edge, the
  // text and the focus colour must hold on it too.
  p("field-border", "surface", 3),
  p("field-foreground", "surface"),
  p("field-placeholder", "surface"),
  p("focus", "surface", 3),
  p("accent-foreground", "accent"),
  p("accent-soft-foreground", "accent-soft"),
  p("academy-accent-foreground", "academy-accent"),
  p("academy-accent-soft-foreground", "academy-accent-soft"),
  // The academy's name on its band (the main colour, colour roles): text, 4.5:1.
  p("band-foreground", "band"),
  p("link", "background"),
  p("link", "surface"),
  // Amber text, icons and a count's digits (R1-22), on the page and on a card.
  p("warning-text", "background"),
  p("warning-text", "surface"),
  p("focus", "background", 3),
  p("focus", "field-background", 3),
  p("mark", "background", 3),
  // The key's ledge (L18, the keyline in light mode) on the page and on a card, and the lit edge
  // (the mark) on the soft fill: UI components, 3:1 (the accent gate reads these, L22).
  p("keyline", "background", 3),
  p("keyline", "surface", 3),
  p("mark", "accent-soft", 3),
  // The chosen segment's one edge on its track (THEME-S, lead 19 Nov): 3:1.
  p("segment-edge", "field-background", 3),
];

/** The required ratio the table declares for a pair; throws for a pair it does not declare. */
export function pairMin(fg: TokenName, bg: TokenName): 4.5 | 3 {
  const pair = PAIRS.find((x) => x.fg === fg && x.bg === bg);
  if (!pair) throw new Error(`no declared contrast pair ${fg} on ${bg}`);
  return pair.min;
}

export const MAX_SHIFT = 0.35;
const STEP = 0.01;

export interface AdjustResult {
  color: Oklch;
  ok: boolean;
  moved: number;
}

/** Walk `fg` away from `bg` in lightness until `min` is met or 0.35 has been spent. */
export function autoAdjust(fg: Oklch, bg: Oklch, min: number, ground?: Oklch): AdjustResult {
  const ratio = (c: Oklch) => contrastRatio(c, bg, ground);
  if (ratio(fg) >= min) return { color: fg, ok: true, moved: 0 };
  // Try the direction that increases contrast first (lighter than a dark bg, darker than a light one).
  const tryDir = (dir: 1 | -1): AdjustResult => {
    let moved = 0;
    let c = fg;
    while (moved < MAX_SHIFT - 1e-9) {
      const l = round(c.l + dir * STEP, 4);
      if (l < 0 || l > 1) break;
      c = { ...c, l };
      moved = round(moved + STEP, 4);
      if (ratio(c) >= min) return { color: c, ok: true, moved };
    }
    return { color: c, ok: false, moved };
  };
  const lighterBetter = ratio({ ...fg, l: Math.min(1, fg.l + STEP) }) > ratio(fg);
  const first = tryDir(lighterBetter ? 1 : -1);
  if (first.ok) return first;
  const second = tryDir(lighterBetter ? -1 : 1);
  return second.ok ? second : first;
}

/**
 * Gate one mode's tokens in place. `baseline` supplies the fallback for an unresolvable pair;
 * `locked` tokens are never changed (they are reported instead).
 */
export function gate(
  tokens: TokenMap,
  baseline: TokenMap,
  mode: ColorMode,
  locked: ReadonlySet<TokenName>,
): Finding[] {
  const findings: Finding[] = [];
  const ground = toOklch(tokens.background);
  for (const pair of PAIRS) {
    const fg = toOklch(tokens[pair.fg]);
    const bg = toOklch(tokens[pair.bg]);
    if (contrastRatio(fg, bg, ground) >= pair.min) continue;
    const subject = `token:${pair.fg}/${pair.bg}` as const;
    const expected = `${pair.min}:1`;
    const r = locked.has(pair.fg)
      ? { ok: false, color: fg, moved: 0 }
      : autoAdjust(fg, bg, pair.min, ground);
    if (r.ok) {
      tokens[pair.fg] = formatOklch(r.color);
      findings.push({
        code: "CONTRAST_ADJUSTED",
        subject,
        severity: "info",
        mode,
        expected,
        actual: `ΔL ${round(r.moved, 2)}`,
        resolved: true,
      });
    } else {
      tokens[pair.fg] = baseline[pair.fg];
      findings.push({
        code: "CONTRAST_UNRESOLVABLE",
        subject,
        severity: "warning",
        mode,
        expected,
        actual: round(contrastRatio(fg, bg, ground), 2).toString(),
        resolved: false,
      });
    }
  }
  return findings;
}

/** Ratio of one declared pair (tests, Branding Page). */
export function pairRatio(tokens: TokenMap, pair: ContrastPair): number {
  return contrastRatio(
    toOklch(tokens[pair.fg]),
    toOklch(tokens[pair.bg]),
    toOklch(tokens.background),
  );
}
