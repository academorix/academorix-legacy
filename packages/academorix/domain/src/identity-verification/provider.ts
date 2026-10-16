import type {
  FactSource,
  PartyRole,
  ProviderOutcomeStatus,
  ReasonCode,
  VerificationPurpose,
} from "./contract";
import type { VerificationPolicy } from "./policy";

/**
 * Provider-neutral adapter interfaces (ADR 0012). An adapter returns Academorix-owned enums only:
 * never a provider status name, never a raw payload. KYC and KYB are separate interfaces; one adapter
 * may implement both. Adapters live in the verification service; their secrets are `secret()`s.
 */

export interface ProviderCapabilityResult {
  supported: boolean;
  /** Safe explanation for the policy engine, e.g. "country not covered". */
  note?: string;
}

export interface ProviderSession {
  providerSessionId: string;
  /** Short-lived vendor-hosted flow URL or SDK token. Never logged, never stored past its expiry. */
  launchUrl: string;
  expiresAt: string;
}

/** The normalized, minimized facts a policy needs. No ID number, no name, no full date of birth, no image. */
export interface PersonFacts {
  documentCountry?: string;
  documentType?: "passport" | "national_id" | "residence_permit" | "driving_licence" | "other";
  /** `YYYY-MM-DD`; drives `verificationExpiresAt`. */
  documentExpiry?: string;
  isAdult?: boolean;
}

export interface ProviderDecision {
  providerSessionId: string;
  status: ProviderOutcomeStatus;
  reasons: ReasonCode[];
  facts: PersonFacts;
  /** Vendor evidence reference for later deletion; the evidence itself stays at the vendor. */
  evidenceRef?: string;
}

export interface VerifyProviderWebhookInput {
  /** Exact raw body: the signature is checked over these bytes. */
  rawBody: Uint8Array;
  headers: Readonly<Record<string, string | undefined>>;
  /** Injected clock for the replay window. */
  now: Date;
}

export interface VerifiedProviderEvent {
  /** Idempotency key: a repeat is acknowledged and dropped. */
  providerEventId: string;
  providerSessionId: string;
  /** The provider's own timestamp, already checked against the replay window. */
  occurredAt: string;
}

/** Thrown by `verifyWebhook`; the endpoint answers 401 and stores nothing. */
export class WebhookVerificationError extends Error {
  constructor(readonly reason: "bad_signature" | "stale_timestamp" | "malformed") {
    super(`webhook rejected: ${reason}`);
    this.name = "WebhookVerificationError";
  }
}

export interface DeleteEvidenceResult {
  deleted: boolean;
}

export type VerificationLocale = "en" | "ar" | "ru";

export interface IndividualVerificationProvider {
  readonly key: string;
  supports(policy: VerificationPolicy, country: string): Promise<ProviderCapabilityResult>;
  createSession(input: {
    /** Our case id, sent as the vendor's reference; never a user id or a name. */
    caseId: string;
    purpose: VerificationPurpose;
    country: string;
    locale: VerificationLocale;
    callbackUrl: string;
    checks: VerificationPolicy["checks"];
  }): Promise<ProviderSession>;
  /** The authoritative decision, fetched server-side; a client "success" callback is never trusted. */
  getDecision(input: { providerSessionId: string }): Promise<ProviderDecision>;
  /** Throws `WebhookVerificationError` on a bad signature or a stale timestamp. */
  verifyWebhook(input: VerifyProviderWebhookInput): Promise<VerifiedProviderEvent>;
  deleteEvidence?(input: { evidenceRef: string }): Promise<DeleteEvidenceResult>;
}

/** Normalized registry status of a legal entity. */
export type RegistryStatus = "active" | "inactive" | "dissolved" | "unknown";

/**
 * KYB: one parent decision plus the linked parties. Registry fields are restricted business-onboarding
 * data (operators and the entity's academy owners); a missing field is a coverage gap, not a rejection.
 */
export interface BusinessDecision extends Omit<ProviderDecision, "facts"> {
  registry?: {
    legalName?: string;
    /** Restricted: encrypted at rest, never in an event, a summary, a log or a notification. */
    registrationNumber?: string;
    entityType?: string;
    status: RegistryStatus;
    country: string;
    checkedAt: string;
    source: FactSource;
  };
  parties: {
    role: PartyRole;
    providerPartyId: string;
    /** Restricted (see `registry`); used only to invite the party to their own KYC case. */
    displayName?: string;
    ownershipPct?: number;
    source: FactSource;
  }[];
}

export interface BusinessVerificationProvider {
  readonly key: string;
  supports(policy: VerificationPolicy, country: string): Promise<ProviderCapabilityResult>;
  createBusinessSession(input: {
    caseId: string;
    country: string;
    locale: VerificationLocale;
    callbackUrl: string;
    /** What the academy declared; the provider resolves the registry record from it. */
    claim: { legalName: string; registrationNumber?: string };
  }): Promise<ProviderSession>;
  getBusinessDecision(input: { providerSessionId: string }): Promise<BusinessDecision>;
  verifyWebhook(input: VerifyProviderWebhookInput): Promise<VerifiedProviderEvent>;
  deleteEvidence?(input: { evidenceRef: string }): Promise<DeleteEvidenceResult>;
}

/** Which parties of a decision need their own KYC case under the policy (UBO threshold applied). */
export function partiesRequiringKyc(
  parties: BusinessDecision["parties"],
  rules: { partiesRequiringKyc: readonly PartyRole[]; uboThresholdPct: number | null },
): BusinessDecision["parties"] {
  return parties.filter((p) => {
    if (rules.partiesRequiringKyc.includes(p.role)) return true;
    return (
      p.role === "shareholder" &&
      rules.partiesRequiringKyc.includes("ubo") &&
      rules.uboThresholdPct !== null &&
      (p.ownershipPct ?? 0) >= rules.uboThresholdPct
    );
  });
}
