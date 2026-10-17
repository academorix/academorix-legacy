import { diditCredentials } from "../secrets";
import type { IndividualVerificationProvider } from "../domain";
import { diditKyc } from "./didit";

/*
 * Resolves the active individual-verification adapter. One provider today (Didit, POC); a second
 * (Veriff, 17.2) is added here behind a per-provider kill switch (17.7), not by callers.
 */
const didit = diditKyc(diditCredentials);

export const kycProvider = (): IndividualVerificationProvider => didit;
