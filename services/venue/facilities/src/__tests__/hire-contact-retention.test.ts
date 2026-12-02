import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { auditRecorded, type AuditRecordedV1 } from "../../../../platform/audit/src/infra/topics";
import {
  CLEARED_EMAIL,
  CLEARED_NAME,
} from "../modules/venues/functions/hire-contact-retention-rule";
import {
  noteHirerTenant,
  purgeHirerContacts,
} from "../modules/venues/functions/hire-contact-retention";
import { getOrm } from "../database/orm";

/*
 * Hirer-contact retention (V7, ACA-749; CTO decision 26 Nov 2026): an outside hirer's name, email and phone are cleared
 * 24 months after the hire ends (a quote naming no hire: 24 months after it was made), by a daily job whose first run
 * is a dry run that only counts; the booking, the series, the quote and every amount stay, and the audit records the
 * counts, never a value. Rows are seeded directly (invented people only) so the clocks can be set in the past.
 */

const DAY = 86_400_000;
const MONTH = 30.44 * DAY;
const ago = (months: number) => new Date(Date.now() - months * MONTH);
const ahead = (days: number) => new Date(Date.now() + days * DAY);

const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;

const HIRER = {
  name: "Invented Hirer",
  email: "invented.hirer@example.test",
  phone: "+971 50 000 0000",
};

/*
 * Every audit line published while this file runs (the real publish still runs). Kept in a list of the file's own:
 * Vitest clears a spy's calls before each test (`clearMocks` is on by default since Vitest 4), and these tests read
 * lines an earlier test's run published.
 */
const published: AuditRecordedV1[] = [];
const realPublish = auditRecorded.publish.bind(auditRecorded);
vi.spyOn(auditRecorded, "publish").mockImplementation((m) => {
  published.push(m);
  return realPublish(m);
});
const clearedLines = (tenantId: string) =>
  published.filter((e) => e.action === "hire.contacts_cleared" && e.tenantId === tenantId);

/** The one row a lookup by id answers; a missing row fails the test here. */
function only<T>(rows: T[]): T {
  const [r] = rows;
  if (r === undefined) throw new Error("expected one row, found none");
  return r;
}

/** A quote (sponsorship unless `endsAt` names a hire window) in `status`, made (and last changed) `createdAt`. */
const seedQuote = (
  tenantId: string,
  o: { status: string; createdAt: Date; validUntil: Date; endsAt?: Date },
) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    await noteHirerTenant(em);
    const id = newPublicId("hireQuote");
    const t = fromPublicId("tenant", tenantId);
    const starts = o.endsAt ? new Date(o.endsAt.getTime() - 2 * 3_600_000) : null;
    await em.execute(
      `INSERT INTO hire_quotes (id, tenant_id, scope_id, scope_path, number, year, kind, status, starts_at, ends_at,
         lines, vat_mode, vat_rate_bps, deposit_minor, pay_to_confirm_bps, totals, currency, valid_until,
         hirer_name, hirer_organisation, hirer_email, hirer_phone, minors_take_part, version, created_by, updated_by,
         created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'retention_test', ?, 2024, ?, ?, ?, ?,
         '[{"key":"line:1","name":"Banner","quantity":1,"unitMinor":250000,"amountMinor":250000}]'::jsonb,
         'added', 500, 0, 10000, '{"totalMinor":262500}'::jsonb, 'AED', ?,
         ?, 'Invented Club', ?, ?, false, 3, ?::uuid, ?::uuid, ?, ?)`,
      [
        fromPublicId("hireQuote", id),
        t,
        fromPublicId("scope", newPublicId("scope")),
        `QT-2024-${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`,
        o.endsAt ? "hire" : "sponsorship",
        o.status,
        starts,
        o.endsAt ?? null,
        o.validUntil,
        HIRER.name,
        HIRER.email,
        HIRER.phone,
        t,
        t,
        o.createdAt,
        o.createdAt,
      ],
    );
    return id;
  });

