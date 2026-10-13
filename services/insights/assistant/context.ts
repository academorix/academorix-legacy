import { sport } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { attendance, messaging, people, scheduling } from "~encore/clients";

/*
 * Context builders — what each AI capability may know. Every read goes to the owning service
 * through `~encore/clients` AS THE CALLER (their AuthData travels with the call), so the
 * assistant sees exactly what the asker could see in the product: a coach their teams, a
 * guardian their own children, a thread member their own thread. Nothing here reads a
 * database.
 *
 * Each builder copies an explicit ALLOW-LIST of fields into a fresh object. Medical notes,
 * safeguarding, injuries, guardians' contact details, consents, documents, exact dates of birth,
 * RSVP / register notes (free text that can carry a reason) and attachments are never copied —
 * the model cannot leak what it was never sent. Children appear by first name only.
 */

const DAY = 86_400_000;

export interface BuiltContext {
  /** Allow-listed facts, serialised into the prompt. */
  facts: unknown;
  /** How many records the facts were drawn from (audited as a count). */
  records: number;
  /** Ids the handler needs afterwards (never sent to the model). */
  enrollments?: { id: string; sportKey: string }[];
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

/** One athlete, as the caller sees them (coach, guardian, or the athlete themself). */
export async function athleteContext(athleteId: string): Promise<BuiltContext> {
  const [p, att] = await Promise.all([
    people.athleteProfile({ id: athleteId }),
    attendance.athleteAttendance({ athleteId }).catch(() => null),
  ]);
  const teams = p.enrollments.map((e) => {
    const defs = sport(e.sportKey).attributeSet.attributes;
    return {
      team: e.team.name,
      ageGroup: e.team.ageGroup,
      sport: sport(e.sportKey).name,
      squadRole: e.squadRole,
      shirtNumber: e.jerseyNumber,
      // Only attributes the sport defines (sport-agnostic labels from `sport(key)`).
      attributes: defs
        .filter((d) => e.attributes[d.key] !== undefined)
        .map((d) => ({ name: d.label, value: e.attributes[d.key], unit: d.unit ?? null })),
    };
  });
  return {
    facts: {
      athlete: { firstName: p.athlete.firstName, age: p.age },
      teams,
      attendance: att ? { ratePercent: att.rate, counts: att.counts } : null,
    },
    records: 1 + p.enrollments.length + (att ? 1 : 0),
    enrollments: p.enrollments.map((e) => ({ id: e.id, sportKey: e.sportKey })),
  };
}

/** One session and (for the staff who manage it) its register: names + status, no notes. */
export async function eventContext(eventId: string): Promise<BuiltContext> {
  const d = await scheduling.event({ id: eventId });
  const sheet = d.canManage ? await attendance.attendance({ eventId }).catch(() => null) : null;
  const e = d.event;
  return {
    facts: {
      session: {
        title: e.title,
        kind: e.kind,
        status: e.status,
        team: d.team.name,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        venue: e.venue,
        opponent: e.opponent,
        result: e.result,
      },
      rsvp: d.rsvp,
      register: sheet
        ? sheet.marks.map((m) => ({
            firstName: m.firstName,
            status: m.status,
            minutesLate: m.minutesLate,
          }))
        : null,
    },
    records: 1 + (sheet ? sheet.marks.length : 0),
  };
}

/** The coach's day: today's sessions and the coming week's, with RSVP counts. */
export async function coachDayContext(now = new Date()): Promise<BuiltContext> {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const { items } = await scheduling.events({
    from: start.toISOString(),
    to: new Date(start.getTime() + 8 * DAY).toISOString(),
    view: "coach",
  });
  const end = start.getTime() + DAY;
  const row = (s: (typeof items)[number]) => ({
    title: s.event.title,
    kind: s.event.kind,
    status: s.event.status,
    team: s.team.name,
    startsAt: s.event.startsAt,
    venue: s.event.venue,
    opponent: s.event.opponent,
    rsvp: s.rsvp,
  });
  const at = (s: (typeof items)[number]) => Date.parse(s.event.startsAt);
  return {
    facts: {
      today: items.filter((s) => at(s) < end).map(row),
      nextSevenDays: items.filter((s) => at(s) >= end).map(row),
    },
    records: items.length,
  };
}

/** A guardian's week: each of their children's attendance and coming sessions. */
export async function familyWeekContext(now = new Date()): Promise<BuiltContext> {
  const fam = await people.family();
  const from = now.toISOString();
  const to = new Date(now.getTime() + 7 * DAY).toISOString();
  const children = await Promise.all(
    fam.children.map(async (c) => {
      const [att, ev] = await Promise.all([
        attendance.athleteAttendance({ athleteId: c.athlete.id }).catch(() => null),
        scheduling
          .events({ from, to, view: "family", athleteId: c.athlete.id })
          .then((r) => r.items)
          .catch(() => []),
      ]);
      return {
        firstName: c.athlete.firstName,
        age: c.age,
        teams: c.enrollments.map((e) => e.team.name),
        attendance: att ? { ratePercent: att.rate, counts: att.counts } : null,
        comingSessions: ev.map((s) => ({
          title: s.event.title,
          kind: s.event.kind,
          status: s.event.status,
          startsAt: s.event.startsAt,
          venue: s.event.venue,
        })),
      };
    }),
  );
  return { facts: { children }, records: children.length };
}

const THREAD_MESSAGES = 40;

/**
 * A conversation the caller is a member of. Oversight reads (the DSL reading a thread they are
 * not in) are refused: the assistant is never a way around membership. Bodies only — no
 * attachments, no receipts; senders by first name. The engine redacts contact details too.
 */
export async function threadContext(threadId: string): Promise<BuiltContext> {
  const t = await messaging.messageThread({ threadId });
  if (t.oversight) throw APIError.notFound("conversation not found");
  const messages = t.messages.slice(-THREAD_MESSAGES).map((m) => ({
    from: m.mine ? "me" : firstName(m.sender.name),
    sentAt: m.sentAt,
    text: m.body,
  }));
  return { facts: { subject: t.subject, messages }, records: messages.length };
}
