/**
 * @file dob-resync.ts
 * @description Safety's one-off birth date resync (ACA-2584 f2, CTO "make the block temporary"):
 * for each athlete copy here whose birth date is EMPTY, read the date from people (the existing
 * internal read, `people.athleteFacts`) and fill it. An unknown birth date fails closed since f1
 * (no guardian decision, no family-consent row, video analysis / AI / wearables off), so this run
 * gives those athletes back their features as soon as people knows the date.
 *
 *   - Per academy, inside `withTenant` (RLS stays ENABLE + FORCE; every statement also names the
 *     academy), in the academies safety has seen (`known_tenants`) or the ones asked for.
 *   - Idempotent: only an empty copy is written (`btrim(date_of_birth) = ''` in the UPDATE itself,
 *     under the athlete's advisory lock, so an event that set the date meanwhile wins); a second run
 *     changes 0. A set value, readable or not, is never replaced; an archived athlete is skipped.
 *   - A dry run reads and counts only. A real run that filled anything records one audit line per
 *     academy (`consistency.athlete_birth_dates_resynced`, counts only).
 *   - Not a migration and not exposed: `POST /internal/safety/birth-dates/resync` (no
 *     `expose: true`), called by an operator per environment after f1 is deployed there. No cron.
 *
 * Purpose: the fail-closed block is temporary for every athlete people has a birth date for.
 * Boundary: ids and counts only in logs, audit lines and the answer; never a birth date or a name.
 * Runtime: Encore (safety service).
 * Governing contract: Linear ACA-2584 (CTO rulings 1 Dec 2026, f2).
 */
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { api } from "encore.dev/api";
import { error, info } from "encore.dev/log";
import { people } from "~encore/clients";

import { guard } from "../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordSystemAudit } from "../functions/audit-publish.function";
import type { Em } from "../../read_model/services/core.service";
import { dobResyncAudit, planDobResync, type DobResyncCounts } from "../functions/dob-resync-rule";
import { knownTenants, lockAthlete } from "../../read_model/actions/internal.action";
import { getOrm } from "../../../database/orm";

/** The system actor's label (audit, people's caller). */
const SYSTEM = "Athlete birth date resync";

/** The academy `withTenant` set; every statement names it besides RLS. */
const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** One transaction in the academy, retried on a write conflict. */
const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>): Promise<T> =>
  retryOnConflict(async () => withTenant(await getOrm(), { tenantID: tenantId }, fn));

/**
 * people's birth date per athlete id in one academy. A port so tests can say what people knows;
 * the default reads `people.athleteFacts` (the facts `people.athlete-updated` carries).
 */
export type PeopleBirthDates = (tenantId: string) => Promise<ReadonlyMap<string, unknown>>;

/** The default port: people's internal read, as the resync's system actor in the academy. */
export const birthDatesFromPeople: PeopleBirthDates = async (tenantId) => {
  const { athletes } = await people.athleteFacts({
    authData: authAs({ tenantID: tenantId, name: SYSTEM }),
  });
  return new Map(athletes.map((x) => [x.athleteId, x.dateOfBirth]));
};

