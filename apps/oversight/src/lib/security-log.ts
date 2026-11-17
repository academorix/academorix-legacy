import type { SecurityAction, SecurityEvent } from "@academorix/oversight-api";

/*
 * The security log in words, with no React (the node test runs this file as it is): which actions are a
 * refusal or an ending that deserves a mark, which counts a sentence may name, and who did it. The log
 * holds ids, actions and words only; nothing here reads an address, a name of a child or a value.
 */

/** The actions that mark a problem (a refusal, a lock) and those that end something by a rule. */
const PROBLEM: ReadonlySet<SecurityAction> = new Set(["sign_in.failed", "sign_in.locked"]);
const ENDED: ReadonlySet<SecurityAction> = new Set(["session.ended_by_policy"]);

export type Mark = "problem" | "ended" | null;

export const markOf = (action: SecurityAction): Mark =>
  PROBLEM.has(action) ? "problem" : ENDED.has(action) ? "ended" : null;

/** The counts a sentence names, in a stable order, each a whole number above nothing. */
export function countsOf(counts: SecurityEvent["counts"]): { key: string; n: number }[] {
  return Object.entries(counts ?? {})
    .filter(([, n]) => Number.isFinite(n) && n > 0)
    .map(([key, n]) => ({ key, n: Math.trunc(n) }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export type Who =
  | { kind: "system" }
  | { kind: "you" }
  | { kind: "official"; id: string; role?: string };

/** Who did it: the provider or the clock (no actor), the person looking, or another official by id. */
export function whoOf(actor: SecurityEvent["actor"], me: string | null): Who {
  if (actor === null) return { kind: "system" };
  if (me !== null && actor.id === me) return { kind: "you" };
  return { kind: "official", id: actor.id, ...(actor.role ? { role: actor.role } : {}) };
}

/** The day of an event in the log's own clock (the instant's date part), for the day headings. */
export const dayOf = (at: string): string => at.slice(0, 10);

/** Groups events (already newest first) by day, keeping the server's order. */
export function groupByDay<T extends { at: string }>(
  events: readonly T[],
): { day: string; items: T[] }[] {
  const out: { day: string; items: T[] }[] = [];
  for (const e of events) {
    const d = dayOf(e.at);
    const last = out[out.length - 1];
    if (last && last.day === d) last.items.push(e);
    else out.push({ day: d, items: [e] });
  }
  return out;
}
