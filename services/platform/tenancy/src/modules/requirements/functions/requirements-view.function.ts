import {
  isOwedRow,
  AGREEMENT_KINDS,
  LEGAL_LOCALES,
  LEGAL_REGISTRY,
  agreementStanding,
  documentsInForce,
  gateGroupOf,
  goLiveGate,
  isSha256,
  isVerified,
  maskedLast4,
  requirementRows,
  satisfyingAcceptance,
  requirementsKindOf,
  type AcceptanceAuthority,
  type AcceptanceMethod,
  type AgreementKind,
  type GateGroup,
  type GoLiveGate,
  type LegalLocale,
  type LegalRegistry,
  type RequirementKey,
  type RequirementRow,
  type RequirementSource,
  type RequirementItemState,
  type RequirementStatus,
  type RequirementsKind,
  type ReviewKey,
} from "@academorix/domain";

/*
 * The requirements page as one pure function (ACA-2165): the stored review items, the recorded
 * acceptances and the facts other services answer go in; the list, the agreements, the go-live
 * gate and the coach verification come out. No database, no Encore: `requirements.ts` gathers
 * the inputs, readiness uses the same rows through `requirementStatesOf`, and this file's tests
 * run without a service. Nothing here reads a document, a number or a reason's meaning: ids,
 * words, counts and the last four characters of a number are all it ever holds.
 */

// --- the founding agreement (platform settings) ------------------------------------------------------

/** The founding agreement's version, hash and link, as the owner set them (`legal.foundingAgreement.*`). */
export interface FoundingAgreementDoc {
  version: string;
  sha256: string;
  path: string;
}

/**
 * The three settings as one document, or null while any is missing or malformed: an academy can sign
 * the order form only against a version, a hash and a page that all exist.
 */
export function foundingAgreementDoc(raw: {
  version?: unknown;
  sha256?: unknown;
  path?: unknown;
}): FoundingAgreementDoc | null {
  const version = typeof raw.version === "string" ? raw.version.trim() : "";
  const sha256 = typeof raw.sha256 === "string" ? raw.sha256.trim() : "";
  const path = typeof raw.path === "string" ? raw.path.trim() : "";
  if (!version || version.length > 40 || /\s/.test(version)) return null;
  if (!isSha256(sha256)) return null;
  if (!/^(\/[A-Za-z0-9._~\-/]*|https:\/\/[^\s]+)$/.test(path)) return null;
  return { version, sha256, path };
}

// --- agreements ------------------------------------------------------------------------------------------

/** One displayed document: the hash covers exactly the text the signer saw in this locale. */
export interface AgreementDocumentWire {
  locale: LegalLocale;
  sha256: string;
  /** The public page that shows the text. */
  path: string;
}

/**
 * The version an agreement is accepted at now, and the documents of that version; null = cannot be
 * accepted. `registry` is the in-repo version in force (T16: a new version is put in force there).
 */
export function currentAgreement(
  kind: AgreementKind,
  founding: FoundingAgreementDoc | null,
  registry: LegalRegistry = LEGAL_REGISTRY,
): { version: string; documents: AgreementDocumentWire[] } | null {
  if (kind === "founding_agreement") {
    if (!founding) return null;
    return {
      version: founding.version,
      documents: LEGAL_LOCALES.map((locale) => ({
        locale,
        sha256: founding.sha256,
        path: founding.path,
      })),
    };
  }
  const cur = documentsInForce(kind, registry);
  if (!cur) return null;
  return {
    version: cur.version,
    documents: cur.documents.map((d) => ({ locale: d.locale, sha256: d.sha256, path: d.path })),
  };
}

export type AcceptRefusal =
  | "tenancy_requirements_agreement_unavailable"
  | "tenancy_requirements_document_changed";

/**
 * Whether an acceptance names the document that is current now: the same version, and the hash of
 * the text the signer was shown in that language. A founding agreement nobody published cannot be
 * accepted; anything stale means "reload and read it again".
 */
