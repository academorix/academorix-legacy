import { formatMoney, type Money } from "@academorix/domain";

import { splitByConsent } from "../../ai_consent/functions/ai-consent-rule.function";
import type { HandleRecord } from "../../chat/functions/handles.function";

/*
 * The family's phase 4 tools (agent/tools/family.ts), the pure part: "what do I need to do?" as
 * a list of tasks that each map to an action the app runs itself (pay an invoice on the pay
 * screen, open a session to answer its RSVP), and a child's progress in plain words. No Encore.
 *
 * Only children with AI consent appear (C9); the rest are a count. Amounts are pre-formatted from
 * integer minor units (the model never calculates) and the raw Money stays on the server.
 */

type AddHandle = (r: HandleRecord) => string;

const PAYABLE = new Set(["issued", "partially_paid", "overdue"]);

/** The fields of commerce's invoice read here (InvoiceWire). */
export interface FamilyInvoiceLike {
  id: string;
  number: string;
  athleteId: string | null;
  status: string;
  dueOn: string;
  amountDue: Money;
}

/** The fields of scheduling's family event read here (EventSummaryWire). */
export interface FamilyEventLike {
  event: { id: string; title: string; startsAt: string; status: string };
  mine: { athleteId: string; status: string; athlete: { firstName: string } }[];
}

export interface TaskFacts {
  model: {
    tasks: {
      kind: "pay_invoice" | "answer_rsvp";
      handle: string;
      what: string;
      child: string | null;
      due: string;
      amount?: string;
    }[];
    childrenWithoutAiConsent?: number;
  };
  raw: { tasks: { handle: string; amount?: Money }[] };
  /** Children whose data was read (server-only: the access-log line). */
  athleteIds: string[];
}

/**
 * Open invoices (pay on the pay screen) and RSVPs still waiting, soonest first, at most 8. An
 * invoice for no child is the payer's own and always listed.
 */
export function familyTasks(
  invoices: readonly FamilyInvoiceLike[],
  events: readonly FamilyEventLike[],
  allowed: ReadonlySet<string>,
  names: ReadonlyMap<string, string>,
  add: AddHandle,
  now: Date,
): TaskFacts {
  const payable = invoices.filter((i) => PAYABLE.has(i.status) && i.amountDue.amountMinor > 0);
  const inv = splitByConsent(payable, (i) => (i.athleteId === null ? "" : i.athleteId), allowed);
  const own = payable.filter((i) => i.athleteId === null);
  const pending = events.flatMap((e) =>
    e.event.status === "cancelled" || Date.parse(e.event.startsAt) < now.getTime()
      ? []
      : e.mine.filter((m) => m.status === "pending").map((m) => ({ e, m })),
  );
  const rsvp = splitByConsent(pending, (x) => x.m.athleteId, allowed);
  const read = new Set<string>();
  const rows: { at: string; task: TaskFacts["model"]["tasks"][number]; amount?: Money }[] = [];
  for (const i of [...own, ...inv.kept]) {
    if (i.athleteId) read.add(i.athleteId);
    const handle = add({
      kind: "invoice",
      id: i.id,
      label: i.number,
      at: i.dueOn,
      data: { number: i.number, amountDue: i.amountDue, status: i.status },
    });
    rows.push({
      at: i.dueOn,
      amount: i.amountDue,
      task: {
        kind: "pay_invoice",
        handle,
        what: `Invoice ${i.number}`,
        child: i.athleteId ? (names.get(i.athleteId) ?? null) : null,
        due: i.dueOn,
        amount: formatMoney(i.amountDue),
      },
    });
  }
  for (const { e, m } of rsvp.kept) {
    read.add(m.athleteId);
    const handle = add({
      kind: "session",
      id: e.event.id,
      label: e.event.title,
      at: e.event.startsAt,
    });
    rows.push({
      at: e.event.startsAt,
      task: {
        kind: "answer_rsvp",
        handle,
        what: e.event.title,
        child: m.athlete.firstName,
        due: e.event.startsAt,
      },
    });
  }
  rows.sort((a, b) => a.at.localeCompare(b.at));
  const top = rows.slice(0, 8);
  const withheld = inv.withheld - own.length + rsvp.withheld;
  return {
    model: {
      tasks: top.map((r) => r.task),
      ...(withheld > 0 ? { childrenWithoutAiConsent: withheld } : {}),
    },
    raw: {
      tasks: top.map((r) => ({ handle: r.task.handle, ...(r.amount ? { amount: r.amount } : {}) })),
    },
    athleteIds: [...read],
  };
}

/** The fields of development's athlete goals read here (AthleteGoalsWire). */
export interface ChildGoalsLike {
  numbersHidden: boolean;
  current: { type: string; status: string; progress: { pct: number; pace: string } }[];
  past: { type: string; status: string }[];
}

/** Plain words for a goal's pace (the reply translates them; never a score of the child). */
const PACE_WORDS: Record<string, string> = {
  ahead: "ahead of plan",
  on_track: "on track",
  due_soon: "due soon",
  behind: "a little behind plan",
  overdue: "past its date",
};

/**
 * A child's progress for their guardian: attendance counts and their goals' kinds and pace in
 * plain words. Percentages only when the academy shows numbers for this child's age.
 */
export function progressFacts(
  child: { firstName: string; age: number | null },
  att: { rate: number | null; counts: Record<string, number> } | null,
  goals: ChildGoalsLike | null,
) {
  return {
    child: child.firstName,
    age: child.age,
    attendance: att ? { ratePercent: att.rate, counts: { ...att.counts } } : null,
    goals: (goals?.current ?? [])
      .filter((g) => g.status === "active")
      .slice(0, 8)
      .map((g) => ({
        kind: g.type,
        pace: PACE_WORDS[g.progress.pace] ?? "in progress",
        ...(goals?.numbersHidden ? {} : { progressPercent: Math.round(g.progress.pct) }),
      })),
    goalsAchieved: (goals?.past ?? []).filter((g) => g.status === "achieved").length,
  };
}
