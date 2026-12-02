/*
 * Academorix Pay, how a state is worded and coloured (backlog S6, S7, S8). Pure and display only:
 * nothing here decides what may be done, charged or paid. `scripts/__tests__/pay-model.test.mjs` runs it.
 * Icons are named, not imported, so the file has no UI dependency; the screens map the names.
 */

export type StatusTone = "default" | "accent" | "success" | "warning" | "danger";
export type StatusIconName = "check" | "alert" | "clock" | "info" | "cancelled";

export interface StatusView {
  tone: StatusTone;
  icon: StatusIconName;
}

/** The slice of the Connect status the page words. */
export interface ConnectStateLike {
  state: string;
  paused: boolean;
  currentlyDue: readonly unknown[];
}

export type Hero = "not_started" | "in_review" | "needs_info" | "live";

/** Active · Not active · In review · Needs information. */
/**
 * `cardsOn`: card payments are unlocked, as the screens ask the shared integrations rule
 * (`cardPaymentsOn` in pay-parts.tsx). Defaults to the account being active, which is what that rule
 * answers today; kept as a parameter so this file stays import-free for its node tests.
 */
export const heroOf = (s: ConnectStateLike, cardsOn: boolean = s.state === "active"): Hero =>
  s.state === "not_started"
    ? "not_started"
    : cardsOn && !s.paused
      ? "live"
      : s.currentlyDue.length > 0
        ? "needs_info"
        : "in_review";

/** "Not active" is a warning, never grey: grey alone is not a status (S7). */
export const HERO_VIEW: Readonly<Record<Hero, StatusView>> = {
  live: { tone: "success", icon: "check" },
  not_started: { tone: "warning", icon: "alert" },
  in_review: { tone: "warning", icon: "clock" },
  needs_info: { tone: "warning", icon: "alert" },
};

/** The Stripe account chip ("Connected", "Not connected", "Setup in progress", "Needs attention"). */
export function connectStateView(state: string, cardsOn: boolean = state === "active"): StatusView {
  if (cardsOn) return { tone: "success", icon: "check" };
  // Not connected is the state that stops card payments: a warning, not a neutral grey.
  return { tone: "warning", icon: state === "not_started" ? "alert" : "clock" };
}

/** A capability that is on (success) or off (warning): the word is always shown beside the icon. */
export function onOffView(on: boolean): StatusView {
  return on ? { tone: "success", icon: "check" } : { tone: "warning", icon: "alert" };
}

/**
 * Payout status. Paid is good, pending and on the way are in progress, failed is danger.
 * A cancelled payout is a neutral past fact (nothing is owed, nothing failed): the one neutral tone
 * here, with its own icon and word so it still reads without colour.
 */
export function payoutView(status: string): StatusView {
  switch (status) {
    case "paid":
      return { tone: "success", icon: "check" };
    case "pending":
    case "in_transit":
      return { tone: "warning", icon: "clock" };
    case "failed":
      return { tone: "danger", icon: "alert" };
    case "canceled":
      return { tone: "default", icon: "cancelled" };
    default:
      return { tone: "default", icon: "info" };
  }
}

interface ErrorLike {
  code?: unknown;
  name?: unknown;
  notAvailable?: unknown;
  encoreCode?: unknown;
  status?: unknown;
}

/**
 * The server answered `unavailable` (the provider did not answer or is not set up) and the browser
 * did reach the server. A device that never got an answer (`encoreCode: "network"`, status 0) and a
 * switched-off service (NotAvailableError) are not this case: they keep their own wording.
 */
export function isProviderUnavailable(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const x = e as ErrorLike;
  if (x.code !== "unavailable") return false;
  if (x.notAvailable === true || x.name === "NotAvailableError") return false;
  if (x.encoreCode === "network" || x.status === 0) return false;
  return true;
}

/**
 * "Create one for me" refused with a precondition while the business is not verified: the next step
 * is the business check. `verified` is null while that state is unknown (not read, or not allowed).
 */
export function needsBusinessCheck(e: unknown, verified: boolean | null): boolean {
  if (verified !== false) return false;
  return typeof e === "object" && e !== null && (e as ErrorLike).code === "failed_precondition";
}