export function checkAcceptance(
  req: { kind: AgreementKind; version: string; locale: string; documentSha256: string },
  founding: FoundingAgreementDoc | null,
  registry: LegalRegistry = LEGAL_REGISTRY,
):
  | { ok: true; version: string; locale: LegalLocale; sha256: string }
  | { ok: false; refusal: AcceptRefusal } {
  const cur = currentAgreement(req.kind, founding, registry);
  if (!cur) return { ok: false, refusal: "tenancy_requirements_agreement_unavailable" };
  if (req.version !== cur.version)
    return { ok: false, refusal: "tenancy_requirements_document_changed" };
  const doc = cur.documents.find((d) => d.locale === req.locale);
  if (!doc || doc.sha256 !== req.documentSha256)
    return { ok: false, refusal: "tenancy_requirements_document_changed" };
  return { ok: true, version: cur.version, locale: doc.locale, sha256: doc.sha256 };
}

/** The typed signer name: 2 to 120 characters once trimmed, and never the erasure marker. */
export function signerNameProblem(name: string): boolean {
  const n = name.trim();
  return n.length < 2 || n.length > 120 || n.toLowerCase() === "erased";
}

// --- facts other services answer --------------------------------------------------------------------------

/** Stripe's account state as commerce reports it (the same facts readiness gathers). */
export interface PayFactsLite {
  state: "not_started" | "onboarding" | "restricted" | "active";
  payoutsEnabled: boolean;
  dueCount: number;
}

/**
 * What safety answers: the academy's safeguarding lead counts and each staff member's background
 * check, in words. `leadCount` counts the academy root's leads (academy-wide); `anyLeadCount` counts
 * the leads anywhere in the academy, branch or root (ACA-3101 go-live, CTO ruling 2 Dec).
 */
export interface SafetyFactsLite {
  leadCount: number;
  anyLeadCount: number;
  coaches: { staffId: string; name: string; backgroundCheck: "valid" | "expired" | "missing" }[];
}

/** Payout details follow the Stripe account: ready, needing details, waiting on Stripe, or not started. */
export function payoutStatus(pay: PayFactsLite | null): RequirementStatus {
  if (!pay || pay.state === "not_started") return "todo";
  if (pay.payoutsEnabled) return "done";
  if (pay.state === "restricted" || pay.dueCount > 0) return "changes_requested";
  return "in_review";
}

/**
 * How many safeguarding leads the academy has anywhere (branch or root); null when safety didn't
 * answer. A root lead is a lead anywhere too, so the larger count is taken.
 */
export function anyLeadCountOf(s: SafetyFactsLite | null): number | null {
  return s ? Math.max(s.anyLeadCount, s.leadCount) : null;
}

/**
 * The safeguarding lead is done once the academy has at least one lead, branch or root (ACA-3101,
 * CTO ruling 2 Dec); the go-live gate reads this. No answer from safety keeps the gate shut. A
 * missing academy-wide lead is a to-do the page shows (`academyWide` in the detail), never a blocker.
 */
export function safeguardingLeadStatus(s: SafetyFactsLite | null): RequirementStatus {
  return (anyLeadCountOf(s) ?? 0) > 0 ? "done" : "todo";
}

/** True only when a lead covers the academy root (every case, including one naming no child). */
export function academyWideLead(s: SafetyFactsLite | null): boolean {
  return !!s && s.leadCount > 0;
}

/** Background checks: every staff member in date is done; some missing or expired asks for action; no staff is todo. */
export function backgroundChecksStatus(s: SafetyFactsLite | null): RequirementStatus {
  if (!s || s.coaches.length === 0) return "todo";
  return s.coaches.every((c) => c.backgroundCheck === "valid") ? "done" : "changes_requested";
}

// --- the page ----------------------------------------------------------------------------------------------

/** A stored review item, as the service reads it (public ids, ISO times). */
export interface ItemRecord {
  itemId: string;
  key: ReviewKey;
  status: RequirementStatus;
  fileIds: string[];
  numberLast4: string | null;
  text: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  attempt: number;
}

