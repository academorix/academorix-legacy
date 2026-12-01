import type { PartyRole, ReasonCode, VerificationPurpose, VerificationStatus } from "./contract";
import type { VerificationPolicy } from "./policy";

/** What an adapter returns: Academorix-owned enums only, never provider status names or raw payloads. */
export interface ProviderCapabilityResult {
  supported: boolean;
  /** Safe explanation for the policy engine, e.g. "country not covered". */
  note?: string;
}

export interface ProviderSession {
  providerSessionId: string;
  /** Short-lived vendor-hosted flow URL or SDK token. */
  launchUrl: string;
  expiresAt: string;
}

export interface ProviderDecision {
  providerSessionId: string;
  status: VerificationStatus;
  reasons: ReasonCode[];
  /** Normalized, minimized facts the policy needs. No ID numbers, no images. */
  facts: {
    documentCountry?: string;
    documentType?: string;
    documentExpiry?: string;
    isAdult?: boolean;
  };
  /** Vendor evidence reference for later deletion; the evidence itself stays at the vendor. */
  evidenceRef?: string;
}

export interface VerifyProviderWebhookInput {
  /** Exact raw body: the signature is checked over these bytes. */
  rawBody: Uint8Array;
  headers: Readonly<Record<string, string | undefined>>;
}

export interface VerifiedProviderEvent {
  providerEventId: string;
  providerSessionId: string;
  receivedAt: string;
}

export interface DeleteEvidenceResult {
  deleted: boolean;
}

type Locale = "en" | "ar" | "ru";

export interface IndividualVerificationProvider {
  readonly key: string;
  supports(policy: VerificationPolicy, country: string): Promise<ProviderCapabilityResult>;
  createSession(input: {
    caseId: string;
    purpose: VerificationPurpose;
    country: string;
    locale: Locale;
    callbackUrl: string;
  }): Promise<ProviderSession>;
  getDecision(input: { providerSessionId: string }): Promise<ProviderDecision>;
  /** Throws on a bad signature or a stale timestamp. */
  verifyWebhook(input: VerifyProviderWebhookInput): Promise<VerifiedProviderEvent>;
  deleteEvidence?(input: { evidenceRef: string }): Promise<DeleteEvidenceResult>;
}

type Source = "registry" | "document" | "declared";

/** KYB: one parent decision plus the linked persons who must each pass individual verification. */
export interface BusinessDecision extends ProviderDecision {
  /** Registry fields with provenance; a missing party is a coverage gap, not a rejection. */
  registry?: { legalName?: string; status?: string; source: Source };
  parties: { role: PartyRole; providerPartyId: string; ownershipPct?: number; source: Source }[];
}

export interface BusinessVerificationProvider {
  readonly key: string;
  supports(policy: VerificationPolicy, country: string): Promise<ProviderCapabilityResult>;
  createBusinessSession(input: {
    caseId: string;
    country: string;
    locale: Locale;
    callbackUrl: string;
  }): Promise<ProviderSession>;
  getBusinessDecision(input: { providerSessionId: string }): Promise<BusinessDecision>;
  verifyWebhook(input: VerifyProviderWebhookInput): Promise<VerifiedProviderEvent>;
  deleteEvidence?(input: { evidenceRef: string }): Promise<DeleteEvidenceResult>;
}
