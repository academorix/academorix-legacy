import type { HandleRecord } from "../../chat/functions/handles.function";
import {
  bookedTrial,
  leadHandle,
  sessionsOn,
  type BoardSessionLike,
  type LeadLike,
  type TrialSessionLike,
} from "./owner-desk-rule";
import { daysBetween, firstName, localDay, PAGE_MAX } from "./role-facts";

/*
 * The front desk role tools (agent/tools/frontdesk.ts, ACA-2722), the pure part. Reads compose
 * what scheduling, people and the front desk station already answered the caller; writes are
 * previews the person approves on a server-built card and the subjects those approvals are bound
 * to. What reaches the model:
 *
 *   todays_sessions  today's sessions: title, team, time, venue, status, expected and confirmed
 *   trials_today     today's trial sessions with seats, the leads booked into them (by the
 *                    contact's first name), and the next week's trial sessions with seats left
 *   checkin_list     the check-in station's counts per session: expected, here, not coming. Never
 *                    a child: the station board names none, and pickups are never a tool
 *   book_trial       WRITE: a lead (handle) into a trial session (handle) with a seat left
 *   register_lead    WRITE: a new lead from what the person typed. It never records a marketing
 *                    consent (the family gives it in the app) and never takes a date of birth
 *
 * A lead's child is never named (no AI consent exists for a prospect): a lead is its contact's
 * first name. No email, phone, note or reason is ever read back.
 */

type AddHandle = (r: HandleRecord) => string;

// --- todays_sessions ----------------------------------------------------------------------------

const sessionHandle = (s: BoardSessionLike, add: AddHandle) =>
  add({ kind: "session", id: s.eventId, label: s.title, sub: s.teamName, at: s.start });

/** Today's sessions in the academy's own day, earliest first (at most PAGE_MAX). */
export function todaysSessionsFacts(
  sessions: readonly BoardSessionLike[],
  day: string,
  timeZone: string,
  add: AddHandle,
) {
  const today = sessionsOn(sessions, day, timeZone).sort((a, b) => a.start.localeCompare(b.start));
  const shown = today.slice(0, PAGE_MAX);
  return {
    model: {
      day,
      timeZone,
      count: today.length,
      cancelled: today.filter((s) => s.status === "cancelled").length,
      sessions: shown.map((s) => ({
        handle: sessionHandle(s, add),
        title: s.title,
        kind: s.kind,
        status: s.status,
        team: s.teamName,
        start: s.start,
        end: s.end,
        venue: s.venue,
        athletesExpected: s.rosterSize,
        rsvpConfirmed: s.rsvp.confirmed,
      })),
      ...(today.length > shown.length ? { moreSessions: today.length - shown.length } : {}),
    },
    raw: { count: today.length },
  };
}

// --- trials_today -------------------------------------------------------------------------------

/** A trial session's handle; its seats ride along so book_trial can refuse a full one first. */
export const trialSessionHandle = (t: TrialSessionLike, add: AddHandle) =>
  add({
    kind: "session",
    id: t.id,
    label: t.title,
    sub: t.teamName,
    at: t.startsAt,
    data: { trial: true, booked: t.booked, capacity: t.capacity, blocker: t.blocker },
  });

const seatsLeft = (t: TrialSessionLike) => Math.max(0, t.capacity - t.booked);

const trialFact = (t: TrialSessionLike, add: AddHandle) => ({
  handle: trialSessionHandle(t, add),
  title: t.title,
  team: t.teamName,
  venue: t.venue,
  start: t.startsAt,
  booked: t.booked,
  capacity: t.capacity,
  seatsLeft: seatsLeft(t),
  ...(t.blocker ? { closed: true } : {}),
});

/**
 * Today's trial sessions, the leads booked into today's trials (contact first name, stage) and the
 * next 7 days' trial sessions that still take a booking (at most 10), for book_trial.
 */
