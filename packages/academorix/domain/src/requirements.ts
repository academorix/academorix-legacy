/*
 * Self-service requirements (ACA-2165): everything an academy owes Academorix before it goes
 * live, as one list with a status per item. Pure rules, shared by the tenancy service (which
 * stores and decides), the console (which renders) and the Ops review queue. The server's answer
 * is the truth: the console never recomputes the gate.
 *
 * Three sources of an item's status:
 *   agreement  an in-app acceptance (version, signer, time, document hash), never a line of text
 *   review     a person at Academorix approves what the academy submitted (Ops review queue)
 *   derived    read from another service (payouts, background checks, the safeguarding lead)
 *
 * Didit (automated identity and business checks) stays OFF until its safety checks pass and the
 * owner says yes; until then every `review` item is decided by a person.
 */

/*
 * The key unions are written out (not `(typeof LIST)[number]`): Encore's parser reads these types
 * when a service's API signature names them and does not resolve an indexed access on a const.
 */
export type RequirementsKind = "academy" | "single_coach" | "school";
export const REQUIREMENTS_KINDS: readonly RequirementsKind[] = [
  "academy",
  "single_coach",
  "school",
];

/** A stored business type's requirements kind; anything but a school or a single coach is an academy. */
export function requirementsKindOf(businessType: string | null | undefined): RequirementsKind {
  if (businessType === "school") return "school";
  if (businessType === "single_coach") return "single_coach";
  return "academy";
}

export type RequirementKey =
  | "terms"
  | "dpa"
  | "founding_agreement"
  | "privacy_notice"
  | "trade_licence"
  | "owner_identity"
  | "coach_identity"
  | "signatory_authority"
  | "payout_details"
  | "sms_sender_name"
  | "staff_background_checks"
  | "safeguarding_lead";
export const REQUIREMENT_KEYS: readonly RequirementKey[] = [
  "terms",
  "dpa",
  "founding_agreement",
  "privacy_notice",
  "trade_licence",
  "owner_identity",
  "coach_identity",
  "signatory_authority",
  "payout_details",
  "sms_sender_name",
  "staff_background_checks",
  "safeguarding_lead",
];

export type RequirementSource = "agreement" | "review" | "derived";

export const REQUIREMENT_SOURCE: Readonly<Record<RequirementKey, RequirementSource>> = {
  terms: "agreement",
  dpa: "agreement",
  founding_agreement: "agreement",
  privacy_notice: "agreement",
  trade_licence: "review",
  owner_identity: "review",
  coach_identity: "review",
  signatory_authority: "review",
  sms_sender_name: "review",
  payout_details: "derived",
  staff_background_checks: "derived",
  safeguarding_lead: "derived",
};

/** The agreement an item records (the item's key is the agreement's kind). */
export type AgreementKind = "terms" | "dpa" | "founding_agreement" | "privacy_notice";
export const AGREEMENT_KINDS: readonly AgreementKind[] = [
  "terms",
  "dpa",
  "founding_agreement",
  "privacy_notice",
];
export const isAgreementKind = (k: string): k is AgreementKind =>
  (AGREEMENT_KINDS as readonly string[]).includes(k);

/** The items a person at Academorix reviews: what the academy uploads or types. */
export type ReviewKey =
  | "trade_licence"
  | "owner_identity"
  | "coach_identity"
  | "signatory_authority"
  | "sms_sender_name";
export const REVIEW_KEYS: readonly ReviewKey[] = [
  "trade_licence",
  "owner_identity",
  "coach_identity",
  "signatory_authority",
  "sms_sender_name",
];
export const isReviewKey = (k: string): k is ReviewKey =>
  (REVIEW_KEYS as readonly string[]).includes(k);

/**
 * The review items that make an academy "verified" (identity and business). The SMS sender name is
 * reviewed too but is a messaging registration, not part of the badge or of the go-live gate.
 */
export const VERIFICATION_KEYS: readonly ReviewKey[] = [
  "trade_licence",
  "owner_identity",
  "coach_identity",
  "signatory_authority",
];

