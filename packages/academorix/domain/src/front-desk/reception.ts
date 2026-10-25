/**
 * Front desk (M9) — today's reception board and walk-in lookup.
 *
 * The desk reuses guardian safety's session timeline (Arrived → Checked in → … → Picked
 * up): it records the first two stages at the door and never starts or ends a session
 * (that's the coach's call, with the ratio check). Pickup at the desk goes through the
 * same pickup rules as the gate.
 */
import type { SessionStage } from "../safety/timeline";

/** The stages the desk may record. */
export const DESK_STAGES = ["arrived", "checked_in"] as const satisfies readonly SessionStage[];
export type DeskStage = (typeof DESK_STAGES)[number];
export const isDeskStage = (s: string): s is DeskStage =>
  (DESK_STAGES as readonly string[]).includes(s);

/** One athlete's state on the board. */
export type ArrivalState =
  | "expected"
  | "not_coming"
  | "arrived"
  | "checked_in"
  | "in_session"
  | "done"
  | "picked_up";

export function arrivalState(stage: SessionStage | null, declined: boolean): ArrivalState {
  switch (stage) {
    case null:
      return declined ? "not_coming" : "expected";
    case "arrived":
      return "arrived";
    case "checked_in":
      return "checked_in";
    case "running":
      return "in_session";
    case "ended":
      return "done";
    case "picked_up":
      return "picked_up";
  }
}

export const ARRIVAL_STATE_LABELS: Record<ArrivalState, string> = {
  expected: "Expected",
  not_coming: "Not coming",
  arrived: "Arrived",
  checked_in: "Checked in",
  in_session: "In session",
  done: "Waiting for pickup",
  picked_up: "Picked up",
};

export interface ArrivalCounts {
  expected: number;
  here: number;
  notComing: number;
  pickedUp: number;
  total: number;
}

export function countArrivals(states: readonly ArrivalState[]): ArrivalCounts {
  const c = { expected: 0, here: 0, notComing: 0, pickedUp: 0, total: states.length };
  for (const s of states) {
    if (s === "expected") c.expected++;
    else if (s === "not_coming") c.notComing++;
    else if (s === "picked_up") c.pickedUp++;
    else c.here++;
  }
  return c;
}

/** Session phase relative to now, for the board's grouping. */
export type SessionPhase = "upcoming" | "arriving" | "live" | "finished";

/** Doors open this long before a session (or its meet time). */
export const ARRIVAL_WINDOW_MINUTES = 45;

export function sessionPhase(
  s: { startsAt: string; endsAt: string; meetAt: string | null },
  now: Date,
): SessionPhase {
  const t = now.getTime();
  const open = new Date(s.meetAt ?? s.startsAt).getTime() - ARRIVAL_WINDOW_MINUTES * 60_000;
  if (t < open) return "upcoming";
  if (t < new Date(s.startsAt).getTime()) return "arriving";
  if (t < new Date(s.endsAt).getTime()) return "live";
  return "finished";
}

// --- walk-in lookup ---------------------------------------------------------------------

export interface LookupCandidate {
  id: string;
  kind: "athlete" | "guardian";
  name: string;
  /** Extra searchable strings: team names, children's names, email. */
  terms: readonly string[];
  /** Last digits of a phone number — typing "4417" finds the family. */
  phoneDigits: string | null;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9؀-ۿ@. ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * 0 = no match. Name prefix beats name substring beats another term; a phone query (4+
 * digits) matches the end of the number only — the desk never browses by phone.
 */
export function walkInScore(c: LookupCandidate, query: string): number {
  const q = norm(query);
  if (q.length < 2) return 0;
  const digits = query.replace(/\D/g, "");
  if (digits.length >= 4 && digits.length === query.replace(/[\s+-]/g, "").length)
    return c.phoneDigits?.endsWith(digits) ? 90 : 0;
  const name = norm(c.name);
  const words = name.split(" ");
  const tokens = q.split(" ");
  if (name.startsWith(q)) return 100;
  if (tokens.every((t) => words.some((w) => w.startsWith(t)))) return 80;
  if (name.includes(q)) return 60;
  if (c.terms.some((t) => norm(t).includes(q))) return 40;
  return 0;
}

export function walkInLookup<C extends LookupCandidate>(
  candidates: readonly C[],
  query: string,
  limit = 12,
): C[] {
  return candidates
    .map((c) => ({ c, s: walkInScore(c, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name))
    .slice(0, limit)
    .map((x) => x.c);
}

// --- the desk's branch filter (spec 057 V.28) ------------------------------------------------

export interface DeskBranch {
  id: string;
  name: string;
}

/** The branches on a reception board, by name. A session above any branch is left out. */
export function deskBranches(
  sessions: readonly { branchId: string | null; branchName: string }[],
): DeskBranch[] {
  const out = new Map<string, string>();
  for (const s of sessions)
    if (s.branchId && !out.has(s.branchId)) out.set(s.branchId, s.branchName);
  return [...out]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * The branch the desk opens on: the member's `frontDesk.defaultBranch` when it is on the board,
 * else the first one ("" or a branch with nothing today). Null — show every session — when the
 * board has fewer than two branches, so there is nothing to choose between. The board only ever
 * carries sessions inside the caller's grants, so the first branch on it is a granted one.
 */
export function deskOpeningBranch(
  branches: readonly DeskBranch[],
  preferred: unknown,
): string | null {
  if (branches.length < 2) return null;
  return branches.find((b) => b.id === preferred)?.id ?? branches[0]!.id;
}

/**
 * The branch the board shows: the member's pick (null = every branch) while it is still on the
 * board; before they pick (undefined), or once it's gone, the opening branch.
 */
export function deskBranchShown(
  branches: readonly DeskBranch[],
  picked: string | null | undefined,
  preferred: unknown,
): string | null {
  if (picked === null) return null;
  if (picked !== undefined && branches.some((b) => b.id === picked)) return picked;
  return deskOpeningBranch(branches, preferred);
}
