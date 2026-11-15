import type {
  SiteDesign,
  SiteDocumentV2,
  SiteLink,
  SiteLocale,
  SitePageV2,
  SitePreset,
  SiteSectionV2,
  SiteText,
} from "@academorix/domain";

/*
 * The four starter templates (canvas EditorStart, SiteTemplates): client-side starting documents
 * that only place sections. Every word they carry is the editor's own structural wording (page
 * names, button words) in English, Arabic and Russian; sport names come from the sport registry
 * (the caller passes them per language), the headline is the owner's, and the records a live
 * section shows stay unchosen until the owner chooses them, except the branches, which each get
 * their own page and keep an empty public name for the owner to type (an internal name is never
 * copied). The result passes the domain's draft check (`siteV2Problems(doc, { complete: false })`,
 * pinned by `scripts/website-publish.test.mjs`) and goes through the same draft save.
 *
 * No imports at runtime (types only), so the test runs this file directly.
 */

export type TemplateId = "one" | "branches" | "sports" | "full";
export const TEMPLATES = [
  "one",
  "branches",
  "sports",
  "full",
] as const satisfies readonly TemplateId[];

/** What the academy's structure looks like (counts from its own records). */
export interface AcademyShape {
  branches: number;
  sports: number;
}

/** The shape needed to offer a template (SiteTemplates: "Not offered: needs …"). */
export const TEMPLATE_NEEDS: Partial<
  Record<TemplateId, { what: "branches" | "sports"; min: number }>
> = {
  branches: { what: "branches", min: 2 },
  sports: { what: "sports", min: 3 },
};

export const templateOffered = (id: TemplateId, shape: AcademyShape): boolean => {
  const need = TEMPLATE_NEEDS[id];
  return !need || shape[need.what] >= need.min;
};

/**
 * The suggestion from the academy's shape (SiteTemplates note): two or more branches suggest
 * Multi-branch; otherwise three or more sports suggest Multi-sport; otherwise One page. Full is
 * never suggested (it is the most to fill in).
 */
export function suggestTemplate(shape: AcademyShape): TemplateId {
  if (shape.branches >= 2) return "branches";
  if (shape.sports >= 3) return "sports";
  return "one";
}

// --- the editor's structural wording, per language ---------------------------------------------

const W = {
  home: { en: "Home", ar: "الرئيسية", ru: "Главная" },
  programmes: { en: "Programmes", ar: "البرامج", ru: "Программы" },
  bySport: {
    en: "Programmes by sport",
    ar: "البرامج حسب الرياضة",
    ru: "Программы по видам спорта",
  },
  timetable: { en: "Timetable", ar: "الجدول", ru: "Расписание" },
  branches: { en: "Branches", ar: "الفروع", ru: "Филиалы" },
  trial: { en: "Book a trial", ar: "احجز حصة تجريبية", ru: "Записаться на пробное" },
  freeTrial: {
    en: "Book a free trial",
    ar: "احجز حصة تجريبية مجانية",
    ru: "Записаться на бесплатное занятие",
  },
  seeTimetable: { en: "See the timetable", ar: "اطّلع على الجدول", ru: "Посмотреть расписание" },
  contact: { en: "Contact", ar: "تواصل معنا", ru: "Контакты" },
  coaches: { en: "Coaches", ar: "المدربون", ru: "Тренеры" },
  fees: { en: "Fees and offers", ar: "الرسوم والعروض", ru: "Цены и предложения" },
  events: { en: "Camps and events", ar: "المخيمات والفعاليات", ru: "Лагеря и мероприятия" },
  news: { en: "News", ar: "الأخبار", ru: "Новости" },
  about: { en: "About", ar: "من نحن", ru: "О нас" },
  privacy: { en: "Privacy policy", ar: "سياسة الخصوصية", ru: "Политика конфиденциальности" },
  terms: { en: "Terms and conditions", ar: "الشروط والأحكام", ru: "Условия и положения" },
  refunds: { en: "Refund policy", ar: "سياسة الاسترداد", ru: "Политика возврата" },
  safeguarding: {
    en: "Safeguarding policy",
    ar: "سياسة حماية الأطفال",
    ru: "Политика защиты детей",
  },
  trialsTitle: {
    en: "Try a free session",
    ar: "جرّب حصة مجانية",
    ru: "Попробуйте бесплатное занятие",
  },
  ctaTitle: {
    en: "Your first session is free",
    ar: "حصتك الأولى مجانية",
    ru: "Первое занятие бесплатно",
  },
} as const satisfies Record<string, Record<SiteLocale, string>>;

type Word = keyof typeof W;

/** A structural word in the site's languages only (a text never carries a language it lacks). */
const word = (w: Word, locales: readonly SiteLocale[]): SiteText =>
  Object.fromEntries(locales.map((l) => [l, W[w][l]])) as SiteText;

export const POLICY_PATHS = ["/privacy", "/terms", "/refunds", "/safeguarding"] as const;
const POLICY_WORD: Record<(typeof POLICY_PATHS)[number], Word> = {
  "/privacy": "privacy",
  "/terms": "terms",
  "/refunds": "refunds",
  "/safeguarding": "safeguarding",
};