/**
 * Status of one item. `todo` until the academy acts; `in_review` while it waits for a person;
 * `changes_requested` (ask again) and `rejected` both carry the reviewer's reason and let the
 * academy submit again; `done` is final until something is withdrawn.
 */
export type RequirementStatus = "todo" | "in_review" | "changes_requested" | "rejected" | "done";

export type ReviewDecision = "approve" | "ask_again" | "reject";
export const REVIEW_DECISIONS: readonly ReviewDecision[] = ["approve", "ask_again", "reject"];

/** The status a decision leaves behind. */
export const DECISION_STATUS: Readonly<Record<ReviewDecision, RequirementStatus>> = {
  approve: "done",
  ask_again: "changes_requested",
  reject: "rejected",
};

/** A reason is required to ask again or reject (the academy reads it); an approval needs none. */
export const decisionNeedsReason = (d: ReviewDecision): boolean => d !== "approve";

/** The academy may submit (again) from these states. */
export function canSubmit(status: RequirementStatus): boolean {
  return status === "todo" || status === "changes_requested" || status === "rejected";
}

/** A person may decide only an item that is waiting for review. */
export function canDecide(status: RequirementStatus): boolean {
  return status === "in_review";
}

/** What an academy of this kind owes, in the order the page shows it. */
export interface RequirementSpec {
  key: RequirementKey;
  /** Counts toward the go-live gate (the verification set, the agreements, the safeguarding lead). */
  gates: boolean;
}

export interface RequirementFacts {
  /** The academy takes card payments (`onlinePayments`): payout details, and a single coach's licence. */
  cardPayments: boolean;
  /** A founding offer applies to the academy: the founding agreement is signed as an order form. */
  foundingOffer: boolean;
}

/**
 * The requirement keys of a kind, in display order.
 * - academy: all of them (payout details only with card payments, as the Stripe steps).
 * - single coach: their own identity replaces the company check; a trade licence or permit and
 *   payout details only when they take card payments.
 * - school: the terms, a signatory with an authority letter, the safeguarding lead; no payout
 *   details, no company licence, no founding offer.
 */
export function requirementSpecs(kind: RequirementsKind, f: RequirementFacts): RequirementSpec[] {
  const gated = (key: RequirementKey): RequirementSpec => ({ key, gates: true });
  const open = (key: RequirementKey): RequirementSpec => ({ key, gates: false });
  const agreements = (): RequirementSpec[] => [
    gated("terms"),
    gated("dpa"),
    ...(f.foundingOffer && kind !== "school" ? [gated("founding_agreement")] : []),
    gated("privacy_notice"),
  ];
  if (kind === "school")
    return [
      ...agreements(),
      gated("signatory_authority"),
      gated("safeguarding_lead"),
      open("sms_sender_name"),
    ];
  if (kind === "single_coach")
    return [
      ...agreements(),
      gated("coach_identity"),
      ...(f.cardPayments ? [gated("trade_licence"), open("payout_details")] : []),
      open("sms_sender_name"),
      gated("safeguarding_lead"),
      open("staff_background_checks"),
    ];
  return [
    ...agreements(),
    gated("trade_licence"),
    gated("owner_identity"),
    ...(f.cardPayments ? [open("payout_details")] : []),
    open("sms_sender_name"),
    open("staff_background_checks"),
    gated("safeguarding_lead"),
  ];
}

export interface RequirementItemState {
  key: RequirementKey;
  status: RequirementStatus;
}

export interface RequirementRow extends RequirementSpec {
  source: RequirementSource;
  status: RequirementStatus;
}

/** The list the page shows: each spec with its source and its current status (`todo` if none). */
export function requirementRows(
  kind: RequirementsKind,
  f: RequirementFacts,
  states: readonly RequirementItemState[],
): RequirementRow[] {
  const by = new Map(states.map((s) => [s.key, s.status] as const));
  return requirementSpecs(kind, f).map((s) => ({
    ...s,
    source: REQUIREMENT_SOURCE[s.key],
    status: by.get(s.key) ?? "todo",
  }));
}

/** "Verified academy": every verification item the kind needs is approved (and there is one). */
export function isVerified(rows: readonly RequirementRow[]): boolean {
  const need = rows.filter((r) => (VERIFICATION_KEYS as readonly string[]).includes(r.key));
  return need.length > 0 && need.every((r) => r.status === "done");
}

