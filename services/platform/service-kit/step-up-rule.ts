import type { AuthData } from "./auth-data";
import { DEFAULT_STEP_UP_MINUTES, MAX_STEP_UP_MINUTES } from "./step-up-window";

/*
 * The fresh-second-factor rule, pure (ACA-2769): no Encore import, so it is unit-tested directly.
 * lib/step-up.ts holds the contract around it (`requireFresh`, the refusals) and re-exports it.
 */

// One confirmation window (step-up-window.ts): the same default the SSO step-up and the apps use.
export const STEP_UP_MAX_AGE_MS = DEFAULT_STEP_UP_MINUTES * 60_000;

/** No act's window, nor a realm's, is ever longer than this. */
export const STEP_UP_MAX_WINDOW_MINUTES = MAX_STEP_UP_MINUTES;

/** The factors that are not the mailbox: what a `strong` act accepts. */
export const STRONG_SECOND_FACTORS = ["totp", "backup_code", "passkey"] as const;

/** The two kinds of act (see the header). */
export type FreshKind = "standard" | "strong";

/** What the contract reads from AuthData. */
export type FreshCaller = Pick<AuthData, "secondFactorAt" | "actingFor"> &
  Pick<
    Partial<AuthData>,
    "secondFactor" | "stepUpMinutes" | "operator" | "principal" | "realmFactorDue"
  >;

/** Whether the code emailed to the caller's own address may count for an act of this kind. Pure. */
export function emailedCodeCounts(a: FreshCaller, kind: FreshKind): boolean {
  return (
    kind === "standard" &&
    a.operator !== true &&
    a.principal !== "authority" &&
    a.realmFactorDue !== true
  );
}

/** The window in ms for this caller and act: the shortest of the default, the realm's and the act's. */
export function freshWindowMs(
  a: Pick<FreshCaller, "stepUpMinutes">,
  windowMinutes?: number,
): number {
  const limits = [STEP_UP_MAX_AGE_MS / 60_000];
  // A realm's own window may be longer than the default (up to an hour) or shorter.
  if (typeof a.stepUpMinutes === "number" && a.stepUpMinutes > 0) limits[0] = a.stepUpMinutes;
  if (typeof windowMinutes === "number" && windowMinutes > 0) limits.push(windowMinutes);
  return Math.min(...limits, STEP_UP_MAX_WINDOW_MINUTES) * 60_000;
}

const STRONG: readonly string[] = STRONG_SECOND_FACTORS;
const isStrong = (f: unknown): boolean => typeof f === "string" && STRONG.includes(f);

/** Whether the caller proved a factor that counts for `kind` inside the window. Pure. */
export function hasFresh(
  a: FreshCaller,
  kind: FreshKind,
  opts: { windowMinutes?: number; now?: number } = {},
): boolean {
  if (a.actingFor || !a.secondFactorAt) return false;
  const now = opts.now ?? Date.now();
  const at = Date.parse(a.secondFactorAt);
  // A minute of clock skew either way; anything further in the future is not trusted.
  if (!Number.isFinite(at) || at > now + 60_000 || now - at > freshWindowMs(a, opts.windowMinutes))
    return false;
  const label = a.secondFactor ?? null;
  if (kind === "strong" || !emailedCodeCounts(a, kind)) return isStrong(label);
  // A member's standard act: any known factor, the emailed code included. A proof with no label
  // (a row stamped before labels existed) keeps counting as it always did.
  return label === null || label === "email_code" || isStrong(label);
}

/*
 * Who stands behind a step-up policy act (ACA-3962, CTO ruling 3 Dec). Pure. Only a member's own
 * sign-in can confirm it's them; every caller with no such session is sorted here:
 *
 *   - `session`: a member's own cookie, bearer or phone-app JWT session, or a support session
 *     (the fresh check decides; it refuses a support session).
 *   - `api_key`: an academy API key. No person can confirm, so it is refused every always-asked
 *     act; it passes the academy's own rows (the key was made behind a strong confirmation and
 *     carries its own permissions).
 *   - `server`: AuthData the server built for itself (synthetic-auth.ts `authAs`, a SYSTEM actor):
 *     it carries the server actor's fixed label (`actorLabel`, which neither the authHandler nor
 *     identity's member AuthData ever sets) and no delegation mark.
 *   - `delegated`: anything else with no session: a member acting through something that can't
 *     confirm (a chat's approved write, an outside app over OAuth, a job reading as the member).
 *     It is refused every act that asks, the always-asked ones included (payout, payroll).
 *     Unknown callers land here: fail closed.
 *
 * Payout and payroll (`STEP_UP_SESSION_ONLY_ACTIONS`, ACA-3978) also refuse `api_key`,
 * `delegated` and a support session with the policy flag off: `stepUpBaselineAnswer`, read before
 * the flag.
 */
