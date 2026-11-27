import {
  Barlow_400Regular,
  Barlow_500Medium,
  Barlow_600SemiBold,
  Barlow_700Bold,
} from "@expo-google-fonts/barlow";
import {
  BarlowCondensed_800ExtraBold,
  BarlowCondensed_800ExtraBold_Italic,
  BarlowCondensed_900Black,
  BarlowCondensed_900Black_Italic,
} from "@expo-google-fonts/barlow-condensed";
import { Changa_700Bold, Changa_800ExtraBold } from "@expo-google-fonts/changa";
import {
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_600SemiBold,
  Roboto_700Bold,
} from "@expo-google-fonts/roboto";
import {
  RobotoCondensed_800ExtraBold_Italic,
  RobotoCondensed_900Black,
  RobotoCondensed_900Black_Italic,
} from "@expo-google-fonts/roboto-condensed";
import { Tajawal_400Regular, Tajawal_500Medium, Tajawal_700Bold } from "@expo-google-fonts/tajawal";
import { Platform } from "react-native";
import { Uniwind } from "uniwind";

/*
 * Type per writing system. Barlow / Barlow Condensed have no Arabic glyphs, and the brand's
 * Latin title treatment (condensed italic, tracking, uppercase) breaks Arabic joining: letters
 * render disconnected. Arabic uses the brand kit's Arabic faces instead — Tajawal for UI/body
 * and headings, Changa for titles and display (`@academorix/brand/tokens.css`, `--font-arabic`
 * and `--font-arabic-display`) — upright, with no letter-spacing.
 *
 * Cyrillic (Russian): Barlow / Barlow Condensed have no Cyrillic either. Roboto / Roboto Condensed
 * stand in (the brand's Cyrillic fallback, `ACADEMORIX_CYRILLIC_FALLBACK` in
 * @academorix/brand/theme-definitions): the same straight-sided, DIN-like grotesque skeleton,
 * close in width and x-height, and Roboto Condensed ships the 800 / 900 italics the condensed
 * italic title / display roles need — so Russian keeps the Latin treatment (italic, tracking).
 *
 * The switch is central: the `--font-*` and `--tracking-*` variables behind the `font-*` and
 * `tracking-*` classes are swapped at runtime (`Uniwind.updateCSSVariables`), and the native
 * header / tab-bar fonts read `scriptFonts()`. Screens keep their classes.
 */

/**
 * `complex` is Devanagari, Bengali, Malayalam and Han (hi, bn, ml, zh-Hans): Roboto for the Latin
 * letters and digits inside the text, the system's own face for the script (it has all four),
 * upright and untracked like Arabic. Self-hosted Noto faces for them are a follow-up.
 */
export type Script = "latin" | "arabic" | "cyrillic" | "complex";

/** Every face the app loads (`useFonts` in app/_layout.tsx). */
export const APP_FONTS = {
  Barlow_400Regular,
  Barlow_500Medium,
  Barlow_600SemiBold,
  Barlow_700Bold,
  BarlowCondensed_800ExtraBold,
  BarlowCondensed_800ExtraBold_Italic,
  BarlowCondensed_900Black,
  BarlowCondensed_900Black_Italic,
  Tajawal_400Regular,
  Tajawal_500Medium,
  Tajawal_700Bold,
  Changa_700Bold,
  Changa_800ExtraBold,
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_600SemiBold,
  Roboto_700Bold,
  RobotoCondensed_800ExtraBold_Italic,
  RobotoCondensed_900Black,
  RobotoCondensed_900Black_Italic,
};

type FontName = keyof typeof APP_FONTS;

/** The type roles of global.css (`--font-<role>`), per script. Latin mirrors global.css. */
const ROLES: Record<Script, Record<string, FontName>> = {
  latin: {
    body: "Barlow_400Regular",
    "body-medium": "Barlow_500Medium",
    "body-semibold": "Barlow_600SemiBold",
    "body-bold": "Barlow_700Bold",
    normal: "Barlow_400Regular",
    medium: "Barlow_500Medium",
    semibold: "Barlow_600SemiBold",
    bold: "Barlow_700Bold",
    heading: "Barlow_600SemiBold",
    "heading-semibold": "Barlow_600SemiBold",
    "heading-bold": "BarlowCondensed_800ExtraBold_Italic",
    display: "BarlowCondensed_900Black_Italic",
    "display-upright": "BarlowCondensed_900Black",
  },
  // Tajawal has no 600: semibold roles take 700, as the brand's Arabic h2/h3 do.
  arabic: {
    body: "Tajawal_400Regular",
    "body-medium": "Tajawal_500Medium",
    "body-semibold": "Tajawal_700Bold",
    "body-bold": "Tajawal_700Bold",
    normal: "Tajawal_400Regular",
    medium: "Tajawal_500Medium",
    semibold: "Tajawal_700Bold",
    bold: "Tajawal_700Bold",
    heading: "Tajawal_700Bold",
    "heading-semibold": "Tajawal_700Bold",
    "heading-bold": "Changa_700Bold",
    display: "Changa_800ExtraBold",
    "display-upright": "Changa_800ExtraBold",
  },
  // Same weights and styles as Latin, in the Cyrillic-capable stand-ins.
  cyrillic: {
    body: "Roboto_400Regular",
    "body-medium": "Roboto_500Medium",
    "body-semibold": "Roboto_600SemiBold",
    "body-bold": "Roboto_700Bold",
    normal: "Roboto_400Regular",
    medium: "Roboto_500Medium",
    semibold: "Roboto_600SemiBold",
    bold: "Roboto_700Bold",
    heading: "Roboto_600SemiBold",
    "heading-semibold": "Roboto_600SemiBold",
    "heading-bold": "RobotoCondensed_800ExtraBold_Italic",
    display: "RobotoCondensed_900Black_Italic",
    "display-upright": "RobotoCondensed_900Black",
  },
  // Upright, no condensed italic: the display roles take the heaviest upright Roboto.
  complex: {
    body: "Roboto_400Regular",
    "body-medium": "Roboto_500Medium",
    "body-semibold": "Roboto_600SemiBold",
    "body-bold": "Roboto_700Bold",
    normal: "Roboto_400Regular",
    medium: "Roboto_500Medium",
    semibold: "Roboto_600SemiBold",
    bold: "Roboto_700Bold",
    heading: "Roboto_600SemiBold",
    "heading-semibold": "Roboto_600SemiBold",
    "heading-bold": "Roboto_700Bold",
    display: "RobotoCondensed_900Black",
    "display-upright": "RobotoCondensed_900Black",
  },
};

