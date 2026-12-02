/**
 * A live screen in the page's language where the board drew part of it in Arabic on purpose
 * (owner, 25 Nov 2026, ACA-2308: "the screenshot of the tablet should be in English, not Arabic").
 *
 * The Sites boards (LandModuleWebsitesP1 to P3 and PhoneP1, canvas-v21-4) show the academy's own
 * site on a phone in Arabic, to say the site works right to left. One captured screen serves every
 * locale (`LiveShot` keeps a screen's own language), so the English page showed an Arabic phone, and
 * the case's Arabic trial button lay over the English headline. The cause is one shared Arabic
 * screen, not a wrong key: here each of those screens gets an English version made from the same
 * capture, the phone's words in the academy site's own English (the browser window beside it in
 * the same screen), and `shotForLocale` picks it on every page that is not Arabic. The Arabic page
 * keeps the board's screen.
 *
 * The version is the capture with its Arabic words, direction and Arabic type swapped, so it never
 * drifts from the board's layout; the boards are not on the build box, so a re-grab cannot do it.
 * When they come back, an English board copy re-grabbed with `land-shot.mjs grab --box` replaces an
 * entry here (the key stays the same).
 */
import type { Locale } from "@/src/functions/i18n/locale.function";
import type { ProductShot } from "@/src/constants/marketing/content";
import type { LiveShotData } from "@/src/constants/marketing/live-shots";

import { ARABIC_VARIANTS, arabicSrc } from "./live-shot-arabic";

type Load = () => Promise<{ default: LiveShotData }>;

/** The academy site's Arabic words → its English ones (as the desktop site in the same screens). */
const SITE_WORDS: readonly (readonly [ar: string, en: string])[] = [
  ["أكاديمية إيليت للرياضة", "Elite Sports Academy"],
  ["كرة القدم · السباحة · التنس · الكاراتيه", "Football · Swimming · Tennis · Karate"],
  ["رياضة لكل طفل في ثلاثة فروع", "Sport for every child, at three branches"],
  ["احجز حصة تجريبية مجانية", "Book a free trial"],
  ["البرامج", "Programmes"],
  ["السباحة المستوى 2", "Swim Level 2"],
  ["السباحة", "Swimming"],
  ["أماكن متاحة", "Places available"],
  ["من 7 إلى 9 سنوات · السبت، 09:00", "Ages 6 to 9 · Sat, 09:00"],
  ["من 7 إلى 9 سنوات", "Ages 6 to 9"],
  ["السبت، 09:00", "Sat, 09:00"],
  ["الخصوصية", "Privacy"],
];

/** The phone's Arabic headline type → the site's own display headline (`.ws-t`), phone size. */
const AR_HEADLINE =
  '<span class="h2" style="font-family: var(--font-arabic-display); font-size: 30px; line-height: 1.3">';
const EN_HEADLINE = '<span class="ws-t" style="font-size: 32px; max-width: none">';

/** The case's lifted trial button (Arabic type), which lay over the browser's English headline. */
const TRIAL_LIFT =
  /<div class="lk-lift mw-lift"[^>]*><span class="btn btn-block"[^>]*>[^<]*<\/span><\/div>/;

/** The "Sites by Academorix" signature as the Arabic site draws it, and as the English one does. */
const SIGNATURE = /<svg class="bya"[\s\S]*?<\/svg>/;

function inEnglish(shot: LiveShotData, edit?: (html: string) => string): LiveShotData {
  let html = shot.html
    .replaceAll('class="ws-elite light" dir="rtl" lang="ar"', 'class="ws-elite light"')
    .replaceAll(
      'class="ws-elite light sb-lift" dir="rtl" lang="ar"',
      'class="ws-elite light sb-lift"',
    )
    .replaceAll('class="lk-lift mw-lift" dir="rtl"', 'class="lk-lift mw-lift"')
    .replaceAll(AR_HEADLINE, EN_HEADLINE)
    .replaceAll("in Arabic on a phone", "on a phone")
    .replaceAll("site in Arabic:", "site:");
  if (edit) html = edit(html);
  for (const [ar, en] of SITE_WORDS) html = html.replaceAll(`>${ar}<`, `>${en}<`);
  // the language switch in the site's own menu names Arabic in Arabic, on purpose
  const left = html.replaceAll(">العربية<", "").match(/[؀-ۿ]+/);
  if (left && process.env.NODE_ENV !== "production")
    console.warn(`live-shot-variants: Arabic left in an English screen: ${left[0]}`);
  return { ...shot, html };
}