/** An external (or member) booking that ended `endsAt`, optionally an occurrence of `seriesId`. */
const seedBooking = (
  tenantId: string,
  endsAt: Date,
  o: { kind?: "external" | "member"; seriesId?: string } = {},
) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    await noteHirerTenant(em);
    const id = newPublicId("facilityBooking");
    const t = fromPublicId("tenant", tenantId);
    await em.execute(
      `INSERT INTO facility_bookings (id, tenant_id, scope_id, scope_path, resource_id, kind, status, title,
         starts_at, ends_at, headcount, customer_kind, customer_user_id, customer_name, customer_email, customer_phone,
         quote, order_paid, source, created_by, created_at, version, series_id, deposit_minor, deposit_status)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'retention_test', ?::uuid, 'hire', 'confirmed', 'Evening hire',
         ?, ?, 12, ?, ?::uuid, ?, ?, ?, '{"totalMinor":40000,"currency":"AED"}'::jsonb, true, 'console', ?::uuid, ?, 2,
         ?::uuid, 15000, 'released')`,
      [
        fromPublicId("facilityBooking", id),
        t,
        fromPublicId("scope", newPublicId("scope")),
        fromPublicId("resource", newPublicId("resource")),
        new Date(endsAt.getTime() - 2 * 3_600_000),
        endsAt,
        o.kind ?? "external",
        o.kind === "member" ? t : null,
        HIRER.name,
        o.kind === "member" ? null : HIRER.email,
        o.kind === "member" ? null : HIRER.phone,
        t,
        new Date(endsAt.getTime() - 30 * DAY),
        o.seriesId ? fromPublicId("hireSeries", o.seriesId) : null,
      ],
    );
    return id;
  });

/** An external hire series made `createdAt`. */
const seedSeries = (tenantId: string, createdAt: Date) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    await noteHirerTenant(em);
    const id = newPublicId("hireSeries");
    const t = fromPublicId("tenant", tenantId);
    await em.execute(
      `INSERT INTO facility_hire_series (id, tenant_id, scope_id, scope_path, resource_id, title, status, rule,
         headcount, customer_kind, customer_name, customer_email, customer_phone, deposit_minor, currency,
         skipped_dates, created_by, created_at, version)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'retention_test', ?::uuid, 'Weekly hire', 'active', '{}'::jsonb, 12,
         'external', ?, ?, ?, 15000, 'AED', '[]'::jsonb, ?::uuid, ?, 1)`,
      [
        fromPublicId("hireSeries", id),
        t,
        fromPublicId("scope", newPublicId("scope")),
        fromPublicId("resource", newPublicId("resource")),
        HIRER.name,
        HIRER.email,
        HIRER.phone,
        t,
        createdAt,
      ],
    );
    return id;
  });

const quote = (tenantId: string, id: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) =>
    only(
      await em.execute<
        {
          hirer_name: string;
          hirer_email: string;
          hirer_organisation: string | null;
          hirer_phone: string | null;
          status: string;
          number: string;
          version: number;
          totals: unknown;
          lines: unknown;
          updated_at: Date;
        }[]
      >(
        `SELECT hirer_name, hirer_email, hirer_organisation, hirer_phone, status, number, version, totals, lines,
                updated_at
           FROM hire_quotes WHERE id = ?::uuid`,
        [fromPublicId("hireQuote", id)],
      ),
    ),
  );

const booking = (tenantId: string, id: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) =>
    only(
      await em.execute<
        {
          customer_name: string;
          customer_email: string | null;
          customer_phone: string | null;
          quote: unknown;
          deposit_minor: number;
          version: number;
        }[]
      >(
        `SELECT customer_name, customer_email, customer_phone, quote, deposit_minor, version
           FROM facility_bookings WHERE id = ?::uuid`,
        [fromPublicId("facilityBooking", id)],
      ),
    ),
  );

const series = (tenantId: string, id: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) =>
    only(
      await em.execute<
        { customer_name: string; customer_email: string | null; deposit_minor: number }[]
      >(
        `SELECT customer_name, customer_email, deposit_minor FROM facility_hire_series WHERE id = ?::uuid`,
        [fromPublicId("hireSeries", id)],
      ),
    ),
  );

