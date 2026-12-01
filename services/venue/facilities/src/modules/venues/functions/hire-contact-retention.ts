import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { error as logError, info as logInfo } from "encore.dev/log";

import {
  CLEARED_EMAIL,
  CLEARED_NAME,
  type ClearedCounts,
  clearedAuditChanges,
  contactCutoff,
  HIRE_CONTACT_RETENTION_MONTHS,
  runIsDry,
} from "./hire-contact-retention-rule";
import { getOrm } from "../../../database/orm";
import { recordSystemAudit } from "./system-audit";

/*
 * Retention of an outside hirer's contact (V7, ACA-749; CTO decision 26 Nov 2026): the hirer's name, email and phone
 * (and a quote's organisation) are an adult's personal data, kept 24 months from the end of the hire and then cleared
 * in place by a daily job. The required name and email columns get a fixed word, the others become empty. The booking,
 * the series, the quote, every amount (quote lines, VAT, totals, the booking's frozen price, deposits), the number, the
 * dates and the status stay, and so do `version` and `updated_at`: clearing is not an edit.
 *
 * - quotes (`hire_quotes`): see `quoteClockStart` in the rule file: 24 months after the end of the hire the quote names,
 *   or after its created date when it names none (a sponsorship, a group deal, another one-off); a quote still inside
 *   its validity is never touched.
 * - external bookings (`facility_bookings`, `customer_kind = 'external'`): 24 months after `ends_at`.
 * - external hire series (`facility_hire_series`): once on file 24 months with no occurrence ending in the last 24.
 * A member's hire is not touched: a member's contact belongs to the account and leaves with it.
 *
 * Backfill after a dry run: the very first run only COUNTS what is due (the backlog included) and logs the counts;
 * clearing starts with the next run, and only ever after a recorded dry run (`hire_contact_retention_runs`). Each
 * academy is swept inside its own tenant transaction (RLS), from the ids-only list `hire_known_tenants`. Counts only in
 * the log, the run record and the audit, never a name, an address or a number: each academy where a clearing run
 * cleared something gets one `hire.contacts_cleared` audit line (actor: the system) carrying the three counts, written
 * in the same transaction as the clearing. A dry run writes no audit line (it changes nothing). A row already cleared
 * is skipped, so a second run clears nothing and writes no line.
 */

/** The audit actor's name for the daily job (role `system`, no user). */
const AUDIT_ACTOR = "Hirer contact retention";

/** The academy holds an outside hirer's contact: the daily retention job visits it. Ids only; call inside withTenant. */
export async function noteHirerTenant(em: EntityManager): Promise<void> {
  await em.execute(
    `INSERT INTO hire_known_tenants (tenant_id, first_seen_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, now())
     ON CONFLICT DO NOTHING`,
  );
}

/** One table's "due" condition and its parameters (shared by the dry count and the clearing update). */
interface Due {
  where: string;
  params: unknown[];
}

const quotesDue = (cutoff: Date, now: Date): Due => ({
  // The clock: the hire's end, or the created date when the quote names no hire window (CTO decision 26 Nov 2026).
  where: `hirer_name <> ? AND COALESCE(ends_at, created_at) < ? AND valid_until < ?`,
  params: [CLEARED_NAME, cutoff, now],
});

const bookingsDue = (cutoff: Date): Due => ({
  where: `customer_kind = 'external' AND customer_name <> ? AND ends_at < ?`,
  params: [CLEARED_NAME, cutoff],
});

const seriesDue = (cutoff: Date): Due => ({
  where: `s.customer_kind = 'external' AND s.customer_name <> ? AND s.created_at < ?
      AND NOT EXISTS (SELECT 1 FROM facility_bookings b WHERE b.series_id = s.id AND b.ends_at >= ?)`,
  params: [CLEARED_NAME, cutoff, cutoff],
});

