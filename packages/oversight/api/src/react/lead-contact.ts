import { useOversightWrite } from "./hooks";

/**
 * "Contact the academy's lead": the drafted message of an overdue triage, sent and recorded. The
 * safeguarding figures carry the record (`TriageOverdue.leadContact`), so they are asked again.
 */
export const useContactSafeguardingLead = () =>
  useOversightWrite("contactSafeguardingLead", ["safeguarding"]);
