/*
 * In-product help — the coded registry. Content lives in the i18n catalogs
 * (packages/i18n/locales/{en,ar,ru}.json); this file only says which keys a page has and
 * where its Related links go, so the drawer can render them in order.
 *
 *   help.page.<pageId>.title
 *   help.page.<pageId>.overview.<n>            paragraphs, n = 1…overview
 *   help.page.<pageId>.howTo.<stepId>          numbered steps, in `howTo` order
 *   help.page.<pageId>.faq.<faqId>.q | .a      accordion items, in `faq` order
 *   help.related.<relatedId>.label | .desc     shared Related links
 *   help.field.<flowId>.<field>                FieldHelp popovers (1–3 sentences)
 *
 * Pure data (no React, no imports with side effects): scripts/help-content.test.mjs checks
 * every key below exists in all three catalogs.
 */

export type PageHelpId = "seasons" | "regions" | "structure";

export type PageHelpTab = "overview" | "howTo" | "faq" | "related";

export const PAGE_HELP_TABS: readonly PageHelpTab[] = ["overview", "howTo", "faq", "related"];

/** Where "Learn more" (or a page's help button) opens the drawer. */
export interface PageHelpTarget {
  page: PageHelpId;
  tab?: PageHelpTab;
  /** A How-to step id or FAQ id inside `tab` — scrolled to (and expanded, for FAQ). */
  item?: string;
}

export type RelatedId =
  | "seasons"
  | "regions"
  | "structure"
  | "structureSettings"
  | "sportsSettings"
  | "teams"
  | "registrations";

/** Console routes the Related tab links to. */
export const RELATED_ROUTES: Readonly<Record<RelatedId, string>> = {
  seasons: "/seasons",
  regions: "/regions",
  structure: "/structure",
  structureSettings: "/settings/structure",
  sportsSettings: "/settings/sports",
  teams: "/teams",
  registrations: "/enrollment/registrations",
};

export interface PageHelpSpec {
  /** Number of overview paragraphs. */
  overview: number;
  howTo: readonly string[];
  faq: readonly string[];
  related: readonly RelatedId[];
}

export const PAGE_HELP: Readonly<Record<PageHelpId, PageHelpSpec>> = {
  seasons: {
    overview: 3,
    howTo: ["create", "windows", "rules", "review", "activate"],
    faq: ["oneActive", "cutoff", "noWindows", "capacity", "undo"],
    related: ["structure", "teams", "registrations", "sportsSettings"],
  },
  regions: {
    overview: 3,
    howTo: ["turnOn", "create", "moveIn", "moveOut", "archive"],
    faq: ["whatMoves", "billing", "access", "archiveBlocked", "turnOff"],
    related: ["structure", "structureSettings", "seasons"],
  },
  structure: {
    overview: 3,
    howTo: ["add", "region", "sports", "open", "map"],
    faq: ["orgVsBranch", "regionsTwo", "editRegion", "rename", "map"],
    related: ["regions", "seasons", "teams", "structureSettings"],
  },
};

/** A FieldHelp reference on a field (or a flow step): `help.field.<flow>.<field>`. */
export interface FieldHelpRef {
  flow: string;
  field: string;
  /** "Learn more" opens the page drawer here. */
  learnMore?: PageHelpTarget;
}

/** Declares a field's help — `help: fieldHelp("newSeason", "ageCutoff", { page: "seasons", … })`. */
export function fieldHelp(flow: string, field: string, learnMore?: PageHelpTarget): FieldHelpRef {
  return learnMore ? { flow, field, learnMore } : { flow, field };
}

// --- keys --------------------------------------------------------------------------------

export const pageTitleKey = (id: PageHelpId) => `help.page.${id}.title`;
export const overviewKey = (id: PageHelpId, n: number) => `help.page.${id}.overview.${n}`;
export const howToKey = (id: PageHelpId, step: string) => `help.page.${id}.howTo.${step}`;
export const faqKey = (id: PageHelpId, faq: string, part: "q" | "a") =>
  `help.page.${id}.faq.${faq}.${part}`;
export const relatedKey = (id: RelatedId, part: "label" | "desc") => `help.related.${id}.${part}`;
export const fieldHelpKey = (ref: Pick<FieldHelpRef, "flow" | "field">) =>
  `help.field.${ref.flow}.${ref.field}`;

/** Field help the console declares (kept here so the content test covers it). */
export const FIELD_HELP_KEYS: readonly Pick<FieldHelpRef, "flow" | "field">[] = [
  { flow: "newSeason", field: "organization" },
  { flow: "newSeason", field: "name" },
  { flow: "newSeason", field: "startsOn" },
  { flow: "newSeason", field: "endsOn" },
  { flow: "newSeason", field: "ageCutoff" },
  { flow: "newSeason", field: "windows" },
  { flow: "newSeason", field: "ageRules" },
  { flow: "guardianLink", field: "relationship" },
  { flow: "guardianLink", field: "isPrimary" },
  { flow: "guardianLink", field: "canPickUp" },
  { flow: "guardianLink", field: "custodyNote" },
  { flow: "guardianLink", field: "channels" },
  { flow: "guardianLink", field: "consentPhoto" },
  { flow: "guardianLink", field: "consentMedical" },
  { flow: "guardianLink", field: "consentTransport" },
  { flow: "documentRecord", field: "type" },
  { flow: "documentRecord", field: "label" },
  { flow: "documentRecord", field: "number" },
  { flow: "documentRecord", field: "issuedOn" },
  { flow: "documentRecord", field: "expiresOn" },
  { flow: "newRegion", field: "name" },
  { flow: "newRegion", field: "parentId" },
];

/** Every catalog key the help registry reads. */
export function allHelpKeys(): string[] {
  const keys = new Set<string>();
  for (const [id, spec] of Object.entries(PAGE_HELP) as [PageHelpId, PageHelpSpec][]) {
    keys.add(pageTitleKey(id));
    for (let n = 1; n <= spec.overview; n++) keys.add(overviewKey(id, n));
    for (const s of spec.howTo) keys.add(howToKey(id, s));
    for (const f of spec.faq) {
      keys.add(faqKey(id, f, "q"));
      keys.add(faqKey(id, f, "a"));
    }
    for (const r of spec.related) {
      keys.add(relatedKey(r, "label"));
      keys.add(relatedKey(r, "desc"));
    }
  }
  for (const f of FIELD_HELP_KEYS) keys.add(fieldHelpKey(f));
  return [...keys];
}