/** A recorded acceptance, as the service reads it (public ids, UTC ISO time). */
export interface AcceptanceRecord {
  /** `agc_…` */
  id: string;
  kind: AgreementKind;
  version: string;
  locale: LegalLocale;
  documentSha256: string;
  /** `usr_…` */
  signerUserId: string;
  signerName: string;
  signerRole: string;
  /** T16: how it was given, and the authority the member accepted with. */
  method: AcceptanceMethod;
  authority: AcceptanceAuthority;
  /** The version this acceptance replaced (a re-acceptance); null for a first acceptance. */
  supersedesVersion: string | null;
  acceptedAt: string;
  orderForm: boolean;
}

export type RequirementDetailWire =
  | { kind: "payout"; state: PayFactsLite["state"]; dueCount: number }
  | { kind: "business_verification"; caseId: string | null }
  | { kind: "background_checks"; total: number; valid: number; expired: number; missing: number }
  /**
   * `leadCount`: leads anywhere in the academy (branch or root); null when safety didn't answer.
   * `academyWide`: true only with a root lead; false with branch leads only (a to-do, not a blocker).
   */
  | { kind: "safeguarding_lead"; leadCount: number | null; academyWide: boolean };

export interface RequirementItemWire {
  key: RequirementKey;
  source: RequirementSource;
  /** Counts toward the go-live gate. */
  gates: boolean;
  status: RequirementStatus;
  /** The reviewer's reason on an asked-again or rejected item, as written; null otherwise. */
  reason: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  /** Submissions so far (review items). */
  attempt: number;
  /** The submitted documents' ids (`fil_…`), to open each through the document link; never names or bytes. */
  fileIds: string[];
  fileCount: number;
  /** An identity number as the academy and the reviewer see it: dots and the last four. */
  maskedNumber: string | null;
  /** The SMS sender name or the signatory's name, as typed. */
  text: string | null;
  /** Derived items: the facts behind the status, counts and words only. */
  detail: RequirementDetailWire | null;
}

/**
 * A requirement someone else asked for, from the same register (Stripe, the telecom regulator, safety, or
 * Academorix asking for a document of its own): the second list on the page. A row the academy owes by
 * key is an item (above), never also a request: one row, one place.
 */
export interface RequirementRequestRecord {
  id: string;
  /** The register kind (trade_licence, proof_of_address, background_check, sms_sender_letter, …). */
  kind: string;
  /** stripe | telecom_regulator | safety | academorix */
  requester: string;
  status: RequirementStatus;
  reason: string | null;
  referenceMasked: string | null;
  fileCount: number;
  sentAt: string | null;
  decidedAt: string | null;
  createdAt: string;
}

/** The KYB case's row in the register: its status as the Requirements centre words it. */
export interface BusinessRecord {
  status: RequirementStatus;
  caseId: string | null;
}

export interface AgreementAcceptanceWire {
  kind: AgreementKind;
  version: string;
  locale: LegalLocale;
  documentSha256: string;
  signerName: string;
  signerRole: string;
  /** click_through | sign_up */
  method: AcceptanceMethod;
  /** console_role | signatory_letter */
  authority: AcceptanceAuthority;
  /** The version this acceptance replaced; null for a first acceptance. */
  supersedesVersion: string | null;
  acceptedAt: string;
  /** The founding agreement is signed as an order form. */
  orderForm: boolean;
}

/** An earlier version was accepted and a newer one is in force: the academy is asked again. */
export interface AgreementRenewalWire {
  previousVersion: string;
  previousAcceptedAt: string;
}

