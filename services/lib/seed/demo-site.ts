import {
  SITE_LOCALES,
  sport,
  validateSite,
  type SiteDocument,
  type SiteLocale,
} from "@academorix/domain";

import type { DemoWorld } from "./demo-world";

/*
 * The Elite Sports Academy demo website (staging launch item: `elite.<sites apex>` must serve
 * end to end). A classic (v1) document built ONLY from what the demo world already says about
 * the academy: its name, sports, branches (name, address, city, facilities) and the terms text
 * its policies seed publishes (`terms`, passed in). No claim, price, date, contact detail or
 * person is written here that the demo data does not hold. Pure: no Encore, no I/O — the seed
 * block (tenancy/demo-world-site.ts) saves and publishes it through marketing's own endpoints.
 *
 * Every text is written in English, Arabic and Russian (ACA-2262: Elite's /ar pages showed the
 * English copy). The English values are exactly what this seed published before; the Arabic and
 * Russian words come from the seed-local tables below, keyed by the demo world's own ids. A
 * missing key THROWS: the site never falls back to English quietly. The ar / ru copy is sample
 * data for the demo academy and still owes a native read before it is used beyond staging.
 */

/** The languages the demo site is written in (ACA-2262); the site itself offers fifteen. */
export const DEMO_SITE_LOCALES = ["en", "ar", "ru"] as const satisfies readonly SiteLocale[];
type Locale = (typeof DEMO_SITE_LOCALES)[number];
/** A text in every site language (a SiteText with none missing). */
type Words = Record<Locale, string>;
type Translation = Omit<Words, "en">;

/** Sport words by sport key; ru is lower case (it sits inside a sentence). */
const SPORT_WORDS: Record<string, Translation> = {
  football: { ar: "كرة القدم", ru: "футбол" },
  swimming: { ar: "السباحة", ru: "плавание" },
  tennis: { ar: "التنس", ru: "теннис" },
};

/** City words by the demo world's city; `ruIn` is the Russian prepositional ("в Дубае"). */
const CITY_WORDS: Record<string, Translation & { ruIn: string }> = {
  Dubai: { ar: "دبي", ru: "Дубай", ruIn: "Дубае" },
  Riyadh: { ar: "الرياض", ru: "Эр-Рияд", ruIn: "Эр-Рияде" },
};

/** Branch words by scope id; `facilities` follows the world's list item for item. */
const BRANCH_WORDS: Record<
  string,
  { name: Translation; address: Translation; facilities: { ar: string[]; ru: string[] } }
> = {
  scp_downtown: {
    name: { ar: "منتزه داون تاون الرياضي", ru: "Спортпарк «Даунтаун»" },
    address: { ar: "شارع الوصل، الملعب 2", ru: "Аль-Васл-роуд, поле 2" },
    facilities: {
      ar: ["3 ملاعب سباعية مضاءة", "ملعبا تنس بأرضية صلبة", "غرف تبديل الملابس"],
      ru: ["3 освещённых поля 7×7", "2 хардовых теннисных корта", "раздевалки"],
    },
  },
  scp_marina: {
    name: { ar: "مركز مارينا للرياضات المائية", ru: "Аквацентр «Марина»" },
    address: { ar: "ممشى المارينا، مسبح 25 م", ru: "Марина-Уок, бассейн 25 м" },
    facilities: {
      ar: ["مسبح 25 م (6 حارات)", "مسبح تعليمي", "صالة تمارين خارج الماء"],
      ru: ["бассейн 25 м (6 дорожек)", "учебный бассейн", "зал сухого плавания"],
    },
  },
  scp_riyadh: {
    name: { ar: "نادي الرياض للرياضات المائية", ru: "Акваклуб «Эр-Рияд»" },
    address: { ar: "طريق الملك فهد، العليا", ru: "ул. Короля Фахда, Аль-Олайя" },
    facilities: {
      ar: ["مسبح 50 م (8 حارات)", "حوض غطس", "غرف تبديل للعائلات"],
      ru: ["бассейн 50 м (8 дорожек)", "бассейн для прыжков", "семейные раздевалки"],
    },
  },
};

/** The academy's own name by tenant id; Russian keeps the Latin name. */
const ACADEMY_WORDS: Record<string, Translation> = {
  ten_elite: { ar: "أكاديمية إيليت الرياضية", ru: "Elite Sports Academy" },
};

/** The fixed words of the document. */
const WORDS = {
  terms: { en: "Terms", ar: "الشروط", ru: "Условия" },
  termsAndConditions: {
    en: "Terms and conditions",
    ar: "الشروط والأحكام",
    ru: "Условия и положения",
  },
  home: { en: "Home", ar: "الرئيسية", ru: "Главная" },
  whereWeTrain: { en: "Where we train", ar: "أين نتدرّب", ru: "Где мы тренируемся" },
  termsOfEnrolment: { en: "Terms of enrolment", ar: "شروط التسجيل", ru: "Условия зачисления" },
} satisfies Record<string, Words>;

