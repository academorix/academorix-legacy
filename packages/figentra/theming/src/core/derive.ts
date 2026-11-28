/*
 * Fixed oklch rules that turn one colour into a token family (2.2, 2.4). Deterministic: the
 * same input gives the same output on every platform. Hue is never changed by a rule (the
 * dark variant keeps the input hue; Property 6).
 */

import { clamp, contrastRatio, formatOklch, mixOklab, toOklch, type Oklch } from "./color";
import { BASELINE_DECLARED } from "./baseline";
import type { ColorMode, TokenMap, TokenName } from "./tokens";

export const WHITE: Oklch = { l: 1, c: 0, h: 0, alpha: 1 };

/** The baseline's value for a token (declared, else derived by `completeDerived`). */
export const declared = (mode: ColorMode, name: TokenName): string | undefined =>
  BASELINE_DECLARED[mode][name];

/** The dark ink for a mode: the baseline's foreground on its (light) accent (3.4). */
export const inkFor = (mode: ColorMode): Oklch => toOklch(declared(mode, "accent-foreground")!);

/** Lighter than this, a filled colour takes the dark ink, never white (3.4). */
export const LIGHT_ACCENT = 0.8;

/** Text colour for a filled background: ink above 0.80 L, else whichever of white/ink reads better. */
export function foregroundFor(bg: Oklch, mode: ColorMode): Oklch {
  const ink = inkFor(mode);
  if (bg.l > LIGHT_ACCENT) return ink;
  return contrastRatio(WHITE, bg) >= contrastRatio(ink, bg) ? WHITE : ink;
}

/** The dark-mode rule: lift lightness to ≥ 0.68 and ease chroma when lifted; hue kept. */
export const DARK_MIN_L = 0.68;
export function darkVariant(c: Oklch): Oklch {
  if (c.l >= DARK_MIN_L) return c;
  return { ...c, l: DARK_MIN_L, c: c.c * 0.85 };
}

export interface AccentFamily {
  base: Oklch;
  foreground: Oklch;
  hover: Oklch;
  soft: Oklch;
  softHover: Oklch;
  softForeground: Oklch;
}

export function accentFamily(input: Oklch, mode: ColorMode): AccentFamily {
  const base = mode === "light" ? input : darkVariant(input);
  const foreground = foregroundFor(base, mode);
  const light = mode === "light";
  const soft: Oklch = {
    l: light ? 0.95 : 0.3,
    c: Math.min(base.c * (light ? 0.4 : 0.5), light ? 0.08 : 0.07),
    h: base.h,
    alpha: 1,
  };
  return {
    base,
    foreground,
    hover: mixOklab(base, 90, foreground, 10),
    soft,
    softHover: { ...soft, l: light ? 0.92 : 0.34 },
    softForeground: light
      ? { l: 0.36, c: Math.min(base.c * 0.7, 0.12), h: base.h, alpha: 1 }
      : toOklch(declared("dark", "foreground")!),
  };
}

/** Focus ring: a light accent is too faint on paper, so light mode uses a deep shade. */
export function focusFor(f: AccentFamily, mode: ColorMode): Oklch {
  if (mode === "light" && f.base.l > 0.6) return { ...f.base, l: 0.5, c: Math.min(f.base.c, 0.14) };
  return f.base;
}

/** Link colour from the academy's second colour: deep on light, bright on dark. */
export function linkFor(c: Oklch, mode: ColorMode): Oklch {
  if (mode === "light") return c.l > 0.5 ? { ...c, l: 0.45, c: Math.min(c.c, 0.14) } : c;
  return c.l < 0.75 ? { ...c, l: 0.78, c: Math.min(c.c, 0.14) } : c;
}

/**
 * The key's ledge and the current page's bar (the `keyline`) from the accent (colour roles, CTO 28
 * Nov). On a light page it is a deeper shade of the accent, never the accent itself: the accent is
 * the key's face, so a ledge in the same colour draws nothing, and a light accent (sky blue, lime) is
 * too faint on paper for a 3:1 edge. The baseline does the same with Volt and graphite. On a dark page
 * it is the accent as drawn there (lifted by `darkVariant`).
 */
