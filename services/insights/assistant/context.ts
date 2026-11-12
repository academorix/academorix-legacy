import { formatMoney, sport, type Money } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { attendance, commerce, people, scheduling } from "~encore/clients";

import {
  aiAllowedAthletes,
  assertAiConsent,
  namesAny,
  splitByConsent,
  withoutNames,
} from "./ai-consent";

/*
 * Context builders — what each AI capability may know. Every read goes to the owning service
 * through `~encore/clients` AS THE CALLER (their AuthData travels with the call), so the
 * assistant sees exactly what the asker could see in the product: a coach their teams, a
 * guardian their own children. Nothing here reads a
 * database.
 *
 * Each builder copies an explicit ALLOW-LIST of fields into a fresh object. Medical notes,
 * safeguarding, injuries, guardians' contact details, consents, documents, exact dates of birth,
 * RSVP / register notes (free text that can carry a reason), message text and attachments are
 * never copied (no builder reads a message thread at all) —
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
  /** family.billing: what the person can do next, each through the app's own screen. */
  actions?: AssistantActionWire[];
}

/**
 * A next step the assistant offers beside its answer (spec 058 E.42). Built from the records,
 * never from the model's text; the app opens its own screen, where the person confirms and the
 * write runs under the same permission checks as doing it by hand.
 */
export interface AssistantActionWire {
  kind: "pay_invoice";
  invoiceId: string;
  number: string;
  amountDue: Money;
}

const PAYABLE = new Set(["issued", "partially_paid", "overdue"]);
const MAX_ACTIONS = 3;

/** Pure: the payer's open invoices, oldest due first, as "pay" actions. */
export function billingActions(invoices: readonly BillingInvoice[]): AssistantActionWire[] {
  return invoices
    .filter((i) => PAYABLE.has(i.status) && i.amountDue.amountMinor > 0)
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0))
    .slice(0, MAX_ACTIONS)
    .map((i) => ({
      kind: "pay_invoice",
      invoiceId: i.id,
      number: i.number,
      amountDue: i.amountDue,
    }));
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

