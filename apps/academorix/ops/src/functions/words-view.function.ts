import type { SiteWordKind } from "@academorix/domain";

import { isWordLocale, WORD_LOCALES, type WordLocale } from "./words-text.function.ts";

/*
 * What the Website words screen shows (Ops → Website → Words): the shapes the screen reads, and the
 * pure rules over them (paging, what can be sent). The data layer (`words-data.ts`) maps the
 * server's answers into these; nothing here makes a request. The list is paged, searched and
 * filtered by the server (it holds hundreds of phrases), so only the page is here.
 */

/** The filter row of the board: five kinds of phrase and the rest. */
export const WORD_GROUPS = ["button", "eyebrow", "sticky", "form", "email", "other"] as const;
export type WordGroup = (typeof WORD_GROUPS)[number];

export type PerLocale<T> = Readonly<Record<WordLocale, T>>;

export interface WordRow {
  key: string;
  /** What the phrase is (sets its limits and its checks). */
  kind: SiteWordKind;
  /** The filter chip it sits under. */
  group: WordGroup;
  /** The draft's words (what the editor shows and edits); live where the draft changes nothing. */
  text: PerLocale<string>;
  /** What is live now. */
  live: PerLocale<string>;
  /** The most characters each language may hold, as the server enforces for this phrase. */
  limits: PerLocale<number>;
  /** The languages the words have nothing in yet (among those the phrase needs). */
  missing: readonly WordLocale[];
  /** Where the phrase is used. */
  usedIn: readonly string[];
  /** How many academies write their own words for this phrase. */
  overrides: number;
  /** The draft changes this phrase. */
  edited: boolean;
}

export type DraftStatus = "open" | "waiting" | "rejected";

export interface WordsDraft {
  version: number;
  status: DraftStatus;
  /** How many phrases the draft changes. */
  changes: number;
  /** Who sent it, and when (waiting or after a decision). */
  sentBy: string | null;
  sentAt: string | null;
  note: string | null;
  /** Rejected: who said no, when, why. */
  decidedBy: string | null;
  decidedAt: string | null;
  reason: string | null;
  /** The signed-in operator sent it, so cannot approve it. */
  sentByYou: boolean;
  /** It waits, and the signed-in operator is not who sent it (and is the one asked, when one was). */
  canApprove: boolean;
  /** The operator asked to decide ("Waiting for Omar Saleh"), or null when any other may. */
  approverId: string | null;
  approverName: string | null;
}

/** An operator who can be asked to approve (website capability, not the signed-in one). */
export interface WordApprover {
  id: string;
  name: string;
}

/** An academy that writes its own words for a phrase. */
export interface WordOverrider {
  id: string;
  name: string;
  locales: readonly WordLocale[];
}

/** What the code's seed would do to the catalogue (counts of phrases). */
export interface WordsReseedPreview {
  add: number;
  update: number;
  keep: number;
}

export type VersionState = "draft" | "live" | "older";

export interface WordsVersion {
  version: number;
  author: string;
  at: string;
  state: VersionState;
}

/** One language of one phrase the draft changes: what the approver is deciding. */
export interface WordChange {
  key: string;
  locale: WordLocale;
  live: string;
  draft: string;
}

export const isChanged = (row: Pick<WordRow, "text" | "live">): boolean =>
  WORD_LOCALES.some((l) => row.text[l] !== row.live[l]);

export type WordFilter = WordGroup | "all" | "missing";

export interface WordCounts {
  all: number;
  missing: number;
  byGroup: Record<WordGroup, number>;
}

export const PAGE_SIZE = 12;

/** The "1 to 12 of 186" a page stands for (1-based, clamped); the rows themselves come from the server. */
export function rangeOf(total: number, page: number, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(total / size));
  const at = Math.min(Math.max(1, page), pages);
  const from = total === 0 ? 0 : (at - 1) * size + 1;
  const to = Math.min(total, at * size);
  return { page: at, pages, from, to, offset: (at - 1) * size };
}

/** Whether the limits are the same in every language (the note then names one number). */
export const sameLimit = (limits: PerLocale<number>): boolean =>
  WORD_LOCALES.every((l) => limits[l] === limits.en);

/** Can this operator send the draft: there are changes, nobody is deciding, and no phrase is in error. */
export function canSend(draft: WordsDraft | null, hasProblem: boolean): boolean {
  return !!draft && draft.changes > 0 && draft.status !== "waiting" && !hasProblem;
}

/** What the screen asks of the data layer (`words-data.ts` implements it over the API hooks). */
export interface WordsActions {
  /** Save one phrase's words into the draft (only the languages given). Rejects with the server's reason. */
  saveText(key: string, text: Partial<Record<WordLocale, string>>): Promise<void>;
  /** Put one phrase's draft back to what is live. */
  backToLive(key: string): Promise<void>;
  /** Send the draft to a second operator: any other one (`approverId` null) or the one asked. */
  send(note: string, approverId: string | null): Promise<void>;
  /** Put the seed's phrases over the catalogue (never over a phrase an operator reworded); resolves with the version it made, or null when nothing changed. */
  reseed(): Promise<number | null>;
  withdraw(): Promise<void>;
  approve(): Promise<void>;
  reject(reason: string): Promise<void>;
  /** Bring an older version back as a new draft. */
  restore(version: number): Promise<void>;
  /** Download every phrase (live and draft) as a file. */
  exportWords(): Promise<void>;
  /** Read a file and say what putting it in the draft would do (no request is made that changes anything). */
  readImport(file: File): Promise<WordsImportReading>;
  /** Put the planned phrases into the draft, one phrase at a time through the screen's own edit. */
  applyImport(
    plan: WordsImportPlan,
    onProgress?: (done: number, total: number) => void,
  ): Promise<WordsImportResult>;
  /**
   * Record that a native reader has read a language's phrases (the reader's name and the day), and
   * take that record back. Both are the server's: absent while the server has no such action, in
   * which case the Languages panel shows the records and offers no button.
   */
  markRead?: (locale: WordLocale, reader: string, readOn: string) => Promise<void>;
  clearRead?: (locale: WordLocale) => Promise<void>;
}

