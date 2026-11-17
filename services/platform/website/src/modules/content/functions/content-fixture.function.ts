// Academorix file contract:
// Purpose: Returns the hand-kept sample of the landing's Sanity documents used by the fake content store.
// Boundary: what content-fixture.function declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { ContentDoc, ContentSection } from "./content-rule.function";
import type { NavDoc } from "./content-structure.function";
import { SITE_LOCALE_IDS } from "../../site_control/functions/locales.function";

/*
 * The local stand-in for the content engine's dataset: a hand-kept sample of the landing's repo
 * snapshot (apps/web/lib/marketing/content/docs/*): the same document types, ids (`<type>-<slug>`,
 * `-ar` / `-ru` / `-hi` ... suffixes, `navigation-<language>`), slugs, addresses and section kinds, with a few
 * words each. It is NOT generated from the snapshot and holds no real copy: it exists so tests,
 * local work and preview environments never call Sanity. Everything here is fake content.
 */

type Lang = (typeof SITE_LOCALE_IDS)[number];

const ALL: readonly Lang[] = SITE_LOCALE_IDS;
/** A page written in the three launch languages and four Beta ones (the rest are missing). */
const SOME: readonly Lang[] = ["en", "ar", "ru", "hi", "fr", "es"];

const T0 = "2026-11-10T09:00:00.000Z";

const seo = (title: string) => ({ title, description: `${title}: fixture description` });

const sec = (
  type: string,
  key: string,
  title?: string,
  extra: Record<string, unknown> = {},
): ContentSection => ({
  _type: type,
  _key: key,
  ...(title ? { title } : {}),
  ...extra,
});

interface PageSpec {
  type: "page" | "sport" | "solution" | "resource" | "legal";
  slug: string;
  path?: string;
  title: string;
  sections: ContentSection[];
  /** Languages with a published document (default all fifteen). */
  langs?: readonly Lang[];
}

const word = (l: Lang, en: string) => (l === "en" ? en : `${l}: ${en}`);

function docOf(spec: PageSpec, lang: Lang, at: string): ContentDoc {
  const id = lang === "en" ? `${spec.type}-${spec.slug}` : `${spec.type}-${spec.slug}-${lang}`;
  return {
    _id: id,
    _type: spec.type,
    _rev: `rev-${id}`,
    _createdAt: T0,
    _updatedAt: at,
    language: lang,
    slug: { current: spec.slug },
    ...(spec.path ? { path: spec.path } : {}),
    title: word(lang, spec.title),
    seo: seo(word(lang, spec.title)),
    sections: spec.sections.map((s) => ({
      ...s,
      ...(typeof s.title === "string" ? { title: word(lang, s.title) } : {}),
    })),
  };
}

const heroOf = (title: string, href: string) =>
  sec("hero", "hero", title, { body: "A line of fixture words.", ctas: [{ label: "Go", href }] });

const PAGES: PageSpec[] = [
  {
    type: "page",
    slug: "home",
    path: "/",
    title: "Home",
    sections: [heroOf("Run the academy", "/pricing"), sec("featureGrid", "grid", "What it does")],
  },
  {
    type: "page",
    slug: "pricing",
    path: "/pricing",
    title: "Pricing",
    sections: [
      heroOf("A bill you can read first", "/product/schedule"),
      sec("pricingPlans", "plans", "Plan picker"),
      sec("pricingAddOns", "addons", "Add-ons"),
      sec("faq", "faq", "Questions", {
        items: [{ q: "Is there a trial?", a: "Yes, for fifteen days." }],
      }),
      sec("cta", "cta", "Help band", { body: "Talk to us.", href: "/enterprise" }),
    ],
  },
  {
    type: "page",
    slug: "safety",
    path: "/safety",
    title: "Safety",
    sections: [
      heroOf("Safe pickup", "/product/schedule"),
      sec("featureGrid", "grid", "Medical cards"),
    ],
  },
  {
    type: "page",
    slug: "enterprise",
    path: "/enterprise",
    title: "Enterprise",
    sections: [heroOf("Every branch side by side", "/pricing"), sec("cta", "cta", "Talk to us")],
  },
  {
    type: "page",
    slug: "founding",
    path: "/founding",
    title: "Founding",
    sections: [heroOf("Founding academies", "/pricing")],
  },
  {
    type: "page",
    slug: "product-schedule",
    path: "/product/schedule",
    title: "Schedule",
    sections: [
      heroOf("Schedule and registers", "/pricing"),
      sec("featureGrid", "grid", "Registers"),
    ],
  },
  {
    type: "page",
    slug: "product-payments",
    path: "/product/payments",
    title: "Payments",
    sections: [heroOf("Payments", "/pricing")],
  },
  {
    type: "page",
    slug: "product-coach-studio",
    path: "/product/coach-studio",
    title: "Studio",
    sections: [heroOf("Coach Studio", "/pricing"), sec("featureGrid", "grid", "Boards")],
  },
  {
    type: "page",
    slug: "integrations",
    path: "/integrations",
    title: "Integrations",
    sections: [heroOf("Integrations", "/pricing")],
  },
  {
    type: "sport",
    slug: "football",
    title: "Football",
    langs: ["en"],
    sections: [heroOf("Football", "/pricing"), sec("featureGrid", "grid", "Match data")],
  },
  {
    type: "sport",
    slug: "tennis",
    title: "Tennis",
    langs: SOME,
    sections: [heroOf("Tennis", "/pricing")],
  },
  {
    type: "legal",
    slug: "privacy",
    title: "Privacy notice",
    sections: [sec("richText", "body", "Privacy")],
  },
  {
    type: "resource",
    slug: "resources",
    title: "Resources",
    sections: [heroOf("Resources", "/pricing")],
  },
];

