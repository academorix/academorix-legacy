import {
  Barlow,
  Barlow_Condensed,
  Changa,
  Geist,
  Geist_Mono,
  IBM_Plex_Sans_Arabic,
  Roboto,
  Roboto_Condensed,
  Tajawal,
} from "next/font/google";

import type { Locale } from "@/lib/i18n/locale";

const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
  display: "swap",
});
const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["800", "900"],
  style: ["normal", "italic"],
  variable: "--font-barlow-condensed",
  display: "swap",
});
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

/** Brand Arabic families (`@academorix/brand/tokens.css`): Tajawal text, Changa display, IBM Plex Sans Arabic endorse. */
const tajawal = Tajawal({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "700"],
  variable: "--font-tajawal",
  display: "swap",
});
const changa = Changa({
  subsets: ["arabic", "latin"],
  weight: ["700", "800"],
  variable: "--font-changa",
  display: "swap",
});
const plexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["500", "600"],
  variable: "--font-plex-arabic",
  display: "swap",
});

/*
 * Cyrillic fallback (`ACADEMORIX_CYRILLIC_FALLBACK`, @academorix/brand/theme-definitions): Barlow
 * has no Cyrillic. Only the Cyrillic subset is requested (unicode-range scoped, not preloaded),
 * and it sits after Barlow in the stacks, so Latin pages never download it.
 */
const robotoCyrillic = Roboto({
  subsets: ["cyrillic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-roboto",
  display: "swap",
  preload: false,
});
const robotoCondensedCyrillic = Roboto_Condensed({
  subsets: ["cyrillic", "latin"],
  weight: ["800", "900"],
  style: ["normal", "italic"],
  variable: "--font-roboto-condensed",
  display: "swap",
  preload: false,
});

const LATIN = [barlow, barlowCondensed, geist, geistMono, robotoCyrillic, robotoCondensedCyrillic];
const ARABIC = [tajawal, changa, plexArabic];

/** Font variable classes for `<html>`. Arabic pages also load the Latin faces (brand names, numerals). */
export function fontClasses(locale: Locale): string {
  return (locale === "ar" ? [...LATIN, ...ARABIC] : LATIN).map((f) => f.variable).join(" ");
}
