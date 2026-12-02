import {
  isOwedRow,
  REVIEW_KEYS,
  REVIEW_REQUESTER,
  type RequirementStatus,
  type ReviewKey,
} from "@academorix/domain";

import {
  DEFAULT_REQUESTER,
  isRequirementRequester,
  type RequirementKind,
  type RequirementRequester,
  type RequirementState,
} from "../functions/requirement-domain.function";

/*
 * The one requirements register (ACA-2586), pure. Three registers of academy readiness became one:
 *
 *   ACA-2165  the review items an academy owes before it goes live (tenancy `requirement_items`:
 *             trade licence, owner / coach identity, the signatory's authority letter, the SMS sender name)
 *   ACA-2444  the documents Ops asks an academy for, for a provider, the law or Academorix
 *             (`requirements`; the register itself)
 *   KYB       the academy's business verification case (`verification_cases`, organization)
 *
 * The register is `requirements`. Its identity is (academy, kind, requester): one CURRENT row each.
 * What it holds, and the status words the Requirements centre and the server gates read, are here.
 * No Encore runtime, no database: every rule is unit tested (register-domain.test.ts).
 */

// Literal unions are written out (Encore's parser reads wire types and can't index a `typeof` tuple).
export type RegisterKind =
  | "trade_licence"
  | "proof_of_address"
  | "background_check"
  | "sms_sender_letter"
  | "owner_identity"
  | "coach_identity"
  | "signatory_authority"
  | "sms_sender_name"
  | "business_verification";

export const REGISTER_KINDS: readonly RegisterKind[] = [
  "trade_licence",
  "proof_of_address",
  "background_check",
  "sms_sender_letter",
  "owner_identity",
  "coach_identity",
  "signatory_authority",
  "sms_sender_name",
  "business_verification",
];

export const isRegisterKind = (v: unknown): v is RegisterKind =>
  typeof v === "string" && (REGISTER_KINDS as readonly string[]).includes(v);

/** The four kinds ACA-2444 shipped with: the wire of `/verification/requirements*` keeps exactly these. */
export const isDocumentKind = (k: string): k is RequirementKind =>
  k === "trade_licence" ||
  k === "proof_of_address" ||
  k === "background_check" ||
  k === "sms_sender_letter";

/** The kinds ACA-2165 owed by key (an academy sends them for review itself): the tenancy review keys. */
export const isReviewKind = (k: string): k is ReviewKey =>
  (REVIEW_KEYS as readonly string[]).includes(k);

/** Who usually asks for each kind (a request to send it may name another requester). */
export const REGISTER_DEFAULT_REQUESTER: Readonly<Record<RegisterKind, RequirementRequester>> = {
  ...DEFAULT_REQUESTER,
  // The review keys at the requester the shared rule names (`REVIEW_REQUESTER`, @academorix/domain).
  ...REVIEW_REQUESTER,
  business_verification: "academorix",
};

export const registerRequesterOf = (
  kind: RegisterKind,
  requester?: string | null,
): RequirementRequester =>
  requester != null && isRequirementRequester(requester)
    ? requester
    : REGISTER_DEFAULT_REQUESTER[kind];

/**
 * Whether a row is what ACA-2165 listed as an item by key: its review kinds at their usual requester.
 * Anything else (a document someone else asked for, even of the same kind) is a request in the centre's
 * second list. One row, one place: nothing is counted in both.
 */
export const isOwedItem = (kind: RegisterKind, requester: RequirementRequester): boolean =>
  isOwedRow(kind, requester);

/** The register rows the Ops requirement queues never hold: the KYB row follows its case, which has its own review. */
export const isSystemKind = (kind: RegisterKind): boolean => kind === "business_verification";

/**
 * A kind whose reference is stored in full (a licence number: business data, revealed only through an
 * audited reveal) versus one kept only as its last four characters (an identity document's number).
 */
