/**
 * Live screens in Arabic on the Arabic page (owner, 29 Nov 2026, ACA-2794: "an Arabic page is Arabic
 * throughout; mockups render per language from one source, no words in pixels").
 *
 * The captured screens are English and left to right (`LiveShot` keeps a screen's own language).
 * The boards are not on the build box, so a re-grab in Arabic cannot be made; here a screen gets an
 * Arabic version made from the same capture, the way `./live-shot-variants` makes the English
 * versions of the Sites phones: every text node of the capture is swapped for its Arabic words
 * (Modern Standard Arabic, written first-hand; the fictional cast in Arabic script), and the screen
 * is marked `dir="rtl"` and `lang="ar"`. Right to left, its rows and cards run from the right, its
 * directional icons (`.ic.dir`) mirror (src/styles/land/rtl.css), and its type takes the Arabic
 * faces, upright (src/styles/land/home.css, "Arabic screens"); the hardware (a phone's bezel, a
 * browser's bar) and the other icons stay as drawn. Amounts keep the currency code and Latin
 * digits of the one money function (ui.md 5g.9), times and figures Latin digits.
 *
 * A screen is listed here only when EVERY text node it shows has its Arabic words:
 * `scripts/__tests__/ar-mockups.test.mjs` fails on a Latin letter left in an Arabic screen
 * (`LATIN_ALLOWED` names what may stay Latin) and on a listed word that is no longer in its capture.
 * `shotForLocale` (./live-shot-variants) picks "<key>-ar" on the Arabic page.
 *
 * Dependency-free (a type import and lazy imports only), so the test reads it as it is.
 */
import type { LiveShotData } from "@/src/constants/marketing/live-shots";

type Load = () => Promise<{ default: LiveShotData }>;

/**
 * What may stay in Latin letters inside an Arabic screen: currency codes beside an amount (ui.md
 * 5g.9) and plan tier names (product SKUs on invoices, CTO 2 Dec, ACA-3138). The brand itself is
 * written in Arabic script (أكاديموريكس), never Latin, in Arabic text.
 */
export const LATIN_ALLOWED: readonly string[] = [
  "AED",
  "SAR",
  "QAR",
  "KWD",
  "BHD",
  "OMR",
  "USD",
  "EUR",
  "GBP",
  "Starter",
  "Growth",
  "Pro",
  "Business",
  "Enterprise",
];

/** A screen's English text nodes → its Arabic ones, exactly as the capture has them. */
export const ARABIC_WORDS: Readonly<
  Record<string, readonly (readonly [en: string, ar: string])[]>
> = {
  // the hero's three callouts (board LandHomeHeroC .hhc-l1 to .hhc-l3), the board's own data
  "home/hero-lift-register": [
    ["Register taken · 17:02", "سُجّل الحضور · 17:02"],
    [
      "Omar Haddad · U12 Girls volleyball, 11 of 12 present",
      "عمر حداد · الكرة الطائرة للفتيات تحت 12، حضر 11 من 12",
    ],
  ],
  "home/hero-lift-paid": [
    ["Rahman family paid", "دفعت عائلة الرحمن"],
    ["Term 1 fees · 16:52", "رسوم الفصل الأول · 16:52"],
  ],
  "home/hero-lift-pickup": [
    ["Noor Kareem asked Hana's guardian", "سؤال من نور كريم إلى ولي أمر هناء"],
    [
      "Mariam is not on the pickup list yet. Approve for today?",
      "مريم ليست على قائمة الاستلام بعد. هل توافق عليها لليوم؟",
    ],
  ],
};

/** The generated captures of the screens above (loaded only when a page uses one). */
const CAPTURES: Readonly<Record<string, Load>> = {
  "home/hero-lift-register": () =>
    import("@/src/constants/marketing/live-shots/generated/home/hero-lift-register.constant"),
  "home/hero-lift-paid": () =>
    import("@/src/constants/marketing/live-shots/generated/home/hero-lift-paid.constant"),
  "home/hero-lift-pickup": () =>
    import("@/src/constants/marketing/live-shots/generated/home/hero-lift-pickup.constant"),
};

/** Markup text as it is in the capture: `&`, `<`, `>` escaped (an apostrophe stays as it is). */
const escapeText = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** The capture with its words in Arabic, drawn right to left. */
export function inArabic(key: string, shot: LiveShotData): LiveShotData {
  let html = shot.html;
  for (const [en, ar] of ARABIC_WORDS[key] ?? [])
    html = html.replaceAll(`>${escapeText(en)}<`, `>${escapeText(ar)}<`);
  return { ...shot, html, dir: "rtl", lang: "ar" };
}

/** The Arabic screens by "<key>-ar" (looked up after the generated ones, as the English versions). */
export const ARABIC_VARIANTS: Readonly<Record<string, Load>> = Object.fromEntries(
  Object.entries(CAPTURES).map(([key, load]) => [
    `${key}-ar`,
    async () => ({ default: inArabic(key, (await load()).default) }),
  ]),
);

/** "/shots/<key>.webp" → "/shots/<key>-ar.webp" for every screen that has an Arabic version. */
export function arabicSrc(src: string): string | undefined {
  const m = /^\/shots\/([a-z0-9-]+\/[a-z0-9-]+)\.(?:webp|png|jpe?g)$/.exec(src);
  return m && Object.hasOwn(CAPTURES, m[1]!) ? `/shots/${m[1]}-ar.webp` : undefined;
}