// --- the starting document ----------------------------------------------------------------------

export interface StartInput {
  template: TemplateId;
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

/** A fresh website document for `input.template` (a draft: the owner fills and publishes it). */
export function startDocument(input: StartInput): SiteDocumentV2 {
  const L = input.locales;
  const d = input.defaultLocale;
  // Only a branch's public id (`scp_…`, as the domain's draft check spells it) is chosen.
  const refs = [...new Set(input.branchRefs.filter((r) => BRANCH_REF.test(r)))];
  const many = refs.length >= 2;
  const branchItems = refs.map((ref) => ({ ref, label: {} }));
  const own = (v: string): SiteText => (v.trim() ? ({ [d]: v.trim() } as SiteText) : {});
  const link = (w: Word, href: string): SiteLink => ({ label: word(w, L), href });

  const t = input.template;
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
    cta: link("freeTrial", trialHref),
    secondary: link("seeTimetable", timetableHref),
  };
  const programmes = (id: string, title: Word): SiteSectionV2 => ({
    id,
    kind: "programmes",
    title: word(title, L),
    anchor: "programmes",
    items: [],
    register: { label: word("freeTrial", L), href: trialHref },
  });
  const schedule = (id: string): SiteSectionV2 => ({
    id,
    kind: "schedule",
    title: word("timetable", L),
    anchor: "timetable",
    items: [],
  });
  const trials = (id: string): SiteSectionV2 => ({
    id,
    kind: "trials",
    title: word("trialsTitle", L),
    anchor: "trials",
    items: [],
  });
  const branches = (id: string): SiteSectionV2 => ({
    id,
    kind: "branches",
    title: word("branches", L),
    anchor: "branches",
    items: branchItems,
  });
  const contact = (id: string): SiteSectionV2 => ({
    id,
    kind: "contact",
    title: word("contact", L),
    anchor: "contact",
    ...(input.email ? { email: input.email } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
  });
  const cta = (id: string): SiteSectionV2 => ({
    id,
    kind: "cta",
    title: word("ctaTitle", L),
    link: link("freeTrial", trialHref),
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

  const page = (id: string, path: string, title: Word, sections: SiteSectionV2[]): SitePageV2 => ({
    id,
    path,
    title: word(title, L),
    sections,
  });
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
        { id: "coaches", kind: "coaches", title: word("coaches", L), items: [] },
      ]),
    );
    if (input.fees)
      pages.push(
        page("fees-page", "/fees", "fees", [
          { id: "fees", kind: "fees", title: word("fees", L), items: [] },
        ]),
      );
    pages.push(
      page("events-page", "/events", "events", [
        { id: "events", kind: "events", title: word("events", L), items: [] },
      ]),
      page("news-page", "/news", "news", [
        { id: "news", kind: "news", title: word("news", L), show: "all" },
      ]),
      page("about-page", "/about", "about", [
        { id: "about", kind: "text", title: word("about", L), body: {} },
      ]),
    );
  }
  for (const path of POLICY_PATHS) {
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
    header: { links: headerLinks.slice(0, 8), button: link("freeTrial", trialHref) },
    footer: { links: POLICY_PATHS.map((p) => link(POLICY_WORD[p], p)) },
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

// --- what the template creates, in rows (the "Pages it creates" list) ------------------------------

export type StartPageRow =
  | { type: "page"; pageId: string; path: string; live: boolean }
  /** The generated page per branch (`/branches/…`). */
  | { type: "branchPages"; count: number }
  /** The four policy pages, as one row. */
  | { type: "policies"; count: number };

const LIVE = new Set(["programmes", "schedule", "trials", "fees", "branches", "coaches"]);

/**
 * The rows of "Pages it creates": the authored pages in order (live data marked), the generated
 * page per branch after the Branches page, the policies as one row; and the page count the board
 * prints ("12 pages · up to 20"), generated branch pages included.
 */
export function startPages(doc: SiteDocumentV2): { rows: StartPageRow[]; count: number } {
  const policies = new Set<string>(POLICY_PATHS);
  const rows: StartPageRow[] = [];
  const branchCount = doc.generated?.branch
    ? new Set(
        doc.pages.flatMap((p) =>
          p.sections.flatMap((s) =>
            s.kind === "branches" ? (s.items ?? []).map((c: { ref: string }) => c.ref) : [],
          ),
        ),
      ).size
    : 0;
  let policyCount = 0;
  for (const p of doc.pages) {
    if (policies.has(p.path)) {
      policyCount += 1;
      continue;
    }
    rows.push({
      type: "page",
      pageId: p.id,
      path: p.path,
      live: p.path !== "/" && p.sections.some((s) => LIVE.has(s.kind)),
    });
    if (p.path === "/branches" && branchCount)
      rows.push({ type: "branchPages", count: branchCount });
  }
  if (policyCount) rows.push({ type: "policies", count: policyCount });
  return { rows, count: doc.pages.length + branchCount };
}