export const keepsFullReference = (kind: RegisterKind): boolean =>
  kind === "trade_licence" || kind === "proof_of_address" || kind === "background_check";

// --- status words ------------------------------------------------------------------------------------------

/**
 * The status the Requirements centre shows for a register state (the words ACA-2165 used):
 * asked → to do; submitted / escalated → in review (escalation is internal); reupload requested →
 * changes requested; rejected; approved → done.
 */
export function registerStatusOf(state: RequirementState): RequirementStatus {
  switch (state) {
    case "asked":
      return "todo";
    case "submitted":
    case "escalated":
      return "in_review";
    case "reupload_requested":
      return "changes_requested";
    case "rejected":
      return "rejected";
    case "approved":
      return "done";
  }
}

/** The register state an ACA-2165 item status becomes (migration). `todo` is the absence of a row. */
export function stateOfItemStatus(status: RequirementStatus): RequirementState | null {
  switch (status) {
    case "todo":
      return null;
    case "in_review":
      return "submitted";
    case "changes_requested":
      return "reupload_requested";
    case "rejected":
      return "rejected";
    case "done":
      return "approved";
  }
}

/** Case statuses (domain.ts `CaseStatus`) as text: the KYB case maps to a state without importing the wire type. */
export function kybRequirementState(caseStatus: string | null): RequirementState {
  switch (caseStatus) {
    case "verified":
      return "approved";
    case "rejected":
    case "expired":
    case "cancelled":
      return "rejected";
    case "submitted":
    case "needs_review":
      return "submitted";
    default:
      return "asked";
  }
}

// --- the move from tenancy (ACA-2165 items) ------------------------------------------------------------------

/** One history entry of a legacy item (tenancy `requirement_reviews`). */
export interface LegacyReview {
  id: string;
  attempt: number;
  action: "submitted" | "approve" | "ask_again" | "reject";
  actorUserId: string;
  reason: string | null;
  at: string;
}

/** One legacy item (tenancy `requirement_items`) as handed over, public ids and ISO times. */
export interface LegacyItem {
  /** `rqi_…`: the id platform/files knows the documents under, and the migration's idempotency key. */
  id: string;
  key: string;
  status: RequirementStatus;
  fileIds: string[];
  numberLast4: string | null;
  text: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  attempt: number;
  updatedAt: string;
  reviews: LegacyReview[];
}

/**
 * An item with nothing in it (no submission ever, no files, nothing typed) is the absence of a row,
 * not a requirement the register must hold: it is counted as skipped, never lost.
 */
export const isEmptyLegacyItem = (i: LegacyItem): boolean =>
  i.status === "todo" &&
  i.attempt === 0 &&
  i.fileIds.length === 0 &&
  i.numberLast4 == null &&
  i.text == null &&
  i.reviews.length === 0;

/** The register action a legacy trail entry becomes. */
export const LEGACY_ACTION: Readonly<
  Record<LegacyReview["action"], "submit" | "approve" | "request_reupload" | "reject">
> = {
  submitted: "submit",
  approve: "approve",
  ask_again: "request_reupload",
  reject: "reject",
};

export interface PlannedHistory {
  legacyId: string;
  actorUserId: string;
  actorKind: "academy" | "reviewer";
  action: "submit" | "approve" | "request_reupload" | "reject";
  attempt: number;
  /** What the academy read: the reviewer's words on a decision that needs a reason. */
  academyReason: string | null;
  stateBefore: RequirementState | null;
  stateAfter: RequirementState;
  at: string;
}

const STATE_AFTER: Readonly<Record<PlannedHistory["action"], RequirementState>> = {
  submit: "submitted",
  approve: "approved",
  request_reupload: "reupload_requested",
  reject: "rejected",
};

