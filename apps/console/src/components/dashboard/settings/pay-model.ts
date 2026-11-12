/*
 * Academorix Pay, how a state is worded and coloured (backlog S6, S7, S8). Pure and display only:
 * nothing here decides what may be done, charged or paid. `scripts/pay-model.test.mjs` runs it.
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