export interface AgreementWire {
  kind: AgreementKind;
  status: RequirementStatus;
  /** The version accepted now; null while it cannot be (the founding agreement before it is published). */
  version: string | null;
  available: boolean;
  /** The documents of that version, one per language. */
  documents: AgreementDocumentWire[];
  /**
   * The acceptance that satisfies the current version, as recorded (its own version and hash); null =
   * to do. An older version's acceptance counts only across non-material corrections (v1.0 → v1.0.1).
   */
  acceptance: AgreementAcceptanceWire | null;
  /** Re-acceptance (T16): set while only an earlier version is accepted; null otherwise. */
  renewal: AgreementRenewalWire | null;
  /** Signed as an order form (the founding agreement). */
  orderForm: boolean;
}

export type CoachVerificationReason =
  | "background_check_missing"
  | "background_check_expired"
  | "academy_not_verified";

export interface CoachVerificationWire {
  staffId: string;
  name: string;
  /** Background check in date AND the academy's own verification approved. */
  verified: boolean;
  reason: CoachVerificationReason | null;
}

export interface RequirementsWire {
  kind: RequirementsKind;
  /** "Verified academy": every verification item its kind needs is approved. */
  verified: boolean;
  verifiedAt: string | null;
  /** A founding offer applies: the founding agreement is on the list, signed as an order form. */
  foundingOffer: boolean;
  gate: GoLiveGate;
  items: RequirementItemWire[];
  /** Documents others asked for, from the same register (ACA-2586); never an item above. */
  requests: RequirementRequestRecord[];
  agreements: AgreementWire[];
  coaches: CoachVerificationWire[];
  /**
   * The caller may accept agreements here (ACA-2585): an owner or admin (`settings.tenant.edit` on
   * the academy) in their own session, never a support session. The console shows Accept only
   * when this is true; `POST /tenancy/agreements/accept` checks the same thing again.
   */
  canAccept: boolean;
}

/** Who is reading the page, as far as the page shows actions (decided by the endpoint from AuthData). */
export interface RequirementsViewer {
  canAccept: boolean;
}

/** Nobody may accept unless the endpoint says so: a page built without a viewer shows no action. */
export const NO_ACTIONS: RequirementsViewer = { canAccept: false };

export interface RequirementsInput {
  businessType: string | null;
  /** The academy takes card payments (`tenants.flags.onlinePayments` is not false). */
  cardPayments: boolean;
  foundingOffer: boolean;
  items: readonly ItemRecord[];
  /** The register's other rows: what others asked for (`RequirementRequestRecord`). */
  requests: readonly RequirementRequestRecord[];
  /** The academy's business verification row; null before a case was ever opened. */
  business: BusinessRecord | null;
  /**
   * The register answered and holds everything the academy sent. False keeps the gate shut (no rows read
   * means nothing is approved) and keeps every writer of `verified_at` from acting on an empty or partial
   * read: it is also false while the academy still has old items waiting to be handed over.
   */
  registerKnown: boolean;
  acceptances: readonly AcceptanceRecord[];
  founding: FoundingAgreementDoc | null;
  pay: PayFactsLite | null;
  safety: SafetyFactsLite | null;
  verifiedAt: string | null;
  /** The in-repo version in force; omitted = `LEGAL_REGISTRY` (tests put a newer version in force). */
  registry?: LegalRegistry;
}

/**
 * The acceptance that counts: the latest one whose version satisfies the version accepted now. A
 * non-material correction (v1.0.1 of the terms, DPA and privacy notice) keeps an acceptance of the
 * version it corrects; a material version, or the founding agreement at any other version, does
 * not (`satisfyingAcceptance`, `LEGAL_VERSIONS` in `@academorix/domain`). The record keeps the
 * version and hash the person accepted.
 */
function currentAcceptance(
  kind: AgreementKind,
  version: string | null,
  acceptances: readonly AcceptanceRecord[],
): AcceptanceRecord | null {
  return satisfyingAcceptance(kind, version, acceptances, kind !== "founding_agreement");
}

