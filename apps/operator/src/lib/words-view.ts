import type { SiteWordKind } from "@academorix/domain";

import { WORD_LOCALES, type WordLocale } from "./words-text.ts";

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
}

export interface WordsPage {
  rows: readonly WordRow[];
  total: number;
  counts: WordCounts;
  draft: WordsDraft | null;
  liveVersion: number;
}
