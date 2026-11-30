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
// One entry per weight (not the package index), so the bundle carries four faces per script, not nine.
import { NotoSansBengali_400Regular } from "@expo-google-fonts/noto-sans-bengali/400Regular";
import { NotoSansBengali_500Medium } from "@expo-google-fonts/noto-sans-bengali/500Medium";
import { NotoSansBengali_600SemiBold } from "@expo-google-fonts/noto-sans-bengali/600SemiBold";
import { NotoSansBengali_700Bold } from "@expo-google-fonts/noto-sans-bengali/700Bold";
import { NotoSansDevanagari_400Regular } from "@expo-google-fonts/noto-sans-devanagari/400Regular";
import { NotoSansDevanagari_500Medium } from "@expo-google-fonts/noto-sans-devanagari/500Medium";
import { NotoSansDevanagari_600SemiBold } from "@expo-google-fonts/noto-sans-devanagari/600SemiBold";
import { NotoSansDevanagari_700Bold } from "@expo-google-fonts/noto-sans-devanagari/700Bold";
import { NotoSansMalayalam_400Regular } from "@expo-google-fonts/noto-sans-malayalam/400Regular";
import { NotoSansMalayalam_500Medium } from "@expo-google-fonts/noto-sans-malayalam/500Medium";
import { NotoSansMalayalam_600SemiBold } from "@expo-google-fonts/noto-sans-malayalam/600SemiBold";
import { NotoSansMalayalam_700Bold } from "@expo-google-fonts/noto-sans-malayalam/700Bold";
import { loadAsync } from "expo-font";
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
 * Devanagari (hi), Bengali (bn) and Malayalam (ml) read in the app's own Noto Sans face for the
 * script (it carries Latin letters and digits too), loaded only when that language is chosen
 * (`SCRIPT_FONTS`, `loadScriptFonts`). Han (zh-Hans) keeps Roboto for Latin letters and digits and
 * the system's own face for the characters (PingFang SC on iOS; Noto Sans CJK on Android). All four
 * are upright and untracked like Arabic.
 */
export type Script =
  | "latin"
  | "arabic"
  | "cyrillic"
  | "devanagari"
  | "bengali"
  | "malayalam"
  | "han";

/** Scripts set in their own case-less, upright type: no tracking, no italic. */
const UPRIGHT: ReadonlySet<Script> = new Set([
  "arabic",
  "devanagari",
  "bengali",
  "malayalam",
  "han",
]);

/** Every face the app loads (`useFonts` in src/app/_layout.tsx). */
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

/**
 * The faces of the scripts only some members read, loaded when their language is chosen (start-up:
 * `startupFonts()` in src/app/_layout.tsx; a later switch: `applyScriptTypography`). Never in
 * `APP_FONTS`, so no other member loads them.
 */
export const SCRIPT_FONTS = {
  devanagari: {
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_500Medium,
    NotoSansDevanagari_600SemiBold,
    NotoSansDevanagari_700Bold,
  },
  bengali: {
    NotoSansBengali_400Regular,
    NotoSansBengali_500Medium,
    NotoSansBengali_600SemiBold,
    NotoSansBengali_700Bold,
  },
  malayalam: {
    NotoSansMalayalam_400Regular,
    NotoSansMalayalam_500Medium,
    NotoSansMalayalam_600SemiBold,
    NotoSansMalayalam_700Bold,
  },
};

type LoadedScript = keyof typeof SCRIPT_FONTS;
type FontName =
  | keyof typeof APP_FONTS
  | { [S in LoadedScript]: keyof (typeof SCRIPT_FONTS)[S] }[LoadedScript];

const needsLoad = (script: Script): script is LoadedScript => script in SCRIPT_FONTS;

