import type { SiteTemplateColour, TemplateChange as TemplateChangeFact } from "@academorix/domain";

import { CORE_LOCALES, eachLocale, WORD_LOCALES, type WordLocale } from "./words-text.function.ts";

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
  /** The name in each language (a copy starts from them); empty where it is not written. */
  names: Readonly<Record<WordLocale, string>>;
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
  /** The colour of its miniature (a fact of the version, set in the edit drawer). */
  colour: SiteTemplateColour;
}

export interface TemplateVersion {
  version: number;
  author: { id: string; name: string };
  at: string;
  /** Academies still on exactly this version. */
  usedBy: number;
  live: boolean;
}

/** One line of "What changes" on a publish (the domain's fact; the dialog words it). */
export type TemplateChange = TemplateChangeFact;

export type CheckState = "ready" | "gap" | "warning";

/**
 * One line of the checks a publish needs (the server's: every language ready, every text within
 * its limit). A language with words missing is a gap and so is a text over its limit: Publish
 * stays off. The board's picture and preview checks have no server check and are not listed.
 */
export type TemplateCheck =
  | { state: "gap"; code: "language_gap"; locale: WordLocale; phrases: number; titles: number }
  /**
   * The languages beyond English, Arabic and Russian that have words missing: said once, and
   * Publish stays open (each of those sites falls back to the default language's words).
   */
  | { state: "warning"; code: "languages_optional_gap"; locales: readonly WordLocale[] }
  | { state: "ready"; code: "languages_ready"; locales: readonly WordLocale[] }
  | { state: "gap"; code: "limits"; names: readonly string[] }
  | { state: "ready"; code: "limits_ok" }
  /** A check the server makes that this screen has no wording for yet: said by its name. */
  | { state: "gap" | "ready"; code: "other"; name: string };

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
  /** What an academy needs to be offered it, or null for any academy. */
  needs: { what: "branches" | "sports"; min: number } | null;
  /** The colour of its card miniature. */
  colour: SiteTemplateColour;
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

/** The languages with every word written (the card's "12 of 15 languages ready"). */
export const languagesReady = (c: Pick<TemplateCard, "ready">): WordLocale[] =>
  WORD_LOCALES.filter((l) => c.ready[l] >= 100);

/** How many of the cards are ready in each language (the language chips' counts). */
export const readyCounts = (
  cards: readonly Pick<TemplateCard, "ready">[],
): Record<WordLocale, number> => eachLocale((l) => cards.filter((c) => c.ready[l] >= 100).length);

/** The words of a template that a language still lacks, in the order the server lists them. */
export const gapsIn = (c: Pick<TemplateCard, "gaps">, l: WordLocale): readonly string[] =>
  c.gaps[l] ?? [];

/** "Hero, Fixtures, Age groups, Coaches" and how many more there are (the card names four). */
export function sectionsLine(sections: readonly string[], shown = 4) {
  return { names: sections.slice(0, shown), more: Math.max(0, sections.length - shown) };
}

/** Publish stays off while any check is a gap. */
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
  copy(
    id: string,
    input: { names: Readonly<Record<WordLocale, string>>; sport: string | null },
  ): Promise<void>;
  /** Make a new template as a draft (returns its id), or save a draft's fields. */
  create(draft: TemplateDraft): Promise<string>;
  saveDraft(id: string, draft: TemplateDraft): Promise<void>;
  /** Add a template from an export file (a draft with no academies); rejects with an `ImportFileError` for a file that is not one. */
  importFile(file: File): Promise<string>;
  /** Download one template's newest version as a file. */
  exportFile(id: string): Promise<void>;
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

/**
 * What a template's draft still lacks in a language, as the server counts it: `name`,
 * `description`, then each structural word by name (an empty text is a gap).
 */
export function draftGaps(d: TemplateDraft, l: WordLocale): string[] {
  const gaps: string[] = [];
  if (!d.name[l]?.trim()) gaps.push("name");
  if (!d.description[l]?.trim()) gaps.push("description");
  for (const [word, text] of Object.entries(d.words)) if (!text[l]?.trim()) gaps.push(word);
  return gaps;
}

/** 0 to 100 per language for a draft being edited (rounded down; 100 only with no gap). */
export function draftReadiness(d: TemplateDraft): Record<WordLocale, number> {
  const total = 2 + Object.keys(d.words).length;
  return eachLocale((l) => Math.floor(((total - draftGaps(d, l).length) / total) * 100));
}

/** Whether a draft can be saved: a name in each language a publish needs. */
export const draftSavable = (d: TemplateDraft): boolean =>
  CORE_LOCALES.every((l) => d.name[l]?.trim() !== "");

/**
 * The two colours a miniature is drawn with: the accent (buttons, the picture, section edges) and
 * its dark ink (logo, headline). The six first colours are the board's; teal and amber follow
 * their pattern. Presentation only: the colour's name is the template's fact.
 */
export const TEMPLATE_TINTS: Readonly<Record<SiteTemplateColour, { accent: string; ink: string }>> =
  {
    green: { accent: "#2f9e5a", ink: "#0f2a1b" },
    orange: { accent: "#d9822b", ink: "#2b1a0a" },
    blue: { accent: "#2b86d9", ink: "#0a1d2e" },
    violet: { accent: "#8f5bd6", ink: "#1e1230" },
    rose: { accent: "#d64545", ink: "#2c1010" },
    teal: { accent: "#1f9d9a", ink: "#0a2726" },
    amber: { accent: "#d1a11d", ink: "#2b2208" },
    graphite: { accent: "#7a8a99", ink: "#1b2128" },
  };

/** What went wrong reading an export file (the domain's `TemplateImportProblem`, or a read failure). */
export class ImportFileError extends Error {
  readonly problem: string;
  constructor(problem: string) {
    super(problem);
    this.problem = problem;
    this.name = "ImportFileError";
  }
}
