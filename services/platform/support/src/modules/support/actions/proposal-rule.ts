import {
  OPS_PROPOSAL_CADENCES,
  OPS_PROPOSAL_CHARGE_MAX_MINOR,
  OPS_PROPOSAL_CHARGES_MAX,
  OPS_PROPOSAL_COUNT_MAX,
  OPS_PROPOSAL_MOVES,
  OPS_PROPOSAL_NOTE_MAX,
  OPS_PROPOSAL_PERIODS,
  OPS_PROPOSAL_STATES,
  OPS_PROPOSAL_STATUSES,
  OPS_PROPOSAL_VALID_DAYS_MAX,
  opsProposalTextProblem,
  opsProposalTotals,
  type OpsProposalAddOn,
  type OpsProposalCharge,
  type OpsProposalPeriod,
  type OpsProposalState,
  type OpsProposalStatus,
  type OpsProposalTotals,
} from "@academorix/api";
import {
  ACADEMY_PLAN_IDS,
  ADD_ON_IDS,
  CATALOGUE_CURRENCIES,
  nextPlan,
  type AcademyPlanId,
  type CatalogueCurrency,
} from "@academorix/domain";

/*
 * Ops proposals (R1-32c, ACA-1015; board OpsProposal), the pure part. No Encore. What a new
 * proposal may hold and where a proposal may move.
 *
 *   - the plan, currency and add-ons are the catalogue's own ids; the billed plan is the plan or
 *     the next one up (the best-price rule moves a quote up, never down);
 *   - counts are whole numbers (athletes from 0, academies / branches / staff logins from 1);
 *   - 1 to 60 charges, each a line key once, a cadence from the list and a whole, positive amount
 *     in minor units; the totals are worked out here from the charges, never taken from the form;
 *   - valid until a real day, from today to 180 days on (UTC days);
 *   - the note is optional, up to 1000 characters, with no personal data (`opsProposalTextProblem`:
 *     it may be pasted to the academy);
 *   - a move follows `OPS_PROPOSAL_MOVES`; a sent proposal past its last day cannot be accepted.
 */

export type ProposalRefusalCode =
  | "support_proposal_invalid"
  | "support_proposal_personal_data"
  | "support_proposal_move_not_allowed"
  | "support_proposal_expired";

export type Checked<T> =
  | { ok: true; value: T }
  | { ok: false; code: ProposalRefusalCode; message: string };

export interface NewProposal extends OpsProposalTotals {
  plan: AcademyPlanId;
  billedPlan: AcademyPlanId;
  period: OpsProposalPeriod;
  currency: CatalogueCurrency;
  athletes: number;
  academies: number;
  branches: number;
  staffLogins: number;
  addOns: OpsProposalAddOn[];
  priceBookVersion: string;
  charges: OpsProposalCharge[];
  validUntil: string;
  note: string | null;
}

export interface ProposalMove {
  status: OpsProposalStatus;
  note: string | null;
}

const refuse = <T>(code: ProposalRefusalCode, message: string): Checked<T> => ({
  ok: false,
  code,
  message,
});

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  list.some((x) => x === v);

/** A plain object whose fields are still to be checked (an array or null is not one). */
const isFields = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const DAY_MS = 86_400_000;
const CHARGE_KEY = /^[a-z][a-z0-9_]*(?::[a-z0-9_]+)*$/;
const VERSION = /^[A-Za-z0-9._-]{1,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A whole number from `min` to the count limit, or null. */
function count(v: unknown, min: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= OPS_PROPOSAL_COUNT_MAX
    ? v
    : null;
}

/** Today's UTC day, `YYYY-MM-DD`. */
export const utcDay = (now: number = Date.now()): string =>
  new Date(now).toISOString().slice(0, 10);

/** A real calendar day in `YYYY-MM-DD`, or null. */
function realDay(v: unknown): string | null {
  if (typeof v !== "string" || !DATE.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v ? v : null;
}

/** The trimmed note, null when empty, or the refusal. */
export function cleanNote(v: unknown): Checked<string | null> {
  if (v === undefined || v === null) return { ok: true, value: null };
  if (typeof v !== "string")
    return refuse("support_proposal_invalid", "The note is text of up to 1000 characters");
  const s = v.trim();
  if (s.length === 0) return { ok: true, value: null };
  if (s.length > OPS_PROPOSAL_NOTE_MAX)
    return refuse(
      "support_proposal_invalid",
      `The note is up to ${OPS_PROPOSAL_NOTE_MAX} characters`,
    );
  if (opsProposalTextProblem(s))
    return refuse(
      "support_proposal_personal_data",
      "Leave out email addresses, phone numbers and people's ids: a proposal note carries no personal data",
    );
  return { ok: true, value: s };
}

/** The held add-ons, each a catalogue id once with whole units; null when one is not. */
export function cleanAddOns(v: unknown): OpsProposalAddOn[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > ADD_ON_IDS.length) return null;
  const items: readonly unknown[] = v;
  const out: OpsProposalAddOn[] = [];
  for (const a of items) {
    if (!isFields(a)) return null;
    const id = a.id;
    if (!isOneOf(ADD_ON_IDS, id)) return null;
    const units = count(a.units ?? 0, 0);
    if (units === null || out.some((o) => o.id === id)) return null;
    out.push({ id, units });
  }
  return out;
}

/** The quoted charges, each key once; null when one is not a charge. */
export function cleanCharges(v: unknown): OpsProposalCharge[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > OPS_PROPOSAL_CHARGES_MAX) return null;
  const items: readonly unknown[] = v;
  const out: OpsProposalCharge[] = [];
  for (const c of items) {
    if (!isFields(c)) return null;
    const { key, cadence, amountMinor: amount } = c;
    if (typeof key !== "string" || key.length > 64 || !CHARGE_KEY.test(key)) return null;
    if (!isOneOf(OPS_PROPOSAL_CADENCES, cadence)) return null;
    if (
      typeof amount !== "number" ||
      !Number.isInteger(amount) ||
      amount <= 0 ||
      amount > OPS_PROPOSAL_CHARGE_MAX_MINOR
    )
      return null;
    if (out.some((o) => o.key === key)) return null;
    out.push({ key, cadence, amountMinor: amount });
  }
  return out;
}

