import type {
  WebsiteActivityEntry,
  WebsiteActivityType,
  WebsiteFallbackItem,
  WebsiteFallbackKind,
} from "@academorix/api";

import { SITE_LANGUAGE_IDS } from "./site-languages.function.ts";

/*
 * Ops > Website > Activity (pure): the filters and their request, how an entry's action reads (a
 * tone and a word key), what the "What changed" cell says (a descriptor the screen translates),
 * the fallback report's groupings and the CSV export. No React and no words.
 */

export type ActivityTab = "changes" | "fallback";

export const ACTIVITY_TYPES: readonly WebsiteActivityType[] = [
  "page",
  "promotion",
  "status",
  "provider",
  "price",
  "structure",
  "redirect",
];

export type ActivitySince = "24h" | "7d" | "30d" | "all";
export const ACTIVITY_SINCE: readonly ActivitySince[] = ["24h", "7d", "30d", "all"];
export const ACTIVITY_LIMIT = 50;

export interface ActivityFilters {
  type: WebsiteActivityType | null;
  /** Part of an operator or editor name (the server matches ids and names). */
  actor: string | null;
  result: string | null;
  q: string;
  since: ActivitySince;
}

export const EMPTY_ACTIVITY_FILTERS: ActivityFilters = {
  type: null,
  actor: null,
  result: null,
  q: "",
  since: "7d",
};

export function activityQuery(f: ActivityFilters, cursor: string | null = null) {
  return {
    ...(f.type ? { type: f.type } : {}),
    ...(f.actor ? { actor: f.actor } : {}),
    ...(f.result ? { result: f.result } : {}),
    ...(f.q.trim() ? { q: f.q.trim() } : {}),
    since: f.since,
    limit: ACTIVITY_LIMIT,
    ...(cursor ? { cursor } : {}),
  };
}

/** A filter narrower than the screen's default (what "Clear filters" resets). */
export const hasActivityFilters = (f: ActivityFilters): boolean =>
  Boolean(f.type || f.actor || f.result || f.q.trim());

/* ------------------------------------------------------------------------------------------ */
/* The result column                                                                          */
/* ------------------------------------------------------------------------------------------ */

export type ResultId =
  | "published"
  | "draftSaved"
  | "changed"
  | "added"
  | "removed"
  | "scheduled"
  | "unscheduled"
  | "restored"
  | "approved"
  | "rejected"
  | "submitted"
  | "paused"
  | "resumed"
  | "ended"
  | "replaced"
  | "failed"
  | "draftDiscarded";

export type ResultTone = "success" | "accent" | "warning" | "danger" | "default";

/** The server's `action` words that exist, each mapped to one result. */
const ACTION_RESULT: Readonly<Record<string, ResultId>> = {
  publish: "published",
  published: "published",
  scheduled_publish: "published",
  draft_saved: "draftSaved",
  save_draft: "draftSaved",
  edit: "changed",
  edited: "changed",
  update: "changed",
  set: "changed",
  create: "added",
  created: "added",
  add: "added",
  import: "added",
  imported: "added",
  remove: "removed",
  removed: "removed",
  delete: "removed",
  discard_draft: "draftDiscarded",
  draft_discarded: "draftDiscarded",
  schedule: "scheduled",
  unschedule: "unscheduled",
  restore: "restored",
  restored: "restored",
  approve: "approved",
  reject: "rejected",
  submit: "submitted",
  pause: "paused",
  resume: "resumed",
  end: "ended",
  superseded: "replaced",
  schedule_failed: "failed",
};

export const resultOf = (action: string): ResultId => ACTION_RESULT[action] ?? "changed";

export const RESULT_TONE: Readonly<Record<ResultId, ResultTone>> = {
  published: "success",
  draftSaved: "accent",
  changed: "success",
  added: "success",
  removed: "default",
  scheduled: "default",
  unscheduled: "default",
  restored: "accent",
  approved: "success",
  rejected: "danger",
  submitted: "warning",
  paused: "default",
  resumed: "success",
  ended: "default",
  replaced: "default",
  failed: "danger",
  draftDiscarded: "default",
};

/** The results an operator can filter by (an action word the server filters on, per result). */
export const RESULT_FILTERS: readonly { id: string; result: ResultId }[] = [
  { id: "publish", result: "published" },
  { id: "draft_saved", result: "draftSaved" },
  { id: "schedule", result: "scheduled" },
  { id: "restore", result: "restored" },
  { id: "approve", result: "approved" },
  { id: "reject", result: "rejected" },
  { id: "submit", result: "submitted" },
  { id: "set", result: "changed" },
  { id: "add", result: "added" },
  { id: "remove", result: "removed" },
];

/* ------------------------------------------------------------------------------------------ */
/* The "What changed" cell                                                                    */
/* ------------------------------------------------------------------------------------------ */

