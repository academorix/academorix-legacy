import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { error as logError, info as logInfo } from "encore.dev/log";

import {
  CLEARED_EMAIL,
  CLEARED_NAME,
  CLOSED_QUOTE_STATUSES,
  contactCutoff,
  HIRE_CONTACT_RETENTION_MONTHS,
  OPEN_QUOTE_STATUSES,
  runIsDry,
} from "./hire-contact-retention-rule";
import { getOrm } from "./orm";

/*
 * Retention of an outside hirer's contact (V7, ACA-749; CTO decision 26 Nov 2026): the hirer's name, email and phone
 * (and a quote's organisation) are an adult's personal data, kept 24 months from the end of the hire and then cleared
 * in place by a daily job. The required name and email columns get a fixed word, the others become empty. The booking,
 * the series, the quote, every amount (quote lines, VAT, totals, the booking's frozen price, deposits), the number, the
 * dates and the status stay, and so do `version` and `updated_at`: clearing is not an edit.
 *
 * - quotes (`hire_quotes`): see `quoteClockStart` in the rule file: a quote naming a hire window waits for the hire's
 *   end; a closed quote counts from when it closed (or its validity's end if earlier), an open one from its validity's
 *   end, so a quote still inside its validity is never touched.
 * - external bookings (`facility_bookings`, `customer_kind = 'external'`): 24 months after `ends_at`.
 * - external hire series (`facility_hire_series`): once on file 24 months with no occurrence ending in the last 24.
 * A member's hire is not touched: a member's contact belongs to the account and leaves with it.
 *
 * Backfill after a dry run: the very first run only COUNTS what is due (the backlog included) and logs the counts;
 * clearing starts with the next run, and only ever after a recorded dry run (`hire_contact_retention_runs`). Each
 * academy is swept inside its own tenant transaction (RLS), from the ids-only list `hire_known_tenants`. Counts only in
 * the log and the run record, never a name, an address or a number; no audit line (the sibling retention jobs write
 * none). A row already cleared is skipped, so a second run clears nothing.
 */

/** The academy holds an outside hirer's contact: the daily retention job visits it. Ids only; call inside withTenant. */
export async function noteHirerTenant(em: EntityManager): Promise<void> {
  await em.execute(
    `INSERT INTO hire_known_tenants (tenant_id, first_seen_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, now())
     ON CONFLICT DO NOTHING`,
  );
}

const marks = (list: readonly string[]) => list.map(() => "?").join(", ");

/** One table's "due" condition and its parameters (shared by the dry count and the clearing update). */
interface Due {
  where: string;
  params: unknown[];
}

const quotesDue = (cutoff: Date): Due => ({
  // GREATEST ignores a NULL ends_at (a quote with no hire window), so the clock is the close or the validity's end.
  where: `hirer_name <> ?
      AND (
        (status IN (${marks(CLOSED_QUOTE_STATUSES)}) AND GREATEST(LEAST(updated_at, valid_until), ends_at) < ?)
        OR (status IN (${marks(OPEN_QUOTE_STATUSES)}) AND GREATEST(valid_until, ends_at) < ?)
      )`,
  params: [CLEARED_NAME, ...CLOSED_QUOTE_STATUSES, cutoff, ...OPEN_QUOTE_STATUSES, cutoff],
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

interface Counts {
  quotes: number;
  bookings: number;
  series: number;
}

async function countDue(em: EntityManager, cutoff: Date): Promise<Counts> {
  const n = async (from: string, due: Due) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${from} WHERE ${due.where}`,
      due.params,
    );
    return r?.n ?? 0;
  };
  return {
    quotes: await n("hire_quotes", quotesDue(cutoff)),
    bookings: await n("facility_bookings", bookingsDue(cutoff)),
    series: await n("facility_hire_series s", seriesDue(cutoff)),
  };
}

async function clearDue(em: EntityManager, cutoff: Date): Promise<Counts> {
  const q = quotesDue(cutoff);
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
          dryRun ? countDue(em, cutoff) : clearDue(em, cutoff),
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