/** The status of every key the academy owes, before the rows are built (the input to `requirementRows`). */
export function requirementStatesOf(input: RequirementsInput): RequirementItemState[] {
  const out: RequirementItemState[] = [];
  for (const kind of AGREEMENT_KINDS) {
    const cur = currentAgreement(kind, input.founding, input.registry);
    out.push({
      key: kind,
      status: currentAcceptance(kind, cur?.version ?? null, input.acceptances) ? "done" : "todo",
    });
  }
  for (const i of input.items) out.push({ key: i.key, status: i.status });
  out.push({ key: "payout_details", status: payoutStatus(input.pay) });
  out.push({ key: "business_verification", status: input.business?.status ?? "todo" });
  out.push({ key: "staff_background_checks", status: backgroundChecksStatus(input.safety) });
  out.push({ key: "safeguarding_lead", status: safeguardingLeadStatus(input.safety) });
  return out;
}

/** The rows the page lists and the gate reads: the same function readiness and the page both use. */
export function requirementRowsOf(input: RequirementsInput): RequirementRow[] {
  return requirementRows(
    requirementsKindOf(input.businessType),
    { cardPayments: input.cardPayments, foundingOffer: input.foundingOffer },
    requirementStatesOf(input),
  );
}

const detailOf = (key: RequirementKey, input: RequirementsInput): RequirementDetailWire | null => {
  if (key === "payout_details")
    return input.pay
      ? { kind: "payout", state: input.pay.state, dueCount: input.pay.dueCount }
      : null;
  if (key === "business_verification")
    return { kind: "business_verification", caseId: input.business?.caseId ?? null };
  if (key === "safeguarding_lead")
    return {
      kind: "safeguarding_lead",
      leadCount: anyLeadCountOf(input.safety),
      academyWide: academyWideLead(input.safety),
    };
  if (key === "staff_background_checks") {
    const c = input.safety?.coaches ?? [];
    return {
      kind: "background_checks",
      total: c.length,
      valid: c.filter((x) => x.backgroundCheck === "valid").length,
      expired: c.filter((x) => x.backgroundCheck === "expired").length,
      missing: c.filter((x) => x.backgroundCheck === "missing").length,
    };
  }
  return null;
};

const acceptanceWire = (a: AcceptanceRecord): AgreementAcceptanceWire => ({
  kind: a.kind,
  version: a.version,
  locale: a.locale,
  documentSha256: a.documentSha256,
  signerName: a.signerName,
  signerRole: a.signerRole,
  method: a.method,
  authority: a.authority,
  supersedesVersion: a.supersedesVersion,
  acceptedAt: a.acceptedAt,
  orderForm: a.orderForm,
});

/** The whole `GET /tenancy/requirements` answer, with the actions `viewer` may take (none by default). */
export function buildRequirements(
  input: RequirementsInput,
  viewer: RequirementsViewer = NO_ACTIONS,
): RequirementsWire {
  const kind = requirementsKindOf(input.businessType);
  const rows = requirementRowsOf(input);
  const byKey = new Map(input.items.map((i) => [i.key as string, i] as const));
  const verified = isVerified(rows);

  const items: RequirementItemWire[] = rows.map((r) => {
    const stored = byKey.get(r.key);
    const open = r.status === "changes_requested" || r.status === "rejected";
    return {
      key: r.key,
      source: r.source,
      gates: r.gates,
      status: r.status,
      reason: stored && open ? stored.decisionReason : null,
      submittedAt: stored?.submittedAt ?? null,
      decidedAt: stored?.decidedAt ?? null,
      attempt: stored?.attempt ?? 0,
      fileIds: stored ? [...stored.fileIds] : [],
      fileCount: stored?.fileIds.length ?? 0,
      maskedNumber: stored?.numberLast4 ? maskedLast4(stored.numberLast4) : null,
      text: stored?.text ?? null,
      detail: detailOf(r.key, input),
    };
  });

  const agreements: AgreementWire[] = rows
    .filter((r) => r.source === "agreement")
    .map((r) => {
      const k = r.key as AgreementKind;
      const cur = currentAgreement(k, input.founding, input.registry);
      const acc = currentAcceptance(k, cur?.version ?? null, input.acceptances);
      const { previous } = agreementStanding(k, cur?.version ?? null, input.acceptances);
      return {
        kind: k,
        status: r.status,
        version: cur?.version ?? null,
        available: cur !== null,
        documents: cur?.documents ?? [],
        acceptance: acc ? acceptanceWire(acc) : null,
        renewal: previous
          ? { previousVersion: previous.version, previousAcceptedAt: previous.acceptedAt }
          : null,
        orderForm: k === "founding_agreement",
      };
    });

  const coaches: CoachVerificationWire[] = (input.safety?.coaches ?? []).map((c) => ({
    staffId: c.staffId,
    name: c.name,
    verified: c.backgroundCheck === "valid" && verified,
    reason:
      c.backgroundCheck !== "valid"
        ? (`background_check_${c.backgroundCheck}` as CoachVerificationReason)
        : verified
          ? null
          : "academy_not_verified",
  }));

  return {
    kind,
    verified,
    verifiedAt: verified ? input.verifiedAt : null,
    foundingOffer: input.foundingOffer,
    gate: goLiveGate(rows),
    items,
    requests: [...input.requests],
    agreements,
    coaches,
    canAccept: viewer.canAccept === true,
  };
}

