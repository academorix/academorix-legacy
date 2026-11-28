/*
 * Academorix's theming definitions (spec 043): the Vetted Font List an academy may choose from
 * and the baseline font stacks. Data only — passed to `defineFonts()` from @academorix/theming
 * by the console, the mobile app and the tenancy service (which validates a saved theme with
 * the same list). Every face is SIL OFL 1.1 and vendored in the brand kit
 * (brand-kits/academorix/fonts). Adding a face: vendor it for every surface first, then add it
 * here. Cyrillic text falls back to ACADEMORIX_CYRILLIC_FALLBACK (spec 043 OQ3).
 */

export type ThemeFontScript = "latin" | "arabic" | "cyrillic";

export interface ThemeFontEntry {
  id: string;
  label: string;
  family: string;
  displayFamily?: string;
  scripts: readonly ThemeFontScript[];
  licence: string;
}

/*
 * Cyrillic fallback (Russian): Barlow / Barlow Condensed have no Cyrillic glyphs. Roboto and
 * Roboto Condensed (Apache-2.0 / OFL-1.1, Google Fonts) are the closest open match: the same
 * straight-sided, DIN-like grotesque skeleton with similar width and x-height, and Roboto
 * Condensed carries the 800 / 900 italics the brand's condensed italic titles need (Oswald has
 * no italic; Golos Text / Inter Tight have no condensed width). They sit right after Barlow in
 * every stack, so Latin keeps Barlow and only Cyrillic glyphs fall through (web apps load just
 * the Cyrillic subset, unicode-range scoped); the mobile app swaps the roles per script.
 */
export const ACADEMORIX_CYRILLIC_FALLBACK = {
  sans: "Roboto",
  display: "Roboto Condensed",
} as const;

/** The brand stacks (tokens.css --font-sans / --font-display / --font-arabic / --font-arabic-display), with the Cyrillic fallback. */
export const ACADEMORIX_FONT_BASELINE = {
  sans: '"Barlow", "Roboto", ui-sans-serif, system-ui, sans-serif',
  display:
    '"Barlow Condensed", "Roboto Condensed", "Barlow", "Roboto", ui-sans-serif, system-ui, sans-serif',
  arabic: '"Tajawal", "Barlow", system-ui, "Segoe UI", "Tahoma", sans-serif',
  arabicDisplay: '"Changa", "Tajawal", system-ui, "Segoe UI", "Tahoma", sans-serif',
} as const;

export const ACADEMORIX_VETTED_FONTS: readonly ThemeFontEntry[] = [
  {
    id: "barlow",
    label: "Barlow",
    family: "Barlow",
    displayFamily: "Barlow Condensed",
    scripts: ["latin"],
    licence: "OFL-1.1",
  },
  {
    id: "geist",
    label: "Geist",
    family: "Geist",
    scripts: ["latin", "cyrillic"],
    licence: "OFL-1.1",
  },
  {
    id: "tajawal",
    label: "Tajawal",
    family: "Tajawal",
    scripts: ["arabic", "latin"],
    licence: "OFL-1.1",
  },
  {
    id: "ibm-plex-sans-arabic",
    label: "IBM Plex Sans Arabic",
    family: "IBM Plex Sans Arabic",
    scripts: ["arabic", "latin"],
    licence: "OFL-1.1",
  },
];

/**
 * The console's and Ops's font stacks (@academorix/theming css/roles.css), declared once. The faces are self-hosted
 * through @fontsource under these family names (apps' main.tsx). Roboto and Roboto Condensed are the
 * Cyrillic fallback (Barlow has none); the brand kit's Arabic faces follow Barlow, so an Arabic
 * name in an English screen never falls to the OS font. In Arabic the kit's Arabic stacks lead.
 * An academy's own vetted font is chosen by the run time through `data-academy-font`, which is
 * one attribute more specific than these `:root` rules. The names are `--font-sans`,
 * `--font-display`, `--font-endorse`, `--font-mono`; the runtime also knows `--font-arabic` and
 * `--font-arabic-display` (the brand file's).
 */
export const ACADEMORIX_CONSOLE_FONT_STACKS = {
  base: {
    "font-sans": '"Barlow", "Tajawal", "Roboto", ui-sans-serif, system-ui, sans-serif',
    "font-display":
      '"Barlow Condensed", "Roboto Condensed", "Changa", "Barlow", "Roboto", ui-sans-serif, system-ui, sans-serif',
    "font-endorse":
      '"Geist", "IBM Plex Sans Arabic", "Roboto", ui-sans-serif, system-ui, sans-serif',
    "font-mono": '"Geist Mono", ui-monospace, "SFMono-Regular", "Menlo", monospace',
  },
  arabic: {
    "font-sans": '"Tajawal", "Barlow", "Roboto", ui-sans-serif, system-ui, sans-serif',
    "font-display": '"Changa", "Tajawal", "Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
    "font-endorse":
      '"IBM Plex Sans Arabic", "Geist", "Tajawal", ui-sans-serif, system-ui, sans-serif',
  },
  /*
   * The other scripts of LANGUAGES-15.md, by language code: the script's self-hosted variable face first
   * (Noto, or Vazirmatn for fa; imported in the apps' main.tsx, split per subset with unicode-range, so
   * only a page in that script fetches it), then the system's own face for it, so text never falls to
   * a boxed glyph. roles.css writes them after the vetted academy fonts, so a page in one of these
   * scripts keeps its own face whatever the academy chose.
   */
  scripts: {
    ur: {
      "font-sans":
        '"Noto Sans Arabic Variable", "Noto Sans Arabic", "Noto Nastaliq Urdu", "Tajawal", "Barlow", ui-sans-serif, system-ui, sans-serif',
      "font-display":
        '"Noto Sans Arabic Variable", "Noto Sans Arabic", "Tajawal", "Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
    },
    fa: {
      "font-sans":
        '"Vazirmatn Variable", "Vazirmatn", "Noto Sans Arabic Variable", "Tajawal", "Barlow", ui-sans-serif, system-ui, sans-serif',
      "font-display":
        '"Vazirmatn Variable", "Vazirmatn", "Noto Sans Arabic Variable", "Tajawal", "Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
    },
    hi: {
      "font-sans":
        '"Noto Sans Devanagari Variable", "Noto Sans Devanagari", "Kohinoor Devanagari", "Nirmala UI", "Barlow", ui-sans-serif, system-ui, sans-serif',
      "font-display":
        '"Noto Sans Devanagari Variable", "Noto Sans Devanagari", "Kohinoor Devanagari", "Nirmala UI", "Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
    },
    bn: {
      "font-sans":
        '"Noto Sans Bengali Variable", "Noto Sans Bengali", "Kohinoor Bangla", "Nirmala UI", "Barlow", ui-sans-serif, system-ui, sans-serif',
      "font-display":
        '"Noto Sans Bengali Variable", "Noto Sans Bengali", "Kohinoor Bangla", "Nirmala UI", "Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
    },
    ml: {
      "font-sans":
        '"Noto Sans Malayalam Variable", "Noto Sans Malayalam", "Malayalam Sangam MN", "Nirmala UI", "Barlow", ui-sans-serif, system-ui, sans-serif',
      "font-display":
        '"Noto Sans Malayalam Variable", "Noto Sans Malayalam", "Malayalam Sangam MN", "Nirmala UI", "Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
    },
    zh: {
      "font-sans":
        '"Noto Sans SC Variable", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Barlow", ui-sans-serif, system-ui, sans-serif',
      "font-display":
        '"Noto Sans SC Variable", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
    },
  },
} as const;
