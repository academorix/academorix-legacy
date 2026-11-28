import {
  SEMANTIC_TOKENS_BY_MODE,
  accentFamily,
  collidingStatuses,
  contrastRatio,
  darkVariant,
  deriveAccent,
  parseColor,
  toHex,
  toOklch,
  type Oklch,
  type StatusName,
} from "@academorix/theming";
import { BAND_MAX_L } from "@academorix/theming/email";

/*
 * "Readable everywhere" (ACA-2644, board BrandStudio): six checks on the academy's two colours, in
 * light and dark, as the theme will really draw them. Pure. Every check mirrors the theme's own rule
 * (the same functions `computeTheme` and the email palette use), so "Fixed for you" only appears
 * where the theme does change a shade, and the shade shown is the one it uses:
 *
 *   name     white text on the band behind the academy's name (sign-in, email, invoice): the main
 *            colour, deepened to the dark-band lightness when lighter (the email rule)
 *   buttons  the words on a main button: white or the dark ink, whichever the theme picks
 *   link     the accent as a link on a white card: deepened when light (the link rule)
 *   dark     the accent on the dark page: lifted when too dark (the dark-mode rule)
 *   status   a colour next to red, amber or green moves that status colour, never the brand
 *   crest    the crest on dark pages: its dark version, or the light one on a pale plate
 *
 * Ratios are WCAG 2.2: 4.5:1 for text, 3:1 for large text and for marks on a page.
 */

/** WCAG AA for body text. */
export const AA_TEXT = 4.5;
/** WCAG AA for large text (24 px, or 18.5 px bold) and for marks and controls. */
export const AA_LARGE = 3;

export type ReadableId = "name" | "buttons" | "link" | "dark" | "status" | "crest";
export const READABLE_IDS: readonly ReadableId[] = [
  "name",
  "buttons",
  "link",
  "dark",
  "status",
  "crest",
];

/** The status colours screens show (ui.md: no info colour). */
export type ShownStatus = Exclude<StatusName, "info">;
const isShownStatus = (s: StatusName): s is ShownStatus => s !== "info";

/** Passes as chosen; fixed by the theme (a shade moved); needs the person to look. */
export type ReadableState = "passes" | "fixed" | "check";

export interface ReadableCheck {
  id: ReadableId;
  state: ReadableState;
  /** Which sentence explains it (a catalogue key part). */
  reason: string;
  /** The measured ratio as drawn, two decimals; null where no ratio applies. */
  ratio: number | null;
  /** The ratio the pair needs. */
  min: number | null;
  /** The chosen colour and the one drawn, when the theme moved it (hex). */
  from?: string;
  to?: string;
  /** The status colours that moved away from the brand. */
  statuses?: readonly ShownStatus[];
}

export interface ReadableInput {
  primary: string | null;
  accent: string | null;
  logo: { light: string | null; dark: string | null };
}

const WHITE: Oklch = { l: 1, c: 0, h: 0, alpha: 1 };
const round2 = (n: number) => Math.round(n * 100) / 100;
const opaque = (c: Oklch): Oklch => ({ ...c, alpha: 1 });
const hex = (c: Oklch) => toHex(opaque(c));
const token = (mode: "light" | "dark", name: "surface" | "background"): Oklch =>
  toOklch(
    SEMANTIC_TOKENS_BY_MODE[mode][name] ?? (mode === "light" ? "oklch(1 0 0)" : "oklch(0 0 0)"),
  );

/** The WCAG 2.2 contrast ratio of two colours (hex or oklch), two decimals; null if one is unreadable. */
export function wcagRatio(a: string, b: string): number | null {
  const x = parseColor(a);
  const y = parseColor(b);
  if (!x || !y) return null;
  return round2(contrastRatio(opaque(x), opaque(y)));
}

/** Whether a ratio meets WCAG AA for body text or for large text. */
export function meetsAA(ratio: number, size: "text" | "large"): boolean {
  return ratio >= (size === "text" ? AA_TEXT : AA_LARGE);
}

/** A ratio's state when nothing moved it: passes at the target, else the person should look. */
const plain = (ratio: number, min: number): ReadableState => (ratio >= min ? "passes" : "check");

