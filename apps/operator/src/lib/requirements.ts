import type { ReviewQueueItem } from "@academorix/api";

/*
 * The Ops requirement reviews board (R1-108e), pure: what each academy still needs a person to
 * look at, gathered from reads the console already has, one section per kind:
 *   identity      verification cases a provider handed to a human (the reviewers' queue);
 *   country       the academy's country disagrees with the one on its billing (review flag);
 *   safeguarding  open safeguarding cases and nobody on the lead rota (a yes or no, never a case).
 * Academy ids, names and counts only. The identity kind is the roster's reviewers' read: for an
 * operator who is not one the section is simply left out (`cases` null), the others still show.
 */

export const REQUIREMENT_KINDS = ["identity", "country", "safeguarding"] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

export interface RequirementTenant {
  id: string;
  name: string;
  noSafeguardingLead?: boolean | null;
}

export interface RequirementSubscription {
  tenantId: string;
  reviewFlag?: string | null;
}

export interface RequirementRow {
  kind: RequirementKind;
  tenantId: string;
  /** The academy's name, or its id when the academy list does not hold it. */
  name: string;
  /** Identity: open cases and how many were escalated; other kinds: 1 and 0. */
  cases: number;
  escalated: number;
  /** Identity: the oldest open case's time; else null. */
  since: string | null;
}

export interface RequirementSection {
  kind: RequirementKind;
  /** False when this operator cannot read the kind (identity without the reviewer role). */
  available: boolean;
  rows: RequirementRow[];
}

const time = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Infinity;
};

export function requirementReviews(input: {
  tenants: readonly RequirementTenant[];
  subscriptions: readonly RequirementSubscription[];
  /** The review queue's cases; null when this operator may not read it. */
  cases: readonly ReviewQueueItem[] | null;
}): RequirementSection[] {
  const names = new Map(input.tenants.map((t) => [t.id, t.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const byName = (a: RequirementRow, b: RequirementRow) => a.name.localeCompare(b.name);

  // Identity: one row per academy, the oldest waiting first.
  const identity = new Map<string, RequirementRow>();
  for (const c of input.cases ?? []) {
    const row = identity.get(c.tenantId) ?? {
      kind: "identity" as const,
      tenantId: c.tenantId,
      name: nameOf(c.tenantId),
      cases: 0,
      escalated: 0,
      since: null,
    };
    row.cases++;
    if (c.escalated) row.escalated++;
    if (row.since === null || time(c.createdAt) < time(row.since)) row.since = c.createdAt;
    identity.set(c.tenantId, row);
  }

  const one = (kind: RequirementKind, tenantId: string): RequirementRow => ({
    kind,
    tenantId,
    name: nameOf(tenantId),
    cases: 1,
    escalated: 0,
    since: null,
  });

  return [
    {
      kind: "identity",
      available: input.cases !== null,
      rows: [...identity.values()].sort(
        (a, b) => time(a.since ?? "") - time(b.since ?? "") || byName(a, b),
      ),
    },
    {
      kind: "country",
      available: true,
      rows: input.subscriptions
        .filter((s) => s.reviewFlag === "country_mismatch")
        .map((s) => one("country", s.tenantId))
        .sort(byName),
    },
    {
      kind: "safeguarding",
      available: true,
      rows: input.tenants
        .filter((t) => t.noSafeguardingLead === true)
        .map((t) => one("safeguarding", t.id))
        .sort(byName),
    },
  ];
}
