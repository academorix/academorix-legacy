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

import {
  acceptanceSatisfies,
  LEGAL_VERSIONS,
  materialVersionOf,
  type LegalVersionInfo,
} from "./legal-acceptance";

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
  | "business_verification"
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
  "business_verification",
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
  business_verification: "derived",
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

/*
 * The one requirements register (ACA-2586): every review item is a row of the verification service's
 * register, identified by (academy, kind, requester). The requester of the row an academy OWES by key is
 * fixed here, so the Requirements centre, the go-live gate and the Ops queue all name the same row; a
 * document someone else asked for (even of the same kind) is a request in the centre's second list.
 */
export type OwedRequester = "academorix" | "telecom_regulator";
export const REVIEW_REQUESTER: Readonly<Record<ReviewKey, OwedRequester>> = {
  trade_licence: "academorix",
  owner_identity: "academorix",
  coach_identity: "academorix",
  signatory_authority: "academorix",
  sms_sender_name: "telecom_regulator",
};

/** Whether a register row is the item an academy owes by that key (its review kind at the usual requester). */
export const isOwedRow = (kind: string, requester: string): kind is ReviewKey =>
  isReviewKey(kind) && REVIEW_REQUESTER[kind] === requester;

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
 * - academy: all of them (payout details and the business verification (KYB) only with card
 *   payments, as the Stripe steps; the KYB row never blocks go-live, it gates Academorix Pay).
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
      ...(f.cardPayments
        ? [gated("trade_licence"), open("payout_details"), open("business_verification")]
        : []),
      open("sms_sender_name"),
      gated("safeguarding_lead"),
      open("staff_background_checks"),
    ];
  return [
    ...agreements(),
    gated("trade_licence"),
    gated("owner_identity"),
    ...(f.cardPayments ? [open("payout_details"), open("business_verification")] : []),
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
 * (`apps/academorix/docs/src/internal/policies/legal/v<version>/SHA256SUMS`); the server records it with the acceptance, so the record
 * names the exact text. Every version stays listed, so a recorded acceptance keeps naming the version
 * and hash the person accepted: v1.0 (frozen, what production served), v1.0.1 (only the company's
 * registered name corrected, a non-material correction), v1.0.2 (the Terms' trial clause and the
 * "pilot agreement" naming, a non-material change), v1.0.3 (the AI route in the privacy notice and
 * the DPA, 2 Dec 2026, ACA-3058, a MATERIAL change, so every academy is asked to accept again) and
 * v1.0.4 (the brand written in Arabic script in the Arabic privacy notice and DPA, 3 Dec 2026,
 * ACA-3058, a non-material correction, so a v1.0.3 acceptance still counts), v1.0.5 (the
 * owner-signed interim EU hosting, Milan, Italy, 3 Dec 2026, ACA-3137, material; a signed record never
 * served) and v1.0.6 (current: the owner-signed Hetzner hosting, Helsinki, Finland, for now, 9 Dec 2026,
 * ACA-4070, a MATERIAL change, so every academy is asked to accept again; `LEGAL_VERSIONS` in
 * `./legal-acceptance.ts`).
 * v1.0.2's privacy notice and DPA are the v1.0.1 files byte for byte,
 * v1.0.3's Terms are the v1.0.2 files, and v1.0.4's Terms, English privacy notice and English DPA
 * are the v1.0.3 files, so those hashes repeat. The founding agreement (the
 * order form) is not in the repository: its version, hash and link are platform settings
 * (`legal.foundingAgreement.*`) the owner sets when the signed-off text is published; until then it
 * cannot be accepted (`requirements_agreement_unavailable`).
 */
/** The version an academy accepts now (the last of `LEGAL_VERSIONS`; the site serves it alone). */
export const LEGAL_VERSION = "1.0.6";
/**
 * The newest material version the version in force rests on (ACA-3953, CTO ruling of 3 Dec 2026):
 * "1.0.3" while v1.0.4, a non-material correction of it, was in force; "1.0.6" itself now (a
 * material version, the Hetzner hosting, ACA-4070). The keys that ask someone
 * again follow it, never `LEGAL_VERSION`: the first-use family consent version
 * (`FAMILY_CONSENT_VERSION`) and the academy re-acceptance (`renewal_due`, `agreementStanding`).
 * What a page shows as "the version in force" and what a new acceptance records stay `LEGAL_VERSION`.
 */
export const LEGAL_MATERIAL_VERSION = materialVersionOf(LEGAL_VERSION);
export type LegalLocale = "en" | "ar";
export const LEGAL_LOCALES: readonly LegalLocale[] = ["en", "ar"];
export const isLegalLocale = (l: string): l is LegalLocale =>
  (LEGAL_LOCALES as readonly string[]).includes(l);

export interface AgreementDocument {
  kind: AgreementKind;
  version: string;
  locale: LegalLocale;
  sha256: string;
  /** The public page that shows the text the hash covers (the current version's text). */
  path: string;
}

export const LEGAL_DOCUMENTS: readonly AgreementDocument[] = [
  // v1.0 (apps/academorix/docs/src/internal/policies/legal/v1.0/SHA256SUMS): what production served and academies accepted until v1.0.1.
  doc(
    "terms",
    "1.0",
    "en",
    "8892da38a29c3b6f9f618f49644c49faefd05925a406f4a808904aad0070caf2",
    "/legal/terms",
  ),
  doc(
    "terms",
    "1.0",
    "ar",
    "db2e11ed84d9b67617a0002a04bf7f66f671e66aac0bda853191aad821ad969b",
    "/legal/terms",
  ),
  doc(
    "dpa",
    "1.0",
    "en",
    "f3f13e94aaa19dffe04a1dd65fc2a3c47cde4c18fbc805450d519b64d7ab78b5",
    "/legal/dpa",
  ),
  doc(
    "dpa",
    "1.0",
    "ar",
    "4567ea3af205e52b2f32b755ac71c9a100336e2de6c0ada7980a03905c659d56",
    "/legal/dpa",
  ),
  doc(
    "privacy_notice",
    "1.0",
    "en",
    "086530d025da7c9316c869d43ad64988e972db4c39a395c520d8ad47d84db2e3",
    "/legal/privacy",
  ),
  doc(
    "privacy_notice",
    "1.0",
    "ar",
    "eae7096a030e0f5594b991a12e6633de4c5429a3cfe615500b416de47a8c0162",
    "/legal/privacy",
  ),
  // v1.0.1 (apps/academorix/docs/src/internal/policies/legal/v1.0.1/SHA256SUMS): the company's registered name corrected; the archive.
  doc(
    "terms",
    "1.0.1",
    "en",
    "ef2e69bc3dcc4210d5996a9d463b5ee7c9b2a90da6358a2b31cbef7740c7068e",
    "/legal/terms",
  ),
  doc(
    "terms",
    "1.0.1",
    "ar",
    "f05d3a95142ddaf20fcedd9adbc159c41c3f6e56f798bd27deeade52ef562740",
    "/legal/terms",
  ),
  doc(
    "dpa",
    "1.0.1",
    "en",
    "c3bab85aebf42a40fcf0e947f0a712307a8189918008a8c19ddad9db18fde8f2",
    "/legal/dpa",
  ),
  doc(
    "dpa",
    "1.0.1",
    "ar",
    "3a29ffc654344f93421199445570382256eb748682abc8e3ca5479dc04764cf2",
    "/legal/dpa",
  ),
  doc(
    "privacy_notice",
    "1.0.1",
    "en",
    "a49afcebe343190b739a105542490a85dc54fcc4f9cc309b723715f4817f1246",
    "/legal/privacy",
  ),
  doc(
    "privacy_notice",
    "1.0.1",
    "ar",
    "1559b02d9ebbee1ad1da0655da332a7c7cd014a779e2e65ec1281083414a5e45",
    "/legal/privacy",
  ),
  // v1.0.2 (apps/academorix/docs/src/internal/policies/legal/v1.0.2/SHA256SUMS): the archive. The privacy notice and the DPA are the v1.0.1 files.
  doc(
    "terms",
    "1.0.2",
    "en",
    "e83a1eca36cd2a1983576c57eaa525941e0b8444e300201df06d4f9c50150f8a",
    "/legal/terms",
  ),
  doc(
    "terms",
    "1.0.2",
    "ar",
    "5c218f4b31f3c2aaa017a6ff3685cb3328bb17cc7cef660f6822dbe7e00ea275",
    "/legal/terms",
  ),
  doc(
    "dpa",
    "1.0.2",
    "en",
    "c3bab85aebf42a40fcf0e947f0a712307a8189918008a8c19ddad9db18fde8f2",
    "/legal/dpa",
  ),
  doc(
    "dpa",
    "1.0.2",
    "ar",
    "3a29ffc654344f93421199445570382256eb748682abc8e3ca5479dc04764cf2",
    "/legal/dpa",
  ),
  doc(
    "privacy_notice",
    "1.0.2",
    "en",
    "a49afcebe343190b739a105542490a85dc54fcc4f9cc309b723715f4817f1246",
    "/legal/privacy",
  ),
  doc(
    "privacy_notice",
    "1.0.2",
    "ar",
    "1559b02d9ebbee1ad1da0655da332a7c7cd014a779e2e65ec1281083414a5e45",
    "/legal/privacy",
  ),
  // v1.0.3 (apps/academorix/docs/src/internal/policies/legal/v1.0.3/SHA256SUMS): the AI route (ACA-3058,
  // material). The Terms are the v1.0.2 files.
  doc(
    "terms",
    "1.0.3",
    "en",
    "e83a1eca36cd2a1983576c57eaa525941e0b8444e300201df06d4f9c50150f8a",
    "/legal/terms",
  ),
  doc(
    "terms",
    "1.0.3",
    "ar",
    "5c218f4b31f3c2aaa017a6ff3685cb3328bb17cc7cef660f6822dbe7e00ea275",
    "/legal/terms",
  ),
  doc(
    "dpa",
    "1.0.3",
    "en",
    "b505c604e35e1f58d6edc729f85af38a8f6fce697a7c9496ffb4ec8f7335032b",
    "/legal/dpa",
  ),
  doc(
    "dpa",
    "1.0.3",
    "ar",
    "a9ea7cd61cc5b4d094fa9c1b30024b7c5da62a5c9283bc8a6b64e87896fe99db",
    "/legal/dpa",
  ),
  doc(
    "privacy_notice",
    "1.0.3",
    "en",
    "b3a408c3b9a2c89a51ad9801217dde8eca707b58988aa1a699beb5781df64631",
    "/legal/privacy",
  ),
  doc(
    "privacy_notice",
    "1.0.3",
    "ar",
    "a885ee6fed8bb75f34fdd78b6b5a763ada89993367622abb25e077550f554c87",
    "/legal/privacy",
  ),
  // v1.0.4 (apps/academorix/docs/src/internal/policies/legal/v1.0.4/SHA256SUMS): the brand in Arabic
  // script (ACA-3058, non-material). Only the Arabic privacy notice and DPA are new files.
  doc(
    "terms",
    "1.0.4",
    "en",
    "e83a1eca36cd2a1983576c57eaa525941e0b8444e300201df06d4f9c50150f8a",
    "/legal/terms",
  ),
  doc(
    "terms",
    "1.0.4",
    "ar",
    "5c218f4b31f3c2aaa017a6ff3685cb3328bb17cc7cef660f6822dbe7e00ea275",
    "/legal/terms",
  ),
  doc(
    "dpa",
    "1.0.4",
    "en",
    "b505c604e35e1f58d6edc729f85af38a8f6fce697a7c9496ffb4ec8f7335032b",
    "/legal/dpa",
  ),
  doc(
    "dpa",
    "1.0.4",
    "ar",
    "806e1984389693ad34e26f40c5ca92a3af449ade2278f45e0b24087836bdff1d",
    "/legal/dpa",
  ),
  doc(
    "privacy_notice",
    "1.0.4",
    "en",
    "b3a408c3b9a2c89a51ad9801217dde8eca707b58988aa1a699beb5781df64631",
    "/legal/privacy",
  ),
  doc(
    "privacy_notice",
    "1.0.4",
    "ar",
    "2a0f8c8463944554e30298aa6529870c476ad86604bc32b871c44bb3759f730f",
    "/legal/privacy",
  ),
  // v1.0.5 (apps/academorix/docs/src/internal/policies/legal/v1.0.5/SHA256SUMS): a signed record, never
  // served (Hetzner pack D1); the
  // owner-signed interim EU hosting (ACA-3137, material). All six documents are new files.
  doc(
    "terms",
    "1.0.5",
    "en",
    "1996f8cdd6c9454aa778f7e4a3810d977df82a70f4fdcec6e7424e47ad85c3a7",
    "/legal/terms",
  ),
  doc(
    "terms",
    "1.0.5",
    "ar",
    "825bf452e46c07144a9cce30ac2725a2d17f1ab2c9c75156a23117a8a8e134c2",
    "/legal/terms",
  ),
  doc(
    "dpa",
    "1.0.5",
    "en",
    "46736e6a7e4aee1e4413c07823a93b3e05e1b0cc6c24c097cfcf5ec5c30ffe24",
    "/legal/dpa",
  ),
  doc(
    "dpa",
    "1.0.5",
    "ar",
    "1cd77de8f32eac1e819c38260879a37a96c4531b7d4899ba2e749b20dc1ae060",
    "/legal/dpa",
  ),
  doc(
    "privacy_notice",
    "1.0.5",
    "en",
    "a0f348c8b4fd6018ff88c0158bde728a76f9d225aab0275d701aaee978153fee",
    "/legal/privacy",
  ),
  doc(
    "privacy_notice",
    "1.0.5",
    "ar",
    "75ea437b2e6da9f47b5aa8ec500ffe0a850ca6d4a15191258209d20886e98202",
    "/legal/privacy",
  ),
  // v1.0.6 (apps/academorix/docs/src/internal/policies/legal/v1.0.6/SHA256SUMS): current, the
  // owner-signed Hetzner hosting in Helsinki, Finland (Hetzner pack, 9 Dec 2026, ACA-4070, material).
  doc(
    "terms",
    "1.0.6",
    "en",
    "9ec056abdc7626fc11f725576a8e7f2dcc1b39ead8cc90faffeca0bdeba12338",
    "/legal/terms",
  ),
  doc(
    "terms",
    "1.0.6",
    "ar",
    "fe8849295372a9e3f08f3c3ae98eaecbebe4dea0fa1cb1e06aaa09aafd031435",
    "/legal/terms",
  ),
  doc(
    "dpa",
    "1.0.6",
    "en",
    "f26bd15e51ea1db99785d953d17debcefb219165ff15511fe3caf5da0836bee9",
    "/legal/dpa",
  ),
  doc(
    "dpa",
    "1.0.6",
    "ar",
    "90ac5191b5d57827dac09b8f96eacad613ec7f43a3d9068890477ec0f8f4258c",
    "/legal/dpa",
  ),
  doc(
    "privacy_notice",
    "1.0.6",
    "en",
    "8506864251b96805553df103d147d7256eb91521dfddeb0e78591863449a94b1",
    "/legal/privacy",
  ),
  doc(
    "privacy_notice",
    "1.0.6",
    "ar",
    "ef60ea24edbe5a9ae5b1e5e8aaf03de0bdadfe5f915bcd39c628a24550c89aa3",
    "/legal/privacy",
  ),
];

function doc(
  kind: AgreementKind,
  version: string,
  locale: LegalLocale,
  sha256: string,
  path: string,
): AgreementDocument {
  return { kind, version, locale, sha256, path };
}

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
 * one stays in the archive.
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
 *                 change (a v1.0 acceptance satisfies v1.0.1, `satisfyingVersions` in
 *                 `./legal-acceptance.ts`; the founding agreement counts only at its exact version)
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

export function agreementStanding(
  kind: AgreementKind,
  versionInForce: string | null,
  accepted: readonly AcceptedVersion[],
  versions: readonly LegalVersionInfo[] = LEGAL_VERSIONS,
): AgreementStandingOf {
  const mine = accepted.filter((a) => a.kind === kind).sort(latestFirst);
  const inRepo = kind !== "founding_agreement";
  if (
    versionInForce &&
    mine.some((a) => acceptanceSatisfies(a.version, versionInForce, inRepo, versions))
  )
    return { standing: "accepted", previous: null };
  const other = mine.find((a) => a.version !== versionInForce);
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
 * The documents' version a sign-up DPA word names: the sign-up page names the DPA "v1.0.2"
 * (`DPA_VERSION`; academies founded earlier recorded "v1.0" or "v1.0.1") and the documents are
 * version "1.0.2" ("1.0", "1.0.1"). Null for a word that names no version (the backfill's
 * "v1.0 (pre-record)").
 */
export function dpaDocumentVersion(dpaVersion: string): string | null {
  const m = /^v(\d+(?:\.\d+)*)$/.exec(dpaVersion.trim());
  return m ? (m[1] ?? null) : null;
}
