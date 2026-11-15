import type { WordLocale } from "./words-text.ts";
import { WORD_LOCALES } from "./words-text.ts";

/*
 * What the Starter templates screen shows (Ops → Website → Templates): the shapes the screen reads
 * and the pure rules over them (filter, count, what Publish needs). The data layer
 * (`templates-data.ts`) maps the server's answers into these; nothing here makes a request.
 */

export type TemplateStatus = "live" | "draft" | "retired";
export const TEMPLATE_STATUSES = ["live", "draft", "retired"] as const;

export interface TemplateCard {
  id: string;
  name: string;
  status: TemplateStatus;
  /** Sport keys it suits (names come from the sport registry); empty = any sport. */
  sports: readonly string[];
  /** The section kinds it places, in order (the screen names them). */
  sections: readonly string[];
  /** Per language, how much of the words and titles is written (0 to 100). */
  ready: Readonly<Record<WordLocale, number>>;
  /** Per language, what is still missing: `name`, `description` or a word name. */
  gaps: Readonly<Record<WordLocale, readonly string[]>>;
  /** The latest published version, or null while it has never been published. */
  version: number | null;
  /** Its draft version label ("0.4" before a first publish, or the next number), if there is a draft. */
  draft: string | null;
  /** When the version was published, the draft last edited, or the template retired. */
  at: string;
  /** How many academies' websites were made from it. */
  usedBy: number;
  /** The template's own brand colour for its miniature (a hex the template carries). */
  accent: string | null;
}

export interface TemplateVersion {
  version: number;
  author: { id: string; name: string };
  at: string;
  /** Academies still on exactly this version. */
  usedBy: number;
  live: boolean;
}

/** One line of "What changes" on a publish. */
export interface TemplateChange {
  kind: "changed" | "added" | "updated";
  text: string;
}

export type CheckState = "ready" | "gap" | "warning";

/**
 * One line of the checks a publish needs. A language with words missing is a gap (Publish stays
 * off); a picture with no description in a language is a warning (it does not stop a publish
 * on its own, the board lists it so it is seen).
 */
export type TemplateCheck =
  | { state: "gap"; code: "language_gap"; locale: WordLocale; phrases: number; titles: number }
  | { state: "ready"; code: "languages_ready"; locales: readonly WordLocale[] }
  | { state: "ready"; code: "preview_renders" }
  | { state: "gap" | "warning"; code: "preview_fails" }
  | { state: "ready"; code: "pictures_described" }
  | { state: "gap" | "warning"; code: "picture_undescribed"; locale: WordLocale; what: string };

export interface PublishPlan {
  from: number | null;
  to: number;
  changes: readonly TemplateChange[];
  checks: readonly TemplateCheck[];
  /** The academies on the live version, who keep it. */
  keepers: number;
}

/** The page structures a template can place (the editor's four starting documents). */
export const TEMPLATE_LAYOUTS = ["one", "branches", "sports", "full"] as const;
export type TemplateLayout = (typeof TEMPLATE_LAYOUTS)[number];

type PerLocale<T> = Readonly<Record<WordLocale, T>>;

/** A template's draft as the edit drawer shows and saves it. */
export interface TemplateDraft {
  name: PerLocale<string>;
  description: PerLocale<string>;
  /** Sport keys it suits; none = any sport. */
  suits: readonly string[];
  layout: TemplateLayout;
  /** The structural words (page names, button words) by key, per language. */
  words: Readonly<Record<string, PerLocale<string>>>;
}

export type TemplateFilter = TemplateStatus | "all";

export interface TemplatesQuery {
  search: string;
  status: TemplateFilter;
  sport: string | null;
  locale: WordLocale | null;
}

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** The cards that match the search (name, or a sport's name the caller gives), status, sport, language. */
export function filterTemplates(
  cards: readonly TemplateCard[],
  q: TemplatesQuery,
  sportName: (key: string) => string,
): TemplateCard[] {
  const needle = fold(q.search.trim());
  return cards.filter((c) => {
    if (q.status !== "all" && c.status !== q.status) return false;
    if (q.sport !== null && !(c.sports.length === 0 || c.sports.includes(q.sport))) return false;
    if (q.locale !== null && c.ready[q.locale] < 100) return false;
    if (!needle) return true;
    return (
      fold(c.name).includes(needle) ||
      c.sports.some((s) => fold(sportName(s)).includes(needle)) ||
      c.sections.some((s) => fold(s).includes(needle))
    );
  });
}

export function countTemplates(cards: readonly TemplateCard[]): Record<TemplateFilter, number> {
  const out: Record<TemplateFilter, number> = { all: cards.length, live: 0, draft: 0, retired: 0 };
  for (const c of cards) out[c.status]++;
  return out;
}

/** The languages that are not fully written, with how much is. */
export const languageGaps = (c: Pick<TemplateCard, "ready">): WordLocale[] =>
  WORD_LOCALES.filter((l) => c.ready[l] < 100);

/** "Hero, Fixtures, Age groups, Coaches" and how many more there are (the card names four). */
export function sectionsLine(sections: readonly string[], shown = 4) {
  return { names: sections.slice(0, shown), more: Math.max(0, sections.length - shown) };
}

/** Publish stays off while any check is a gap; a warning does not stop it. */
export const canPublish = (plan: Pick<PublishPlan, "checks">): boolean =>
  plan.checks.every((c) => c.state !== "gap");

/** The sports that appear in any card, for the Sport filter (each once). */
export function sportsOf(cards: readonly TemplateCard[]): string[] {
  return [...new Set(cards.flatMap((c) => c.sports))];
}

/** What the screen asks of the data layer (`templates-data.ts` implements it over the API hooks). */
export interface TemplatesActions {
  publish(id: string, note: string): Promise<void>;
  /** Start the next version as a draft from the live one. */
  newVersion(id: string): Promise<void>;
  retire(id: string, reason: string): Promise<void>;
  bringBack(id: string): Promise<void>;
  copy(id: string, input: { name: string; sport: string | null }): Promise<void>;
  /** Make a new template as a draft (returns its id), or save a draft's fields. */
  create(draft: TemplateDraft): Promise<string>;
  saveDraft(id: string, draft: TemplateDraft): Promise<void>;
  /** Add a template from a file (a JSON with name, suits, layout, description and words). */
  importFile(file: File): Promise<string>;
}

export type TemplatesLoad =
  | { status: "loading" }
  | { status: "error"; error: unknown; retry: () => void }
  | { status: "forbidden" }
  | {
      status: "ready";
      cards: readonly TemplateCard[];
      noteMax: number;
      actions: TemplatesActions;
    };