/** The history of a legacy item as register entries, oldest first, each with the state it left behind. */
export function planHistory(reviews: readonly LegacyReview[]): PlannedHistory[] {
  const ordered = [...reviews].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const out: PlannedHistory[] = [];
  let before: RequirementState | null = null;
  for (const r of ordered) {
    const action = LEGACY_ACTION[r.action];
    const after = STATE_AFTER[action];
    out.push({
      legacyId: r.id,
      actorUserId: r.actorUserId,
      actorKind: action === "submit" ? "academy" : "reviewer",
      action,
      attempt: r.attempt,
      academyReason: action === "approve" || action === "submit" ? null : r.reason,
      stateBefore: before,
      stateAfter: after,
      at: r.at,
    });
    before = after;
  }
  return out;
}

/** The register row a legacy item becomes (null for an empty one). */
export interface PlannedRow {
  legacyId: string;
  kind: ReviewKey;
  requester: RequirementRequester;
  state: RequirementState;
  fileIds: string[];
  numberLast4: string | null;
  text: string | null;
  attempt: number;
  sentBy: string | null;
  sentAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  academyReason: string | null;
  updatedAt: string;
  history: PlannedHistory[];
}

export type AdoptionPlan = { adopt: PlannedRow } | { skip: "empty" } | { refuse: "unknown_key" };

export function planAdoption(item: LegacyItem): AdoptionPlan {
  if (!isReviewKind(item.key)) return { refuse: "unknown_key" };
  if (isEmptyLegacyItem(item)) return { skip: "empty" };
  // A todo item that was submitted once and reset (an erased submitter) stays open for the academy: `asked`.
  const state = stateOfItemStatus(item.status) ?? "asked";
  const open = state === "reupload_requested" || state === "rejected";
  return {
    adopt: {
      legacyId: item.id,
      kind: item.key,
      requester: REGISTER_DEFAULT_REQUESTER[item.key],
      state,
      fileIds: item.fileIds,
      numberLast4: item.numberLast4,
      text: item.text,
      attempt: item.attempt,
      sentBy: item.submittedBy,
      sentAt: item.submittedAt,
      decidedBy: item.decidedBy,
      decidedAt: item.decidedAt,
      academyReason: open ? item.decisionReason : null,
      updatedAt: item.updatedAt,
      history: planHistory(item.reviews),
    },
  };
}

/**
 * Which of two rows of one identity is the current one after a migration: the later `updatedAt`; a tie
 * goes to the migrated row (the gating path ACA-2165 wrote). The loser stays as history.
 */
export function migratedRowWins(migratedUpdatedAt: string, existingUpdatedAt: string): boolean {
  return migratedUpdatedAt >= existingUpdatedAt;
}

// --- before / after counts (no requirement lost, nothing counted twice) -------------------------------------

export interface LegacyRegisters {
  /** Every ACA-2165 item row, as the tenancy service held them, with its academy. */
  tenancyItems: readonly (LegacyItem & { tenantId: string })[];
  /** Every ACA-2444 requirement row: its academy, kind and requester. */
  documents: readonly {
    id: string;
    tenantId: string;
    kind: RequirementKind;
    requester: RequirementRequester;
  }[];
  /** Every academy's newest KYB case id. */
  kybCases: readonly { caseId: string; tenantId: string }[];
}

export interface RegisterRowFacts {
  id: string;
  tenantId: string;
  kind: RegisterKind;
  requester: RequirementRequester;
  isCurrent: boolean;
  legacySource: "tenancy_item" | "kyb" | null;
  legacyId: string | null;
}

export interface RegisterReconciliation {
  /** What the three legacy registers held, counted as rows. */
  before: { tenancyItems: number; documents: number; kybCases: number; rows: number };
  /** What the register holds: every row, and the current ones (what gates and the centre count). */
  after: { rows: number; current: number; skippedEmpty: number };
  /** Legacy rows with no register row (and not skipped as empty): a requirement lost. */
  lost: string[];
  /** Register rows beyond the legacy ones: nothing may appear from nowhere. */
  unexpected: string[];
  /** (academy, kind, requester) identities with more than one current row: a double count. */
  doubleCounted: string[];
  /** The register's current rows against the distinct legacy identities: they must be equal. */
  currentMatchesIdentities: boolean;
  balanced: boolean;
}