const dryRunsRecorded = () =>
  withGlobal(
    orm,
    async (em) =>
      only(
        await em.execute<{ n: number }[]>(
          "SELECT count(*)::int AS n FROM hire_contact_retention_runs WHERE dry_run",
        ),
      ).n,
  );

describe("hirer-contact retention", () => {
  type Seeded =
    | "oldClosed"
    | "recentClosed"
    | "stillValid"
    | "abandoned"
    | "hireNotOver"
    | "oldBooking"
    | "recentBooking"
    | "memberBooking"
    | "oldSeries"
    | "liveSeries"
    | "otherOld";
  let ids: Record<Seeded, string>;

  beforeAll(async () => {
    orm = await getOrm();
    const oldClosed = await seedQuote(A, {
      status: "declined",
      createdAt: ago(26),
      validUntil: ago(25),
    });
    const recentClosed = await seedQuote(A, {
      status: "accepted",
      createdAt: ago(23),
      validUntil: ago(22),
    });
    // made long ago but still open to its hirer: never cleared under the hirer's eyes
    const stillValid = await seedQuote(A, {
      status: "sent",
      createdAt: ago(40),
      validUntil: ahead(10),
    });
    const abandoned = await seedQuote(A, {
      status: "viewed",
      createdAt: ago(30),
      validUntil: ago(29),
    });
    // made long ago for a hire that ended only 20 months ago: waits for the hire's end
    const hireNotOver = await seedQuote(A, {
      status: "accepted",
      createdAt: ago(30),
      validUntil: ago(29),
      endsAt: ago(20),
    });
    const oldBooking = await seedBooking(A, ago(25));
    const recentBooking = await seedBooking(A, ago(23));
    const memberBooking = await seedBooking(A, ago(30), { kind: "member" });
    const oldSeries = await seedSeries(A, ago(36));
    await seedBooking(A, ago(30), { seriesId: oldSeries });
    const liveSeries = await seedSeries(A, ago(36));
    await seedBooking(A, ago(10), { seriesId: liveSeries });
    const otherOld = await seedQuote(B, {
      status: "expired",
      createdAt: ago(27),
      validUntil: ago(27),
    });
    ids = {
      oldClosed,
      recentClosed,
      stillValid,
      abandoned,
      hireNotOver,
      oldBooking,
      recentBooking,
      memberBooking,
      oldSeries,
      liveSeries,
      otherOld,
    };
  });

  it("the first run is a dry run: it counts the backlog and clears nothing, even when asked to clear", async () => {
    // on a database where the job never ran, the very first run is dry even when asked to clear
    const firstEver = (await dryRunsRecorded()) === 0;
    const first = firstEver ? await purgeHirerContacts({ dryRun: false }) : null;
    expect(first?.dryRun ?? true).toBe(true);
    const dry = await purgeHirerContacts({ dryRun: true });
    expect(dry.dryRun).toBe(true);
    // A: old closed + abandoned quotes, the old booking and the old series' occurrence, the old series; B: one quote
    expect(dry.quotes).toBeGreaterThanOrEqual(3);
    expect(dry.bookings).toBeGreaterThanOrEqual(2);
    expect(dry.series).toBeGreaterThanOrEqual(1);
    expect((await quote(A, ids.oldClosed)).hirer_name).toBe(HIRER.name);
    expect((await booking(A, ids.oldBooking)).customer_email).toBe(HIRER.email);
    expect((await series(A, ids.oldSeries)).customer_name).toBe(HIRER.name);
    expect(await dryRunsRecorded()).toBeGreaterThanOrEqual(1);
    // a dry run changes nothing, so it writes no audit line
    expect(clearedLines(A)).toEqual([]);
    expect(clearedLines(B)).toEqual([]);
  });

  it("after the dry run, clears name, email and phone 24 months after the hire, and keeps the booking and amounts", async () => {
    const before = await quote(A, ids.oldClosed);
    const run = await purgeHirerContacts({});
    expect(run.dryRun).toBe(false);
    expect(run.quotes).toBeGreaterThanOrEqual(3);

    const q = await quote(A, ids.oldClosed);
    expect(q).toMatchObject({
      hirer_name: CLEARED_NAME,
      hirer_email: CLEARED_EMAIL,
      hirer_organisation: null,
      hirer_phone: null,
      status: "declined",
      number: before.number,
      version: before.version,
    });
    expect(q.totals).toEqual(before.totals);
    expect(q.lines).toEqual(before.lines);
    expect(new Date(q.updated_at).getTime()).toBe(new Date(before.updated_at).getTime());
    expect((await quote(A, ids.abandoned)).hirer_name).toBe(CLEARED_NAME);

    const b = await booking(A, ids.oldBooking);
    expect(b).toMatchObject({
      customer_name: CLEARED_NAME,
      customer_email: null,
      customer_phone: null,
      deposit_minor: 15000,
      version: 2,
    });
    expect(b.quote).toEqual({ totalMinor: 40000, currency: "AED" });
    expect(await series(A, ids.oldSeries)).toEqual({
      customer_name: CLEARED_NAME,
      customer_email: null,
      deposit_minor: 15000,
    });
  });

  it("the audit records the counts per academy, by the system, never a value", async () => {
    const [line, ...more] = clearedLines(A);
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      tenantId: A,
      actor: { userId: null, role: "system" },
      target: { type: "settings", id: "hire_contact_retention" },
    });
    // A: the old closed and the abandoned quote; the old booking and the old series' occurrence; the old series
    expect(line?.changes).toEqual([
      { field: "quotesCleared", after: 2, class: "internal" },
      { field: "bookingsCleared", after: 2, class: "internal" },
      { field: "seriesCleared", after: 1, class: "internal" },
    ]);
    const text = JSON.stringify(line);
    for (const value of [HIRER.name, HIRER.email, HIRER.phone, "Invented Club"])
      expect(text).not.toContain(value);
    expect(clearedLines(B)).toHaveLength(1);
  });

  it("never touches a hire that ended under 24 months ago, a quote still valid, a live series or a member's hire", async () => {
    for (const id of [ids.recentClosed, ids.stillValid, ids.hireNotOver]) {
      const q = await quote(A, id);
      expect(q.hirer_name, q.number).toBe(HIRER.name);
      expect(q.hirer_phone, q.number).toBe(HIRER.phone);
    }
    expect((await booking(A, ids.recentBooking)).customer_email).toBe(HIRER.email);
    expect((await booking(A, ids.memberBooking)).customer_name).toBe(HIRER.name);
    expect((await series(A, ids.liveSeries)).customer_email).toBe(HIRER.email);
  });

  it("sweeps each academy inside its own tenant, and a second run clears nothing more", async () => {
    expect((await quote(B, ids.otherOld)).hirer_name).toBe(CLEARED_NAME);
    // academy B cannot read A's rows (RLS): the sweep ran per tenant, never as a bypass
    const seen = await withTenant(
      orm,
      { tenantID: B },
      async (em) =>
        only(
          await em.execute<{ n: number }[]>(
            "SELECT count(*)::int AS n FROM hire_quotes WHERE id = ?::uuid",
            [fromPublicId("hireQuote", ids.oldClosed)],
          ),
        ).n,
    );
    expect(seen).toBe(0);
    const again = await purgeHirerContacts({});
    expect(again).toMatchObject({ dryRun: false, quotes: 0, bookings: 0, series: 0 });
    // nothing cleared, so no further audit line
    expect(clearedLines(A)).toHaveLength(1);
    expect(clearedLines(B)).toHaveLength(1);
  });

  it("remembers an academy once, by id only", async () => {
    const n = await withGlobal(
      orm,
      async (em) =>
        only(
          await em.execute<{ n: number }[]>(
            "SELECT count(*)::int AS n FROM hire_known_tenants WHERE tenant_id = ?::uuid",
            [fromPublicId("tenant", A)],
          ),
        ).n,
    );
    expect(n).toBe(1);
  });
});