export function trialsTodayFacts(
  trials: readonly TrialSessionLike[],
  leads: readonly LeadLike[] | null,
  day: string,
  timeZone: string,
  add: AddHandle,
) {
  const sorted = [...trials].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const today = sorted.filter((t) => localDay(t.startsAt, timeZone) === day);
  const upcoming = sorted
    .filter((t) => {
      const d = localDay(t.startsAt, timeZone);
      return d > day && daysBetween(day, d) <= 7 && seatsLeft(t) > 0 && !t.blocker;
    })
    .slice(0, 10);
  const booked = (leads ?? []).filter((l) => {
    const t = bookedTrial(l);
    return t !== null && l.trial !== null && localDay(l.trial.session.startsAt, timeZone) === day;
  });
  return {
    model: {
      day,
      timeZone,
      today: today.slice(0, PAGE_MAX).map((t) => trialFact(t, add)),
      ...(leads
        ? {
            bookedToday: booked.slice(0, PAGE_MAX).map((l) => ({
              handle: leadHandle(l, add),
              contact: firstName(l.contact.firstName) || null,
              stage: l.stage,
              session: l.trial?.session.title ?? null,
            })),
          }
        : { bookedToday: "not available" }),
      upcomingWithSeats: upcoming.map((t) => trialFact(t, add)),
    },
    raw: { today: today.length, booked: booked.length },
  };
}

// --- checkin_list -------------------------------------------------------------------------------

/** The front desk station's session (StationSessionWire), the fields read here. */
export interface StationSessionLike {
  eventId: string;
  title: string;
  teamName: string;
  startsAt: string;
  endsAt: string;
  phase: string;
  cancelled: boolean;
  counts: { expected: number; here: number; notComing: number; total: number };
}

/** Today's check-in board as counts per session: never a child, never a pickup. */
export function checkinFacts(
  board: { date: string; sessions: readonly StationSessionLike[] },
  add: AddHandle,
) {
  const shown = board.sessions.slice(0, PAGE_MAX);
  const live = board.sessions.filter((s) => !s.cancelled);
  return {
    model: {
      day: board.date,
      totals: {
        expected: live.reduce((n, s) => n + s.counts.expected, 0),
        here: live.reduce((n, s) => n + s.counts.here, 0),
        notComing: live.reduce((n, s) => n + s.counts.notComing, 0),
      },
      sessions: shown.map((s) => ({
        handle: add({
          kind: "session",
          id: s.eventId,
          label: s.title,
          sub: s.teamName,
          at: s.startsAt,
        }),
        title: s.title,
        team: s.teamName,
        start: s.startsAt,
        end: s.endsAt,
        phase: s.phase,
        cancelled: s.cancelled,
        expected: s.counts.expected,
        here: s.counts.here,
        notComing: s.counts.notComing,
        onRoster: s.counts.total,
      })),
      ...(board.sessions.length > shown.length
        ? { moreSessions: board.sessions.length - shown.length }
        : {}),
    },
    raw: { sessions: board.sessions.length },
  };
}

// --- book_trial ---------------------------------------------------------------------------------

export const TRIAL_NOT_A_TRIAL = "Pick a trial session from trials_today.";
export const TRIAL_FULL = "That trial session takes no more bookings: pick another one.";
export const LEAD_CLOSED =
  "That lead is closed (won or lost): reopen it in Leads before booking a trial.";

/** Why this lead can't be booked into this session, or null (people re-checks both). */
export function trialRefusal(
  lead: { data?: Record<string, unknown> },
  session: { data?: Record<string, unknown> },
): string | null {
  const stage = String(lead.data?.stage ?? "");
  if (stage === "won" || stage === "lost") return LEAD_CLOSED;
  if (session.data?.trial !== true) return TRIAL_NOT_A_TRIAL;
  const booked = Number(session.data.booked ?? 0);
  const capacity = Number(session.data.capacity ?? 0);
  if (session.data.blocker || booked >= capacity) return TRIAL_FULL;
  return null;
}

/** What a book_trial approval is bound to. */
export const trialSubject = (leadId: string, sessionId: string): Record<string, unknown> => ({
  leadId,
  sessionId,
});