// --- readiness -----------------------------------------------------------------------------------------------

/** What readiness needs of the page: the gating rows by group, and the gate itself. */
export interface RequirementGateFacts {
  gate: GoLiveGate;
  rows: readonly RequirementRow[];
}

export const gateFactsOf = (input: RequirementsInput): RequirementGateFacts => {
  const rows = requirementRowsOf(input);
  return { gate: goLiveGate(rows), rows };
};

/** The gating rows of one group of the go-live gate. */
export const groupRows = (
  rows: readonly RequirementRow[],
  group: GateGroup,
): readonly RequirementRow[] => rows.filter((r) => r.gates && gateGroupOf(r.key) === group);

// --- the register's rows -------------------------------------------------------------------------------------------

/** A row of the one requirements register, as the verification service answers it (register.ts `RegisterItemWire`). */
export interface RegisterRowLite {
  id: string;
  kind: string;
  requester: string;
  status: RequirementStatus;
  reason: string | null;
  fileIds: string[];
  numberLast4: string | null;
  referenceMasked: string | null;
  text: string | null;
  attempt: number;
  caseId: string | null;
  createdAt: string;
  submittedAt: string | null;
  decidedAt: string | null;
}

export interface RegisterRecords {
  items: ItemRecord[];
  requests: RequirementRequestRecord[];
  business: BusinessRecord | null;
}

/**
 * Sort the register's current rows into the page's three places (ACA-2586): the items an academy owes by
 * key (a review kind at its usual requester), the business verification row, and everything else asked
 * of it. Every row lands in exactly one of them, so nothing is listed, or counted, twice.
 */
export function registerRecords(rows: readonly RegisterRowLite[]): RegisterRecords {
  const out: RegisterRecords = { items: [], requests: [], business: null };
  for (const r of rows) {
    if (r.kind === "business_verification") {
      out.business = { status: r.status, caseId: r.caseId };
    } else if (isOwedRow(r.kind, r.requester)) {
      out.items.push({
        itemId: r.id,
        key: r.kind,
        status: r.status,
        fileIds: [...r.fileIds],
        numberLast4: r.numberLast4,
        text: r.text,
        submittedAt: r.submittedAt,
        decidedAt: r.decidedAt,
        decisionReason: r.reason,
        attempt: r.attempt,
      });
    } else {
      out.requests.push({
        id: r.id,
        kind: r.kind,
        requester: r.requester,
        status: r.status,
        reason: r.reason,
        referenceMasked: r.referenceMasked,
        fileCount: r.fileIds.length,
        sentAt: r.submittedAt,
        decidedAt: r.decidedAt,
        createdAt: r.createdAt,
      });
    }
  }
  return out;
}