export type WhatId =
  | "pagePublished"
  | "pagePublishedFields"
  | "pageScheduled"
  | "pageUnscheduled"
  | "pageRestored"
  | "pageDraft"
  | "statusChanged"
  | "redirectAdded"
  | "redirectRemoved"
  | "redirectChanged"
  | "structurePublished"
  | "structureDraft"
  | "withReason"
  | "result";

export interface What {
  id: WhatId;
  /** Site languages (from the server's `fields` on page entries made in Ops). */
  locales: string[];
  fields: string[];
  from: string | null;
  to: string | null;
  version: number | null;
  reason: string | null;
}

/** The fifteen site languages: a page entry's `fields` name the languages it touched. */
const LOCALES: readonly string[] = SITE_LANGUAGE_IDS;
const onlyLocales = (fields: readonly string[]): string[] =>
  fields.filter((f) => LOCALES.includes(f));

/** What the entry says happened, as a descriptor; the screen puts words to it. */
export function describeEntry(e: WebsiteActivityEntry): What {
  const base: What = {
    id: "result",
    locales: onlyLocales(e.fields),
    fields: e.fields.filter((f) => !LOCALES.includes(f)),
    from: e.from,
    to: e.to,
    version: e.version,
    reason: e.reason,
  };
  const result = resultOf(e.action);
  if (e.type === "page") {
    if (result === "published") {
      return { ...base, id: base.locales.length > 0 ? "pagePublished" : "pagePublishedFields" };
    }
    if (result === "scheduled") return { ...base, id: "pageScheduled" };
    if (result === "unscheduled") return { ...base, id: "pageUnscheduled" };
    if (result === "restored") return { ...base, id: "pageRestored" };
    if (result === "draftSaved") return { ...base, id: "pageDraft" };
  }
  if (e.type === "status" && result === "changed" && (e.from || e.to)) {
    return { ...base, id: "statusChanged" };
  }
  if (e.type === "redirect") {
    if (result === "added") return { ...base, id: "redirectAdded" };
    if (result === "removed") return { ...base, id: "redirectRemoved" };
    if (result === "changed") return { ...base, id: "redirectChanged" };
  }
  if (e.type === "structure") {
    if (result === "published") return { ...base, id: "structurePublished" };
    if (result === "draftSaved" || result === "changed") return { ...base, id: "structureDraft" };
  }
  return { ...base, id: e.reason ? "withReason" : "result" };
}

/* ------------------------------------------------------------------------------------------ */
/* Who                                                                                        */
/* ------------------------------------------------------------------------------------------ */

/** A stable key for who did it: an Ops operator id, or a content-engine author. */
export const actorKey = (
  e: Pick<WebsiteActivityEntry, "actorUserId" | "engineAuthor">,
): string | null => e.actorUserId ?? e.engineAuthor?.id ?? null;

/** The person's name: from the roster (Ops), from the content engine, or null. */
export function actorName(
  e: Pick<WebsiteActivityEntry, "actorUserId" | "engineAuthor">,
  roster: Readonly<Record<string, string>>,
): string | null {
  if (e.actorUserId) return roster[e.actorUserId] ?? null;
  return e.engineAuthor?.name ?? null;
}

/** The people seen in the entries (for the Operator filter): id to name, names first when known. */
export function actorsIn(
  entries: readonly WebsiteActivityEntry[],
  roster: Readonly<Record<string, string>>,
): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const e of entries) {
    const id = actorKey(e);
    if (!id || seen.has(id)) continue;
    seen.set(id, actorName(e, roster) ?? id);
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------------------------------ */
/* Served from fallback                                                                       */
/* ------------------------------------------------------------------------------------------ */

export const FALLBACK_KINDS: readonly WebsiteFallbackKind[] = [
  "prices",
  "places_left",
  "words",
  "promotions",
  "navigation",
  "settings",
];

/** The oldest first, then the most seen. */
export function sortFallbacks(items: readonly WebsiteFallbackItem[]): WebsiteFallbackItem[] {
  return [...items].sort((a, b) => a.since.localeCompare(b.since) || b.hits - a.hits);
}

/* ------------------------------------------------------------------------------------------ */
/* Export                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** One CSV cell: quoted when needed, and a leading `= + - @` is defused so a sheet never runs it. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The activity export: when (ISO), who, type, subject, action, from, to, reason. */
export function activityCsv(
  entries: readonly WebsiteActivityEntry[],
  names: Readonly<Record<string, string>>,
): string {
  const head = ["at", "operator", "type", "subject", "action", "from", "to", "reason"];
  const rows = entries.map((e) =>
    [
      e.at,
      actorName(e, names) ?? actorKey(e) ?? "",
      e.type,
      e.subject,
      e.action,
      e.from ?? "",
      e.to ?? "",
      e.reason ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...rows].join("\n");
}
