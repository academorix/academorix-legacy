/*
 * The band behind an organization's or an authority's sign-in art panel (ADR 0056, boards
 * AuthRealmSignIn B and D, the UI standard 5e "Sign-in by realm"): the realm's own colour mixed into the
 * stage's ground. The boards mix it in at 36 percent (organization) and 45 percent (authority),
 * but a realm picks any `#rrggbb`: a light colour (lime, yellow, white) at that share lifts the
 * ground until muted text reads at 2.5:1. So the share is reduced, one point at a time, to the
 * largest that keeps the foreground and muted text at 4.5:1 on the band, the same way as the
 * selected row (`rowSelectedMix`). A colour that allows no share at all leaves the ground as it is.
 *
 * The console's stage is the dark theme in both page themes, so the default tokens are the dark
 * baseline's; test/realm-band.test.ts gates both modes. Screens never mix the colour themselves:
 * they write `realmBandColour`'s answer inline.
 */

import { contrastRatio, formatOklch, mixOklab, parseColor, toOklch, type Oklch } from "./color";
import { baselineTokens } from "./compute";

/** The boards' share of the realm's colour in the band, in percent (the most it may get). */
export const REALM_BAND_SHARE = { organization: 36, authority: 45 } as const;

/** A realm that draws a band (an academy keeps the plain stage with its colour as the accent bar). */
export type RealmBandKind = keyof typeof REALM_BAND_SHARE;

/** The tokens the band is checked against: its ground and the two text colours on it. */
export type RealmBandTokens = Readonly<Record<"background" | "foreground" | "muted", string>>;

/** Body and muted text on the band must read at this ratio (WCAG AA, the UI standard 5g.10). */
const REALM_BAND_TEXT_MIN = 4.5;

function bandAt(colour: Oklch, ground: Oklch, pct: number): Oklch {
  return mixOklab(colour, pct, ground, 100 - pct);
}

/**
 * The share of the realm's colour in the band: the boards' share for its kind, reduced to the
 * largest that keeps the foreground and muted text at 4.5:1 on it. 0 when even 1 percent breaks
 * the contrast, or when the colour does not parse.
 */
export function realmBandMix(
  accent: string,
  kind: RealmBandKind,
  tokens: RealmBandTokens = baselineTokens("dark"),
): number {
  const colour = parseColor(accent);
  if (!colour) return 0;
  const ground = toOklch(tokens.background);
  const fg = toOklch(tokens.foreground);
  const muted = toOklch(tokens.muted);
  for (let pct = REALM_BAND_SHARE[kind]; pct > 0; pct--) {
    const band = bandAt(colour, ground, pct);
    if (
      contrastRatio(fg, band) >= REALM_BAND_TEXT_MIN &&
      contrastRatio(muted, band) >= REALM_BAND_TEXT_MIN
    )
      return pct;
  }
  return 0;
}

/**
 * The band's colour, written (the screen sets it inline), or null when the realm's colour allows
 * no share: the stage then keeps its own ground.
 */
export function realmBandColour(
  accent: string,
  kind: RealmBandKind,
  tokens: RealmBandTokens = baselineTokens("dark"),
): string | null {
  const colour = parseColor(accent);
  const pct = realmBandMix(accent, kind, tokens);
  if (!colour || pct === 0) return null;
  return formatOklch(bandAt(colour, toOklch(tokens.background), pct));
}
