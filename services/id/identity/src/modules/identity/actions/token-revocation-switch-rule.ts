/*
 * The revoked-before check's switch (ACA-2919 kill switch, CTO FIG-88 30 Nov). Pure: no Encore
 * import, so the unit tests run without the runtime. Reading and writing is
 * token-revocation-switch.ts; the Ops endpoints are support/ops-revocation-check.ts.
 *
 *   flag     `identity.tokenRevocationCheck`: on in development and staging. Production starts OFF
 *            (HIGH law) and a Platform Operator turns it ON only after the test track's adversarial
 *            verify of ACA-2919. ACA-2901 f3/f4 (`identity.emailStepUpForEnrolled`) and ACA-2773
 *            (`identity.academyRemoval`) go on in production only after this one is on.
 *   pause    turning the check OFF once it is on is the incident escape, and nothing else (the
 *            flag store refuses a plain "off"): an operator holding `platform_config`, a fresh
 *            second factor and a reason; written to the operator trail and as a security event;
 *            every academy's owners and the operators are told. A pause ends by itself
 *            `PAUSE_MS` (60 minutes) after it began, so the check can't be left off by mistake;
 *            an operator can end it sooner. Pausing while a pause holds never extends it.
 *   reads    a flag the store can't answer keeps this instance's last good reading; with none, the
 *            check is on (fails closed). A pause that can't be read counts as no pause (on).
 */

import { notificationIntent, type NotificationIntent } from "@academorix/domain";

/** The platform flag that switches the check (catalogue: packages/academorix/api/src/core/flags.ts). */
export const TOKEN_REVOCATION_CHECK_FLAG = "identity.tokenRevocationCheck";

/** How long an incident pause holds the check off before it turns back on by itself: 60 minutes. */
export const PAUSE_MS = 60 * 60_000;

/** How long one instance reuses its reading of the flag and of the pause: 5 s. */
export const SWITCH_CACHE_MS = 5_000;

/** An incident pause: when it began and when it ends by itself (epoch ms). */
export interface CheckPause {
  id: string;
  pausedAt: number;
  resumesAt: number;
}

/** When a pause that began at `pausedAt` ends by itself. */
export function pauseResumesAt(pausedAt: number): number {
  return pausedAt + PAUSE_MS;
}

/**
 * Whether a pause still holds the check off at `now`. It never holds past 60 minutes from when it
 * began, whatever its row says, and a clock behind its start reads as no pause (the check on).
 */
export function pauseHolds(p: CheckPause | null, now: number): boolean {
  if (!p || !Number.isFinite(p.pausedAt) || !Number.isFinite(p.resumesAt)) return false;
  const end = Math.min(p.resumesAt, pauseResumesAt(p.pausedAt));
  return now >= p.pausedAt && now < end;
}

/** Whether the authHandler runs the revoked-before check now: the flag on and no pause holding. */
export function checkEnforced(input: {
  flagOn: boolean;
  pause: CheckPause | null;
  now: number;
}): boolean {
  return input.flagOn && !pauseHolds(input.pause, input.now);
}

/** One reading of the flag: the store's answer, or that it could not answer. */
export type FlagRead = { ok: true; on: boolean } | { ok: false };

/**
 * The flag reading an instance acts on: the store's answer; when the store can't answer, the last
 * good reading; with none, on (the check fails closed rather than silently off).
 */
export function flagReading(
  read: FlagRead,
  lastGood: boolean | null,
): { on: boolean; stale: boolean } {
  if (read.ok) return { on: read.on, stale: false };
  return { on: lastGood ?? true, stale: true };
}

/** Why a pause or an early end is refused, as a word (the endpoint turns it into a code). */
export type SwitchRefusal =
  | "not_operator"
  | "step_up_required"
  | "reason_required"
  | "check_not_on";

/** The caller facts the switch is judged by (from AuthData, never from the request body). */
export interface SwitchCaller {
  /** The Operator Flag (on the roster, through the Ops Worker's claim). */
  operator: boolean;
  /** Inside an Impersonation Session: never an operator act. */
  actingFor: boolean;
  /** A second factor proved within the step-up window. */
  freshFactor: boolean;
}

/**
 * Whether the caller may pause the check: an operator outside a support session, a fresh second
 * factor, a reason, and the check on (there is nothing to pause while the flag is off).
 */
export function pauseRefusal(
  c: SwitchCaller,
  input: { reason: string | null | undefined; flagOn: boolean },
): SwitchRefusal | null {
  if (!c.operator || c.actingFor) return "not_operator";
  if (!c.freshFactor) return "step_up_required";
  if (!(input.reason ?? "").trim()) return "reason_required";
  if (!input.flagOn) return "check_not_on";
  return null;
}

/** Whether the caller may end a pause early: the same operator rules, the flag not needed. */
export function resumeRefusal(
  c: SwitchCaller,
  input: { reason: string | null | undefined },
): SwitchRefusal | null {
  if (!c.operator || c.actingFor) return "not_operator";
  if (!c.freshFactor) return "step_up_required";
  if (!(input.reason ?? "").trim()) return "reason_required";
  return null;
}

/**
 * The academy owners' notice of a pause (account / access_changed): words only, no operator name,
 * no reason, no person; one per owner and pause.
 */
export function pauseOwnerIntents(input: {
  owners: readonly string[];
  pauseId: string;
  pausedAt: string;
}): NotificationIntent[] {
  return [...new Set(input.owners)].map((recipientUserId) =>
    notificationIntent("account", "access_changed", {
      recipientUserId,
      dedupeKey: `token-revocation-check-paused:${input.pauseId}`,
      createdAt: input.pausedAt,
      title: "A sign-in safety check is paused for up to an hour",
      body: "Academorix paused the check that stops a signed-out session at once, to fix a problem. A session that was signed out may keep working until it expires. The check turns back on by itself within 60 minutes. You don't need to do anything.",
      data: { summary: "Sign-in safety check paused for up to 60 minutes" },
    }),
  );
}
