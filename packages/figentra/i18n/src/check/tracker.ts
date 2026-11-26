// Translation tracker (ACA-2354): one row per key and language, kept in files so a restart, a crash or a
// usage limit loses at most the batch in flight. Pure functions over rows; scripts/tracker.mjs does the
// file work. Statuses move waiting → sent → returned → checked → reviewed → approved.
import { createHash } from "node:crypto";

import { icuArguments } from "./check.ts";

export type Status = "waiting" | "sent" | "returned" | "checked" | "reviewed" | "approved";
export const STATUSES: readonly Status[] = [
  "waiting",
  "sent",
  "returned",
  "checked",
  "reviewed",
  "approved",
];
export type Tool = "codex" | "chatgpt";

export interface Row {
  key: string;
  /** First 12 hex of sha256 of the English text this row was made from. */
  srcHash: string;
  status: Status;
  translator?: string;
  reviewer?: string;
  batch?: number;
  /** Hash of the translation that existed before the redo (the backup holds the text). */
  old?: string;
  updated: string;
}

export const hashOf = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 12);

export function initRows(
  source: Record<string, string>,
  backup: Record<string, string>,
  now: string,
): Row[] {
  return Object.entries(source).map(([key, text]) => ({
    key,
    srcHash: hashOf(text),
    status: "waiting" as const,
    ...(backup[key] === undefined ? {} : { old: hashOf(backup[key]) }),
    updated: now,
  }));
}

/** Rows follow the English: a changed text goes back to waiting, a new key is added, a gone key is dropped. */
export function syncSource(
  rows: readonly Row[],
  source: Record<string, string>,
  now: string,
): { rows: Row[]; reset: number; added: number; dropped: number } {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  let reset = 0;
  let added = 0;
  const out: Row[] = [];
  for (const [key, text] of Object.entries(source)) {
    const row = byKey.get(key);
    const srcHash = hashOf(text);
    if (!row) {
      added++;
      out.push({ key, srcHash, status: "waiting", updated: now });
    } else if (row.srcHash !== srcHash) {
      reset++;
      out.push({ key, srcHash, status: "waiting", old: row.old, updated: now });
    } else out.push(row);
  }
  return { rows: out, reset, added, dropped: rows.length - (out.length - added) };
}

/** The first `size` waiting rows become one numbered batch, marked sent. */
export function nextBatch(
  rows: readonly Row[],
  size: number,
  batch: number,
  translator: string,
  now: string,
): { rows: Row[]; keys: string[] } {
  const keys: string[] = [];
  const out = rows.map((r) => {
    if (r.status !== "waiting" || keys.length >= size) return r;
    keys.push(r.key);
    return { ...r, status: "sent" as const, translator, batch, updated: now };
  });
  return { rows: out, keys };
}

export interface Rejected {
  key: string;
  error: string;
}

/** A returned batch: every key must be one sent in that batch, filled, with the English's ICU arguments. */
export function acceptBatch(
  rows: readonly Row[],
  source: Record<string, string>,
  returned: Record<string, string>,
  batch: number,
  now: string,
): { rows: Row[]; accepted: string[]; rejected: Rejected[] } {
  const accepted: string[] = [];
  const rejected: Rejected[] = [];
  const sent = rows.filter((r) => r.status === "sent" && r.batch === batch);
  const sentKeys = new Set(sent.map((r) => r.key));
  for (const key of Object.keys(returned))
    if (!sentKeys.has(key)) rejected.push({ key, error: "not part of this batch" });
  for (const { key } of sent) {
    const text = returned[key];
    if (text === undefined || text.trim() === "") {
      rejected.push({ key, error: "missing" });
      continue;
    }
    try {
      const want = icuArguments(source[key] ?? "").join(",");
      const got = icuArguments(text).join(",");
      if (want !== got) {
        rejected.push({ key, error: `ICU arguments differ: wanted {${want}}, got {${got}}` });
        continue;
      }
    } catch (e) {
      rejected.push({ key, error: e instanceof Error ? e.message : String(e) });
      continue;
    }
    accepted.push(key);
  }
  const ok = new Set(accepted);
  return {
    rows: rows.map((r) =>
      ok.has(r.key) ? { ...r, status: "returned" as const, updated: now } : r,
    ),
    accepted,
    rejected,
  };
}

/** After a restart: sent rows whose batch has no returned file go back to waiting. */
export function recover(
  rows: readonly Row[],
  returnedBatches: ReadonlySet<number>,
  now: string,
): { rows: Row[]; reset: number } {
  let reset = 0;
  const out = rows.map((r) => {
    if (r.status !== "sent" || (r.batch !== undefined && returnedBatches.has(r.batch))) return r;
    reset++;
    return { ...r, status: "waiting" as const, batch: undefined, updated: now };
  });
  return { rows: out, reset };
}

/** A person moves returned rows to checked, reviewed or approved; never backwards, never skipping a step. */
export function advance(
  rows: readonly Row[],
  keys: readonly string[],
  to: "checked" | "reviewed" | "approved",
  reviewer: string,
  now: string,
): { rows: Row[]; moved: number } {
  const want = new Set(keys);
  const from = STATUSES[STATUSES.indexOf(to) - 1];
  let moved = 0;
  const out = rows.map((r) => {
    if (!want.has(r.key) || r.status !== from) return r;
    moved++;
    return { ...r, status: to, reviewer: to === "checked" ? r.reviewer : reviewer, updated: now };
  });
  return { rows: out, moved };
}

export const report = (rows: readonly Row[]): Record<Status, number> => {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  for (const r of rows) counts[r.status]++;
  return counts;
};

// Tool limits: a tool that hit its limit is parked until its reset time; the next batch takes the other.
export type Limits = Partial<Record<Tool, string>>;
export const recordLimit = (limits: Limits, tool: Tool, resetAt: string): Limits => ({
  ...limits,
  [tool]: resetAt,
});

export type Pick = { tool: Tool } | { wait: string };

export function pickTool(
  limits: Limits,
  now: string,
  order: readonly Tool[] = ["codex", "chatgpt"],
): Pick {
  for (const tool of order) {
    const reset = limits[tool];
    if (!reset || reset <= now) return { tool };
  }
  const resets = order.map((t) => limits[t]).filter((v): v is string => Boolean(v));
  return { wait: resets.sort()[0] ?? now };
}
