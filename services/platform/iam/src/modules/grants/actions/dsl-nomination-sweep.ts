/**
 * @file dsl-nomination-sweep.ts
 * @description The expiry sweep for requests to be the safeguarding lead (ACA-2885). A request runs
 * for 7 days. Before, one that ran out was only closed at the academy's next write; now an hourly
 * Encore cron closes every request past its end (`expired`, at its end) and tells the person who
 * asked, once, in-app: who was asked, that it ran out, that they may ask again. Never a case, a
 * child or a concern (`safeguardingLeadExpiredIntents`).
 *
 * Idempotent: a request is closed once (`status = 'pending'` guards the update), its notice dedupes
 * on the request id, and `expiry_noticed_at` (migration 10) is set after the hand-off, so a retried
 * or overlapping sweep never notifies twice. A request closed lazily by a write is noticed by the
 * next sweep too. Only requests that ran out in the last week are noticed (an older one is history).
 *
 * Per academy under RLS: one cross-academy read (`app.bypass_rls`, ids only) finds the academies
 * with work; each academy is then closed and read inside its own `withTenant` transaction.
 *
 * Purpose: close run-out requests and tell the person who asked.
 * Boundary: internal endpoint + cron only; ids and the person asked's display name, nothing else.
 * Runtime: Encore service (iam), cron `iam-dsl-nomination-expiry-sweep` (hourly).
 * Governing contract: Linear ACA-2885; services/platform/iam/AGENTS.md.
 */
import { safeguardingLeadExpiredIntents } from "@academorix/domain";
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";
import { notifications } from "~encore/clients";

import { sendIntents } from "../../../../../service-kit/notify-intents";
import { namesOf } from "./dsl-confirmations";
import { closeExpired, COLS, factOf, type NominationRow } from "./dsl-store";
import { getOrm } from "../../../database/orm";

/** How far back a run-out request is still worth a notice. */
export const EXPIRY_NOTICE_DAYS = 7;

/** The most academies one sweep handles (the rest wait for the next hour). */
export const SWEEP_ACADEMIES_MAX = 500;

const DAY_MS = 86_400_000;

/** Academies with a request to close or to notice. Read across academies: tenant ids only. */
async function academiesWithWork(now: Date): Promise<string[]> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const rows = await em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM dsl_nominations
        WHERE (status = 'pending' AND expires_at <= ?)
           OR (status = 'expired' AND expiry_noticed_at IS NULL AND decided_at > ?)
        LIMIT ${SWEEP_ACADEMIES_MAX}`,
      [now, new Date(now.getTime() - EXPIRY_NOTICE_DAYS * DAY_MS)],
    );
    return rows.map((r) => r.tenant_id);
  });
}

/**
 * One academy, under its own RLS context: close what ran out, then tell each person who asked
 * about every run-out request not yet noticed, then mark those noticed.
 */
export async function sweepAcademy(
  tenantId: string,
  now: Date,
): Promise<{ closed: number; noticed: number }> {
  const orm = await getOrm();
  const { closed, due } = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const done = await closeExpired(em);
    const rows = await em.execute<NominationRow[]>(
      `SELECT ${COLS} FROM dsl_nominations
        WHERE status = 'expired' AND expiry_noticed_at IS NULL AND decided_at > ?`,
      [new Date(now.getTime() - EXPIRY_NOTICE_DAYS * DAY_MS)],
    );
    return { closed: done.length, due: rows };
  });
  if (due.length === 0) return { closed, noticed: 0 };
  const facts = due.map(factOf);
  const names = await namesOf(facts.map((f) => f.nomineeUserId));
  await sendIntents(
    (r, o) => notifications.emitIntents(r, o),
    facts.flatMap((f) =>
      safeguardingLeadExpiredIntents({
        nominationId: f.id,
        nominatorUserId: f.nominatedBy,
        nomineeName: names.get(f.nomineeUserId) ?? "",
        at: now.toISOString(),
      }),
    ),
    "iam",
    { tenantId },
  );
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE dsl_nominations SET expiry_noticed_at = now()
        WHERE id = ANY(?::uuid[]) AND expiry_noticed_at IS NULL`,
      [`{${due.map((r) => r.id).join(",")}}`],
    ),
  );
  return { closed, noticed: due.length };
}

/** Every academy with work; one academy's failure never stops the others. */
export async function runDslNominationSweep(
  now = new Date(),
): Promise<{ academies: number; closed: number; noticed: number }> {
  let closed = 0;
  let noticed = 0;
  const academies = await academiesWithWork(now);
  for (const tenantUuid of academies) {
    const tenantId = toPublicId("tenant", tenantUuid);
    try {
      const r = await sweepAcademy(tenantId, now);
      closed += r.closed;
      noticed += r.noticed;
    } catch (e) {
      error("dsl nomination sweep failed", {
        tenant: tenantId,
        error: e instanceof Error ? e.constructor.name : "error",
      });
    }
  }
  return { academies: academies.length, closed, noticed };
}

export const dslNominationSweep = api(
  { expose: false, method: "POST", path: "/internal/iam/dsl-nominations/expiry-sweep" },
  async (): Promise<{ academies: number; closed: number; noticed: number }> =>
    runDslNominationSweep(),
);

export const _dslNominationSweep = new CronJob("iam-dsl-nomination-expiry-sweep", {
  title: "Close safeguarding lead requests that ran out after 7 days and tell the person who asked",
  every: "1h",
  endpoint: dslNominationSweep,
});