/** The academy's athlete copies (archived aside) with an empty birth date: ids only, in id order. */
async function emptyBirthDates(tenantId: string): Promise<string[]> {
  return inTenant(tenantId, async (em) => {
    const rows = await em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM athletes
        WHERE tenant_id = ${TENANT} AND btrim(date_of_birth) = '' AND status <> 'archived'
        ORDER BY id`,
    );
    return rows.map((r) => toPublicId("athlete", r.id) as string);
  });
}

/**
 * One academy's resync (exported for tests). people is asked only when a copy is empty.
 *
 * @param tenantId - the academy.
 * @param opts - `dryRun` counts without writing; `read` replaces people's read (tests).
 * @returns the academy's counts.
 */
export async function resyncBirthDatesFor(
  tenantId: string,
  opts: { dryRun: boolean; read?: PeopleBirthDates },
): Promise<DobResyncCounts> {
  const empty = await emptyBirthDates(tenantId);
  if (!empty.length) return { empty: 0, filled: 0, leftEmpty: 0 };
  const plan = planDobResync(empty, await (opts.read ?? birthDatesFromPeople)(tenantId));
  if (opts.dryRun)
    return { empty: empty.length, filled: plan.fill.length, leftEmpty: plan.leftEmpty };
  const filled = plan.fill.length
    ? await inTenant(tenantId, async (em) => {
        let n = 0;
        for (const f of plan.fill) {
          // The same lock the people feeds take (upsertAthlete): an event for this athlete waits,
          // or we wait for it and then find the date already set (the UPDATE matches nothing).
          await lockAthlete(em, f.athleteId);
          const r = await em.execute<{ affectedRows?: number }>(
            `UPDATE athletes SET date_of_birth = ?, updated_at = now()
              WHERE tenant_id = ${TENANT} AND id = ?::uuid
                AND btrim(date_of_birth) = '' AND status <> 'archived'`,
            [f.dateOfBirth, fromPublicId("athlete", f.athleteId)],
            "run",
          );
          n += r.affectedRows ?? 0;
        }
        return n;
      })
    : 0;
  const counts: DobResyncCounts = { empty: empty.length, filled, leftEmpty: plan.leftEmpty };
  if (filled > 0) await recordSystemAudit(tenantId, SYSTEM, dobResyncAudit(counts));
  return counts;
}

/** The resync's request: a dry run or a real one, over every academy or the ones named. */
export interface DobResyncRequest {
  /** true: count only, write nothing. */
  dryRun: boolean;
  /** Only these academies (tenant ids); every academy safety has seen when absent. */
  tenantIds?: string[];
}

/** The resync's answer: counts only. */
export interface DobResyncTotals {
  dryRun: boolean;
  /** Academies run. */
  academies: number;
  /** Athlete copies (archived aside) whose birth date was empty when the run started. */
  empty: number;
  /** Copies filled from people (dry run: that would be filled). */
  filled: number;
  /** Copies left empty: people has no readable birth date for them, or no longer knows them. */
  leftEmpty: number;
  /** Academies whose run failed (logged with the tenant id; nothing of theirs is in the counts). */
  failed: number;
}

/**
 * The resync over academies (exported for tests). One academy failing never stops the others.
 *
 * @param req - dry run or real, and optionally the academies.
 * @param read - replaces people's read (tests).
 * @returns the totals.
 */
export async function runDobResync(
  req: DobResyncRequest,
  read?: PeopleBirthDates,
): Promise<DobResyncTotals> {
  const out: DobResyncTotals = {
    dryRun: req.dryRun,
    academies: 0,
    empty: 0,
    filled: 0,
    leftEmpty: 0,
    failed: 0,
  };
  for (const tenantId of req.tenantIds ?? (await knownTenants())) {
    out.academies += 1;
    try {
      const c = await resyncBirthDatesFor(tenantId, { dryRun: req.dryRun, read });
      out.empty += c.empty;
      out.filled += c.filled;
      out.leftEmpty += c.leftEmpty;
      // Ids and counts only, never a birth date.
      if (c.empty)
        info("safety: athlete birth date resync", {
          tenant: tenantId,
          dry_run: req.dryRun,
          empty: c.empty,
          filled: c.filled,
          left_empty: c.leftEmpty,
        });
    } catch (e) {
      out.failed += 1;
      error("safety: the athlete birth date resync failed for an academy", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return out;
}

/**
 * Internal, never exposed: run the birth date resync now (an operator, once per environment after
 * the fail-closed change is deployed there: dry run, then real; tests). Counts only.
 */
export const athleteBirthDateResync = api(
  { expose: false, method: "POST", path: "/internal/safety/birth-dates/resync" },
  async (req: DobResyncRequest): Promise<DobResyncTotals> => guard(() => runDobResync(req)),
);
