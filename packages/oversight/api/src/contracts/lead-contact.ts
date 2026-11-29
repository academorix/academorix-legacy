import type { ClockTime, Idempotent, OfficialRef } from "./common";

/*
 * SAFEGUARDING domain, "Contact the academy's lead" (design canvas, board CcSafeguarding): on a
 * triage that is past its time, the safeguarding lead sends the academy's own safeguarding lead
 * a short message. Counts and times only: the message is drafted from the alert's own figures
 * (when it was raised, how serious, when triage was due, how long over); it holds no case,
 * category, note or name, and neither does the record the server keeps of it (who, and when).
 *
 * - Needs `can.askForLead` (the safeguarding role); anyone else is `permission_denied`.
 * - A triage that is not in view, or is not overdue, is `not_found`.
 * - `failed_precondition`: `no_lead` (the academy names none: ask it for one instead) and
 *   `already_contacted` (once per overdue triage).
 */

export interface LeadContact {
  /** The overdue triage (`TriageOverdue.id`). */
  triageId: string;
  /** When the message was sent, on the sample day. */
  at: ClockTime;
  by: OfficialRef;
}

export interface LeadContactApi {
  /** Sends the drafted message to the academy's safeguarding lead and records that it was sent. */
  contactSafeguardingLead(input: { triageId: string } & Idempotent): Promise<LeadContact>;
}
