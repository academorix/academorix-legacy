import type {
  RequirementDocumentKind,
  RequirementQueueItem,
  RequirementRequester,
  ReviewQueueItem,
} from "@academorix/api";

/*
 * The Ops requirement reviews board (R1-108e, board OpsRequirements), pure: one queue of what
 * academies sent that waits for a person, oldest first, gathered from reads the console has:
 *   identity      a verification case a provider handed to a human (the reviewers' queue);
 *   document      a document from the academy requirement register (trade licence, proof of
 *                 address, background check, sender name letter) waiting for a reviewer (ACA-2444);
 *   country       the academy's country disagrees with the one on its billing (review flag);
 *   safeguarding  open safeguarding cases and nobody on the lead rota (a yes or no, never a case);
 *   stripe        what Stripe Connect still has "currently due" on the academy's connected account,
 *                 one row per group of Stripe's requirement keys (names only, never a value).
 * Academy ids, names, codes and times only (a document's reference stays masked, never here). The
 * identity and document kinds are the roster's reviewers' reads: for an operator who is not one
 * they are left out (`cases` / `documents` null) and the other kinds still show.
 */

export const REQUIREMENT_KINDS = [
  "identity",
  "document",
  "country",
  "safeguarding",
  "stripe",
] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

/**
 * Who asked for the requirement: a provider, Stripe, Academorix itself, the academy's safety duty,
 * or the telecom regulator (a sender name letter).
 */
export type RequirementSource = "provider" | "stripe" | "academorix" | "safety" | "regulator";

/** The board's source for a register document's requester. */
const DOCUMENT_SOURCE: Record<RequirementRequester, RequirementSource> = {
  stripe: "stripe",
  telecom_regulator: "regulator",
  safety: "safety",
  academorix: "academorix",
};

/**
 * Stripe's "currently due" keys grouped the way a reviewer reads them (the board's "Proof of business
 * address · Stripe"), in the order the rows of one academy show. Stripe adds keys over time: anything
 * not recognised lands in `other`, so nothing it asks for is hidden.
 */
export const STRIPE_GROUPS = [
  "document",
  "address",
  "company",
  "people",
  "profile",
  "bank",
  "terms",
  "other",
] as const;
export type StripeGroup = (typeof STRIPE_GROUPS)[number];

const PEOPLE =
  /^(representative|individual|owners|directors|executives|person_[^.]+|relationship)(\.|$)/;

/** The group of one Stripe requirement key (`external_account`, `company.address.city` …). */
export function stripeGroup(key: string): StripeGroup {
  if (key === "external_account" || key.startsWith("external_account.")) return "bank";
  if (key.startsWith("tos_acceptance.")) return "terms";
  if (
    key.startsWith("documents.") ||
    key.includes(".verification.document") ||
    key.includes(".verification.additional_document")
  )
    return "document";
  if (
    key.includes(".address.") ||
    key.includes(".address_kana.") ||
    key.includes(".address_kanji.")
  )
    return "address";
  if (key.startsWith("business_profile.") || key === "business_type") return "profile";
  if (key.startsWith("company.")) return "company";
  if (PEOPLE.test(key)) return "people";
  return "other";
}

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

/** One academy's Stripe Connect state as the Payments read gives it (keys only, no value). */
export interface RequirementPayments {
  tenantId: string;
  name?: string | null;
  currentlyDue: readonly string[];
  connectUpdatedAt?: string | null;
  /** False when the academy's payments could not be read (its row is then skipped). */
  available?: boolean;
}

