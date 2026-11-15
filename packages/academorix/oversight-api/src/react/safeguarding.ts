import { useOversightRead, useOversightWrite } from "./hooks";

/** Safeguarding as counts and times; by academy for the safeguarding role only. */
export const useSafeguarding = (scope?: string) =>
  useOversightRead("safeguarding", "getSafeguarding", { scope }, { keepPrevious: true });

/** "Ask for a lead": a requirement sent to an academy without a named safeguarding lead. */
export const useRequestSafeguardingLead = () =>
  useOversightWrite("requestSafeguardingLead", ["safeguarding", "academies"]);

/** How a mandatory report reaches the authority: the pack's clocks, the count by office, a sample. */
export const useReferralHandoff = () => useOversightRead("safeguarding", "getReferralHandoff");
