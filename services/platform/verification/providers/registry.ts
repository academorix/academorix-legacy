import { config } from "~encore/clients";

import { diditCredentials } from "../secrets";
import type { IndividualVerificationProvider } from "../domain";
import { diditKyc } from "./didit";

/*
 * Resolves the individual-verification adapter. One provider today (Didit, POC); a second
 * (Veriff, 17.2) is added here behind its own kill switch, not by callers.
 */
const didit = diditKyc(diditCredentials);

/** The adapter by key — for webhooks, which keep landing results after a provider is switched off. */
export const kycProvider = (): IndividualVerificationProvider => didit;

/** The adapter that holds a stored row's evidence (by its `provider` key); null when unknown. */
export const providerByKey = (key: string): IndividualVerificationProvider | null =>
  key === didit.key ? didit : null;

/**
 * The adapter a NEW session may use, or null when its kill switch (`verification.provider.<key>`,
 * a global capability flag in the config service, 17.7) is off. Fails closed: a config outage
 * propagates as an error and no session starts.
 */
export async function activeKycProvider(): Promise<IndividualVerificationProvider | null> {
  return (await config.capabilityFlag({ key: "verification.provider.didit" })).on ? didit : null;
}