/** A business check state that lets Academorix Pay switch on. */
export const isBusinessVerified = (status: string | null | undefined): boolean =>
  status === "verified";

// --- R1-17: Balance and payouts, the set-up steps ---------------------------------------------
// Pure, like the rest of this file: every figure is the server's, nothing is worked out here beyond
// choosing which figure to show and adding up the statement so the screen can say when it does not.

/** `ok`, `unavailable` (a Stripe read failed) or `not_connected`; an older server says nothing (= ok). */
export type StripeRead = "ok" | "unavailable" | "not_connected";

export interface BalanceLike {
  balanceMinor: number;
  availableMinor?: number | null;
  onTheWayMinor?: number | null;
  heldMinor?: number;
  nextPayout?: { amountMinor: number; arrivalDate: string; status: string } | null;
  lastReconciledAt?: string | null;
  driftMinor?: number | null;
  /** This month's statement from the same answer; its closing is the ledger balance as of now. */
  statement?: { closingMinor: number } | null;
}

export interface BalanceFigures {
  /** `stripe`: read from Stripe just now. `ledger`: our ledger only, Stripe was not read. */
  source: "stripe" | "ledger";
  /** True when "available" is the statement's closing, read from the same answer (one truth). */
  fromStatement: boolean;
  availableMinor: number;
  /** Null: not known (Stripe not read). Never a zero standing in for "unknown". */
  onTheWayMinor: number | null;
  heldMinor: number;
  /** Null with `source: "stripe"`: nothing is scheduled. Null with `ledger`: not known. */
  nextPayout: { amountMinor: number; arrivalDate: string; status: string } | null;
}

/**
 * The four figures. Stripe's own figures only when Stripe was read (`ok`, or an older server that
 * says nothing and sends `availableMinor`); otherwise the ledger's balance as "available" and the
 * two figures only Stripe knows (on the way, next payout) left empty. Held is ours either way.
 */
export function figuresOf(b: BalanceLike, stripe: StripeRead | undefined): BalanceFigures {
  const read = (stripe ?? "ok") === "ok" && b.availableMinor != null;
  return read
    ? {
        source: "stripe",
        fromStatement: false,
        availableMinor: b.availableMinor ?? 0,
        onTheWayMinor: b.onTheWayMinor ?? null,
        heldMinor: b.heldMinor ?? 0,
        nextPayout: b.nextPayout ?? null,
      }
    : {
        source: "ledger",
        // The ledger balance and the statement's closing come from two reads that can differ under
        // a concurrent posting; the statement's closing is the one the screen shows beside its lines.
        fromStatement: b.statement != null,
        availableMinor: b.statement ? b.statement.closingMinor : b.balanceMinor,
        onTheWayMinor: null,
        heldMinor: b.heldMinor ?? 0,
        nextPayout: null,
      };
}

export interface StatementLike {
  openingMinor: number;
  collectedMinor: number;
  feesMinor: number;
  stripeFeesMinor: number;
  refundedMinor: number;
  heldMinor: number;
  paidOutMinor: number;
  otherMinor: number;
  closingMinor: number;
}

export type StatementRowId =
  | "opening"
  | "collected"
  | "fees"
  | "stripeFees"
  | "refunded"
  | "paidOut"
  | "other"
  | "closing";

export interface StatementRow {
  id: StatementRowId;
  /** Signed: what it does to the balance (fees, refunds and payouts are negative). */
  minor: number;
}

/** Minus a figure, with zero staying zero (never "-AED 0.00"). */
const minus = (n: number): number => (n === 0 ? 0 : -n);

/** The statement as rows that add up: opening, then each movement signed, then closing. */
export function statementRows(s: StatementLike): StatementRow[] {
  return [
    { id: "opening", minor: s.openingMinor },
    { id: "collected", minor: s.collectedMinor },
    { id: "fees", minor: minus(s.feesMinor) },
    { id: "stripeFees", minor: minus(s.stripeFeesMinor) },
    { id: "refunded", minor: minus(s.refundedMinor) },
    { id: "paidOut", minor: minus(s.paidOutMinor) },
    { id: "other", minor: s.otherMinor },
    { id: "closing", minor: s.closingMinor },
  ];
}

