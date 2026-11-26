import type { ReviewQueueItem } from "@academorix/api";

/*
 * The Ops requirement reviews board (R1-108e, board OpsRequirements), pure: one queue of what
 * academies sent that waits for a person, oldest first, gathered from reads the console has:
 *   identity      a verification case a provider handed to a human (the reviewers' queue);
 *   country       the academy's country disagrees with the one on its billing (review flag);
 *   safeguarding  open safeguarding cases and nobody on the lead rota (a yes or no, never a case).
 * Academy ids, names, codes and times only. The identity kind is the roster's reviewers' read:
 * for an operator who is not one it is left out (`cases` null) and the other kinds still show.
 */

export const REQUIREMENT_KINDS = ["identity", "country", "safeguarding"] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

/** Who asked for the requirement: a provider, Academorix itself, or the academy's safety duty. */
export type RequirementSource = "provider" | "academorix" | "safety";

/** Where a row stands: waiting inside the target, past it, or sent to a senior reviewer. */
export type RequirementState = "waiting" | "overdue" | "escalated";

/** The views of the queue (the board's tabs). */
export const REQUIREMENT_VIEWS = ["all", "waiting", "overdue", "escalated"] as const;
export type RequirementView = (typeof REQUIREMENT_VIEWS)[number];

/** The review target: a requirement waits at most one day for a person. */
export const REVIEW_TARGET_MS = 24 * 60 * 60 * 1000;

/** Identity purposes that are a safety duty (vetting the people who work with children). */
const SAFETY_PURPOSES: ReadonlySet<string> = new Set(["staff_onboarding"]);

export interface RequirementTenant {
  id: string;
  name: string;
  noSafeguardingLead?: boolean | null;
}

export interface RequirementSubscription {
  tenantId: string;
  name?: string | null;
  reviewFlag?: string | null;
  reviewNote?: string | null;
}

export interface RequirementItem {
  /** Stable row id: `identity:<case>`, `country:<academy>`, `safeguarding:<academy>`. */
  key: string;
  kind: RequirementKind;
  tenantId: string;
  /** The academy's name, or its id when no read holds it. */
  name: string;
  source: RequirementSource;
  /** Identity: the case id and its purpose code; null for the other kinds. */
  caseId: string | null;
  purpose: string | null;
  /** Country: the guard's note for the review dialog; null otherwise. */
  note: string | null;
  /** When it started waiting for a person; null when no read records it. */
  since: string | null;
  state: RequirementState;
}

export interface RequirementCounts {
  queue: number;
  waiting: number;
  overdue: number;
  escalated: number;
}

export interface RequirementBoard {
  items: RequirementItem[];
  counts: RequirementCounts;
  /** False when this operator may not read the identity queue. */
  identityAvailable: boolean;
}

const time = (iso: string | null) => {
  if (iso === null) return Infinity;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Infinity;
};

/** Oldest first; on the same wait, safety first; then by academy name and key (stable). */
export function compareRequirements(a: RequirementItem, b: RequirementItem): number {
  const ta = time(a.since);
  const tb = time(b.since);
  if (ta !== tb) return ta < tb ? -1 : 1;
  const sa = a.source === "safety" ? 0 : 1;
  const sb = b.source === "safety" ? 0 : 1;
  return sa - sb || a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
}

export function requirementState(
  since: string | null,
  escalated: boolean,
  now: number,
): RequirementState {
  if (escalated) return "escalated";
  const t = time(since);
  return t !== Infinity && now - t > REVIEW_TARGET_MS ? "overdue" : "waiting";
}

export function requirementBoard(input: {
  tenants: readonly RequirementTenant[];
  subscriptions: readonly RequirementSubscription[];
  /** The review queue's cases; null when this operator may not read it. */
  cases: readonly ReviewQueueItem[] | null;
  now: number;
}): RequirementBoard {
  const names = new Map<string, string>();
  for (const s of input.subscriptions) if (s.name) names.set(s.tenantId, s.name);
  for (const t of input.tenants) names.set(t.id, t.name);
  const nameOf = (id: string) => names.get(id) ?? id;

  const items: RequirementItem[] = [];
  for (const c of input.cases ?? []) {
    // A case waits for a person from its last change (the move into review).
    const since = c.updatedAt || c.createdAt;
    items.push({
      key: `identity:${c.id}`,
      kind: "identity",
      tenantId: c.tenantId,
      name: nameOf(c.tenantId),
      source: SAFETY_PURPOSES.has(c.purpose) ? "safety" : "provider",
      caseId: c.id,
      purpose: c.purpose,
      note: null,
      since,
      state: requirementState(since, c.escalated, input.now),
    });
  }
  const flagged = new Set<string>();
  for (const s of input.subscriptions) {
    if (s.reviewFlag !== "country_mismatch" || flagged.has(s.tenantId)) continue;
    flagged.add(s.tenantId);
    items.push({
      key: `country:${s.tenantId}`,
      kind: "country",
      tenantId: s.tenantId,
      name: nameOf(s.tenantId),
      source: "academorix",
      caseId: null,
      purpose: null,
      note: s.reviewNote ?? null,
      since: null,
      state: "waiting",
    });
  }
  for (const t of input.tenants) {
    if (t.noSafeguardingLead !== true) continue;
    items.push({
      key: `safeguarding:${t.id}`,
      kind: "safeguarding",
      tenantId: t.id,
      name: nameOf(t.id),
      source: "safety",
      caseId: null,
      purpose: null,
      note: null,
      since: null,
      state: "waiting",
    });
  }
  items.sort(compareRequirements);

  const counts: RequirementCounts = { queue: items.length, waiting: 0, overdue: 0, escalated: 0 };
  for (const i of items) counts[i.state]++;
  return { items, counts, identityAvailable: input.cases !== null };
}

/** The rows of one view (tab) of the board, in the board's order. */
export function requirementView(
  items: readonly RequirementItem[],
  view: RequirementView,
): RequirementItem[] {
  return view === "all" ? [...items] : items.filter((i) => i.state === view);
}