/** Tailwind's letter-spacing scale (declared in global.css's `@theme static`) — web only, see below. */
const TRACKING: Record<string, string> = {
  tighter: "-0.05em",
  tight: "-0.025em",
  normal: "0em",
  wide: "0.025em",
  wider: "0.05em",
  widest: "0.1em",
};

/** Fonts set on native views that classes don't reach (stack headers, the tab bar). */
export interface ScriptFonts {
  /** Stack header title (pushed screens). */
  title: FontName;
  /** Tab page title — the native large title and its collapsed form. */
  pageTitle: FontName;
  /** NativeTabs labels; `undefined` keeps the system font. */
  tabLabel: FontName | undefined;
}

const NATIVE_FONTS: Record<Script, ScriptFonts> = {
  latin: {
    title: "Barlow_600SemiBold", // i18n-ignore: font family name
    pageTitle: "BarlowCondensed_800ExtraBold_Italic",
    tabLabel: undefined,
  },
  arabic: {
    title: "Tajawal_700Bold", // i18n-ignore: font family name
    pageTitle: "Changa_700Bold",
    tabLabel: "Tajawal_500Medium",
  },
  // Tab labels keep the system font (it has Cyrillic).
  cyrillic: {
    title: "Roboto_600SemiBold", // i18n-ignore: font family name
    pageTitle: "RobotoCondensed_800ExtraBold_Italic",
    tabLabel: undefined,
  },
  complex: {
    title: "Roboto_600SemiBold", // i18n-ignore: font family name
    pageTitle: "RobotoCondensed_900Black",
    tabLabel: undefined,
  },
};

let current: Script = "latin";

/** The script whose type is applied now. */
export const currentScript = (): Script => current;

/** Native fonts for the applied script. */
export const scriptFonts = (script: Script = current): ScriptFonts => NATIVE_FONTS[script];

/**
 * Apply a script's type: the font-role and tracking variables for both colour modes. Cheap and
 * idempotent; call before the first render and whenever the language changes.
 */
export function applyScriptTypography(script: Script): void {
  current = script;
  const vars: Record<string, string | number> = {};
  for (const [role, font] of Object.entries(ROLES[script])) vars[`--font-${role}`] = font;
  // Letter-spacing pulls Arabic letters apart (it is inserted between joined glyphs).
  // Native: a runtime variable is not unit-processed, so "0.025em" would reach `letterSpacing`
  // as a string and Android's Fabric throws (blank screen). Latin / Cyrillic keep the
  // stylesheet's compiled em values; Arabic takes the number 0; an LTR <-> RTL switch reloads
  // the bundle on native, so nothing needs restoring. Web has no reload, so it restores strings.
  for (const [step, value] of Object.entries(TRACKING)) {
    if (script === "arabic" || script === "complex") vars[`--tracking-${step}`] = 0;
    else if (Platform.OS === "web") vars[`--tracking-${step}`] = value;
  }
  try {
    Uniwind.updateCSSVariables("light", vars);
    Uniwind.updateCSSVariables("dark", vars);
  } catch {
    // Uniwind not initialised (tests): classes keep their stylesheet values.
  }
}

/**
 * `labelStyle` for `<NativeTabs>`: Arabic labels in Tajawal at a size the five-tab bar fits;
 * Latin keeps the platform's own label font.
 */
export function nativeTabsLabelStyle(script: Script) {
  const fontFamily = NATIVE_FONTS[script].tabLabel;
  return fontFamily ? { fontFamily, fontSize: 11 } : undefined;
}

/**
 * Style overrides for text that carries a Latin-only treatment in its classes (tracking,
 * italic, a tight condensed line height). Empty for Latin.
 */
export function arabicTextStyle(script: Script, lineHeight?: number) {
  if (script !== "arabic" && script !== "complex") return null;
  return lineHeight === undefined
    ? { letterSpacing: 0, fontStyle: "normal" as const }
    : { letterSpacing: 0, fontStyle: "normal" as const, lineHeight };
}