/** What a words file would do to the draft. */
export interface WordsImportPlan {
  /** The languages the file has a column for. */
  languages: readonly WordLocale[];
  /** Phrases whose words differ from the draft, with only the languages that differ. */
  change: readonly { key: string; text: Partial<Record<WordLocale, string>> }[];
  /** Phrases the file has and the draft already says the same. */
  same: number;
  /** Keys the catalogue does not have (skipped: a file never adds a phrase). */
  unknown: readonly string[];
  /** Rows of the file that were not read (no key, a key twice). */
  skipped: number;
  /** Phrases whose new words would not pass the checks: not sent, with the first problem. */
  refused: readonly { key: string; problem: string; locale: WordLocale }[];
}

export type WordsImportReading =
  | { ok: false; problem: "empty" | "no_key_column" | "no_language_column" | "too_large" }
  | { ok: true; plan: WordsImportPlan };

/** What an import did: phrases changed and the ones the server refused (with its words). */
export interface WordsImportResult {
  changed: number;
  failed: readonly { key: string; message: string }[];
}

export interface WordsPage {
  rows: readonly WordRow[];
  total: number;
  counts: WordCounts;
  draft: WordsDraft | null;
  liveVersion: number;
  /** One entry per language, in the owner's order: what it lacks and who read it. */
  languages: readonly WordLanguage[];
}

/** A native reader's read of one language: who read it, the day, and which operator recorded it. */
export interface LanguageRead {
  readerName: string;
  /** The day the reader finished (`YYYY-MM-DD`). */
  readOn: string;
  recordedBy: string;
  recordedAt: string;
}

/** One language of the catalogue as the Languages panel shows it. */
export interface WordLanguage {
  locale: WordLocale;
  /** Phrases this language still lacks (those it needs). */
  missing: number;
  /** The native reader's record; null until a reader has read the language. */
  read: LanguageRead | null;
}

/**
 * The Languages panel's rows: one per language in the owner's order, with how many phrases each
 * still lacks (the server's counts) and its native reader's record, when there is one.
 */
export function languagesOf(
  missing: Readonly<Partial<Record<WordLocale, number>>>,
  reads: Readonly<Partial<Record<WordLocale, LanguageRead>>>,
): WordLanguage[] {
  return WORD_LOCALES.map((locale) => ({
    locale,
    missing: missing[locale] ?? 0,
    read: reads[locale] ?? null,
  }));
}

/**
 * Whether a language is Beta: not read by a native reader. A language that ships (the domain's
 * flag, `betaByDefault` false) never is; any other is until Ops records a read.
 */
export const isBeta = (betaByDefault: boolean, read: LanguageRead | null): boolean =>
  betaByDefault && read === null;

/**
 * Whether one phrase's text in a language is "translated, not yet read": it has words, and the
 * language is Beta.
 */
export const isUnread = (text: string, beta: boolean): boolean => beta && text.trim() !== "";

/** The most languages shown next to English (three columns, English the source). */
export const MAX_NEXT_TO_ENGLISH = 2;
/** What shows next to English when the address names nothing (the languages that ship). */
export const DEFAULT_NEXT_TO_ENGLISH: readonly WordLocale[] = ["ar", "ru"];

/**
 * The languages beside English from the address (`?langs=hi,ur`): known codes only, English never
 * (it is always there), each once, at most {@link MAX_NEXT_TO_ENGLISH}; none given means the default.
 */
export function shownFrom(param: string | null): WordLocale[] {
  if (param === null) return [...DEFAULT_NEXT_TO_ENGLISH];
  const out: WordLocale[] = [];
  for (const part of param.split(",")) {
    const code = part.trim();
    if (isWordLocale(code) && code !== "en" && !out.includes(code)) out.push(code);
  }
  return out.slice(0, MAX_NEXT_TO_ENGLISH);
}

/** The address value for a choice; the default is left out of the address. */
export function shownParam(shown: readonly WordLocale[]): string | null {
  const same =
    shown.length === DEFAULT_NEXT_TO_ENGLISH.length &&
    shown.every((l, i) => l === DEFAULT_NEXT_TO_ENGLISH[i]);
  return same ? null : shown.join(",");
}

/** Add a language beside English, or take it away; adding past the limit changes nothing. */
export function toggleShown(shown: readonly WordLocale[], locale: WordLocale): WordLocale[] {
  if (locale === "en") return [...shown];
  if (shown.includes(locale)) return shown.filter((l) => l !== locale);
  return shown.length >= MAX_NEXT_TO_ENGLISH ? [...shown] : [...shown, locale];
}

/** English first, then the chosen ones: the columns of the editor. */
export const columnsOf = (shown: readonly WordLocale[]): WordLocale[] => ["en", ...shown];