async function countDue(em: EntityManager, cutoff: Date, now: Date): Promise<ClearedCounts> {
  const n = async (from: string, due: Due) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${from} WHERE ${due.where}`,
      due.params,
    );
    return r?.n ?? 0;
  };
  return {
    quotes: await n("hire_quotes", quotesDue(cutoff, now)),
    bookings: await n("facility_bookings", bookingsDue(cutoff)),
    series: await n("facility_hire_series s", seriesDue(cutoff)),
  };
}

async function clearDue(em: EntityManager, cutoff: Date, now: Date): Promise<ClearedCounts> {
  const q = quotesDue(cutoff, now);
  const quotes = await em.execute<{ id: string }[]>(
    `UPDATE hire_quotes
        SET hirer_name = ?, hirer_email = ?, hirer_organisation = NULL, hirer_phone = NULL
      WHERE ${q.where}
      RETURNING id`,
    [CLEARED_NAME, CLEARED_EMAIL, ...q.params],
  );
  // The series first: its "no recent occurrence" test reads the bookings, which this run does not change.
  const s = seriesDue(cutoff);
  const series = await em.execute<{ id: string }[]>(
    `UPDATE facility_hire_series AS s
        SET customer_name = ?, customer_email = NULL, customer_phone = NULL
      WHERE ${s.where}
      RETURNING s.id`,
    [CLEARED_NAME, ...s.params],
  );
  const b = bookingsDue(cutoff);
  const bookings = await em.execute<{ id: string }[]>(
    `UPDATE facility_bookings
        SET customer_name = ?, customer_email = NULL, customer_phone = NULL
      WHERE ${b.where}
      RETURNING id`,
    [CLEARED_NAME, ...b.params],
  );
  return { quotes: quotes.length, bookings: bookings.length, series: series.length };
}

/**
 * Clear what is due in one academy (inside its tenant transaction) and, when something was cleared, record the counts
 * in its audit log in that same transaction: a failed audit rolls the clearing back, and the next run tries again.
 */
async function clearAndAudit(
  em: EntityManager,
  tenantID: string,
  cutoff: Date,
  now: Date,
): Promise<ClearedCounts> {
  const n = await clearDue(em, cutoff, now);
  const changes = clearedAuditChanges(n);
  if (changes.length)
    await recordSystemAudit(tenantID, AUDIT_ACTOR, {
      action: "hire.contacts_cleared",
      scopePath: "",
      target: { type: "settings", id: "hire_contact_retention", label: null },
      changes,
      reason: `contact kept ${HIRE_CONTACT_RETENTION_MONTHS} months after the hire`,
    });
  return n;
}

export interface HirerContactRun {
  /** True: nothing was cleared, the counts are what is due. */
  dryRun: boolean;
  tenants: number;
  failed: number;
  quotes: number;
  bookings: number;
  series: number;
}

/**
 * Internal: one run of the hirer-contact retention over every academy that holds a hirer's contact. `dryRun: true`
 * only counts. Otherwise the run clears, unless no dry run has been recorded yet: then it is that dry run, whatever
 * the caller asked (the backfill always waits for its counts). `at` moves "now" (tests and a replayed day).
 */
export const purgeHirerContacts = api(
  { expose: false, method: "POST", path: "/internal/facilities/hire/contacts/purge" },
  async (req: { at?: string; dryRun?: boolean }): Promise<HirerContactRun> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = contactCutoff(now, HIRE_CONTACT_RETENTION_MONTHS);
    const orm = await getOrm();
    const { tenantIds, hadDryRun } = await withGlobal(orm, async (em) => {
      const tenants = await em.execute<{ tenant_id: string }[]>(
        "SELECT tenant_id::text AS tenant_id FROM hire_known_tenants ORDER BY first_seen_at, tenant_id",
      );
      const dry = await em.execute<{ n: number }[]>(
        "SELECT count(*)::int AS n FROM hire_contact_retention_runs WHERE dry_run",
      );
      return { tenantIds: tenants.map((r) => r.tenant_id), hadDryRun: (dry[0]?.n ?? 0) > 0 };
    });
    const dryRun = runIsDry(req.dryRun, hadDryRun);
    const out: HirerContactRun = {
      dryRun,
      tenants: 0,
      failed: 0,
      quotes: 0,
      bookings: 0,
      series: 0,
    };
    for (const uuid of tenantIds) {
      const tenantID = toPublicId("tenant", uuid);
      try {
        const n = await withTenant(orm, { tenantID }, (em) =>
          dryRun ? countDue(em, cutoff, now) : clearAndAudit(em, tenantID, cutoff, now),
        );
        out.quotes += n.quotes;
        out.bookings += n.bookings;
        out.series += n.series;
        out.tenants++;
      } catch (e) {
        out.failed++;
        logError("hirer contact retention failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    await withGlobal(orm, (em) =>
      em.execute(
        `INSERT INTO hire_contact_retention_runs (ran_at, dry_run, tenants, failed, quotes, bookings, series)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [now, dryRun, out.tenants, out.failed, out.quotes, out.bookings, out.series],
      ),
    );
    logInfo(
      dryRun
        ? "hirer contact retention dry run: counts due, nothing cleared"
        : "hirer contact retention: cleared",
      { ...out, cutoff: cutoff.toISOString() },
    );
    return out;
  },
);

/** Cron target (no parameters): the first run is the dry run, every later run clears. */
export const purgeHirerContactsDaily = api(
  { expose: false, method: "POST", path: "/internal/facilities/hire/contacts/purge-daily" },
  async (): Promise<HirerContactRun> => purgeHirerContacts({}),
);