/** One athlete, as the caller sees them (coach, guardian, or the athlete themself). */
export async function athleteContext(athleteId: string): Promise<BuiltContext> {
  // C9: nothing about this athlete is read for AI without their AI consent.
  await assertAiConsent(athleteId);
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

type RegisterMark = {
  athleteId: string;
  firstName: string;
  status: string;
  minutesLate?: number | null;
};

/**
 * Pure: the register as sent (C9). Only athletes with AI consent appear, by first name with
 * their status and minutes late; the rest are only counted. No notes.
 */
export function registerFacts(
  marks: readonly RegisterMark[],
  allowed: ReadonlySet<string>,
): {
  register: { firstName: string; status: string; minutesLate: number | null }[];
  withheld: number;
} {
  const reg = splitByConsent(marks, (m) => m.athleteId, allowed);
  return {
    register: reg.kept.map((m) => ({
      firstName: m.firstName,
      status: m.status,
      minutesLate: m.minutesLate ?? null,
    })),
    withheld: reg.withheld,
  };
}

/** One session and (for the staff who manage it) its register: names + status, no notes. */
export async function eventContext(eventId: string): Promise<BuiltContext> {
  const d = await scheduling.event({ id: eventId });
  const sheet = d.canManage ? await attendance.attendance({ eventId }).catch(() => null) : null;
  const e = d.event;
  // C9: only athletes with AI consent appear in the register sent; the rest are only counted.
  const reg = sheet
    ? registerFacts(sheet.marks, await aiAllowedAthletes(sheet.marks.map((m) => m.athleteId)))
    : null;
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
      register: reg ? reg.register : null,
      ...(reg?.withheld ? { athletesWithoutAiConsent: reg.withheld } : {}),
    },
    records: 1 + (reg ? reg.register.length : 0),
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
  // C9: only children with AI consent are read and sent; the rest are only counted.
  const consent = splitByConsent(
    fam.children,
    (c) => c.athlete.id,
    await aiAllowedAthletes(fam.children.map((c) => c.athlete.id)),
  );
  const from = now.toISOString();
  const to = new Date(now.getTime() + 7 * DAY).toISOString();
  const children = await Promise.all(
    consent.kept.map(async (c) => {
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
  return {
    facts: {
      children,
      ...(consent.withheld ? { childrenWithoutAiConsent: consent.withheld } : {}),
    },
    records: children.length,
  };
}

const BILLING_INVOICES = 12;
const BILLING_HISTORY = 10;

type BillingChild = Awaited<ReturnType<typeof commerce.myEntitlements>>["children"][number];
type BillingInvoice = Awaited<ReturnType<typeof commerce.myInvoices>>["invoices"][number];

const amount = (m: Money) => formatMoney(m);

/**
 * The billing facts for a payer (spec 058 E.42): each child's session units and the recent
 * invoices with their lines — read through commerce's own family endpoints, so it is exactly
 * what the payer sees in the wallet. Allow-listed: no payer / lot / booking ids, no card or
 * payment details; children by first name (a full name in a line description is shortened too).
 * Amounts are pre-formatted from integer minor units so the model never does the arithmetic.
 */
export function billingFacts(
  allChildren: readonly BillingChild[],
  invoices: readonly BillingInvoice[],
  /**
   * C9: athletes with AI consent. The others' names and balances are held back, and so are
   * their invoices (lines, amounts, dates): dropped whole and counted, never sent masked.
   */
  allowed?: ReadonlySet<string>,
  /**
   * The family's children (people.family), so a child without AI consent who has no session
   * balance is held back too: their name is removed from line text, in any letter case.
   */
  family: readonly { athleteId: string; name: string }[] = [],
): BuiltContext {
  const consent = allowed
    ? splitByConsent(allChildren, (c) => c.athleteId, allowed)
    : { kept: [...allChildren], withheld: 0 };
  const children = consent.kept;
  const heldBack = allChildren.filter((c) => !children.includes(c));
  const heldBackNames = [
    ...heldBack.map((c) => c.athleteName),
    ...(allowed ? family.filter((c) => !allowed.has(c.athleteId)).map((c) => c.name) : []),
  ].flatMap((n) => [n, firstName(n)]);
  const names = new Map(children.map((c) => [c.athleteId, firstName(c.athleteName)]));
  const shorten = (text: string) =>
    withoutNames(
      children.reduce((t, c) => {
        const full = c.athleteName.trim();
        return full ? withoutNames(t, [full], firstName(full)) : t;
      }, text),
      heldBackNames,
    );
  // An invoice about a child without AI consent is left out whole (a family-level invoice with
  // no child stays); only the count is sent.
  const sendable = allowed
    ? invoices.filter((i) => !i.athleteId || allowed.has(i.athleteId))
    : [...invoices];
  const invoicesWithheld = invoices.length - sendable.length;
  const recent = sendable.slice(0, BILLING_INVOICES);
  // On a family-level invoice, a line that names a child without AI consent is left out
  // (review R3); the invoice keeps its totals and says how many lines were left out.
  const linesOf = (i: BillingInvoice) =>
    i.athleteId ? i.lines : i.lines.filter((l) => !namesAny(l.description, heldBackNames));
  return {
    facts: {
      children: children.map((c) => ({
        firstName: firstName(c.athleteName),
        sessionsAvailable: c.available,
        sessionsReserved: c.reserved,
        thisCycle: c.thisCycle,
        lots: c.lots
          .filter((l) => !l.isExpired && l.available + l.reserved > 0)
          .map((l) => ({
            source: l.source,
            available: l.available,
            reserved: l.reserved,
            expiresOn: l.expiresOn,
            expiringSoon: l.expiringSoon,
          })),
        reservations: c.reservations.map((r) => ({
          status: r.status,
          paidFrom: r.source,
          units: r.units,
          amount: r.amount ? amount(r.amount) : null,
          cancelDeadline: r.cancelDeadline,
        })),
        recentActivity: c.history.slice(0, BILLING_HISTORY).map((h) => ({
          kind: h.kind,
          at: h.at,
          units: h.units,
          availableChange: h.availableChange,
        })),
      })),
      invoices: recent.map((i) => ({
        number: i.number,
        child: i.athleteId ? (names.get(i.athleteId) ?? null) : null,
        status: i.status,
        issuedOn: i.issuedOn,
        dueOn: i.dueOn,
        paidOn: i.paidOn,
        lines: linesOf(i).map((l) => ({
          description: shorten(l.description),
          quantity: l.quantity,
          unitPrice: amount(l.unit),
          total: amount(l.total),
        })),
        ...(linesOf(i).length < i.lines.length
          ? { linesWithoutAiConsent: i.lines.length - linesOf(i).length }
          : {}),
        subtotal: amount(i.subtotal),
        discount: amount(i.discount),
        tax: amount(i.tax),
        taxRatePercent: i.rateBps / 100,
        total: amount(i.total),
        amountDue: amount(i.amountDue),
      })),
      ...(consent.withheld ? { childrenWithoutAiConsent: consent.withheld } : {}),
      ...(invoicesWithheld ? { invoicesWithoutAiConsent: invoicesWithheld } : {}),
    },
    records: children.length + recent.length,
  };
}

/** A payer's billing, as they see it in the wallet (commerce's family endpoints, as the caller). */
export async function familyBillingContext(): Promise<BuiltContext> {
  const [ent, inv, fam] = await Promise.all([
    commerce.myEntitlements(),
    commerce.myInvoices(),
    people.family(),
  ]);
  const family = familyNames(fam);
  const ids = [
    ...ent.children.map((c) => c.athleteId),
    ...inv.invoices.map((i) => i.athleteId).filter((x): x is string => !!x),
    ...family.map((c) => c.athleteId),
  ];
  return {
    ...billingFacts(ent.children, inv.invoices, await aiAllowedAthletes(ids), family),
    actions: billingActions(inv.invoices),
  };
}

/** The family's children as `billingFacts` reads them (id + full name; never sent as such). */
export const familyNames = (fam: {
  children: readonly { athlete: { id: string; firstName: string; lastName: string } }[];
}) =>
  fam.children.map((c) => ({
    athleteId: c.athlete.id,
    name: `${c.athlete.firstName} ${c.athlete.lastName}`,
  }));
