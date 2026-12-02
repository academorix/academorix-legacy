import type { SiteLink, SiteLocale, SitePolicyKind, SiteText } from "./site";
import { SITE_LOCALES } from "./site";
import { SITE_CORE_LOCALES } from "./site-locales";
import type { SiteDesign, SiteDocumentV2, SitePageV2, SitePreset, SiteSectionV2 } from "./site-v2";

/*
 * The starter template catalogue (sites revamp wave 3g, CONTENT-CONTROL.md; boards EditorStart,
 * OpsStarterTemplates). A starter template is a page structure (`layout`) plus the words it
 * carries (page names, button words, section titles) in English, Arabic and Russian. The words,
 * the name, the description and the sports it suits are Ops-edited, versioned data; the structure is
 * one of four layouts built here. This is the port of the console's `startDocument`
 * (apps/academorix/console website/publish-templates.ts), now shared by the server, which builds the draft
 * from the template version the academy picked.
 *
 * Nothing here states a claim about an academy's business: a button says "Book a trial", never "free"
 * (a free trial is the academy's own trial setting, served by the words catalogue).
 */

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type StarterLayout = "one" | "branches" | "sports" | "full";
export const STARTER_LAYOUTS = [
  "one",
  "branches",
  "sports",
  "full",
] as const satisfies readonly StarterLayout[];

/** The words a layout's pages and sections use, each in every language. */
export type StarterWordName =
  | "home"
  | "programmes"
  | "bySport"
  | "timetable"
  | "branches"
  | "trial"
  | "seeTimetable"
  | "contact"
  | "coaches"
  | "fees"
  | "events"
  | "news"
  | "about"
  | "privacy"
  | "terms"
  | "refunds"
  | "safeguarding"
  | "trialsTitle"
  | "ctaTitle";

export const STARTER_WORD_NAMES = [
  "home",
  "programmes",
  "bySport",
  "timetable",
  "branches",
  "trial",
  "seeTimetable",
  "contact",
  "coaches",
  "fees",
  "events",
  "news",
  "about",
  "privacy",
  "terms",
  "refunds",
  "safeguarding",
  "trialsTitle",
  "ctaTitle",
] as const satisfies readonly StarterWordName[];

export type StarterWords = Record<StarterWordName, SiteText>;

/** What an academy needs for the template to be offered ("Not offered: needs ..."). */
export interface StarterNeeds {
  what: "branches" | "sports";
  min: number;
}

/** What the academy's structure looks like (counts from its own records). */
export interface StarterShape {
  branches: number;
  sports: number;
}

export const starterOffered = (needs: StarterNeeds | null, shape: StarterShape): boolean =>
  !needs || shape[needs.what] >= needs.min;

/**
 * The suggestion from the academy's shape: two or more branches suggest Multi-branch; otherwise
 * three or more sports suggest Multi-sport; otherwise One page. Full is never suggested.
 */
export function suggestLayout(shape: StarterShape): StarterLayout {
  if (shape.branches >= 2) return "branches";
  if (shape.sports >= 3) return "sports";
  return "one";
}

export interface StarterInput {
  defaultLocale: SiteLocale;
  /** The site's languages (includes the default). */
  locales: readonly SiteLocale[];
  preset: SitePreset;
  mode: SiteDesign["mode"];
  /** The owner's headline, in the default language. */
  headline: string;
  /** The small line above the headline, per language (the sports' names by default). */
  eyebrow: SiteText;
  /** The branches (`scp_…`), each with its own page; public names are typed by the owner later. */
  branchRefs: readonly string[];
  /** From the academy's profile; null leaves the field for the owner. */
  email: string | null;
  phone: string | null;
  /** The caller may show fees (commerce decides); without it no fees page. */
  fees: boolean;
}

const BRANCH_REF = /^scp_[A-Za-z0-9]{6,40}$/;

const trimText = (t: SiteText): SiteText =>
  Object.fromEntries(
    Object.entries(t).filter(([, v]) => typeof v === "string" && v.trim()),
  ) as SiteText;

export const STARTER_POLICY_PATHS = ["/privacy", "/terms", "/refunds", "/safeguarding"] as const;
const POLICY_WORD: Record<(typeof STARTER_POLICY_PATHS)[number], StarterWordName> = {
  "/privacy": "privacy",
  "/terms": "terms",
  "/refunds": "refunds",
  "/safeguarding": "safeguarding",
};
/** The policy a starter path stands for (for the page's text section). */
export const starterPolicyKind = (path: string): SitePolicyKind | null =>
  path.startsWith("/") && (STARTER_POLICY_PATHS as readonly string[]).includes(path)
    ? (path.slice(1) as SitePolicyKind)
    : null;

/**
 * A fresh website document for a layout (pure, deterministic): a draft the owner fills and
 * publishes. Words come from `words`, in the site's languages only (a text never carries a
 * language the site lacks); the records a live section shows stay unchosen until the owner
 * chooses them, except branches, which each get a page with an empty public name for the owner to
 * type (an internal name is never copied).
 */
