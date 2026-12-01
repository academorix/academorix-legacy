// Academorix file contract:
// Purpose: Resolves the provider adapter by key or for a new session behind the verification.provider kill switch, failing closed.
// Boundary: what provider-registry.driver declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { config } from "~encore/clients";

import { diditCredentials } from "../services/didit-secrets.service";
import type {
  BusinessVerificationProvider,
  IndividualVerificationProvider,
} from "../../verification/functions/domain.function";
import { diditKyb, diditKyc } from "./didit.driver";

/*
 * Resolves the individual-verification adapter. One provider today (Didit, POC); a second
 * (Veriff, 17.2) is added here behind its own kill switch, not by callers.
 */
const didit = diditKyc(diditCredentials);
const diditBusiness = diditKyb(diditCredentials);

/** The adapter by key — for webhooks, which keep landing results after a provider is switched off. */
export const kycProvider = (): IndividualVerificationProvider => didit;

/** The adapter that holds a stored row's evidence (by its `provider` key); null when unknown. */
export const providerByKey = (key: string): IndividualVerificationProvider | null =>
  key === didit.key ? didit : null;

const diditOn = async (): Promise<boolean> =>
  (await config.capabilityFlag({ key: "verification.provider.didit" })).on;

/**
 * The adapter a NEW session may use, or null when its kill switch (`verification.provider.<key>`,
 * a global capability flag in the config service, 17.7) is off. Fails closed: a config outage
 * propagates as an error and no session starts.
 */
export async function activeKycProvider(): Promise<IndividualVerificationProvider | null> {
  return (await diditOn()) ? didit : null;
}

/** The business (KYB) adapter for a NEW session, behind the same per-provider kill switch. */
export async function activeKybProvider(): Promise<BusinessVerificationProvider | null> {
  return (await diditOn()) ? diditBusiness : null;
}