function nav(lang: Lang): NavDoc {
  const label = (s: string) => (lang === "en" ? s : `${lang}: ${s}`);
  return {
    _id: `navigation-${lang}`,
    _type: "navigation",
    _rev: `rev-navigation-${lang}`,
    _createdAt: T0,
    _updatedAt: "2026-11-12T10:00:00.000Z",
    language: lang,
    menus: [
      {
        key: "product",
        title: label("Product"),
        groups: [
          {
            key: "run",
            title: label("Run the day"),
            items: [
              { title: "Schedule and registers", href: "/product/schedule" },
              { title: "Payments", href: "/product/payments" },
              { title: "Studio", href: "/product/coach-studio" },
              { title: "Safety", href: "/safety" },
            ],
          },
        ],
      },
      {
        key: "sports",
        title: label("Sports"),
        groups: [
          {
            key: "all",
            items: [
              { title: "Football", href: "/sports/football" },
              { title: "Tennis", href: "/sports/tennis" },
            ],
          },
        ],
      },
      { key: "pricing", title: label("Pricing"), href: "/pricing" },
    ],
    footer: [{ heading: label("Company"), items: [{ title: "Enterprise", href: "/enterprise" }] }],
    footerLinks: [{ label: label("Privacy"), href: "/legal/privacy" }],
    legal: [{ title: "Privacy", href: "/legal/privacy" }],
    productBar: [
      {
        href: "/product/schedule",
        name: "Schedule and registers",
        group: "product",
        groupLabel: "Product",
        siblings: [{ name: "Studio", href: "/product/coach-studio" }],
        seeAll: { name: "Product", href: "/product/schedule" },
        topics: [
          { label: "Overview", id: "overview" },
          { label: "Registers", id: "registers" },
        ],
        menu: "product",
        headerCta: {
          label: lang === "en" ? "Book a free trial" : label("Book a free trial"),
          href: "/pricing",
        },
      },
      {
        href: "/product/coach-studio",
        name: "Studio",
        group: "product",
        groupLabel: "Product",
        siblings: [{ name: "Schedule and registers", href: "/product/schedule" }],
        seeAll: { name: "Product", href: "/product/schedule" },
        topics: [{ label: "Boards", id: "boards" }],
        menu: "product",
      },
    ],
    ctas: {
      demo: { label: label("Book a demo"), href: "/enterprise" },
      signIn: { label: label("Sign in"), href: "console:/sign-in" },
      startTrial: { label: label("Start trial"), href: "console:/sign-up" },
    },
  };
}

/**
 * The whole fixture dataset: published documents in up to fifteen languages (Football only in English,
 * Tennis in seven, the rest in all fifteen), a navigation document per language, and one draft (pricing
 * in Russian).
 */
export function fixtureDocs(): ContentDoc[] {
  const docs: ContentDoc[] = [];
  PAGES.forEach((p, i) => {
    const at = `2026-11-${String(10 + (i % 5)).padStart(2, "0")}T1${i % 10}:00:00.000Z`;
    for (const l of p.langs ?? ALL) docs.push(docOf(p, l, at));
  });
  for (const l of ALL) docs.push(nav(l) as ContentDoc);
  // One page with changes waiting: Russian words for the plan picker.
  const pricing = PAGES.find((p) => p.slug === "pricing")!;
  const ru = docOf(pricing, "ru", "2026-11-15T14:05:00.000Z");
  ru._id = `drafts.${ru._id}`;
  ru.sections = ru.sections!.map((s) =>
    s._key === "plans" ? { ...s, title: "ru: Plan picker, new words" } : s,
  );
  docs.push(ru);
  return docs;
}