export function keylineFor(accent: Oklch, mode: ColorMode): Oklch {
  if (mode === "dark") return darkVariant(accent);
  return {
    ...accent,
    l: clamp(Math.min(accent.l - 0.15, 0.45), 0.15, 1),
    c: Math.min(accent.c, 0.14),
  };
}

/** Below this lightness a band reads as "dark" (brand kit header-band rule): white text holds on it. */
export const BAND_MAX_L = 0.35;

/**
 * The band behind the academy's name (sign-in, emails, invoices, the app's and the kiosk's header)
 * from the main colour (colour roles, CTO 28 Nov): the main colour, deepened to `BAND_MAX_L` when it
 * is lighter, with white text. When even that cannot hold 4.5:1 the band is `fallback` (the
 * Academorix night) with its own text. The same in light and dark: a band is a brand surface, not a
 * ground, so a dark page keeps it.
 */
export function bandFor(
  main: Oklch,
  fallback: { band: Oklch; foreground: Oklch },
): { band: Oklch; foreground: Oklch; kind: "asIs" | "deepened" | "night" } {
  const band: Oklch = main.l <= BAND_MAX_L ? main : { ...main, l: BAND_MAX_L };
  if (contrastRatio(WHITE, band) < 4.5) return { ...fallback, kind: "night" };
  return { band, foreground: WHITE, kind: band === main ? "asIs" : "deepened" };
}

/** The academy accent when none is given: the primary's hue, moved 0.25 in lightness. */
export function deriveAccent(primary: Oklch): Oklch {
  return { ...primary, l: clamp(primary.l > 0.6 ? primary.l - 0.25 : primary.l + 0.25, 0.2, 0.9) };
}

/** Below this chroma a colour is grey: surfaces keep the baseline tint. */
const TINT_MIN_CHROMA = 0.04;

/**
 * THE NEUTRAL BAND (owner, 19 Nov: "why is there a reddish background?"; lead: K approved). Grounds,
 * surfaces, edges, fields and the default group are neutrals: warm at most, never red, with a very low
 * chroma. Red is for danger only. The red-to-pink range runs from 330 degrees round through 0 to 50
 * (OKLCH hue); a neutral below `HUELESS` chroma has no hue to speak of.
 */
export const NEUTRAL_MAX_CHROMA = 0.02;
export const NEUTRAL_HUELESS = 0.004;
export const inRedToPink = (hue: number): boolean => hue >= 330 || hue <= 50;

/**
 * A neutral token kept inside the band: a hue in the red-to-pink range goes back to the baseline's own
 * hue for that token, and the chroma never passes 0.02. Lightness never moves, so the ladder, the field
 * fill and the contrast gate see the same steps.
 */
export function keepNeutral(value: string, baseline: string): string {
  const c = toOklch(value);
  if (!Number.isFinite(c.h) || c.c < NEUTRAL_HUELESS) return value;
  if (!inRedToPink(c.h) && c.c <= NEUTRAL_MAX_CHROMA) return value;
  if (!inRedToPink(c.h)) return formatOklch({ ...c, c: NEUTRAL_MAX_CHROMA });
  // Red to pink: the baseline's own hue for this token, or plain grey when the baseline has none
  // (the white surface: a hue on white is a tint with nothing to hold it).
  const b = toOklch(baseline);
  return b.c >= NEUTRAL_HUELESS
    ? formatOklch({ ...c, h: b.h, c: Math.min(c.c, NEUTRAL_MAX_CHROMA) })
    : formatOklch({ ...c, h: 0, c: 0 });
}

/** Neutral tokens take the primary's hue at a whisper of chroma (0.004–0.015), never a red-to-pink hue. */
export function tint(value: string, primary: Oklch): string {
  const c = toOklch(value);
  if (primary.c < TINT_MIN_CHROMA || c.c === 0 || inRedToPink(primary.h)) return value;
  return formatOklch({ ...c, c: clamp(c.c, 0.004, 0.015), h: primary.h });
}

