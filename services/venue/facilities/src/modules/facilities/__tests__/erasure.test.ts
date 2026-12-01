import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../platform/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { noteHirerTenant } from "../../venues/functions/hire-contact-retention";
import { getOrm } from "../../../database/orm";

/*
 * facilities' tenant-erasure handler: `due` hard-deletes the academy's rows (and only them);
 * `requested` / `cancelled` change nothing; a redelivery is a no-op.
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

const seed = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO facility_settings (tenant_id, public_booking_enabled, currency, version, updated_at)
       VALUES (?::uuid, false, 'BHD', 1, now()) ON CONFLICT DO NOTHING`,
      [fromPublicId("tenant", tenantId)],
    ),
  );

/** One quote and the year's counter row (hire income, slice 3): the personal data of a hirer must go with the academy. */
const seedQuote = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const t = fromPublicId("tenant", tenantId);
    const id = fromPublicId("hireQuote", newPublicId("hireQuote"));
    const scope = newPublicId("scope");
    await em.execute(
      `INSERT INTO hire_quotes (id, tenant_id, scope_id, scope_path, number, year, kind, status, lines,
         vat_mode, vat_rate_bps, deposit_minor, pay_to_confirm_bps, totals, currency, valid_until,
         hirer_name, hirer_email, minors_take_part, version, created_by, updated_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'erasure_test', 'QT-2026-0001', 2026, 'sponsorship', 'draft',
         '[{"key":"line:1","name":"Banner","quantity":1,"unitMinor":100,"amountMinor":100}]'::jsonb,
         'added', 500, 0, 5000, '{}'::jsonb, 'AED', now() + interval '10 days',
         'Invented Hirer', 'invented.hirer@example.test', false, 1, ?::uuid, ?::uuid, now(), now())`,
      [id, t, fromPublicId("scope", scope), t, t],
    );
    await em.execute(
      `INSERT INTO hire_quote_counters (tenant_id, year, last) VALUES (?::uuid, 2026, 1)
       ON CONFLICT DO NOTHING`,
      [t],
    );
    // the retention job's list of academies holding a hirer's contact (global, ids only), as a quote insert writes it
    await noteHirerTenant(em);
  });

/** Is this academy still in the hirer-contact retention job's list? (a global table: read without a tenant) */
const knownTenant = (tenantId: string) =>
  withGlobal(orm, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      "SELECT count(*)::int AS n FROM hire_known_tenants WHERE tenant_id = ?::uuid",
      [fromPublicId("tenant", tenantId)],
    );
    // undefined (no row) matches no expected count, so the assertions stay exact
    return r?.n;
  });

/** One off-peak price suggestion (ACA-1495): it goes with the academy too. */
const seedSuggestion = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const t = fromPublicId("tenant", tenantId);
    await em.execute(
      `INSERT INTO space_price_suggestions (id, tenant_id, scope_id, scope_path, space_id, status, direction, currency,
         current_minor, suggested_minor, change_bps, basis, note, ai_generated, profile_version, expires_at, version,
         created_by, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'erasure_test', ?::uuid, 'open', 'lower', 'AED', 20000, 16000, -2000,
         '{"from":"2026-10-04","to":"2026-11-28","offPeakAvailableMinutes":36960,"offPeakUsedMinutes":0,"offPeakUtilisationBps":0,"quietWeekdays":[]}'::jsonb,
         'Off-peak time on this space is mostly unused.', false, 1, now() + interval '14 days', 1, ?::uuid, now(), now())`,
      [
        fromPublicId("priceSuggestion", newPublicId("priceSuggestion")),
        t,
        fromPublicId("scope", newPublicId("scope")),
        fromPublicId("resource", newPublicId("resource")),
        t,
      ],
    );
  });

const suggestionRows = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM space_price_suggestions`,
    );
    return r?.n ?? -1;
  });

const quoteRows = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [q] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM hire_quotes`);
    const [c] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM hire_quote_counters`,
    );
    return { quotes: q!.n, counters: c!.n };
  });

const count = async (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM facility_settings`,
    );
    return r!.n;
  });

/** One package and the sale of a quote made from it (ACA-1498): both go with the academy. */
const seedPackage = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const t = fromPublicId("tenant", tenantId);
    const pkg = fromPublicId("hirePackage", newPublicId("hirePackage"));
    const scope = fromPublicId("scope", newPublicId("scope"));
    await em.execute(
      `INSERT INTO hire_packages (id, tenant_id, scope_id, scope_path, name, kind, duration_minutes, price_minor,
         currency, max_guests, deposit_minor, space_ids, included, active, version, created_by, updated_by, created_at,
         updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'erasure_test', 'Birthday party', 'party', 120, 150000, 'AED', 20, NULL,
         '["res_00000000000000000000000000"]'::jsonb, '[]'::jsonb, true, 1, ?::uuid, ?::uuid, now(), now())`,
      [pkg, t, scope, t, t],
    );
    await em.execute(
      `INSERT INTO hire_package_sales (quote_id, tenant_id, scope_id, scope_path, package_id, package_version, guests,
         state, quote_created_by, link_count, version, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'erasure_test', ?::uuid, 1, 12, 'quoted', ?::uuid, 0, 1, now(), now())`,
      [fromPublicId("hireQuote", newPublicId("hireQuote")), t, scope, pkg, t],
    );
  });

const packageRows = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ packages: number; sales: number }[]>(
      `SELECT (SELECT count(*)::int FROM hire_packages) AS packages,
              (SELECT count(*)::int FROM hire_package_sales) AS sales`,
    );
    return r ?? { packages: -1, sales: -1 };
  });

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
  await seedQuote(A);
  await seedQuote(B);
  await seedSuggestion(A);
  await seedSuggestion(B);
  await seedPackage(A);
  await seedPackage(B);
});

describe("facilities tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await count(A)).toBe(1);
    expect(await quoteRows(A)).toEqual({ quotes: 1, counters: 1 });
    expect(await knownTenant(A)).toBe(1); // the retention list is left alone too
    expect(await suggestionRows(A)).toBe(1);
    expect(await packageRows(A)).toEqual({ packages: 1, sales: 1 });
  });

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    // the quotes (a hirer's contact details) and the number counters go with the academy
    expect(await quoteRows(A)).toEqual({ quotes: 0, counters: 0 });
    await onTenantErasure(msg(A, "due"));
    expect(await count(A)).toBe(0);
    expect(await count(B)).toBe(1);
    expect(await quoteRows(B)).toEqual({ quotes: 1, counters: 1 });
    // the erased academy leaves the retention job's list; another academy's row stays
    expect(await knownTenant(A)).toBe(0);
    expect(await knownTenant(B)).toBe(1);
    // the price suggestions go with the academy, and only with it
    expect(await suggestionRows(A)).toBe(0);
    expect(await suggestionRows(B)).toBe(1);
    // the packages and their sales go with the academy, and only with it
    expect(await packageRows(A)).toEqual({ packages: 0, sales: 0 });
    expect(await packageRows(B)).toEqual({ packages: 1, sales: 1 });
  });
});
