/*
 * Registration requests — a family asks for a place (family app, the academy's public link,
 * or at the front desk). Staff review, then accept into a team (the athlete record, first
 * membership and first invoice are created in one write), put the child on the team's
 * waitlist when it's full, or decline with a reason.
 */
import { isPlainPersonName } from "../people/athlete-drafts";
import type { Id, Iso, IsoDate } from "../core/ids";
import type { Gender } from "../people/people";
import type { SportKey } from "../sports/sports";
import type { LeadId, RegistrationId, WaitlistEntryId } from "./ids";

export type RegistrationChannel = "family_app" | "public_link" | "front_desk";

export const REGISTRATION_CHANNEL_LABELS: Readonly<Record<RegistrationChannel, string>> = {
  family_app: "Family app",
  public_link: "Public link",
  front_desk: "Front desk",
};

export type RegistrationStatus =
  | "submitted"
  | "in_review"
  | "accepted"
  | "waitlisted"
  | "declined"
  | "withdrawn";

export const REGISTRATION_STATUS_LABELS: Readonly<Record<RegistrationStatus, string>> = {
  submitted: "Submitted",
  in_review: "In review",
  accepted: "Accepted",
  waitlisted: "Waitlisted",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

export const REGISTRATION_TRANSITIONS: Readonly<
  Record<RegistrationStatus, readonly RegistrationStatus[]>
> = {
  submitted: ["in_review", "accepted", "waitlisted", "declined", "withdrawn"],
  in_review: ["accepted", "waitlisted", "declined", "withdrawn"],
  // A waitlisted request is placed through its offer; staff may still decline it.
  waitlisted: ["accepted", "declined", "withdrawn"],
  accepted: [],
  declined: [],
  withdrawn: [],
};

export interface RegistrationChild {
  firstName: string;
  lastName: string;
  dateOfBirth: IsoDate;
  gender: Gender;
  medicalNotes?: string | null;
}

export interface RegistrationGuardian {
  /** The signed-in family account (family app), or null for a public-link request. */
  userId: Id<"user"> | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
}

export interface Registration {
  id: RegistrationId;
  channel: RegistrationChannel;
  status: RegistrationStatus;
  submittedAt: Iso;
  child: RegistrationChild;
  /** When the family registers a child the academy already knows. */
  athleteId: Id<"athlete"> | null;
  guardian: RegistrationGuardian;
  sportKey: SportKey;
  /** The team the family asked for (null = "any team that fits"). */
  preferredTeamId: Id<"team"> | null;
  windowId: Id<"window"> | null;
  marketingConsent: boolean;
  message: string | null;
  leadId: LeadId | null;
  decidedAt: Iso | null;
  decidedByUserId: Id<"user"> | null;
  declineReason: string | null;
  /** What the decision produced. */
  result: {
    athleteId: Id<"athlete"> | null;
    teamId: Id<"team"> | null;
    enrollmentId: Id<"enrollment"> | null;
    invoiceId: Id<"invoice"> | null;
    waitlistEntryId: WaitlistEntryId | null;
  } | null;
}

export type RegistrationDecision = "start_review" | "accept" | "waitlist" | "decline" | "withdraw";

const TARGET: Readonly<Record<RegistrationDecision, RegistrationStatus>> = {
  start_review: "in_review",
  accept: "accepted",
  waitlist: "waitlisted",
  decline: "declined",
  withdraw: "withdrawn",
};

export const registrationStatusAfter = (d: RegistrationDecision): RegistrationStatus => TARGET[d];

/** Why `decision` can't be applied, or null. */
export function checkRegistrationDecision(
  r: Pick<Registration, "status">,
  decision: RegistrationDecision,
  input: { teamId?: string | null; reason?: string | null; teamFull?: boolean },
): string | null {
  const to = TARGET[decision];
  if (!REGISTRATION_TRANSITIONS[r.status].includes(to))
    return `A ${REGISTRATION_STATUS_LABELS[r.status].toLowerCase()} request can't be ${
      decision === "start_review" ? "reviewed" : REGISTRATION_STATUS_LABELS[to].toLowerCase()
    }`;
  if ((decision === "accept" || decision === "waitlist") && !input.teamId) return "Choose a team";
  if (decision === "accept" && input.teamFull)
    return "The team is full — add the child to its waitlist";
  if (decision === "waitlist" && input.teamFull === false)
    return "The team has a free place — accept the child instead";
  if (decision === "decline" && !input.reason?.trim()) return "Give the family a reason";
  return null;
}

export interface RegistrationRequestDraft {
  child: RegistrationChild;
  athleteId?: Id<"athlete"> | null;
  guardian: Omit<RegistrationGuardian, "userId">;
  sportKey: SportKey | "";
  preferredTeamId?: Id<"team"> | null;
  windowId?: Id<"window"> | null;
  marketingConsent: boolean;
  /** The public link must confirm the terms; the family app did at sign-up. */
  acceptTerms?: boolean;
  message?: string | null;
  /** Row 15.25: a friend's referral code from the join link (`?ref=`); the server drops an unusable one. */
  referralCode?: string | null;
  /**
   * Row 12.37: answers to the academy's own questions — the form key + version the options
   * offered. Required by the server when the academy assigned a form; dropped when it hasn't.
   */
  form?: RegistrationFormAnswers | null;
}

/** Answers to an academy-authored form (services/platform/forms), with the version answered. */
export interface RegistrationFormAnswers {
  key: string;
  version: number;
  answers: Record<string, unknown>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Context-free checks shared by the family app, the public form and the server. */
export function validateRegistrationRequest(
  d: RegistrationRequestDraft,
  today: IsoDate,
  channel: RegistrationChannel,
): { field: string; message: string }[] {
  const e: { field: string; message: string }[] = [];
  const nameMessage = "Use letters only (up to 40), without web addresses";
  if (!d.athleteId) {
    if (!d.child.firstName?.trim())
      e.push({ field: "child.firstName", message: "Child's first name is required" });
    else if (!isPlainPersonName(d.child.firstName))
      e.push({ field: "child.firstName", message: nameMessage });
    if (!d.child.lastName?.trim())
      e.push({ field: "child.lastName", message: "Child's last name is required" });
    else if (!isPlainPersonName(d.child.lastName))
      e.push({ field: "child.lastName", message: nameMessage });
    if (!d.child.dateOfBirth || !ISO_DATE.test(d.child.dateOfBirth))
      e.push({ field: "child.dateOfBirth", message: "Date of birth is required (YYYY-MM-DD)" });
    else if (d.child.dateOfBirth >= today)
      e.push({ field: "child.dateOfBirth", message: "Date of birth must be in the past" });
    if (d.child.gender !== "male" && d.child.gender !== "female")
      e.push({ field: "child.gender", message: "Choose a gender" });
  }
  if (!d.sportKey) e.push({ field: "sportKey", message: "Choose a programme" });
  // The family app sends a placeholder guardian name ("-"): the server replaces it with the
  // signed-in guardian's stored name, so the typed-name rule applies to the other channels only.
  const typedGuardian = channel !== "family_app";
  if (!d.guardian.firstName?.trim())
    e.push({ field: "guardian.firstName", message: "Your first name is required" });
  else if (typedGuardian && !isPlainPersonName(d.guardian.firstName))
    e.push({ field: "guardian.firstName", message: nameMessage });
  if (!d.guardian.lastName?.trim())
    e.push({ field: "guardian.lastName", message: "Your last name is required" });
  else if (typedGuardian && !isPlainPersonName(d.guardian.lastName))
    e.push({ field: "guardian.lastName", message: nameMessage });
  if (!d.guardian.email?.trim() || !EMAIL.test(d.guardian.email))
    e.push({ field: "guardian.email", message: "A valid email is required" });
  if (d.guardian.phone && !PHONE.test(d.guardian.phone.trim()))
    e.push({ field: "guardian.phone", message: "Enter a valid phone number" });
  if ((d.message?.length ?? 0) > 1000)
    e.push({ field: "message", message: "Keep the message under 1000 characters" });
  if (channel === "public_link" && !d.acceptTerms)
    e.push({ field: "acceptTerms", message: "Accept the terms to send the request" });
  return e;
}
