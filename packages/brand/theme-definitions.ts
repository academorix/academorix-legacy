/*
 * Academorix's theming definitions (spec 043): the Vetted Font List an academy may choose from
 * and the baseline font stacks. Data only — passed to `defineFonts()` from @academorix/theming
 * by the console, the mobile app and the tenancy service (which validates a saved theme with
 * the same list). Every face is SIL OFL 1.1 and vendored in the brand kit
 * (brand-kits/academorix/fonts). Adding a face: vendor it for every surface first, then add it
 * here. Cyrillic-covering faces beyond Geist arrive with the Russian locale (spec 043 OQ3).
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

/** The brand stacks (tokens.css --font-sans / --font-display / --font-arabic / --font-arabic-display). */
export const ACADEMORIX_FONT_BASELINE = {
  sans: '"Barlow", ui-sans-serif, system-ui, sans-serif',
  display: '"Barlow Condensed", "Barlow", ui-sans-serif, system-ui, sans-serif',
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