/** The three groups the go-live gate names. */
export type GateGroup = "verification" | "agreements" | "safeguardingLead";

export interface GoLiveGate {
  /** Every gating item is done. */
  open: boolean;
  /** The groups still open, in the order they are shown. */
  blocked: GateGroup[];
  /** The first gating item that is not done, for the deep link. */
  firstOpen: RequirementKey | null;
}

const GROUP_OF: Readonly<Partial<Record<RequirementKey, GateGroup>>> = {
  terms: "agreements",
  dpa: "agreements",
  founding_agreement: "agreements",
  privacy_notice: "agreements",
  trade_licence: "verification",
  owner_identity: "verification",
  coach_identity: "verification",
  signatory_authority: "verification",
  safeguarding_lead: "safeguardingLead",
};

/** The go-live gate group a requirement belongs to; null for the items that never block. */
export const gateGroupOf = (key: RequirementKey): GateGroup | null => GROUP_OF[key] ?? null;

/** Go live waits for verification, the agreements and the safeguarding lead (ACA-2165 item 4). */
export function goLiveGate(rows: readonly RequirementRow[]): GoLiveGate {
  const open = rows.filter((r) => r.gates && r.status !== "done");
  const order: GateGroup[] = ["verification", "agreements", "safeguardingLead"];
  const blocked = order.filter((g) => open.some((r) => GROUP_OF[r.key] === g));
  return { open: open.length === 0, blocked, firstOpen: open[0]?.key ?? null };
}

/**
 * The review items' payload an academy submits, as far as the rules go: a document item needs a
 * file, the SMS sender name needs a valid name, an identity item needs the masked number's last
 * four. Returns the reason a submission is refused, or null.
 */
export const SMS_SENDER_NAME = /^[A-Za-z][A-Za-z0-9 ]{1,9}[A-Za-z0-9]$/;

export interface ReviewSubmission {
  fileIds?: readonly string[];
  /** The last four characters of an identity document's number (never the whole number). */
  numberLast4?: string;
  /** The SMS sender name, or the authorised signatory's name. */
  text?: string;
}

export function submissionProblem(key: ReviewKey, s: ReviewSubmission): string | null {
  const files = s.fileIds?.length ?? 0;
  switch (key) {
    case "trade_licence":
      return files > 0 ? null : "requirements_file_needed";
    case "owner_identity":
    case "coach_identity":
      if (files === 0) return "requirements_file_needed";
      return /^[A-Za-z0-9]{4}$/.test(s.numberLast4 ?? "") ? null : "requirements_number_last4";
    case "signatory_authority":
      if (files === 0) return "requirements_file_needed";
      return (s.text ?? "").trim().length >= 2 ? null : "requirements_signatory_name";
    case "sms_sender_name":
      return SMS_SENDER_NAME.test((s.text ?? "").trim()) ? null : "requirements_sender_name";
  }
}

/** The identity number as the academy and the reviewer see it: dots and the last four. */
export const maskedLast4 = (last4: string): string => `•••• ${last4.slice(-4)}`;

/*
 * The documents an academy accepts in the app. `sha256` is the hash of the approved source file
 * (`docs/legal/v<version>/SHA256SUMS`); the server records it with the acceptance, so the record names
 * the exact text. The founding agreement (the order form) is not in the repository: its version, hash
 * and link are platform settings (`legal.foundingAgreement.*`) the owner sets when the signed-off
 * text is published; until then it cannot be accepted (`requirements_agreement_unavailable`).
 *
 * Two versions are carried (Legal & Compliance Framework v2.2, T16: older versions stay, as the
 * archive):
 *   1.0    the owner-approved text (23 Nov 2026), as production published it (commit 1867a1d118)
 *   1.0.1  v1.0 with only the company's registered name corrected to Figentra Technologies FZ-LLC
 *          (28 Nov 2026, ACA-2547; CTO ruling on FIG-88: legal v1.0.1, option b). A non-material
 *          correction: it supersedes 1.0 without re-acceptance (`material: false`, `supersedes`).
 */