const generated = {
  domain: () =>
    import("@/src/constants/marketing/live-shots/generated/tours-grow/websites-domain.constant"),
  caseSite: () =>
    import("@/src/constants/marketing/live-shots/generated/tours-grow/websites-case.constant"),
  hero: () =>
    import("@/src/constants/marketing/live-shots/generated/tours-grow/websites-hero.constant"),
  heroPhone: () =>
    import("@/src/constants/marketing/live-shots/generated/tours-grow/websites-hero-phone.constant"),
};

/**
 * Screens made from a capture, by "<area>/<name>" (looked up after the generated ones): the English
 * versions below ("-en") and the Arabic ones ("-ar", ./live-shot-arabic, ACA-2794).
 */
export const LIVE_SHOT_VARIANTS: Readonly<Record<string, Load>> = {
  ...ARABIC_VARIANTS,
  "tours-grow/websites-domain-en": async () => ({
    default: inEnglish((await generated.domain()).default),
  }),
  // no lifted button on the English page: it covered the site's headline (ACA-2308)
  "tours-grow/websites-case-en": async () => ({
    default: inEnglish((await generated.caseSite()).default, (html) =>
      html.replace(TRIAL_LIFT, ""),
    ),
  }),
  "tours-grow/websites-hero-phone-en": async () => {
    const [phone, hero] = await Promise.all([generated.heroPhone(), generated.hero()]);
    const signature = SIGNATURE.exec(hero.default.html)?.[0];
    return {
      default: inEnglish(phone.default, (html) =>
        signature ? html.replace(SIGNATURE, signature) : html,
      ),
    };
  },
};

/** The board's screen → its English version, used on every page that is not Arabic. */
const ENGLISH: Readonly<Record<string, string>> = {
  "/shots/tours-grow/websites-domain.webp": "/shots/tours-grow/websites-domain-en.webp",
  "/shots/tours-grow/websites-case.webp": "/shots/tours-grow/websites-case-en.webp",
  "/shots/tours-grow/websites-hero-phone.webp": "/shots/tours-grow/websites-hero-phone-en.webp",
};

/**
 * Each language's words for "in Arabic" in the two descriptions that name the Arabic phone, and what
 * they read once the phone is in the site's English. The descriptions arrive translated, keyed by
 * the English source text, which stays as it is: the Arabic page still shows the Arabic phone and
 * says so. Fragments are taken from each language's own translation (content/ru, public/i18n).
 */
const NOT_ARABIC: Readonly<
  Partial<Record<Locale, readonly (readonly [from: string, to: string])[]>>
> = {
  en: [[" in Arabic on a phone", " on a phone"]],
  ru: [[" на арабском на телефоне", " на телефоне"]],
  hi: [[" अरबी में", ""]],
  ur: [[" عربی میں", ""]],
  bn: [[" আরবিতে", ""]],
  ml: [
    ["ഫോണിൽ അറബിക്കിലും", "ഫോണിലും"],
    [" അറബിക്കിൽ", ""],
  ],
  fil: [[" sa Arabic", ""]],
  fa: [[" به عربی", ""]],
  "zh-hans": [
    ["阿拉伯语学院网站", "学院网站"],
    ["阿拉伯语版", "同一网站"],
  ],
  fr: [[" en arabe", ""]],
  es: [[" en árabe", ""]],
  "pt-br": [[" em árabe", ""]],
  de: [[" auf Arabisch", ""]],
  tr: [
    ["Arapça sitesi", "sitesi"],
    ["telefonda Arapça hali", "telefondaki hali"],
  ],
};

/**
 * The shot in the page's language: on the Arabic page its Arabic version where it has one
 * (./live-shot-arabic), else the board's own; on every other page the English version of a screen
 * the board drew in Arabic, whose description no longer says the phone is in Arabic.
 */
export function shotForLocale<S extends ProductShot | undefined>(shot: S, locale: Locale): S {
  if (!shot) return shot;
  if (locale === "ar") {
    const src = arabicSrc(shot.src);
    return src ? { ...shot, src } : shot;
  }
  if (!Object.hasOwn(ENGLISH, shot.src)) return shot;
  let alt = shot.alt;
  for (const [from, to] of NOT_ARABIC[locale] ?? []) alt = alt?.replace(from, to);
  return { ...shot, src: ENGLISH[shot.src], alt };
}