export interface RequirementItem {
  /**
   * Stable row id: `identity:<case>`, `country:<academy>`, `safeguarding:<academy>`,
   * `stripe:<academy>:<group>`.
   */
  key: string;
  kind: RequirementKind;
  tenantId: string;
  /** The academy's name, or its id when no read holds it. */
  name: string;
  source: RequirementSource;
  /** Identity: the case id and its purpose code; null for the other kinds. */
  caseId: string | null;
  purpose: string | null;
  /** Document: the requirement id, its document kind and who asked; null for the other kinds. */
  requirementId: string | null;
  document: RequirementDocumentKind | null;
  requester: RequirementRequester | null;
  /** Country: the guard's note for the review dialog; null otherwise. */
  note: string | null;
  /** Stripe: the group and Stripe's requirement keys in it; null and empty for the other kinds. */
  group: StripeGroup | null;
  due: string[];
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
  /** False when this operator may not read the document queue (or it failed). */
  documentsAvailable: boolean;
  /** False when the Payments read (Stripe's due items) could not be loaded. */
  stripeAvailable: boolean;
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
  /** The requirement register's queue (documents waiting); null when not readable; left out: none. */
  documents?: readonly RequirementQueueItem[] | null;
  /** Each academy's Stripe Connect due keys; null when the read failed; left out: none. */
  payments?: readonly RequirementPayments[] | null;
  now: number;
}): RequirementBoard {
  const names = new Map<string, string>();
  for (const p of input.payments ?? []) if (p.name) names.set(p.tenantId, p.name);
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
      requirementId: null,
      document: null,
      requester: null,
      note: null,
      group: null,
      due: [],
      since,
      state: requirementState(since, c.escalated, input.now),
    });
  }
  for (const d of input.documents ?? []) {
    // A document waits for a person from when the academy sent it (its last change otherwise).
    const since = d.sentAt ?? d.updatedAt;
    items.push({
      key: `document:${d.id}`,
      kind: "document",
      tenantId: d.tenantId,
      name: nameOf(d.tenantId),
      source: DOCUMENT_SOURCE[d.requester],
      caseId: null,
      purpose: null,
      requirementId: d.id,
      document: d.kind,
      requester: d.requester,
      note: null,
      group: null,
      due: [],
      since,
      state: requirementState(since, d.escalated || d.state === "escalated", input.now),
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
      requirementId: null,
      document: null,
      requester: null,
      note: s.reviewNote ?? null,
      group: null,
      due: [],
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
      requirementId: null,
      document: null,
      requester: null,
      note: null,
      group: null,
      due: [],
      since: null,
      state: "waiting",
    });
  }
  const seen = new Set<string>();
  for (const p of input.payments ?? []) {
    if (p.available === false || seen.has(p.tenantId) || p.currentlyDue.length === 0) continue;
    seen.add(p.tenantId);
    const groups = new Map<StripeGroup, string[]>();
    for (const key of p.currentlyDue) {
      const g = stripeGroup(key);
      groups.set(g, [...(groups.get(g) ?? []), key]);
    }
    // The due list is as of the account's last change: that is when these started waiting.
    const since = p.connectUpdatedAt ?? null;
    for (const group of STRIPE_GROUPS) {
      const due = groups.get(group);
      if (!due) continue;
      items.push({
        key: `stripe:${p.tenantId}:${group}`,
        kind: "stripe",
        tenantId: p.tenantId,
        name: nameOf(p.tenantId),
        source: "stripe",
        caseId: null,
        purpose: null,
        requirementId: null,
        document: null,
        requester: null,
        note: null,
        group,
        due,
        since,
        state: requirementState(since, false, input.now),
      });
    }
  }
  items.sort(compareRequirements);

  const counts: RequirementCounts = { queue: items.length, waiting: 0, overdue: 0, escalated: 0 };
  for (const i of items) counts[i.state]++;
  return {
    items,
    counts,
    identityAvailable: input.cases !== null,
    documentsAvailable: input.documents !== null,
    stripeAvailable: input.payments !== null,
  };
}

/** The rows of one view (tab) of the board, in the board's order. */
export function requirementView(
  items: readonly RequirementItem[],
  view: RequirementView,
): RequirementItem[] {
  return view === "all" ? [...items] : items.filter((i) => i.state === view);
}