/** The version in force: the one a new acceptance records and the website serves. */
export const LEGAL_VERSION = "1.0.1";
export type LegalLocale = "en" | "ar";
export const LEGAL_LOCALES: readonly LegalLocale[] = ["en", "ar"];
export const isLegalLocale = (l: string): l is LegalLocale =>
  (LEGAL_LOCALES as readonly string[]).includes(l);

export interface AgreementDocument {
  kind: AgreementKind;
  version: string;
  locale: LegalLocale;
  sha256: string;
  /** The public page that shows the text the hash covers. */
  path: string;
  /**
   * Whether this version changes what was agreed. A material version asks everyone who accepted an
   * earlier one to accept again (re-acceptance); a non-material correction (`false`) does not.
   */
  material: boolean;
  /**
   * The version a non-material correction corrects: an acceptance of that version (or of anything
   * it in turn corrects) still stands while this one is in force. Null for a material version.
   */
  supersedes: string | null;
}

/** v1.0 (production, commit 1867a1d118): material, the first version. */
const v1_0 = (
  kind: AgreementKind,
  locale: LegalLocale,
  sha256: string,
  path: string,
): AgreementDocument => ({
  kind,
  version: "1.0",
  locale,
  sha256,
  path,
  material: true,
  supersedes: null,
});

/** v1.0.1: v1.0 with the company's registered name corrected, a non-material correction of 1.0. */
const v1_0_1 = (
  kind: AgreementKind,
  locale: LegalLocale,
  sha256: string,
  path: string,
): AgreementDocument => ({
  kind,
  version: "1.0.1",
  locale,
  sha256,
  path,
  material: false,
  supersedes: "1.0",
});

export const LEGAL_DOCUMENTS: readonly AgreementDocument[] = [
  // docs/legal/v1.0/SHA256SUMS
  v1_0(
    "terms",
    "en",
    "8892da38a29c3b6f9f618f49644c49faefd05925a406f4a808904aad0070caf2",
    "/legal/terms",
  ),
  v1_0(
    "terms",
    "ar",
    "db2e11ed84d9b67617a0002a04bf7f66f671e66aac0bda853191aad821ad969b",
    "/legal/terms",
  ),
  v1_0(
    "dpa",
    "en",
    "f3f13e94aaa19dffe04a1dd65fc2a3c47cde4c18fbc805450d519b64d7ab78b5",
    "/legal/dpa",
  ),
  v1_0(
    "dpa",
    "ar",
    "4567ea3af205e52b2f32b755ac71c9a100336e2de6c0ada7980a03905c659d56",
    "/legal/dpa",
  ),
  v1_0(
    "privacy_notice",
    "en",
    "086530d025da7c9316c869d43ad64988e972db4c39a395c520d8ad47d84db2e3",
    "/legal/privacy",
  ),
  v1_0(
    "privacy_notice",
    "ar",
    "eae7096a030e0f5594b991a12e6633de4c5429a3cfe615500b416de47a8c0162",
    "/legal/privacy",
  ),
  // docs/legal/v1.0.1/SHA256SUMS
  v1_0_1(
    "terms",
    "en",
    "ef2e69bc3dcc4210d5996a9d463b5ee7c9b2a90da6358a2b31cbef7740c7068e",
    "/legal/terms",
  ),
  v1_0_1(
    "terms",
    "ar",
    "f05d3a95142ddaf20fcedd9adbc159c41c3f6e56f798bd27deeade52ef562740",
    "/legal/terms",
  ),
  v1_0_1(
    "dpa",
    "en",
    "c3bab85aebf42a40fcf0e947f0a712307a8189918008a8c19ddad9db18fde8f2",
    "/legal/dpa",
  ),
  v1_0_1(
    "dpa",
    "ar",
    "3a29ffc654344f93421199445570382256eb748682abc8e3ca5479dc04764cf2",
    "/legal/dpa",
  ),
  v1_0_1(
    "privacy_notice",
    "en",
    "a49afcebe343190b739a105542490a85dc54fcc4f9cc309b723715f4817f1246",
    "/legal/privacy",
  ),
  v1_0_1(
    "privacy_notice",
    "ar",
    "1559b02d9ebbee1ad1da0655da332a7c7cd014a779e2e65ec1281083414a5e45",
    "/legal/privacy",
  ),
];