/** Whether the rows above the closing line add up to it. The screen says so when they do not. */
export function statementAddsUp(s: StatementLike): boolean {
  const rows = statementRows(s);
  const sum = rows.slice(0, -1).reduce((n, r) => n + r.minor, 0);
  return sum === s.closingMinor;
}

export type MatchState = "matches" | "differs" | "never";

/** "Matches Stripe" from the last daily reconciliation: never run, zero drift, or a drift. */
export function matchOf(b: Pick<BalanceLike, "lastReconciledAt" | "driftMinor">): {
  state: MatchState;
  driftMinor: number;
} {
  if (!b.lastReconciledAt || b.driftMinor == null) return { state: "never", driftMinor: 0 };
  return b.driftMinor === 0
    ? { state: "matches", driftMinor: 0 }
    : { state: "differs", driftMinor: b.driftMinor };
}

export const MATCH_VIEW: Readonly<Record<MatchState, StatusView>> = {
  matches: { tone: "success", icon: "check" },
  differs: { tone: "danger", icon: "alert" },
  never: { tone: "warning", icon: "clock" },
};

export type ScheduleKind = "manual" | "daily" | "weekly" | "monthly";

/** The payout schedule as the parts of a sentence; the screen words them. */
export function scheduleParts(
  s:
    | {
        interval: string;
        delayDays: number | null;
        weeklyAnchor: string | null;
        monthlyAnchor: number | null;
      }
    | null
    | undefined,
): { kind: ScheduleKind; days: number; weekday: string | null; day: number | null } | null {
  if (!s) return null;
  const kind: ScheduleKind =
    s.interval === "daily" || s.interval === "weekly" || s.interval === "monthly"
      ? s.interval
      : "manual";
  return {
    kind,
    days: s.delayDays ?? 0,
    weekday: kind === "weekly" ? s.weeklyAnchor : null,
    day: kind === "monthly" ? s.monthlyAnchor : null,
  };
}