export type StepUpCallerKind = "session" | "api_key" | "server" | "delegated";

/** What the rule reads from AuthData. */
export type StepUpCaller = Pick<AuthData, "method" | "sessionRef" | "actingFor"> &
  Pick<Partial<AuthData>, "actorLabel" | "purpose" | "readOnly" | "aiChannelWrite">;

/** Which kind of caller this is (see above). Pure. */
export function stepUpCallerKind(a: StepUpCaller): StepUpCallerKind {
  if (a.actingFor) return "session";
  if (a.method === "api_key") return "api_key";
  if (a.method === "jwt" || !!a.sessionRef) return "session";
  const delegationMark = !!a.purpose || !!a.aiChannelWrite || a.readOnly === true;
  const serverLabel = typeof a.actorLabel === "string" && a.actorLabel.trim() !== "";
  return serverLabel && !delegationMark ? "server" : "delegated";
}

/**
 * What a policy act does with this caller: `pass`, `check` (the fresh second factor and identity's
 * ledger decide), `refuse_api_key` or `refuse_no_session`.
 */
export type StepUpCallerAnswer = "pass" | "check" | "refuse_api_key" | "refuse_no_session";

/**
 * The answer for one act. `always`: an always-asked act. `asks`: the act asks this time (always,
 * or the academy's row is on and, for a refund, above its amount). `hadGuard`: the act had a guard
 * before the policy (`whenOff`), which server-built AuthData keeps meeting. Pure.
 */
export function stepUpCallerAnswer(
  kind: StepUpCallerKind,
  act: { always: boolean; asks: boolean; hadGuard: boolean },
): StepUpCallerAnswer {
  switch (kind) {
    case "api_key":
      return act.always ? "refuse_api_key" : "pass";
    case "server":
      return act.hadGuard && act.asks ? "check" : "pass";
    case "delegated":
      return act.asks || act.always ? "refuse_no_session" : "pass";
    case "session":
      return act.asks ? "check" : "pass";
  }
}

/** What the session-only baseline refuses (`stepUpBaselineAnswer`). */
export type StepUpBaselineAnswer =
  | "refuse_api_key"
  | "refuse_no_session"
  | "refuse_support_session";

/**
 * The baseline for an act only a member's own session may do (ACA-3978, CTO ruling 3 Dec: payout
 * onboarding, the payout OAuth link, the payroll bank file), read before the policy flag, so it
 * holds with `security.stepUpPolicy` off as with it on: an academy API key (`refuse_api_key`), a
 * delegated member with no session (`refuse_no_session`) and a support session, an operator acting
 * for a member (`refuse_support_session`, p2: an operator never proves the member's factor) are
 * refused. For a support session this is defence in depth: the three endpoints are tagged
 * `financial`, so the impersonation guard (impersonation.ts) already refuses it before the handler
 * runs (`support_session_financial_refused`); this answer holds if a tag or the guard goes missing.
 * `supportSession` is whether the caller carries `actingFor`. null: the act goes on to its usual
 * checks (the enrolment rule, then the policy), as a member's own session does. Server-built
 * AuthData goes on too: it never comes from a request (synthetic-auth.ts), as for the enrolment
 * rule. Pure.
 */
export function stepUpBaselineAnswer(
  kind: StepUpCallerKind,
  sessionOnly: boolean,
  supportSession = false,
): StepUpBaselineAnswer | null {
  if (!sessionOnly) return null;
  if (supportSession) return "refuse_support_session";
  if (kind === "api_key") return "refuse_api_key";
  return kind === "delegated" ? "refuse_no_session" : null;
}
