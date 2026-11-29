/*
 * Leads (CRM) — the acquisition pipeline before an athlete exists: website forms, walk-ins,
 * referrals. A lead moves new → contacted → trial booked → trial done → offer → won / lost.
 * Pure rules: the stage machine, follow-up states, consent-aware contact, source attribution.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { SportKey } from "../sports/sports";
import type { LeadActivityId, LeadId, RegistrationId, TrialBookingId } from "./ids";

export type LeadStage =
  | "new"
  | "contacted"
  | "trial_booked"
  | "trial_done"
  | "offer"
  | "won"
  | "lost";

/** Board order (the kanban's columns). */
export const LEAD_STAGES: readonly LeadStage[] = [
  "new",
  "contacted",
  "trial_booked",
  "trial_done",
  "offer",
  "won",
  "lost",
];

export const LEAD_STAGE_LABELS: Readonly<Record<LeadStage, string>> = {
  new: "New",
  contacted: "Contacted",
  trial_booked: "Trial booked",
  trial_done: "Trial done",
  offer: "Offer",
  won: "Won",
  lost: "Lost",
};

export type LeadSource = "website" | "walk_in" | "referral" | "phone" | "social" | "event";

export const LEAD_SOURCES: readonly LeadSource[] = [
  "website",
  "walk_in",
  "referral",
  "phone",
  "social",
  "event",
];

export const LEAD_SOURCE_LABELS: Readonly<Record<LeadSource, string>> = {
  website: "Website form",
  walk_in: "Walk-in",
  referral: "Referral",
  phone: "Phone",
  social: "Social",
  event: "Open day / event",
};

export const LOST_REASONS = [
  "price",
  "schedule",
  "location",
  "chose_competitor",
  "no_response",
  "not_ready",
  "other",
] as const;
export type LostReason = (typeof LOST_REASONS)[number];

export const LOST_REASON_LABELS: Readonly<Record<LostReason, string>> = {
  price: "Price",
  schedule: "Schedule doesn't fit",
  location: "Location",
  chose_competitor: "Chose another academy",
  no_response: "Stopped responding",
  not_ready: "Child not ready",
  other: "Other",
};

/** Marketing consent as the lead gave it — never inferred. */
export interface LeadConsent {
  marketing: boolean;
  /** When and how it was given / withdrawn; null = never asked. */
  recordedAt: Iso | null;
  via: "web_form" | "in_person" | "phone" | "family_app" | null;
}

export interface Lead {
  id: LeadId;
  stage: LeadStage;
  source: LeadSource;
  /** Free text: the campaign, the referring family, the event. */
  sourceDetail: string | null;
  /** A referral's referring user (a current family), when known. */
  referredByUserId: Id<"user"> | null;
  contact: { firstName: string; lastName: string; email: string | null; phone: string | null };
  child: { firstName: string; dateOfBirth: IsoDate | null } | null;
  sportKey: SportKey | null;
  branchScopeId: Id<"scope"> | null;
  ownerUserId: Id<"user"> | null;
  consent: LeadConsent;
  followUpOn: IsoDate | null;
  lostReason: LostReason | null;
  trialBookingId: TrialBookingId | null;
  registrationId: RegistrationId | null;
  createdAt: Iso;
  updatedAt: Iso;
  stageChangedAt: Iso;
}

export type LeadActivityKind =
  | "note"
  | "call"
  | "email"
  | "whatsapp"
  | "meeting"
  | "stage"
  | "trial"
  | "system";

export interface LeadActivity {
  id: LeadActivityId;
  leadId: LeadId;
  kind: LeadActivityKind;
  body: string;
  at: Iso;
  byUserId: Id<"user"> | null;
  /** Outbound messages: whether it was a service reply or marketing. */
  purpose?: ContactPurpose;
}

// --- the stage machine ------------------------------------------------------------------------

export interface LeadMoveContext {
  /** The lead's trial booking status, if it has one. */
  trial: "booked" | "attended" | "no_show" | "cancelled" | null;
  lostReason?: LostReason | null;
}

/**
 * Why `lead` can't move to `to`, or null. Won is terminal (the athlete record takes over);
 * lost reopens to new only. Trial stages follow the trial booking; lost needs a reason.
 */
export function checkLeadMove(
  lead: Pick<Lead, "stage">,
  to: LeadStage,
  ctx: LeadMoveContext,
): string | null {
  if (lead.stage === to) return null;
  if (lead.stage === "won") return "A won lead is an athlete now — it can't move";
  if (lead.stage === "lost" && to !== "new") return "Reopen a lost lead to New first";
  if (to === "trial_booked" && !ctx.trial) return "Book a trial session first";
  if (to === "trial_done" && ctx.trial !== "attended")
    return ctx.trial === "no_show"
      ? "The child didn't attend the trial — rebook it or move the lead on"
      : "Record the trial as attended first";
  if (to === "lost" && !ctx.lostReason) return "Choose why the lead was lost";
  return null;
}

