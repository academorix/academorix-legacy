import type { ArrivalRow, ReceptionSession } from "@academorix/api";

/*
 * Reception board (R1-50): the pure rules behind the arrivals board. Which people a search keeps,
 * what the desk may do for one person, what a check-in costs (and so how it is confirmed), and
 * how a pickup is worded. Plain data in, plain data out, so the rules are tested without React.
 * The server still decides who may check in and who may collect: nothing here widens that.
 */

/** Lowercase, no accents, single spaces: "Zoë  Al-Nuaimi" and "zoe al-nuaimi" are the same text. */
export function foldText(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Every word typed must start a word of the name or sit inside it ("al nu" finds "Zoe Al-Nuaimi"). */
export function matchesPerson(name: string, query: string): boolean {
  const words = foldText(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const folded = foldText(name);
  return words.every((w) => folded.includes(w));
}

/**
 * The board narrowed to what was typed. A session whose title or team matches stays whole; any
 * other keeps only the athletes who match; a session left with nobody drops out. An empty query
 * returns the sessions untouched (same objects).
 */
export function filterSessions(
  sessions: readonly ReceptionSession[],
  query: string,
): readonly ReceptionSession[] {
  if (!foldText(query)) return sessions;
  const out: ReceptionSession[] = [];
  for (const s of sessions) {
    if (matchesPerson(`${s.title} ${s.teamName}`, query)) {
      out.push(s);
      continue;
    }
    const arrivals = s.arrivals.filter((a) => matchesPerson(a.name, query));
    if (arrivals.length) out.push({ ...s, arrivals });
  }
  return out;
}

/** How many athletes the narrowed board shows (for the "N found" line). */
export function foundCount(sessions: readonly ReceptionSession[]): number {
  return sessions.reduce((n, s) => n + s.arrivals.length, 0);
}

const AT_VENUE: readonly ArrivalRow["state"][] = ["arrived", "checked_in", "in_session", "done"];

/** What the desk can do for one athlete in one session. */
export interface RowPlan {
  markArrived: boolean;
  checkIn: boolean;
  pickup: boolean;
}

export function rowPlan(row: Pick<ArrivalRow, "state">, canCheckIn: boolean): RowPlan {
  return {
    markArrived: canCheckIn && row.state === "expected",
    checkIn: canCheckIn && (row.state === "expected" || row.state === "arrived"),
    pickup: canCheckIn && AT_VENUE.includes(row.state),
  };
}

/**
 * "Check in all": the athletes already marked arrived when there are any, otherwise everyone
 * still expected. `ids` is empty when there is nobody to check in.
 */
export function bulkCheckIn(arrivals: readonly Pick<ArrivalRow, "athleteId" | "state">[]): {
  basis: "arrived" | "expected";
  ids: readonly string[];
} {
  const waiting = arrivals.filter((a) => a.state === "arrived");
  if (waiting.length) return { basis: "arrived", ids: waiting.map((a) => a.athleteId) };
  return {
    basis: "expected",
    ids: arrivals.filter((a) => a.state === "expected").map((a) => a.athleteId),
  };
}

/**
 * What a check-in costs. One athlete is free (the desk marks them, the timeline shows it). A
 * group is confirmed in place and names how many people it reaches, because it writes the same
 * line on every guardian-visible timeline at once and has no undo.
 */
export function checkInCost(count: number): "free" | "people" {
  return count > 1 ? "people" : "free";
}

/** The pickup line under a name: the words the desk reads before anyone is released. */
export type PickupStance =
  | "not_here" // not at the venue yet, or already collected: no pickup to check
  | "waiting" // the session is over and the child is waiting
  | "ready" // at the venue; collectors are on the list
  | "no_collectors"; // at the venue and nobody is on the list: ask for a code or the lead

export function pickupStance(row: Pick<ArrivalRow, "state" | "pickupList">): PickupStance {
  if (!AT_VENUE.includes(row.state)) return "not_here";
  if (row.pickupList.length === 0) return "no_collectors";
  return row.state === "done" ? "waiting" : "ready";
}

/** Whether a stance needs the desk's eyes now (drawn as a notice, not a quiet line). */
export function pickupNeedsAttention(s: PickupStance): boolean {
  return s === "waiting" || s === "no_collectors";
}

/** Attention order of the board's phases and the "waiting for pickup" count across a session. */
export function waitingForPickup(arrivals: readonly Pick<ArrivalRow, "state">[]): number {
  return arrivals.filter((a) => a.state === "done").length;
}

/** A pickup result as the sheet draws it: a blocked pickup is always an alert. */
export function pickupResultKind(r: { outcome: "released" | "blocked"; alerted: boolean }): {
  kind: "success" | "danger";
  alerted: boolean;
} {
  return r.outcome === "released"
    ? { kind: "success", alerted: false }
    : { kind: "danger", alerted: r.alerted };
}

// --- bands and cards ---------------------------------------------------------------------------

export interface CredentialLike {
  status: "issued" | "active" | "lost" | "revoked" | "replaced";
}

/** Counts for the strip above the credentials list. Lost bands are the ones that need a look. */
export function credentialCounts(rows: readonly CredentialLike[]): {
  active: number;
  issued: number;
  lost: number;
  total: number;
} {
  const n = (s: CredentialLike["status"]) => rows.filter((c) => c.status === s).length;
  return { active: n("active"), issued: n("issued"), lost: n("lost"), total: rows.length };
}
