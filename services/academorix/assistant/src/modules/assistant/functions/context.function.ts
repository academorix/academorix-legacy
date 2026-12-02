import { formatMoney, sport, type Money } from "@academorix/domain";
import { attendance, commerce, people, planner, scheduling, wearables } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import type { ProcessedAbroad } from "../../agent/functions/processed-in-facts.function";
import {
  aiAllowedAthletes,
  assertAiConsent,
  namesAny,
  splitByConsent,
  withoutNames,
} from "../../ai_consent/functions/ai-consent.function";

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
 *
 * Each builder takes an optional `authData` (the chat agent passes the caller's explicitly; the
 * cards rely on the request context). `rows` names the record behind each listed item (ids,
 * never sent to the model: the agent turns them into handles) and `raw` keeps typed values
 * (Money in integer minor units) where `facts` pre-formats them; `facts` is unchanged.
 */

/** The record behind one listed item of `facts` (never sent to the model). */
export interface RowRef {
  kind: "team" | "athlete" | "session" | "invoice" | "booking";
  id: string;
  label: string;
  sub?: string | null;
  at?: string | null;
  data?: Record<string, unknown>;
}

const opts = (authData?: AuthData) => (authData ? { authData } : undefined);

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
  /** Records behind list items: a dotted path into `facts` (e.g. "children.0.comingSessions") → one per item. */
  rows?: Record<string, RowRef[]>;
  /** Typed values for answer blocks where `facts` pre-formats them (Money in minor units). */
  raw?: unknown;
  /**
   * video.match-summary: the numbers were made by the demo engine (video-analysis' `sample` mark),
   * so the answer is labelled "Sample result" (agent/sample-facts.ts).
   */
  sample?: boolean;
  /**
   * video.match-summary: the numbers were processed outside Qatar (Doha), so the draft carries the
   * processing notice (agent/processed-in-facts.ts). Null or absent: nothing to disclose.
   */
  processedIn?: ProcessedAbroad | null;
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
export async function athleteContext(
  athleteId: string,
  authData?: AuthData,
): Promise<BuiltContext> {
  // C9: nothing about this athlete is read for AI without their AI consent.
  await assertAiConsent(athleteId, authData);
  const [p, att] = await Promise.all([
    people.athleteProfile({ id: athleteId }, opts(authData)),
    attendance.athleteAttendance({ athleteId }, opts(authData)).catch(() => null),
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
export async function eventContext(eventId: string, authData?: AuthData): Promise<BuiltContext> {
  const d = await scheduling.event({ id: eventId }, opts(authData));
  const sheet = d.canManage
    ? await attendance.attendance({ eventId }, opts(authData)).catch(() => null)
    : null;
  const e = d.event;
  // C9: only athletes with AI consent appear in the register sent; the rest are only counted.
  const allowed = sheet
    ? await aiAllowedAthletes(
        sheet.marks.map((m) => m.athleteId),
        authData,
      )
    : null;
  const reg = sheet && allowed ? registerFacts(sheet.marks, allowed) : null;
  const kept =
    sheet && allowed ? splitByConsent(sheet.marks, (m) => m.athleteId, allowed).kept : [];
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
    ...(reg
      ? {
          rows: {
            register: kept.map((m): RowRef => ({
              kind: "athlete",
              id: m.athleteId,
              label: m.firstName,
            })),
          },
        }
      : {}),
  };
}

/** The coach's day: today's sessions and the coming week's, with RSVP counts. */
export async function coachDayContext(
  now = new Date(),
  authData?: AuthData,
): Promise<BuiltContext> {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const { items } = await scheduling.events(
    {
      from: start.toISOString(),
      to: new Date(start.getTime() + 8 * DAY).toISOString(),
      view: "coach",
    },
    opts(authData),
  );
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
  const ref = (s: (typeof items)[number]): RowRef => ({
    kind: "session",
    id: s.event.id,
    label: s.event.title,
    sub: s.team.name,
    at: s.event.startsAt,
  });
  const today = items.filter((s) => at(s) < end);
  const next = items.filter((s) => at(s) >= end);
  return {
    facts: {
      today: today.map(row),
      nextSevenDays: next.map(row),
    },
    records: items.length,
    rows: { today: today.map(ref), nextSevenDays: next.map(ref) },
  };
}

/** A guardian's week: each of their children's attendance and coming sessions. */
export async function familyWeekContext(
  now = new Date(),
  authData?: AuthData,
): Promise<BuiltContext> {
  const fam = await people.family(opts(authData));
  // C9: only children with AI consent are read and sent; the rest are only counted.
  const consent = splitByConsent(
    fam.children,
    (c) => c.athlete.id,
    await aiAllowedAthletes(
      fam.children.map((c) => c.athlete.id),
      authData,
    ),
  );
  const from = now.toISOString();
  const to = new Date(now.getTime() + 7 * DAY).toISOString();
  const read = await Promise.all(
    consent.kept.map(async (c) => {
      const [att, ev] = await Promise.all([
        attendance.athleteAttendance({ athleteId: c.athlete.id }, opts(authData)).catch(() => null),
        scheduling
          .events({ from, to, view: "family", athleteId: c.athlete.id }, opts(authData))
          .then((r) => r.items)
          .catch(() => []),
      ]);
      const sessions = ev.map((s): RowRef => ({
        kind: "session",
        id: s.event.id,
        label: s.event.title,
        at: s.event.startsAt,
      }));
      const child = {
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
      return { child, sessions };
    }),
  );
  const children = read.map((r) => r.child);
  return {
    facts: {
      children,
      ...(consent.withheld ? { childrenWithoutAiConsent: consent.withheld } : {}),
    },
    records: children.length,
    rows: Object.fromEntries([
      [
        "children",
        consent.kept.map((c): RowRef => ({
          kind: "athlete",
          id: c.athlete.id,
          label: c.athlete.firstName,
        })),
      ],
      ...read.map((r, i) => [`children.${i}.comingSessions`, r.sessions]),
    ]),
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
    rows: Object.fromEntries([
      [
        "children",
        children.map((c): RowRef => ({
          kind: "athlete",
          id: c.athleteId,
          label: firstName(c.athleteName),
        })),
      ],
      ...children.map((c, i) => [
        `children.${i}.reservations`,
        c.reservations.map((r): RowRef => ({
          kind: "booking",
          id: r.bookingId,
          label: firstName(c.athleteName),
          sub: r.status,
          at: r.cancelDeadline,
          data: { sessionId: r.sessionId, athleteId: c.athleteId },
        })),
      ]),
      [
        "invoices",
        recent.map((i): RowRef => ({
          kind: "invoice",
          id: i.id,
          label: i.number,
          sub: i.status,
          at: i.dueOn,
          data: { number: i.number, status: i.status, amountDue: i.amountDue },
        })),
      ],
    ]),
    // Typed amounts for answer blocks (integer minor units); facts carry them pre-formatted.
    raw: {
      children: children.map((c) => ({
        firstName: firstName(c.athleteName),
        sessionsAvailable: c.available,
        sessionsReserved: c.reserved,
      })),
      invoices: recent.map((i) => ({
        number: i.number,
        status: i.status,
        dueOn: i.dueOn,
        total: i.total,
        amountDue: i.amountDue,
      })),
    },
  };
}

/** A payer's billing, as they see it in the wallet (commerce's family endpoints, as the caller). */
export async function familyBillingContext(authData?: AuthData): Promise<BuiltContext> {
  const [ent, inv, fam] = await Promise.all([
    commerce.myEntitlements(opts(authData)),
    commerce.myInvoices(opts(authData)),
    people.family(opts(authData)),
  ]);
  const family = familyNames(fam);
  const ids = [
    ...ent.children.map((c) => c.athleteId),
    ...inv.invoices.map((i) => i.athleteId).filter((x): x is string => !!x),
    ...family.map((c) => c.athleteId),
  ];
  return {
    ...billingFacts(ent.children, inv.invoices, await aiAllowedAthletes(ids, authData), family),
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

/** The units every wearables number carries (wearables stores SI units). */
export const WEARABLES_UNITS = {
  durationS: "seconds",
  distanceM: "metres",
  topSpeedMps: "metres per second",
  splits: "metres walked / run / sprinted per 5 minutes",
} as const;

/** One stored session as the wearables facts source hands it over (ACA-1514). */
interface WearableSessionFactIn {
  startsAt: string;
  activity: string;
  durationS: number;
  distanceM: number;
  sprintCount: number;
  topSpeedMps: number | null;
  shotCount: number;
  splits: readonly { startsAt: string; walkM: number; runM: number; sprintM: number }[];
}

/**
 * Pure: the wearables facts snapshot (ACA-1514). An explicit allow-list of the stored session
 * aggregates — date, activity, duration, distance, sprints, top speed, shots, 5-minute splits —
 * with their units. Never a name, a date of birth, a height or weight, an EPTS stream or field,
 * or any id: the model cannot quote what it was never sent.
 */
export function wearablesFacts(sessions: readonly WearableSessionFactIn[]): {
  units: typeof WEARABLES_UNITS;
  sessions: WearableSessionFactIn[];
} {
  return {
    units: WEARABLES_UNITS,
    sessions: sessions.map((s) => ({
      startsAt: s.startsAt,
      activity: s.activity,
      durationS: s.durationS,
      distanceM: s.distanceM,
      sprintCount: s.sprintCount,
      topSpeedMps: s.topSpeedMps,
      shotCount: s.shotCount,
      splits: s.splits.map((x) => ({
        startsAt: x.startsAt,
        walkM: x.walkM,
        runM: x.runM,
        sprintM: x.sprintM,
      })),
    })),
  };
}

/**
 * athlete.wearables (ACA-1514): the athlete's stored session numbers from wearables AS THE CALLER
 * (its own readers decide; an outsider gets not_found). wearables refuses with a code unless its
 * module is on, the guardian's Footbar consent is recorded and the athlete has AI consent; the AI
 * consent is checked here first too (C9), so nothing is read without it.
 */
export async function wearablesContext(
  athleteId: string,
  authData?: AuthData,
): Promise<BuiltContext> {
  await assertAiConsent(athleteId, authData);
  const r = await wearables.wearableAssistantFacts({ athleteId }, opts(authData));
  return { facts: wearablesFacts(r.sessions), records: r.sessions.length };
}

/**
 * Planner advice (ACA-1310, planner row P6), step 1: the planner's own answer to "may this person
 * read plans" (`planner.canPlanNow`), asked AS THE CALLER. The Assistant never works it out
 * (AGENTS rule 5): the tool (agent/functions/planner.function.ts) refuses without `canView` before
 * anything else is read.
 *
 * @param authData - the caller's AuthData; the planner reads the tenant and grants from it.
 * @returns the planner's answer, unchanged.
 */
export async function plannerAccessContext(authData: AuthData) {
  return planner.canPlanNow({ authData });
}

/**
 * Planner advice (ACA-1310), step 3: the planner loads the plan on screen and runs `adviseOptions`
 * on its own stored figures (`planner.planAdvice`), AS THE CALLER; it checks the caller again and
 * answers `not_found` to anyone else. The model never sends a figure, and reads the answer only
 * through the tool's allow-list (agent/functions/planner-rule.function.ts `adviceFacts`).
 *
 * @param planId - the id behind the handle of the plan on screen (never from the model's text).
 * @param authData - the caller's AuthData.
 * @returns the planner's advice for that plan, unchanged.
 */
export async function planAdviceContext(planId: string, authData: AuthData) {
  return planner.planAdvice({ id: planId }, { authData });
}