/** Stages a lead may move to from where it is (for the board's drop targets and menus). */
export function leadMoves(lead: Pick<Lead, "stage">, ctx: LeadMoveContext): LeadStage[] {
  return LEAD_STAGES.filter(
    (s) =>
      s !== lead.stage &&
      checkLeadMove(lead, s, { ...ctx, lostReason: ctx.lostReason ?? "other" }) === null,
  );
}

export const isOpenLead = (l: Pick<Lead, "stage">): boolean =>
  l.stage !== "won" && l.stage !== "lost";

// --- follow-ups -------------------------------------------------------------------------------

export type FollowUpState = "none" | "scheduled" | "due" | "overdue";

/** Due = today; overdue = before today. Closed leads never need a follow-up. */
export function followUpState(
  lead: Pick<Lead, "followUpOn" | "stage">,
  today: IsoDate,
): FollowUpState {
  if (!lead.followUpOn || !isOpenLead(lead)) return "none";
  if (lead.followUpOn < today) return "overdue";
  if (lead.followUpOn === today) return "due";
  return "scheduled";
}

// --- consent-aware contact -------------------------------------------------------------------

/**
 * `service` answers the enquiry the lead made (trial times, a registration link) — allowed
 * while the lead is open. `marketing` (offers, newsletters, campaigns) needs recorded consent.
 */
export type ContactPurpose = "service" | "marketing";

export function contactBlocker(
  lead: Pick<Lead, "consent" | "contact" | "stage">,
  purpose: ContactPurpose,
  channel: "email" | "phone" | "whatsapp",
): string | null {
  const reachable = channel === "email" ? lead.contact.email : lead.contact.phone;
  if (!reachable) return channel === "email" ? "No email address" : "No phone number";
  if (purpose === "marketing" && !lead.consent.marketing)
    return lead.consent.recordedAt ? "Opted out of marketing" : "No marketing consent recorded";
  if (purpose === "service" && lead.stage === "lost") return "Lead is closed";
  return null;
}

/** Split a selection into who may be messaged and who is skipped (with why). */
export function marketingAudience<L extends Pick<Lead, "id" | "consent" | "contact" | "stage">>(
  leads: readonly L[],
  purpose: ContactPurpose,
  channel: "email" | "phone" | "whatsapp",
): { eligible: L[]; skipped: { lead: L; reason: string }[] } {
  const eligible: L[] = [];
  const skipped: { lead: L; reason: string }[] = [];
  for (const l of leads) {
    const why = contactBlocker(l, purpose, channel);
    if (why) skipped.push({ lead: l, reason: why });
    else eligible.push(l);
  }
  return { eligible, skipped };
}

// --- attribution --------------------------------------------------------------------------------

export interface SourceStat {
  source: LeadSource;
  total: number;
  open: number;
  won: number;
  lost: number;
  /** won / (won + lost), 0–1; null until something has closed. */
  conversion: number | null;
}

export function sourceAttribution(leads: readonly Pick<Lead, "source" | "stage">[]): SourceStat[] {
  return LEAD_SOURCES.map((source) => {
    const of = leads.filter((l) => l.source === source);
    const won = of.filter((l) => l.stage === "won").length;
    const lost = of.filter((l) => l.stage === "lost").length;
    return {
      source,
      total: of.length,
      open: of.length - won - lost,
      won,
      lost,
      conversion: won + lost > 0 ? won / (won + lost) : null,
    };
  });
}

// --- input ------------------------------------------------------------------------------------

export interface LeadDraft {
  source: LeadSource;
  sourceDetail?: string | null;
  referredByUserId?: Id<"user"> | null;
  contact: { firstName: string; lastName: string; email?: string | null; phone?: string | null };
  child?: { firstName: string; dateOfBirth?: IsoDate | null } | null;
  sportKey?: SportKey | null;
  branchScopeId?: Id<"scope"> | null;
  marketingConsent: boolean;
  followUpOn?: IsoDate | null;
  note?: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

export function validateLeadDraft(d: LeadDraft): { field: string; message: string }[] {
  const e: { field: string; message: string }[] = [];
  if (!d.contact.firstName?.trim())
    e.push({ field: "contact.firstName", message: "First name is required" });
  if (!d.contact.lastName?.trim())
    e.push({ field: "contact.lastName", message: "Last name is required" });
  const email = d.contact.email?.trim();
  const phone = d.contact.phone?.trim();
  if (!email && !phone)
    e.push({ field: "contact.email", message: "Add an email or a phone number" });
  if (email && !EMAIL.test(email))
    e.push({ field: "contact.email", message: "Enter a valid email" });
  if (phone && !PHONE.test(phone))
    e.push({ field: "contact.phone", message: "Enter a valid phone number" });
  if (!LEAD_SOURCES.includes(d.source))
    e.push({ field: "source", message: "Choose where the lead came from" });
  if (d.source === "referral" && !d.referredByUserId && !d.sourceDetail?.trim())
    e.push({ field: "sourceDetail", message: "Who referred them?" });
  if (d.child && !d.child.firstName?.trim())
    e.push({ field: "child.firstName", message: "Child's first name is required" });
  return e;
}