/**
 * The in-repo document for a kind, version and locale, or null (the founding agreement is a setting).
 * `documents` defaults to every version this release carries (older versions stay, as the archive).
 */
export function legalDocument(
  kind: AgreementKind,
  version: string,
  locale: LegalLocale,
  documents: readonly AgreementDocument[] = LEGAL_DOCUMENTS,
): AgreementDocument | null {
  return (
    documents.find((d) => d.kind === kind && d.version === version && d.locale === locale) ?? null
  );
}

/** A SHA-256 as 64 lowercase hex characters. */
export const isSha256 = (s: string): boolean => /^[0-9a-f]{64}$/.test(s);

/*
 * Versioned acceptance (Legal & Compliance Framework v2.2, technical item T16). An acceptance names
 * the exact text (its SHA-256), the document version, the member, the academy, the member's role and
 * the authority they accepted with, the UTC time and the method. Records are append-only: a new
 * version in force never edits an older acceptance, it asks again (re-acceptance), and the older
 * one stays in the archive. A non-material correction (`material: false`) asks nobody again: the
 * acceptance of the version it corrects stands, with the version and hash that were accepted.
 *
 * The version in force is data (`LEGAL_REGISTRY.inForce`): publishing a new version is adding its
 * documents and hashes, then moving `inForce` once its effective date is set. Until then the
 * current version stays in force and nobody is asked again.
 */

/**
 * How an acceptance was given:
 *   click_through  a signed-in owner or admin opened the document, typed their name and accepted
 *                  (`POST /tenancy/agreements/accept`)
 *   sign_up        the founder created the academy under the line that says founding it accepts
 *                  the data processing agreement on its behalf (recorded by the server)
 */
export type AcceptanceMethod = "click_through" | "sign_up";
export const ACCEPTANCE_METHODS: readonly AcceptanceMethod[] = ["click_through", "sign_up"];
export const isAcceptanceMethod = (m: string): m is AcceptanceMethod =>
  ACCEPTANCE_METHODS.some((x) => x === m);

/**
 * The authority the member accepted with, as the server knew it at that moment:
 *   console_role      their owner or admin role in the academy (the role word is kept beside it)
 *   signatory_letter  the academy's signatory authority letter had been approved by Academorix
 *                     (requirement `signatory_authority` done) when they accepted
 */
export type AcceptanceAuthority = "console_role" | "signatory_letter";
export const ACCEPTANCE_AUTHORITIES: readonly AcceptanceAuthority[] = [
  "console_role",
  "signatory_letter",
];
export const isAcceptanceAuthority = (a: string): a is AcceptanceAuthority =>
  ACCEPTANCE_AUTHORITIES.some((x) => x === a);

/** The authority recorded with an acceptance: the approved signatory letter when there is one. */
export const acceptanceAuthorityOf = (signatoryLetterApproved: boolean): AcceptanceAuthority =>
  signatoryLetterApproved ? "signatory_letter" : "console_role";

/**
 * An agreement binds the academy; an acknowledgement records only that the notice was read. The
 * privacy notice is acknowledged, never agreed to: acknowledging it is not consent to any
 * processing. Guardians' consents (photos, medical, marketing) are separate records in their own
 * services and are never read from, or written to, the acceptance record.
 */
export type AcceptanceNature = "agreement" | "acknowledgement";
export const acceptanceNatureOf = (kind: AgreementKind): AcceptanceNature =>
  kind === "privacy_notice" ? "acknowledgement" : "agreement";

/** Every in-repo document version this release carries, and the version in force per kind. */
export interface LegalRegistry {
  documents: readonly AgreementDocument[];
  /** The version accepted now; a kind not named here is not accepted from the repository. */
  inForce: Readonly<Partial<Record<AgreementKind, string>>>;
}

export const LEGAL_REGISTRY: LegalRegistry = {
  documents: LEGAL_DOCUMENTS,
  inForce: { terms: LEGAL_VERSION, dpa: LEGAL_VERSION, privacy_notice: LEGAL_VERSION },
};