/** A new proposal as stored (totals worked out from the charges), or why not. */
export function checkProposal(
  i: {
    plan: unknown;
    billedPlan: unknown;
    period: unknown;
    currency: unknown;
    athletes: unknown;
    academies: unknown;
    branches: unknown;
    staffLogins: unknown;
    addOns: unknown;
    priceBookVersion: unknown;
    charges: unknown;
    validUntil: unknown;
    note?: unknown;
  },
  now: number = Date.now(),
): Checked<NewProposal> {
  if (!isOneOf(ACADEMY_PLAN_IDS, i.plan))
    return refuse("support_proposal_invalid", "Choose a plan from the catalogue");
  if (
    !isOneOf(ACADEMY_PLAN_IDS, i.billedPlan) ||
    (i.billedPlan !== i.plan && i.billedPlan !== nextPlan(i.plan))
  )
    return refuse(
      "support_proposal_invalid",
      "The billed plan is the chosen plan or, by the best-price rule, the next one up",
    );
  if (!isOneOf(OPS_PROPOSAL_PERIODS, i.period))
    return refuse("support_proposal_invalid", "Choose monthly or yearly billing");
  if (!isOneOf(CATALOGUE_CURRENCIES, i.currency))
    return refuse("support_proposal_invalid", "Choose a currency from the catalogue");
  const athletes = count(i.athletes, 0);
  const academies = count(i.academies, 1);
  const branches = count(i.branches, 1);
  const staffLogins = count(i.staffLogins, 1);
  if (athletes === null || academies === null || branches === null || staffLogins === null)
    return refuse(
      "support_proposal_invalid",
      "Counts are whole numbers: athletes from 0, academies, branches and staff logins from 1",
    );
  const addOns = cleanAddOns(i.addOns);
  if (!addOns) return refuse("support_proposal_invalid", "Choose the add-ons from the catalogue");
  if (typeof i.priceBookVersion !== "string" || !VERSION.test(i.priceBookVersion))
    return refuse("support_proposal_invalid", "The price book version is missing");
  const charges = cleanCharges(i.charges);
  if (!charges)
    return refuse(
      "support_proposal_invalid",
      `The quote is 1 to ${OPS_PROPOSAL_CHARGES_MAX} charges, each a line once with a whole, positive amount`,
    );
  const validUntil = realDay(i.validUntil);
  const today = utcDay(now);
  const last = utcDay(now + OPS_PROPOSAL_VALID_DAYS_MAX * DAY_MS);
  if (!validUntil || validUntil < today || validUntil > last)
    return refuse(
      "support_proposal_invalid",
      `The offer stands until a day from today to ${OPS_PROPOSAL_VALID_DAYS_MAX} days on`,
    );
  const note = cleanNote(i.note);
  if (!note.ok) return note;
  return {
    ok: true,
    value: {
      plan: i.plan,
      billedPlan: i.billedPlan,
      period: i.period,
      currency: i.currency,
      athletes,
      academies,
      branches,
      staffLogins,
      addOns,
      priceBookVersion: i.priceBookVersion,
      charges,
      ...opsProposalTotals(charges, i.period),
      validUntil,
      note: note.value,
    },
  };
}

/** A move of a proposal in `current` (valid until `validUntil`), as stored, or why not. */
export function checkMove(
  current: { status: OpsProposalStatus; validUntil: string },
  i: { status: unknown; note?: unknown },
  now: number = Date.now(),
): Checked<ProposalMove> {
  if (!isOneOf(OPS_PROPOSAL_STATUSES, i.status))
    return refuse("support_proposal_invalid", "Choose a status from the list");
  if (!OPS_PROPOSAL_MOVES[current.status].includes(i.status))
    return refuse(
      "support_proposal_move_not_allowed",
      OPS_PROPOSAL_MOVES[current.status].length === 0
        ? `This proposal is ${current.status}: write a new one instead`
        : `A ${current.status} proposal can move to ${OPS_PROPOSAL_MOVES[current.status].join(" or ")} only`,
    );
  if (i.status === "accepted" && current.validUntil < utcDay(now))
    return refuse(
      "support_proposal_expired",
      "This proposal's last day has passed: write a new one with today's prices",
    );
  const note = cleanNote(i.note);
  if (!note.ok) return note;
  return { ok: true, value: { status: i.status, note: note.value } };
}

/** The list's filter: `all` when absent or not on the list. */
export const proposalState = (v: unknown): OpsProposalState =>
  isOneOf(OPS_PROPOSAL_STATES, v) ? v : "all";

/** What the operator trail says a move is (ids only; no note, no amount). */
export const trailAction = (status: OpsProposalStatus): string => `proposal.${status}`;
