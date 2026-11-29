import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { APIError, ErrCode } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { PortraitJobRow } from "../../../database/entities/entities";
import type { PortraitFailureCode } from "../functions/failure";
import { getOrm } from "../../../database/orm";

/*
 * Media day on the shared AI credit ledger (owner decision MD-8, ADR 0038). Every call here goes
 * to `platform/ai` as the person who asked for the portrait; this service keeps no money, no cap
 * and no price. A succeeded portrait is charged at the provider's real cost in AI credits (1 credit
 * = US$0.01, at least 1) under the capability `mediaday.portrait`; a failed attempt is never
 * charged. The plan's monthly credits, then purchased credits, the academy's cap and each member's
 * cap are all the AI ledger's rules, read there.
 */

/** The person who asked for the portrait: the AI ledger charges, caps and alerts as them. */
export const requesterAuth = (tenantId: string, requestedBy: string | null): AuthData =>
  authAs({
    tenantID: tenantId,
    name: "Media day",
    ...(requestedBy ? { userID: requestedBy } : {}),
  });

/** Why the ledger said no, as the word a job carries; anything else is the ledger being away. */
export function refusalCode(e: unknown): PortraitFailureCode {
  if (e instanceof APIError && e.code === ErrCode.ResourceExhausted) return "credits_paused";
  if (e instanceof APIError && e.code === ErrCode.FailedPrecondition) return "ai_off";
  return "credits_unavailable";
}

/** Ask only (a portrait is being requested): throws the ledger's own answer when it would stop. */
export async function checkCredits(jobKey: string, authData: AuthData): Promise<void> {
  await ai.admitPortrait({ refId: jobKey, checkOnly: true }, { authData });
}

/** Before the provider is called: the gate, and the 1-credit hold for the job (or null). */
export async function holdCredits(jobId: string, authData: AuthData): Promise<string | null> {
  return (await ai.admitPortrait({ refId: jobId }, { authData })).holdId;
}

/** An attempt that did not end in a portrait: give the hold back. Never throws (it expires too). */
export async function releaseCredits(
  jobId: string,
  holdId: string | null,
  authData: AuthData,
): Promise<void> {
  if (!holdId) return;
  await ai
    .releasePortrait({ refId: jobId, holdId }, { authData })
    .catch(() => warn("mediaday: a credit hold was not released", { job: jobId }));
}

/**
 * The portrait is stored and the job is `succeeded`: charge it (once per job; a retry is a no-op)
 * and keep the credits on the job. A ledger failure never undoes the portrait: it is logged with
 * the job id and the job keeps `credits` empty, which is how an unmetered job is found.
 */
export async function chargePortrait(
  c: { tenantId: string; jobId: string },
  job: { provider: string; costMicros: number },
  holdId: string | null,
  authData: AuthData,
): Promise<number | null> {
  try {
    const out = await ai.meterPortrait(
      {
        refId: c.jobId,
        provider: job.provider,
        costMicros: job.costMicros,
        ...(holdId ? { holdId } : {}),
      },
      { authData },
    );
    await withTenant(await getOrm(), { tenantID: c.tenantId }, async (em) => {
      const row = await em.findOne(PortraitJobRow, { id: c.jobId as never });
      if (row && row.credits === null) {
        row.credits = out.credits;
        await em.flush();
      }
    });
    return out.credits;
  } catch {
    warn("mediaday: a portrait was not metered", { job: c.jobId });
    return null;
  }
}

/**
 * The sweep: succeeded portraits of the last 7 days whose charge could not be written at the time
 * (the AI ledger was away at the last step) are charged now, at the cost the job kept. The charge
 * is keyed by the job, so a portrait that was in fact metered is never charged twice. One that
 * fails again stays for the next run; counts only.
 */
export async function meterUnmetered(max: number): Promise<{ found: number; metered: number }> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<
      {
        out_tenant: string;
        out_job: string;
        out_requested_by: string | null;
        out_provider: string;
        out_cost: number;
      }[]
    >(`SELECT * FROM mediaday_unmetered_jobs(?)`, [max]),
  );
  let metered = 0;
  for (const r of rows) {
    const tenantId = toPublicId("tenant", r.out_tenant) as string;
    const credits = await chargePortrait(
      { tenantId, jobId: toPublicId("mediadayPortrait", r.out_job) as string },
      { provider: r.out_provider, costMicros: Number(r.out_cost) },
      null,
      requesterAuth(
        tenantId,
        r.out_requested_by ? (toPublicId("user", r.out_requested_by) as string) : null,
      ),
    );
    if (credits !== null) metered += 1;
  }
  return { found: rows.length, metered };
}