function need<T>(table: Record<string, T>, key: string, what: string): T {
  const v = Object.hasOwn(table, key) ? table[key] : undefined;
  if (v === undefined) throw new Error(`demo site: no Arabic / Russian words for ${what} ${key}`);
  return v;
}

/** Join `xs` as "a, b and c" (English, exactly as before). */
const list = (xs: readonly string[]): string =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

/** Join in the language's own way ("أ وب وج", "а, б и в"). */
const listIn = (locale: "ar" | "ru", xs: readonly string[]): string =>
  new Intl.ListFormat(locale, { type: "conjunction" }).format(xs);

const upperFirst = (s: string): string => s.charAt(0).toLocaleUpperCase("ru") + s.slice(1);

const unique = (xs: readonly string[]): string[] => [...new Set(xs)];

/** The home page's document for the demo academy; `terms` is its terms-of-enrolment text. */
export function eliteSiteDocument(world: DemoWorld, terms: Words): SiteDocument {
  for (const l of DEMO_SITE_LOCALES)
    if (!terms[l]?.trim()) throw new Error(`demo site: the terms text has no ${l} copy`);
  const academy = need(ACADEMY_WORDS, world.tenant.id, "academy");
  const name: Words = { en: world.tenant.name, ...academy };
  const sportKeys = world.tenant.sports.filter((s) => s.enabled).map((s) => s.sportKey);
  const sports = sportKeys.map((k) => ({ en: sport(k).name, ...need(SPORT_WORDS, k, "sport") }));
  const cities = unique(world.branches.map((b) => b.city)).map((c) => ({
    en: c,
    ...need(CITY_WORDS, c, "city"),
  }));
  const subtitle: Words = {
    en: `${list(sports.map((s) => s.en))} in ${list(cities.map((c) => c.en))}.`,
    ar: `${listIn(
      "ar",
      sports.map((s) => s.ar),
    )} في ${listIn(
      "ar",
      cities.map((c) => c.ar),
    )}.`,
    ru: `${upperFirst(
      listIn(
        "ru",
        sports.map((s) => s.ru),
      ),
    )} в ${listIn(
      "ru",
      cities.map((c) => c.ruIn),
    )}.`,
  };
  const branch = (b: DemoWorld["branches"][number]) => {
    const w = need(BRANCH_WORDS, b.scopeId, "branch");
    if (
      w.facilities.ar.length !== b.facilities.length ||
      w.facilities.ru.length !== b.facilities.length
    )
      throw new Error(`demo site: the facilities of branch ${b.scopeId} changed; translate them`);
    const city = need(CITY_WORDS, b.city, "city");
    return {
      title: { en: b.name, ...w.name },
      body: {
        en: `${b.address}, ${b.city}. ${b.facilities.join(", ")}.`,
        ar: `${w.address.ar}، ${city.ar}. ${w.facilities.ar.join("، ")}.`,
        ru: `${w.address.ru}, ${city.ru}. ${upperFirst(w.facilities.ru.join(", "))}.`,
      },
    };
  };
  const description: Words = {
    en: `${name.en}: ${subtitle.en}`,
    ar: `${name.ar}: ${subtitle.ar}`,
    ru: `${name.ru}: ${subtitle.ru}`,
  };
  const doc: SiteDocument = {
    defaultLocale: "en",
    menus: {
      header: [{ label: { ...WORDS.terms }, href: "/terms" }],
      footer: [{ label: { ...WORDS.termsAndConditions }, href: "/terms" }],
    },
    pages: [
      {
        path: "/",
        title: { ...WORDS.home },
        sections: [
          { kind: "hero", title: { ...name }, subtitle },
          {
            kind: "features",
            title: { ...WORDS.whereWeTrain },
            items: world.branches.map(branch),
          },
        ],
        seo: { title: { ...name }, description: { ...description } },
      },
      {
        path: "/terms",
        title: { ...WORDS.termsAndConditions },
        sections: [{ kind: "text", title: { ...WORDS.termsOfEnrolment }, body: { ...terms } }],
      },
    ],
    seo: { title: { ...name }, description: { ...description } },
  };
  const problems = validateSite(doc);
  if (problems.length) throw new Error(`demo site is invalid: ${problems[0]}`);
  return doc;
}

const LOCALE_KEYS: readonly string[] = SITE_LOCALES;

/** A SiteText: a non-empty object whose keys are all site languages and values all strings. */
const isSiteText = (v: object): v is Partial<Words> => {
  const entries = Object.entries(v);
  return (
    entries.length > 0 &&
    entries.every(([k, x]) => LOCALE_KEYS.includes(k) && typeof x === "string")
  );
};

/**
 * The document with every text cut to one language (the other keys dropped). Pure. The seed uses
 * `onlyLocale(doc, "en")` to recognise the English-only site it published before ACA-2262.
 */
export function onlyLocale<T>(doc: T, locale: Locale): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    if (isSiteText(v)) {
      const x = v[locale];
      return x === undefined ? {} : { [locale]: x };
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return walk(doc) as T;
}

/** JSON with object keys sorted: a document read back from jsonb orders its keys differently. */
export const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );

/** Whether two site documents say the same thing, whatever their key order. */
export const sameDoc = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