function nameCheck(primary: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "min"> = { id: "name", min: AA_TEXT };
  if (!primary) return { ...base, state: "passes", reason: "default", ratio: null };
  // The email rule: a band lighter than BAND_MAX_L is deepened so white text reads on it.
  const band: Oklch = primary.l <= BAND_MAX_L ? primary : { ...primary, l: BAND_MAX_L };
  const ratio = round2(contrastRatio(WHITE, opaque(band)));
  if (ratio < AA_TEXT) return { ...base, state: "fixed", reason: "night", ratio: null };
  return band === primary
    ? { ...base, state: "passes", reason: "white", ratio }
    : { ...base, state: "fixed", reason: "darkened", ratio, from: hex(primary), to: hex(band) };
}

function buttonsCheck(primary: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "min"> = { id: "buttons", min: AA_TEXT };
  if (!primary) return { ...base, state: "passes", reason: "default", ratio: null };
  const fam = accentFamily(opaque(primary), "light");
  const ratio = round2(contrastRatio(fam.foreground, fam.base));
  const white = fam.foreground.l > 0.99 && fam.foreground.c < 0.01;
  const state = plain(ratio, AA_TEXT);
  return { ...base, state, reason: state === "check" ? "low" : white ? "white" : "dark", ratio };
}

function linkCheck(accent: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "min"> = { id: "link", min: AA_TEXT };
  if (!accent) return { ...base, state: "passes", reason: "default", ratio: null };
  const surface = token("light", "surface");
  // The link rule (derive.ts `linkFor`, light): a colour lighter than L 0.5 is deepened.
  const link: Oklch = accent.l > 0.5 ? { ...accent, l: 0.45, c: Math.min(accent.c, 0.14) } : accent;
  const ratio = round2(contrastRatio(opaque(link), surface, surface));
  if (ratio < AA_TEXT) return { ...base, state: "check", reason: "low", ratio };
  return link === accent
    ? { ...base, state: "passes", reason: "asIs", ratio }
    : { ...base, state: "fixed", reason: "deeper", ratio, from: hex(accent), to: hex(link) };
}

function darkCheck(accent: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "min"> = { id: "dark", min: AA_LARGE };
  if (!accent) return { ...base, state: "passes", reason: "default", ratio: null };
  const page = token("dark", "background");
  const shown = darkVariant(opaque(accent));
  const ratio = round2(contrastRatio(shown, page, page));
  if (ratio < AA_LARGE) return { ...base, state: "check", reason: "low", ratio };
  return shown.l === accent.l
    ? { ...base, state: "passes", reason: "asIs", ratio }
    : { ...base, state: "fixed", reason: "lifted", ratio, from: hex(accent), to: hex(shown) };
}

function statusCheck(colours: readonly Oklch[]): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "ratio" | "min"> = {
    id: "status",
    ratio: null,
    min: null,
  };
  if (!colours.length) return { ...base, state: "passes", reason: "default" };
  // Info has no colour on screens (ui.md: no info colour), so only red, amber and green count.
  const moved = [...new Set(colours.flatMap((c) => collidingStatuses(opaque(c))))].filter(
    isShownStatus,
  );
  return moved.length
    ? { ...base, state: "fixed", reason: "moved", statuses: moved }
    : { ...base, state: "passes", reason: "apart" };
}

function crestCheck(logo: ReadableInput["logo"]): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "state" | "ratio" | "min"> = {
    id: "crest",
    state: "passes",
    ratio: null,
    min: null,
  };
  if (logo.dark) return { ...base, reason: "dark" };
  return { ...base, reason: logo.light ? "plate" : "none" };
}

/** The six checks, in the board's order. A colour that cannot be read counts as not chosen. */
export function readableChecks(input: ReadableInput): ReadableCheck[] {
  const primary = input.primary ? parseColor(input.primary) : null;
  const chosenAccent = input.accent ? parseColor(input.accent) : null;
  // The theme's rule: no accent given, the main colour's hue moved 0.25 in lightness.
  const accent = chosenAccent ?? (primary ? deriveAccent(opaque(primary)) : null);
  const colours = [primary, chosenAccent].filter((c): c is Oklch => c !== null);
  return [
    nameCheck(primary),
    buttonsCheck(primary),
    linkCheck(accent),
    darkCheck(accent),
    statusCheck(colours),
    crestCheck(input.logo),
  ];
}

/** "All 6 readable" when nothing needs a look; else how many do. */
export function readableSummary(checks: readonly ReadableCheck[]): {
  total: number;
  toCheck: number;
} {
  return { total: checks.length, toCheck: checks.filter((c) => c.state === "check").length };
}
