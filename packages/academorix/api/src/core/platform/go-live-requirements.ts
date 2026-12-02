/**
 * @file go-live-requirements.ts
 * @description The go-live requirements and the agreements an academy accepts in the console
 * (ACA-2165 server, ACA-2585 client). One page answer, read and written through two methods:
 *
 *   goLiveRequirements   GET  /tenancy/requirements        owners and admins (`settings.tenant.view`)
 *   acceptAgreement      POST /tenancy/agreements/accept   owners and admins in their own session
 *
 * Tenant, scope and the member come from the session, never from the request. An acceptance is one
 * agreement at a time: the terms and the data processing agreement are separate calls. The version,
 * language and SHA-256 sent are the ones the page showed for that agreement (`GoLiveAgreement`),
 * echoed back so the server can refuse a document that changed (`aborted`: reload and read it
 * again); the client never invents a version. The server records who (the member), when (its own
 * clock), the version and the hash, and answers the page again. `canAccept` is the server's answer
 * to "may this person accept here"; a screen shows Accept only when it is true.
 */
import type {
  AcceptanceAuthority,
  AcceptanceMethod,
  AgreementKind,
  GoLiveGate,
  LegalLocale,
  RequirementKey,
  RequirementSource,
  RequirementStatus,
  RequirementsKind,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/** One displayed document of an agreement: the hash covers exactly the text shown in this language. */
export interface GoLiveAgreementDocument {
  locale: LegalLocale;
  sha256: string;
  /** The public page that shows the text (a path on the Academorix site, or an https link). */
  path: string;
}

/** A recorded acceptance, as the page shows it (who, when and which version). */
export interface GoLiveAgreementAcceptance {
  kind: AgreementKind;
  version: string;
  locale: LegalLocale;
  documentSha256: string;
  /** The name the member typed when they accepted (`erased` once their account is erased). */
  signerName: string;
  /** Their console role word when they accepted (owner, admin). */
  signerRole: string;
  method: AcceptanceMethod;
  authority: AcceptanceAuthority;
  /** The version this acceptance replaced; null for a first acceptance. */
  supersedesVersion: string | null;
  /** UTC, ISO 8601, the server's clock. */
  acceptedAt: string;
  orderForm: boolean;
}

/** An earlier version was accepted and a newer one is in force: the academy is asked again. */
export interface GoLiveAgreementRenewal {
  previousVersion: string;
  previousAcceptedAt: string;
}

/** One agreement the academy owes. */
export interface GoLiveAgreement {
  kind: AgreementKind;
  status: RequirementStatus;
  /** The version accepted now; null while it cannot be (the founding agreement before it is published). */
  version: string | null;
  /** False: nothing can be accepted yet (show that, never a button). */
  available: boolean;
  /** The documents of that version, one per language. */
  documents: GoLiveAgreementDocument[];
  /** The acceptance that satisfies the current version; null = to do. */
  acceptance: GoLiveAgreementAcceptance | null;
  /** Set while only an earlier version is accepted. */
  renewal: GoLiveAgreementRenewal | null;
  /** Signed as an order form (the founding agreement). */
  orderForm: boolean;
}

/** The facts behind a derived item: counts and words only. */
export type GoLiveRequirementDetail =
  | {
      kind: "payout";
      state: "not_started" | "onboarding" | "restricted" | "active";
      dueCount: number;
    }
  /** The business verification case behind the business row (ACA-2586 register); null before one is opened. */
  | { kind: "business_verification"; caseId: string | null }
  | { kind: "background_checks"; total: number; valid: number; expired: number; missing: number }
  /**
   * ACA-3101 (CTO ruling 2 Dec): `leadCount` counts leads anywhere in the academy (branch or root);
   * `academyWide` is true only with a root lead. Branch leads only: the item is done (go-live is not
   * blocked) and the page shows the academy-wide lead as a to-do.
   */
  | { kind: "safeguarding_lead"; leadCount: number | null; academyWide: boolean };

/** One row of the list, in the order the server gives (the order the gate reads). */
export interface GoLiveRequirementItem {
  key: RequirementKey;
  source: RequirementSource;
  /** Counts toward the go-live gate. */
  gates: boolean;
  status: RequirementStatus;
  /** The reviewer's reason on an asked-again or rejected item; null otherwise. */
  reason: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  detail: GoLiveRequirementDetail | null;
}

/** `GET /tenancy/requirements`, and the answer to an acceptance. */
export interface GoLiveRequirements {
  kind: RequirementsKind;
  /** "Verified academy": every verification item the academy's kind needs is approved. */
  verified: boolean;
  verifiedAt: string | null;
  /** A founding offer applies: the founding agreement is on the list. */
  foundingOffer: boolean;
  gate: GoLiveGate;
  items: GoLiveRequirementItem[];
  agreements: GoLiveAgreement[];
  /** The caller may accept agreements here (the server's answer, never recomputed). */
  canAccept: boolean;
}

/** One acceptance: the agreement and the exact document the page showed, plus the typed name. */
export interface AcceptAgreementInput extends Idempotent {
  kind: AgreementKind;
  /** `GoLiveAgreement.version`, as shown. */
  version: string;
  /** The language of the document shown. */
  locale: LegalLocale;
  /** That document's `sha256`, as shown. */
  documentSha256: string;
  /** The member's full name, typed by them (2 to 120 characters). */
  signerName: string;
}

export interface GoLiveRequirementsApi {
  /** `GET /tenancy/requirements` — the list, the agreements, the go-live gate and who may accept. */
  goLiveRequirements(): Promise<GoLiveRequirements>;
  /** `POST /tenancy/agreements/accept` — record one acceptance; answers the page again. */
  acceptAgreement(input: AcceptAgreementInput): Promise<GoLiveRequirements>;
}
