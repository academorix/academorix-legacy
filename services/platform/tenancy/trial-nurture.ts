import { fromPublicId } from "@academorix/db";
import {
  TRIAL_ACTIVATION,
  TRIAL_DAYS,
  TRIAL_NURTURE,
  trialDay,
  type TrialNurtureStep,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { trialNurture, type TrialNurtureV1 } from "./events";

/*
 * Trial nurture (copy: apps/reels/content/email-trial.md; migration 13_trial_nurture). The hourly
 * trial sweep (plans.ts) asks `nurtureStepFor` which tip is due today, and `sendNurture` claims it
 * once per (academy, step) in `trial_nurture_sends` and publishes `trial-nurture` v1 in the same
 * transaction (a failed publish rolls the claim back; the next hour retries).
 *
 * Only self-serve trials (a `trial_activations` row) get tips; provisioned academies don't. A step
 * already done is recorded `skipped` and nothing is sent — the copy is day-anchored ("You're a
 * week in", "Three days left"), so a later tip is never pulled forward. Done is decided from
 * tenancy's own tables only:
 *   structure  a team node exists (`scopes`, not archived)
 *   athletes   >= 10 athletes seen (`trial_activation_signals`, people.athlete-registered)
 *   session    >= 1 scheduled session seen (scheduling.session-changed)
 *   coach      a staff record titled coach that isn't a recipient (`structure_staff`; written when
 *              an invite is accepted or staff are added — a pending invite doesn't count)
 *   invoice    >= 1 issued invoice seen (commerce.invoice-changed)
 */

const DAY_MS = 86_400_000;

/** The tip due at `now` for a trial ending at `trialEnd`: only on its own day, never late. */
export function nurtureStepFor(
  trialEnd: Date,
  now: Date,
): { step: TrialNurtureStep; day: number } | null {
  if (now.getTime() >= trialEnd.getTime()) return null;
  const day = trialDay(new Date(trialEnd.getTime() - TRIAL_DAYS * DAY_MS), now);
  return TRIAL_NURTURE.find((s) => s.day + 1 === day) ?? null;
}

/** Inside withTenant: a self-serve trial with no record for this step yet. */
export async function nurtureOpen(em: EntityManager, step: TrialNurtureStep): Promise<boolean> {
  const [r] = await em.execute<{ enrolled: boolean; recorded: boolean }[]>(
    `SELECT EXISTS (SELECT 1 FROM trial_activations) AS enrolled,
            EXISTS (SELECT 1 FROM trial_nurture_sends WHERE step = ?) AS recorded`,
    [step],
  );
  return Boolean(r?.enrolled) && !r?.recorded;
}

/** Inside withTenant: whether the academy already did what `step` nudges. */
export async function stepDone(
  em: EntityManager,
  step: TrialNurtureStep,
  recipientUserIds: readonly string[],
): Promise<boolean> {
  const count = async (sql: string, params: unknown[] = []) =>
    Number((await em.execute<{ n: number }[]>(sql, params))[0]?.n ?? 0);
  const signals = (kind: string) =>
    count(`SELECT count(*)::int AS n FROM trial_activation_signals WHERE kind = ?`, [kind]);
  switch (step) {
    case "structure":
      return (
        (await count(
          `SELECT count(*)::int AS n FROM scopes WHERE type = 'team' AND status <> 'archived'`,
        )) > 0
      );
    case "athletes":
      return (await signals("athlete")) >= TRIAL_ACTIVATION.athletes;
    case "session":
      return (await signals("session")) >= TRIAL_ACTIVATION.sessions;
    case "invoice":
      return (await signals("invoice")) > 0;
    case "coach":
      return (
        (await count(
          `SELECT count(*)::int AS n FROM structure_staff
            WHERE profile->>'title' ILIKE '%coach%'
              AND coalesce(profile->>'status', 'active') <> 'left'
              AND coalesce(profile->>'userId', '') NOT IN (SELECT jsonb_array_elements_text(?::jsonb))`,
          [JSON.stringify(recipientUserIds)],
        )) > 0
      );
  }
}

/**
 * Inside withTenant: claim `msg.step` once and publish its tip unless the step is done (or nobody
 * can receive it). Returns the recorded outcome, or null when the step was already claimed.
 */
export async function sendNurture(
  em: EntityManager,
  msg: TrialNurtureV1,
): Promise<"sent" | "skipped" | null> {
  const done = await stepDone(em, msg.step, msg.recipientUserIds);
  const outcome = done || msg.recipientUserIds.length === 0 ? "skipped" : "sent";
  const claimed = await em.execute<{ step: string }[]>(
    `INSERT INTO trial_nurture_sends (tenant_id, step, outcome, at)
     VALUES (?::uuid, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING step`,
    [fromPublicId("tenant", msg.tenantId), msg.step, outcome, new Date(msg.occurredAt)],
  );
  if (claimed.length === 0) return null;
  if (outcome === "sent") await trialNurture.publish(msg);
  return outcome;
}