/** An upright script in one Noto family: 400 / 500 / 600 / 700, headings 600, titles 700. */
function notoRoles(
  regular: FontName,
  medium: FontName,
  semibold: FontName,
  bold: FontName,
): Record<string, FontName> {
  return {
    body: regular,
    "body-medium": medium,
    "body-semibold": semibold,
    "body-bold": bold,
    normal: regular,
    medium,
    semibold,
    bold,
    heading: semibold,
    "heading-semibold": semibold,
    "heading-bold": bold,
    display: bold,
    "display-upright": bold,
  };
}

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
  devanagari: notoRoles(
    "NotoSansDevanagari_400Regular",
    "NotoSansDevanagari_500Medium",
    "NotoSansDevanagari_600SemiBold",
    "NotoSansDevanagari_700Bold",
  ),
  bengali: notoRoles(
    "NotoSansBengali_400Regular",
    "NotoSansBengali_500Medium",
    "NotoSansBengali_600SemiBold",
    "NotoSansBengali_700Bold",
  ),
  malayalam: notoRoles(
    "NotoSansMalayalam_400Regular",
    "NotoSansMalayalam_500Medium",
    "NotoSansMalayalam_600SemiBold",
    "NotoSansMalayalam_700Bold",
  ),
  // Upright, no condensed italic: the display roles take the heaviest upright Roboto. Also what a
  // Noto script shows for the moment its faces are still loading (the system face draws the script).
  han: {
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
  devanagari: {
    title: "NotoSansDevanagari_600SemiBold", // i18n-ignore: font family name
    pageTitle: "NotoSansDevanagari_700Bold",
    tabLabel: undefined,
  },
  bengali: {
    title: "NotoSansBengali_600SemiBold", // i18n-ignore: font family name
    pageTitle: "NotoSansBengali_700Bold",
    tabLabel: undefined,
  },
  malayalam: {
    title: "NotoSansMalayalam_600SemiBold", // i18n-ignore: font family name
    pageTitle: "NotoSansMalayalam_700Bold",
    tabLabel: undefined,
  },
  han: {
    title: "Roboto_600SemiBold", // i18n-ignore: font family name
    pageTitle: "RobotoCondensed_900Black",
    tabLabel: undefined,
  },
};

let current: Script = "latin";

/** The Noto scripts whose faces are loaded (expo-font). */
const loaded = new Set<LoadedScript>();

/** The script whose type is applied now. */
export const currentScript = (): Script => current;

/** A script's faces can be drawn now: always, except a Noto script whose faces are still loading. */
const ready = (script: Script): boolean => !needsLoad(script) || loaded.has(script);

/** Native fonts for the applied script (the Roboto set while a Noto script's faces still load). */
export const scriptFonts = (script: Script = current): ScriptFonts =>
  NATIVE_FONTS[ready(script) ? script : "han"];

/**
 * Every face the first frame needs: the app's own, plus the stored language's script faces, so
 * `useFonts(startupFonts())` in src/app/_layout.tsx keeps the splash up until a Hindi, Bengali or
 * Malayalam reader's type is there. Read after `applyStoredDirection()`.
 */
export function startupFonts(): Record<string, number> {
  return needsLoad(current) ? { ...APP_FONTS, ...SCRIPT_FONTS[current] } : APP_FONTS;
}

/** Load a Noto script's faces once; a failure keeps the Roboto + system-face set. */
export async function loadScriptFonts(script: Script): Promise<boolean> {
  if (!needsLoad(script)) return true;
  if (loaded.has(script)) return true;
  try {
    await loadAsync(SCRIPT_FONTS[script]);
    loaded.add(script);
    return true;
  } catch {
    return false;
  }
}

/**
 * Apply a script's type: the font-role and tracking variables for both colour modes. Cheap and
 * idempotent; call before the first render and whenever the language changes. A Noto script whose
 * faces are not loaded yet shows the Roboto + system-face set and swaps to its own faces once they are.
 */
export function applyScriptTypography(script: Script): void {
  current = script;
  writeVariables(script, ready(script) ? script : "han");
  if (ready(script)) return;
  void loadScriptFonts(script).then((ok) => {
    if (ok && current === script) writeVariables(script, script);
  });
}

function writeVariables(script: Script, faces: Script): void {
  const vars: Record<string, string | number> = {};
  for (const [role, font] of Object.entries(ROLES[faces])) vars[`--font-${role}`] = font;
  // Letter-spacing pulls Arabic letters apart (it is inserted between joined glyphs).
  // Native: a runtime variable is not unit-processed, so "0.025em" would reach `letterSpacing`
  // as a string and Android's Fabric throws (blank screen). Latin / Cyrillic keep the
  // stylesheet's compiled em values; Arabic takes the number 0; an LTR <-> RTL switch reloads
  // the bundle on native, so nothing needs restoring. Web has no reload, so it restores strings.
  for (const [step, value] of Object.entries(TRACKING)) {
    if (UPRIGHT.has(script)) vars[`--tracking-${step}`] = 0;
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
  if (!UPRIGHT.has(script)) return null;
  return lineHeight === undefined
    ? { letterSpacing: 0, fontStyle: "normal" as const }
    : { letterSpacing: 0, fontStyle: "normal" as const, lineHeight };
}