const identity = (tenantId: string, kind: string, requester: string): string =>
  `${tenantId}|${kind}|${requester}`;

/**
 * The before / after count test: every legacy row is in the register exactly once (or skipped as an
 * empty ACA-2165 item), no identity has two current rows, and the current rows are exactly the
 * distinct legacy identities. Pure: the integration test and the migration's ops read both call it.
 */
export function reconcileRegister(
  legacy: LegacyRegisters,
  register: readonly RegisterRowFacts[],
): RegisterReconciliation {
  const skippedEmpty = legacy.tenancyItems.filter(isEmptyLegacyItem);
  const adoptable = legacy.tenancyItems.filter((i) => !isEmptyLegacyItem(i));

  const bySource = new Map<string, RegisterRowFacts>();
  const documentRows = new Map<string, RegisterRowFacts>();
  for (const r of register) {
    if (r.legacySource && r.legacyId) bySource.set(`${r.legacySource}|${r.legacyId}`, r);
    else documentRows.set(r.id, r);
  }

  const lost: string[] = [];
  for (const i of adoptable)
    if (!bySource.has(`tenancy_item|${i.id}`)) lost.push(`tenancy_item:${i.id}`);
  for (const d of legacy.documents) if (!documentRows.has(d.id)) lost.push(`document:${d.id}`);
  for (const k of legacy.kybCases)
    if (!bySource.has(`kyb|${k.caseId}`)) lost.push(`kyb:${k.caseId}`);

  const expectedIds = new Set<string>([
    ...adoptable.map((i) => `tenancy_item|${i.id}`),
    ...legacy.kybCases.map((k) => `kyb|${k.caseId}`),
  ]);
  const unexpected: string[] = [];
  for (const [key, r] of bySource)
    if (!expectedIds.has(key)) unexpected.push(`${r.legacySource}:${r.legacyId}`);
  const documentIds = new Set(legacy.documents.map((d) => d.id));
  for (const r of documentRows.values()) if (!documentIds.has(r.id)) unexpected.push(`row:${r.id}`);

  const currentByIdentity = new Map<string, number>();
  for (const r of register)
    if (r.isCurrent) {
      const key = identity(r.tenantId, r.kind, r.requester);
      currentByIdentity.set(key, (currentByIdentity.get(key) ?? 0) + 1);
    }
  const doubleCounted = [...currentByIdentity].filter(([, n]) => n > 1).map(([k]) => k);

  const identities = new Set<string>();
  for (const i of adoptable) {
    const plan = planAdoption(i);
    if ("adopt" in plan)
      identities.add(identity(i.tenantId, plan.adopt.kind, plan.adopt.requester));
  }
  for (const d of legacy.documents) identities.add(identity(d.tenantId, d.kind, d.requester));
  for (const k of legacy.kybCases)
    identities.add(
      identity(
        k.tenantId,
        "business_verification",
        REGISTER_DEFAULT_REQUESTER.business_verification,
      ),
    );

  const current = register.filter((r) => r.isCurrent).length;
  const currentMatchesIdentities = current === identities.size;
  const before = {
    tenancyItems: legacy.tenancyItems.length,
    documents: legacy.documents.length,
    kybCases: legacy.kybCases.length,
    rows: legacy.tenancyItems.length + legacy.documents.length + legacy.kybCases.length,
  };
  return {
    before,
    after: { rows: register.length, current, skippedEmpty: skippedEmpty.length },
    lost,
    unexpected,
    doubleCounted,
    currentMatchesIdentities,
    balanced:
      lost.length === 0 &&
      unexpected.length === 0 &&
      doubleCounted.length === 0 &&
      currentMatchesIdentities &&
      register.length + skippedEmpty.length === before.rows,
  };
}
