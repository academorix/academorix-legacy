import {
  Barlow_400Regular,
  Barlow_500Medium,
  Barlow_600SemiBold,
  Barlow_700Bold,
} from "@expo-google-fonts/barlow";
import {
  BarlowCondensed_800ExtraBold,
  BarlowCondensed_800ExtraBold_Italic,
} from "@expo-google-fonts/barlow-condensed";
import { Changa_700Bold } from "@expo-google-fonts/changa";
import {
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_600SemiBold,
  Roboto_700Bold,
} from "@expo-google-fonts/roboto";
import { RobotoCondensed_800ExtraBold_Italic } from "@expo-google-fonts/roboto-condensed";
import { Tajawal_400Regular, Tajawal_500Medium, Tajawal_700Bold } from "@expo-google-fonts/tajawal";
import { Uniwind } from "uniwind";

import type { Script } from "./locales.function";

/*
 * Type per writing system, the phone app's rule (`apps/academorix/mobile/src/functions/typography.function.ts`): Barlow has no
 * Arabic or Cyrillic glyphs, and the condensed italic title breaks Arabic joining. Arabic takes the
 * brand's Arabic faces (Tajawal for text, Changa for titles), upright with no letter-spacing;
 * Russian takes Roboto / Roboto Condensed. The `--font-*` variables behind the `font-*` classes are
 * swapped at start-up, so screens keep their classes.
 */

export const APP_FONTS = {
  Barlow_400Regular,
  Barlow_500Medium,
  Barlow_600SemiBold,
  Barlow_700Bold,
  BarlowCondensed_800ExtraBold,
  BarlowCondensed_800ExtraBold_Italic,
  Tajawal_400Regular,
  Tajawal_500Medium,
  Tajawal_700Bold,
  Changa_700Bold,
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_600SemiBold,
  Roboto_700Bold,
  RobotoCondensed_800ExtraBold_Italic,
};

type FontName = keyof typeof APP_FONTS;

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
    "heading-bold": "BarlowCondensed_800ExtraBold_Italic",
  },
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
    "heading-bold": "Changa_700Bold",
  },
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
    "heading-bold": "RobotoCondensed_800ExtraBold_Italic",
  },
};

/** Fonts set on native views that classes do not reach (stack headers, the tab bar). */
const NATIVE_FONTS: Record<Script, { title: FontName; largeTitle: FontName; tab?: FontName }> = {
  latin: { title: "Barlow_600SemiBold", largeTitle: "BarlowCondensed_800ExtraBold_Italic" },
  arabic: { title: "Tajawal_700Bold", largeTitle: "Changa_700Bold", tab: "Tajawal_500Medium" },
  cyrillic: { title: "Roboto_600SemiBold", largeTitle: "RobotoCondensed_800ExtraBold_Italic" },
};

let current: Script = "latin";

export const scriptFonts = (script: Script = current) => NATIVE_FONTS[script];

/** The tab bar's label style: Arabic labels in Tajawal; the others keep the platform's font. */
export function tabLabelStyle(script: Script) {
  const fontFamily = NATIVE_FONTS[script].tab;
  return fontFamily ? { fontFamily, fontSize: 11 } : undefined;
}

/** Applies a script's type. Cheap and idempotent: before the first render and on a language change. */
export function applyScriptTypography(script: Script): void {
  current = script;
  const vars: Record<string, string | number> = {};
  for (const [role, font] of Object.entries(ROLES[script])) vars[`--font-${role}`] = font;
  // Letter-spacing pulls joined Arabic letters apart. A runtime variable is not unit-processed,
  // so Arabic takes the number 0; the others keep the stylesheet's values (an LTR <-> RTL switch
  // reloads the app, so nothing needs restoring).
  if (script === "arabic")
    for (const step of ["tighter", "tight", "normal", "wide", "wider", "widest"])
      vars[`--tracking-${step}`] = 0;
  try {
    Uniwind.updateCSSVariables("light", vars);
    Uniwind.updateCSSVariables("dark", vars);
  } catch {
    // Uniwind not initialised (tests): classes keep their stylesheet values.
  }
}