/** The version in force for a kind and its documents (one per language); null = not in the registry. */
export function documentsInForce(
  kind: AgreementKind,
  registry: LegalRegistry = LEGAL_REGISTRY,
): { version: string; documents: AgreementDocument[] } | null {
  const version = registry.inForce[kind];
  if (!version) return null;
  const documents = registry.documents.filter((d) => d.kind === kind && d.version === version);
  return documents.length ? { version, documents } : null;
}

/** One recorded acceptance, as far as standing goes. */
export interface AcceptedVersion {
  kind: AgreementKind;
  version: string;
  /** UTC, ISO 8601. */
  acceptedAt: string;
}

/**
 * Where an academy stands on one agreement:
 *   accepted      the version in force is accepted, or a version it corrects without a material
 *                 change (v1.0 while v1.0.1 is in force): nobody is asked again
 *   renewal_due   an earlier version was accepted and a newer, material one is in force: ask again
 *   not_accepted  nothing accepted (or nothing can be accepted yet)
 */
export type AgreementStanding = "accepted" | "renewal_due" | "not_accepted";

export interface AgreementStandingOf {
  standing: AgreementStanding;
  /** The latest acceptance of another version (what a re-acceptance replaces); null otherwise. */
  previous: { version: string; acceptedAt: string } | null;
}

const latestFirst = (a: AcceptedVersion, b: AcceptedVersion) =>
  b.acceptedAt.localeCompare(a.acceptedAt);

/**
 * The versions whose acceptance stands while `version` is in force for `kind`: `version` itself and,
 * through each non-material correction (`material: false`), the version it `supersedes`, and so on.
 * A material version ends the chain, so an acceptance of anything before it needs renewal. A version
 * with no in-repo documents (the founding agreement, a version the registry does not carry) stands
 * alone.
 */
export function standingVersions(
  kind: AgreementKind,
  version: string,
  documents: readonly AgreementDocument[] = LEGAL_DOCUMENTS,
): string[] {
  const out = [version];
  let cur = version;
  for (;;) {
    const d = documents.find((x) => x.kind === kind && x.version === cur);
    const prev = d && !d.material ? d.supersedes : null;
    if (prev === null || out.includes(prev)) return out;
    out.push(prev);
    cur = prev;
  }
}

/**
 * `documents` are the in-repo versions (defaults to every version this release carries): they say
 * which earlier acceptances still stand (`standingVersions`).
 */
export function agreementStanding(
  kind: AgreementKind,
  versionInForce: string | null,
  accepted: readonly AcceptedVersion[],
  documents: readonly AgreementDocument[] = LEGAL_DOCUMENTS,
): AgreementStandingOf {
  const mine = accepted.filter((a) => a.kind === kind).sort(latestFirst);
  const standing = versionInForce ? standingVersions(kind, versionInForce, documents) : [];
  if (mine.some((a) => standing.includes(a.version)))
    return { standing: "accepted", previous: null };
  const other = mine.find((a) => !standing.includes(a.version));
  if (versionInForce && other)
    return {
      standing: "renewal_due",
      previous: { version: other.version, acceptedAt: other.acceptedAt },
    };
  return { standing: "not_accepted", previous: null };
}

/** The version a new acceptance of `version` replaces: the latest other version accepted, or null. */
export function supersededVersion(
  kind: AgreementKind,
  version: string,
  accepted: readonly AcceptedVersion[],
): string | null {
  return (
    accepted.filter((a) => a.kind === kind && a.version !== version).sort(latestFirst)[0]
      ?.version ?? null
  );
}

/**
 * The documents' version a sign-up DPA word names: the sign-up page names the DPA "v1.0.1"
 * (`DPA_VERSION`) and the documents are version "1.0.1" ("v1.0", recorded before v1.0.1, names
 * "1.0"). Null for a word that names no version (the backfill's "v1.0 (pre-record)").
 */
export function dpaDocumentVersion(dpaVersion: string): string | null {
  const m = /^v(\d+(?:\.\d+)*)$/.exec(dpaVersion.trim());
  return m ? (m[1] ?? null) : null;
}
