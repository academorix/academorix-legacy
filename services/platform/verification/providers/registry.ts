import type {
  BusinessVerificationProvider,
  IndividualVerificationProvider,
  ProviderBase,
} from "../domain";
import { diditCredentials } from "../secrets";
import { didit } from "./didit";

/*
 * Resolves the active adapters. One provider today (Didit, the POC of the plan); a second (Veriff,
 * 17.2) is added here behind a per-provider kill switch (17.7), never by callers. Cases record the
 * provider key on each attempt, so the webhook, reconciliation and deletion jobs resolve the
 * adapter that created the session even after the default changes.
 */
const diditProvider = didit(diditCredentials);

const BY_KEY: Record<string, IndividualVerificationProvider & BusinessVerificationProvider> = {
  [diditProvider.key]: diditProvider,
};

export const kycProvider = (): IndividualVerificationProvider => diditProvider;
export const kybProvider = (): BusinessVerificationProvider => diditProvider;

/** The adapter a stored attempt was created with; null for an unknown (removed) key. */
export function providerByKey(
  key: string,
): (ProviderBase & IndividualVerificationProvider & BusinessVerificationProvider) | null {
  return BY_KEY[key] ?? null;
}
