import {
  SEMANTIC_TOKENS_BY_MODE,
  accentFamily,
  bandFor,
  collidingStatuses,
  contrastRatio,
  darkVariant,
  linkFor,
  parseColor,
  toHex,
  toOklch,
  type Oklch,
  type StatusName,
} from "@academorix/theming";

/*
 * "Readable everywhere" (ACA-2644, board BrandStudio): six checks on the academy's two colours, in
 * light and dark, as the theme will really draw them. Pure. Every check mirrors the theme's own rule
 * (the same functions `computeTheme` and the email palette use), so "Fixed for you" only appears
 * where the theme does change a shade, and the shade shown is the one it uses. Each check belongs to
 * the colour role it reads (colour roles, CTO 28 Nov): the MAIN colour is the band behind the
 * academy's name, the ACCENT the buttons, the current page and links (with no accent, the main
 * colour stands in, as in the theme):
 *
 *   name     main    white text on the band behind the academy's name (sign-in, email, invoice, the
 *                    app's header), light and dark: the main colour, deepened to the dark-band
 *                    lightness when lighter (the band rule)
 *   buttons  accent  the words on a main button, light and dark: white or the dark ink, whichever the
 *                    theme picks (the lower of the two modes is shown)
 *   link     accent  the accent as a link on a white card: deepened when light (the link rule)
 *   dark     accent  the accent on the dark page: lifted when too dark (the dark-mode rule)
 *   status   both    a colour next to red, amber or green moves that status colour, never the brand
 *   crest    -       the crest on dark pages: its dark version, or the light one on a pale plate
 *
 * Ratios are WCAG 2.2: 4.5:1 for text, 3:1 for large text and for marks on a page.
 */

/** WCAG AA for body text. */
export const AA_TEXT = 4.5;
/** WCAG AA for large text (24 px, or 18.5 px bold) and for marks and controls. */
export const AA_LARGE = 3;

export type ReadableId = "name" | "buttons" | "link" | "dark" | "status" | "crest";
/** The academy's two colours, each with its own job (colour roles). */
export type ColourRole = "main" | "accent";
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
  /** The colour this check reads; null for the crest and the status colours (both colours). */
  role: ColourRole | null;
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

const NIGHT = {
  band: toOklch(SEMANTIC_TOKENS_BY_MODE.dark.background ?? "oklch(0 0 0)"),
  foreground: toOklch(SEMANTIC_TOKENS_BY_MODE.dark.foreground ?? "oklch(1 0 0)"),
};

function nameCheck(primary: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "role" | "min"> = {
    id: "name",
    role: "main",
    min: AA_TEXT,
  };
  if (!primary) return { ...base, state: "passes", reason: "default", ratio: null };
  // The band rule (theming `bandFor`): one band for light and dark, deepened for white text.
  const band = bandFor(opaque(primary), NIGHT);
  if (band.kind === "night") return { ...base, state: "fixed", reason: "night", ratio: null };
  const ratio = round2(contrastRatio(band.foreground, band.band));
  return band.kind === "asIs"
    ? { ...base, state: "passes", reason: "white", ratio }
    : {
        ...base,
        state: "fixed",
        reason: "darkened",
        ratio,
        from: hex(primary),
        to: hex(band.band),
      };
}

function buttonsCheck(accent: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "role" | "min"> = {
    id: "buttons",
    role: "accent",
    min: AA_TEXT,
  };
  if (!accent) return { ...base, state: "passes", reason: "default", ratio: null };
  // The key in both modes: the dark page lifts a dark accent, which can turn its words to ink.
  const light = accentFamily(opaque(accent), "light");
  const dark = accentFamily(opaque(accent), "dark");
  const ratio = round2(
    Math.min(
      contrastRatio(light.foreground, light.base),
      contrastRatio(dark.foreground, dark.base),
    ),
  );
  const white = light.foreground.l > 0.99 && light.foreground.c < 0.01;
  const state = plain(ratio, AA_TEXT);
  return { ...base, state, reason: state === "check" ? "low" : white ? "white" : "dark", ratio };
}

function linkCheck(accent: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "role" | "min"> = {
    id: "link",
    role: "accent",
    min: AA_TEXT,
  };
  if (!accent) return { ...base, state: "passes", reason: "default", ratio: null };
  const surface = token("light", "surface");
  // The link rule (theming `linkFor`, light): a colour lighter than L 0.5 is deepened.
  const link = linkFor(accent, "light");
  const ratio = round2(contrastRatio(opaque(link), surface, surface));
  if (ratio < AA_TEXT) return { ...base, state: "check", reason: "low", ratio };
  return link === accent
    ? { ...base, state: "passes", reason: "asIs", ratio }
    : { ...base, state: "fixed", reason: "deeper", ratio, from: hex(accent), to: hex(link) };
}

function darkCheck(accent: Oklch | null): ReadableCheck {
  const base: Pick<ReadableCheck, "id" | "role" | "min"> = {
    id: "dark",
    role: "accent",
    min: AA_LARGE,
  };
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
  const base: Pick<ReadableCheck, "id" | "role" | "ratio" | "min"> = {
    id: "status",
    role: null,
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
  const base: Pick<ReadableCheck, "id" | "role" | "state" | "ratio" | "min"> = {
    id: "crest",
    role: null,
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
  // The theme's rule (colour roles): no accent given, the main colour stands in as the accent.
  const accent = chosenAccent ?? primary;
  const colours = [primary, chosenAccent].filter((c): c is Oklch => c !== null);
  return [
    nameCheck(primary),
    buttonsCheck(accent),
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

const WORST: readonly ReadableState[] = ["check", "fixed", "passes"];

/**
 * One colour's readability across the checks that read it (shown under its picker): "check" when
 * any needs the person to look, else "fixed" when the theme moved a shade, else "passes". A moved
 * status colour is information about both colours, not about reading one, so it does not count.
 */
export function roleState(checks: readonly ReadableCheck[], role: ColourRole): ReadableState {
  const states = checks.filter((c) => c.role === role).map((c) => c.state);
  return WORST.find((s) => states.includes(s)) ?? "passes";
}