// --- register_lead ------------------------------------------------------------------------------

/** Where a lead the desk registers came from (a referral needs who referred: the Leads screen). */
export const DESK_LEAD_SOURCES: readonly ["walk_in", "phone", "event", "social", "website"] = [
  "walk_in",
  "phone",
  "event",
  "social",
  "website",
];
export type DeskLeadSource = (typeof DESK_LEAD_SOURCES)[number];

const SOURCE_WORD: Record<DeskLeadSource, string> = {
  walk_in: "walk-in",
  phone: "phone",
  event: "event",
  social: "social media",
  website: "website",
};

const NAME = /^[\p{L}][\p{L}\p{M}' .-]{0,59}$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

export const LEAD_NAME_REFUSED = "Give the contact's first and last name (letters only).";
export const LEAD_CONTACT_REFUSED = "Add a valid email or phone number for the contact.";
export const LEAD_CHILD_REFUSED = "Give only the child's first name (letters only).";

export interface LeadInputLike {
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  childFirstName?: string | null;
  source: DeskLeadSource;
}

export interface LeadDraftOut {
  source: DeskLeadSource;
  contact: { firstName: string; lastName: string; email: string | null; phone: string | null };
  child: { firstName: string } | null;
}

/** The lead as it will be saved, or the reason it can't be (people validates it again). */
export function leadDraft(i: LeadInputLike): { draft: LeadDraftOut } | { refused: string } {
  const first = i.firstName.trim();
  const last = i.lastName.trim();
  if (!NAME.test(first) || !NAME.test(last)) return { refused: LEAD_NAME_REFUSED };
  const email = i.email?.trim().toLowerCase() || null;
  const phone = i.phone?.trim() || null;
  if ((!email && !phone) || (email && !EMAIL.test(email)) || (phone && !PHONE.test(phone)))
    return { refused: LEAD_CONTACT_REFUSED };
  const child = i.childFirstName?.trim() || null;
  if (child && (!NAME.test(child) || /\s/.test(child))) return { refused: LEAD_CHILD_REFUSED };
  return {
    draft: {
      source: i.source,
      contact: { firstName: first, lastName: last, email, phone },
      child: child ? { firstName: child } : null,
    },
  };
}

/** What a register_lead approval is bound to: exactly what will be saved. */
export const leadSubject = (d: LeadDraftOut): Record<string, unknown> => ({
  source: d.source,
  contact: { ...d.contact },
  child: d.child ? { ...d.child } : null,
});

/** The draft back out of an approved subject (the write saves only what was approved). */
export function draftFromSubject(s: Record<string, unknown>): LeadDraftOut | null {
  const c = s.contact;
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  const contact = Object.fromEntries(Object.entries(c));
  const source = DESK_LEAD_SOURCES.find((x) => x === s.source);
  if (!source || typeof contact.firstName !== "string" || typeof contact.lastName !== "string")
    return null;
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  const child =
    s.child && typeof s.child === "object" ? Object.fromEntries(Object.entries(s.child)) : null;
  return {
    source,
    contact: {
      firstName: contact.firstName,
      lastName: contact.lastName,
      email: text(contact.email),
      phone: text(contact.phone),
    },
    child: child && typeof child.firstName === "string" ? { firstName: child.firstName } : null,
  };
}

/** The approval card's lines: exactly what will be saved, and that no consent is recorded. */
export function leadPreviewLines(d: LeadDraftOut): string[] {
  return [
    `Contact: ${d.contact.firstName} ${d.contact.lastName}`,
    ...(d.contact.phone ? [`Phone: ${d.contact.phone}`] : []),
    ...(d.contact.email ? [`Email: ${d.contact.email}`] : []),
    ...(d.child ? [`Child: ${d.child.firstName}`] : []),
    `Came from: ${SOURCE_WORD[d.source]}`,
    "No marketing consent is recorded: the family gives it in the app.",
  ];
}