export function buildStarterDocument(
  layout: StarterLayout,
  words: StarterWords,
  input: StarterInput,
): SiteDocumentV2 {
  const L = input.locales;
  const d = input.defaultLocale;
  const word = (w: StarterWordName): SiteText =>
    Object.fromEntries(
      L.flatMap((l) => (words[w]?.[l]?.trim() ? [[l, words[w][l]!.trim()]] : [])),
    ) as SiteText;
  const refs = [...new Set(input.branchRefs.filter((r) => BRANCH_REF.test(r)))];
  const many = refs.length >= 2;
  const branchItems = refs.map((ref) => ({ ref, label: {} }));
  const own = (v: string): SiteText => (v.trim() ? ({ [d]: v.trim() } as SiteText) : {});
  const link = (w: StarterWordName, href: string): SiteLink => ({ label: word(w), href });

  const t = layout;
  const onePage = t === "one";
  const has = {
    branches: (t === "branches" || t === "full") && many,
    programmes: t === "sports" || t === "full",
    timetable: !onePage,
    trial: !onePage,
    contact: t === "branches" || t === "full",
    extras: t === "full",
  };

  // Where Home's buttons go: the page when there is one, else the section on Home.
  const trialHref = has.trial ? "/trial" : "/#trials";
  const timetableHref = has.timetable ? "/timetable" : "/#timetable";

  const hero: SiteSectionV2 = {
    id: "hero",
    kind: "hero",
    eyebrow: trimText(input.eyebrow),
    title: own(input.headline),
    background: "brand",
    layout: "start",
    cta: link("trial", trialHref),
    secondary: link("seeTimetable", timetableHref),
  };
  const programmes = (id: string, title: StarterWordName): SiteSectionV2 => ({
    id,
    kind: "programmes",
    title: word(title),
    anchor: "programmes",
    items: [],
    register: { label: word("trial"), href: trialHref },
  });
  const schedule = (id: string): SiteSectionV2 => ({
    id,
    kind: "schedule",
    title: word("timetable"),
    anchor: "timetable",
    items: [],
  });
  const trials = (id: string): SiteSectionV2 => ({
    id,
    kind: "trials",
    title: word("trialsTitle"),
    anchor: "trials",
    items: [],
  });
  const branches = (id: string): SiteSectionV2 => ({
    id,
    kind: "branches",
    title: word("branches"),
    anchor: "branches",
    items: branchItems,
  });
  const contact = (id: string): SiteSectionV2 => ({
    id,
    kind: "contact",
    title: word("contact"),
    anchor: "contact",
    ...(input.email ? { email: input.email } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
  });
  const cta = (id: string): SiteSectionV2 => ({
    id,
    kind: "cta",
    title: word("ctaTitle"),
    link: link("trial", trialHref),
    tone: "brand",
  });

  const homeSections: SiteSectionV2[] = [hero];
  if (onePage) {
    homeSections.push(
      programmes("programmes", "programmes"),
      schedule("timetable"),
      trials("trials"),
    );
    // One branch: no branches section (its address is in the contact section).
    if (many) homeSections.push(branches("branches"));
    homeSections.push(contact("contact"));
  } else {
    if (has.branches) homeSections.push(branches("home-branches"));
    homeSections.push(programmes("home-programmes", "programmes"));
    if (t === "sports") homeSections.push(trials("home-trials"));
    homeSections.push(cta("home-cta"));
  }

  const page = (
    id: string,
    path: string,
    title: StarterWordName,
    sections: SiteSectionV2[],
  ): SitePageV2 => ({ id, path, title: word(title), sections });
  const pages: SitePageV2[] = [page("home", "/", "home", homeSections)];
  if (has.programmes)
    pages.push(
      page("programmes-page", "/programmes", t === "sports" ? "bySport" : "programmes", [
        programmes("programmes", t === "sports" ? "bySport" : "programmes"),
      ]),
    );
  if (has.timetable)
    pages.push(page("timetable-page", "/timetable", "timetable", [schedule("timetable")]));
  if (has.branches)
    pages.push(page("branches-page", "/branches", "branches", [branches("branches")]));
  if (has.trial) pages.push(page("trial-page", "/trial", "trial", [trials("trials")]));
  if (has.contact) pages.push(page("contact-page", "/contact", "contact", [contact("contact")]));
  if (has.extras) {
    pages.push(
      page("coaches-page", "/coaches", "coaches", [
        { id: "coaches", kind: "coaches", title: word("coaches"), items: [] },
      ]),
    );
    if (input.fees)
      pages.push(
        page("fees-page", "/fees", "fees", [
          { id: "fees", kind: "fees", title: word("fees"), items: [] },
        ]),
      );
    pages.push(
      page("events-page", "/events", "events", [
        { id: "events", kind: "events", title: word("events"), items: [] },
      ]),
      page("news-page", "/news", "news", [
        { id: "news", kind: "news", title: word("news"), show: "all" },
      ]),
      page("about-page", "/about", "about", [
        { id: "about", kind: "text", title: word("about"), body: {} },
      ]),
    );
  }
  for (const path of STARTER_POLICY_PATHS) {
    const k = path.slice(1);
    pages.push(page(`${k}-page`, path, POLICY_WORD[path], [{ id: k, kind: "text", body: {} }]));
  }

  // The header names the pages families look for first (at most 8 links); the button books.
  const headerLinks: SiteLink[] = onePage
    ? [
        link("programmes", "/#programmes"),
        link("timetable", "/#timetable"),
        link("contact", "/#contact"),
      ]
    : [
        ...(has.programmes ? [link("programmes", "/programmes")] : []),
        ...(has.branches ? [link("branches", "/branches")] : []),
        link("timetable", "/timetable"),
        ...(has.extras ? [link("coaches", "/coaches")] : []),
        ...(has.contact ? [link("contact", "/contact")] : []),
      ];

  return {
    schema: 2,
    defaultLocale: d,
    locales: [...L],
    design: { preset: input.preset, mode: input.mode },
    announcement: null,
    header: { links: headerLinks.slice(0, 8), button: link("trial", trialHref) },
    footer: { links: STARTER_POLICY_PATHS.map((p) => link(POLICY_WORD[p], p)) },
    pages,
    seo: {},
    generated: {
      branch: has.branches,
      programme: true,
      timetable: true,
      branches: has.branches,
      programmes: true,
      events: has.extras,
    },
  };
}

/** A layout's page paths in order, for a card's "Pages it creates" (two branches, fees allowed). */
export function starterSectionKinds(layout: StarterLayout): string[] {
  const sample = buildStarterDocument(
    layout,
    Object.fromEntries(STARTER_WORD_NAMES.map((n) => [n, { en: n, ar: n, ru: n }])) as StarterWords,
    {
      defaultLocale: "en",
      locales: ["en"],
      preset: "clean",
      mode: "system",
      headline: "x",
      eyebrow: {},
      branchRefs: ["scp_aaaaaa", "scp_bbbbbb"],
      email: null,
      phone: null,
      fees: true,
    },
  );
  const seen: string[] = [];
  for (const p of sample.pages)
    for (const s of p.sections) if (!seen.includes(s.kind)) seen.push(s.kind);
  return seen;
}

/** A page a layout creates: its address and its title in every language the words have. */
export interface StarterPage {
  path: string;
  title: SiteText;
  /** The section kinds on it, in order. */
  sections: string[];
}

/**
 * The pages a layout creates with the template's own words (for the Start step's "Pages it
 * creates"), a card's page titles. Pure; two sample branches and fees allowed, as the section
 * kinds list is made.
 */
export function starterPages(
  layout: StarterLayout,
  words: StarterWords,
  locales: readonly SiteLocale[] = SITE_LOCALES,
): StarterPage[] {
  const doc = buildStarterDocument(layout, words, {
    defaultLocale: locales[0] ?? "en",
    locales,
    preset: "clean",
    mode: "system",
    headline: "",
    eyebrow: {},
    branchRefs: ["scp_aaaaaa", "scp_bbbbbb"],
    email: null,
    phone: null,
    fees: true,
  });
  return doc.pages.map((p) => ({
    path: p.path,
    title: p.title,
    sections: p.sections.map((s) => s.kind),
  }));
}

// --- readiness (the card's "Russian 86%": how much of the template's words each language has) ----------

/** The texts of a template a language must have: its words, its name and its description. */
export interface StarterTexts {
  name: SiteText;
  description: SiteText;
  words: Partial<StarterWords>;
}

export interface StarterReadiness {
  /** 0 to 100 per language, rounded down: 100 only when nothing is missing. */
  percent: Record<SiteLocale, number>;
  /** What is missing, per language: `name`, `description` or a word name. */
  gaps: Record<SiteLocale, string[]>;
}

export function starterReadiness(t: StarterTexts): StarterReadiness {
  const percent = Object.fromEntries(SITE_LOCALES.map((l) => [l, 100])) as Record<
    SiteLocale,
    number
  >;
  const gaps = Object.fromEntries(SITE_LOCALES.map((l) => [l, [] as string[]])) as Record<
    SiteLocale,
    string[]
  >;
  for (const l of SITE_LOCALES) {
    const checks: [string, string | undefined][] = [
      ["name", t.name[l]],
      ["description", t.description[l]],
      ...STARTER_WORD_NAMES.map((n): [string, string | undefined] => [n, t.words[n]?.[l]]),
    ];
    for (const [what, v] of checks) if (!v?.trim()) gaps[l].push(what);
    percent[l] = Math.floor(((checks.length - gaps[l].length) / checks.length) * 100);
  }
  return { percent, gaps };
}

/**
 * Whether a template version can be published: English, Arabic and Russian complete. The other
 * twelve languages are optional: a language with gaps is shown as a percentage and its site falls
 * back to the default language's words.
 */
export const starterReady = (r: StarterReadiness): boolean =>
  SITE_CORE_LOCALES.every((l) => r.gaps[l].length === 0);

export const STARTER_TEXT_MAX = 120;
export const STARTER_DESCRIPTION_MAX = 240;
