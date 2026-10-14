/*
 * Public ids for M4 Enrollment & CRM. Kept beside the module (like commerce's) so the
 * shared `ID_PREFIX` table stays untouched; the prefixes are reserved all the same.
 */
export type LeadId = `led_${string}`;
export type LeadActivityId = `lac_${string}`;
export type RegistrationId = `rgn_${string}`;
export type WaitlistEntryId = `wle_${string}`;
export type OfferId = `ofr_${string}`;
export type TrialBookingId = `tbk_${string}`;

export const ENROLLMENT_ID_PREFIX = {
  lead: "led",
  leadActivity: "lac",
  registration: "rgn",
  waitlistEntry: "wle",
  offer: "ofr",
  trialBooking: "tbk",
} as const;