/** Fill the tokens the brand file doesn't declare, by HeroUI's own formulas (concrete values). */
export function completeDerived(tokens: Partial<TokenMap>, mode: ColorMode): TokenMap {
  const t = { ...tokens } as Record<TokenName, string>;
  const o = (n: TokenName) => toOklch(t[n]);
  const f = formatOklch;
  t["scrollbar"] ??= f(mixOklab(o("foreground"), 15, "transparent", 85));
  // C2/C3: the selected segment thumb is the academy's own accent-soft pair, lit and flat.
  t["segment"] ??= t["accent-soft"];
  t["segment-foreground"] ??= t["accent-soft-foreground"];
  t["default-hover"] ??= f(mixOklab(o("default"), 96, o("default-foreground"), 4));
  t["field-border-hover"] ??= f(mixOklab(o("field-border"), 90, o("foreground"), 10));
  t["field-border-focus"] ??= f(mixOklab(o("field-border"), 75, o("foreground"), 25));
  t["accent-hover"] ??= f(mixOklab(o("accent"), 90, o("accent-foreground"), 10));
  t["accent-soft-hover"] ??= f({
    ...o("accent-soft"),
    l: o("accent-soft").l + (mode === "light" ? -0.03 : 0.04),
  });
  t["academy-accent"] ??= t["accent"];
  t["academy-accent-foreground"] ??= t["accent-foreground"];
  t["academy-accent-soft"] ??= t["accent-soft"];
  t["academy-accent-soft-foreground"] ??= t["accent-soft-foreground"];
  return t;
}

/** Minimum lightness gap between a field's fill and the page / a card it sits on. */
export const FIELD_FILL_MIN_DL = 0.06;

/**
 * A field keeps a fill distinct from the page and a card: `field-background` is at least 0.06 L
 * away from both `background` and `surface` — darker on light grounds, lighter on dark ones (hue,
 * chroma and alpha held). That is what a 0 px edge relies on (landing, app); the console and Ops
 * draw a 1 px edge on top (css/roles.css).
 *
 * The edge keeps the colours it arrived with: the baseline's, in the academy's hue (`tint`), or a
 * preset's own `field-border` (the contrast gate holds it at 3:1 on the page and on the fill).
 * Hover and focus follow the foreground and the focus colour, so an academy's edge on focus is its
 * own focus colour. Nothing here resets an edge to transparent any more.
 */
export function separateFieldFill(t: TokenMap, mode: ColorMode): void {
  const field = toOklch(t["field-background"]);
  const grounds = [toOklch(t.background).l, toOklch(t.surface).l];
  const gap = FIELD_FILL_MIN_DL + 0.005;
  const target =
    mode === "light"
      ? Math.min(field.l, Math.min(...grounds) - gap)
      : Math.max(field.l, Math.max(...grounds) + gap);
  if (target !== field.l) t["field-background"] = formatOklch({ ...field, l: clamp(target, 0, 1) });
  followFocusAndForeground(t);
}

/** `field-border-hover` is the foreground colour and `field-border-focus` the focus colour. */
export function followFocusAndForeground(t: TokenMap): void {
  t["field-border-hover"] = t.foreground;
  t["field-border-focus"] = t.focus;
}

/**
 * The dark ladder (plan 14.4): the surfaces, the line and `default` keep the baseline's
 * lightness steps, whatever an academy or a preset puts on top, so a tint or a preset can colour
 * the ladder but never flatten it. Hue, chroma and alpha stay the token's own (an academy's
 * whisper of hue, a preset's own tint); `background` is never touched. Dark only: light is as it was.
 * test/dark-ladder.test.ts gates the result.
 */
export const LADDER_TOKENS = [
  "surface",
  "surface-secondary",
  "surface-tertiary",
  "overlay",
  "border",
  "separator",
  "default",
  "default-hover",
] as const;

export function enforceDarkLadder(t: TokenMap): void {
  const baseline = completeDerived(BASELINE_DECLARED.dark, "dark");
  for (const n of LADDER_TOKENS) {
    const base = toOklch(baseline[n]);
    const own = toOklch(t[n]);
    if (Math.abs(own.l - base.l) > 1e-9) t[n] = formatOklch({ ...own, l: base.l });
  }
}