const WEEKDAYS = new Set([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);
export const weekdayKey = (w: string | null): string | null =>
  w && WEEKDAYS.has(w.toLowerCase()) ? w.toLowerCase() : null;

/** The payout failure codes the console words; anything else reads as `other`. */
export const FAILURE_CODES = [
  "account_closed",
  "account_frozen",
  "bank_account_restricted",
  "bank_ownership_changed",
  "could_not_process",
  "debit_not_authorized",
  "declined",
  "incorrect_account_holder_address",
  "incorrect_account_holder_name",
  "incorrect_account_holder_tax_id",
  "insufficient_funds",
  "invalid_account_number",
  "invalid_currency",
  "no_account",
  "unsupported_card",
  "other",
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

export const failureCodeOf = (code: string | null | undefined): FailureCode =>
  (FAILURE_CODES as readonly string[]).includes(code ?? "") ? (code as FailureCode) : "other";

/** A failed payout with no code (an older server) still gets the generic reason. */
export const failureOf = (status: string, code: string | null | undefined): FailureCode | null =>
  status === "failed" ? failureCodeOf(code) : null;

export type DueTopic = "bank" | "identity" | "business" | "terms" | "other";

/** One Stripe requirement key (`external_account`, `individual.dob.day` …) as a topic to say in words. */
export function dueTopic(key: string): DueTopic {
  if (key === "external_account" || key.startsWith("external_account.")) return "bank";
  if (key.startsWith("tos_acceptance")) return "terms";
  if (
    key.startsWith("individual.") ||
    key.startsWith("representative.") ||
    key.startsWith("person_") ||
    key.startsWith("relationship.") ||
    key.startsWith("owners.") ||
    key.startsWith("directors.") ||
    key.startsWith("executives.")
  )
    return "identity";
  if (key.startsWith("business_profile.") || key.startsWith("company.") || key === "business_type")
    return "business";
  return "other";
}

/** The topics still due, each once, in a fixed order (bank first: it blocks payouts). */
export function dueTopics(keys: readonly string[]): DueTopic[] {
  const order: DueTopic[] = ["bank", "identity", "business", "terms", "other"];
  const have = new Set(keys.map(dueTopic));
  return order.filter((t) => have.has(t));
}

export type StepStatus = "not_active" | "in_review" | "needs_info" | "active";
export type StepId = "connect" | "business" | "bank" | "live";

export interface SetupLike extends ConnectStateLike {
  connected: boolean;
  detailsSubmitted: boolean;
  payoutsEnabled: boolean;
  currentlyDue: readonly string[];
}

/**
 * The four set-up steps and the status of each, in words (Not active, In review, Needs information,
 * Active). Read from `detailsSubmitted`, `currentlyDue` and `external_account` in `currentlyDue`;
 * nothing here switches anything on.
 */
export function setupSteps(s: SetupLike, cardsOn: boolean = s.state === "active"): StepStatus[] {
  const due = s.currentlyDue.map(String);
  const bankDue = due.some((k) => dueTopic(k) === "bank");
  const otherDue = due.some((k) => dueTopic(k) !== "bank");
  const connect: StepStatus = s.connected ? "active" : "not_active";
  const business: StepStatus = !s.connected
    ? "not_active"
    : !s.detailsSubmitted || otherDue
      ? "needs_info"
      : "active";
  const bank: StepStatus = bankDue
    ? "needs_info"
    : !s.connected || !s.detailsSubmitted
      ? "not_active"
      : s.payoutsEnabled
        ? "active"
        : "in_review";
  const live: StepStatus =
    !s.connected || !s.detailsSubmitted
      ? "not_active"
      : cardsOn && !s.paused
        ? "active"
        : due.length > 0
          ? "needs_info"
          : "in_review";
  return [connect, business, bank, live];
}

export const STEP_IDS: readonly StepId[] = ["connect", "business", "bank", "live"];

export const STEP_VIEW: Readonly<Record<StepStatus, StatusView>> = {
  active: { tone: "success", icon: "check" },
  not_active: { tone: "warning", icon: "alert" },
  in_review: { tone: "warning", icon: "clock" },
  needs_info: { tone: "warning", icon: "alert" },
};

/** The index of the step to do next: the first that is not active; -1 when all are. */
export const currentStepOf = (steps: readonly StepStatus[]): number =>
  steps.findIndex((x) => x !== "active");

/** What a status or a payout row says about the payout bank (CN-17, ACA-1067). */
export type BankShown =
  | { kind: "bank"; last4: string; bankName: string | null }
  /** Stripe could not be read: never "no bank"; offer a retry. */
  | { kind: "failed" }
  /** The caller may not see it: no second factor yet, or a support session. */
  | { kind: "withheld" }
  /** Stripe answered and holds no bank (in this payout's currency, for a row). */
  | { kind: "none" }
  /** This response did not read it (or the academy is not connected). */
  | { kind: "notRead" };

type PayoutReadState = "read" | "failed" | "withheld" | "not_read";
type BankLike = { last4: string; bankName: string | null } | null | undefined;

const shown = (bank: BankLike, read: PayoutReadState | undefined): BankShown => {
  if (bank) return { kind: "bank", last4: bank.last4, bankName: bank.bankName };
  switch (read) {
    case "failed":
      return { kind: "failed" };
    case "withheld":
      return { kind: "withheld" };
    case "read":
      return { kind: "none" };
    default:
      return { kind: "notRead" };
  }
};

/**
 * The status's payout bank, by the server's `payoutRead` answer: `read` with no bank is "No bank
 * attached", `failed` is "Couldn't read the bank" (never "none"), `withheld` says why it is hidden.
 * An older server without `payoutRead` falls back to the bank it sent.
 */
export function payoutBankShown(
  s: { payoutBank?: BankLike; payoutRead?: PayoutReadState } | undefined,
): BankShown {
  if (s?.payoutRead === "failed" || s?.payoutRead === "withheld") return shown(null, s.payoutRead);
  return shown(s?.payoutBank, s?.payoutRead);
}

/** One payout row's bank: the bank of the payout's own currency, or why there is none. */
export function payoutRowBank(
  p: { bank?: BankLike },
  read: PayoutReadState | undefined,
): BankShown {
  return shown(p.bank, read);
}
