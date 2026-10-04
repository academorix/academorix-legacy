import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";
import * as clients from "~encore/clients";

const { tenancy } = clients;

/*
 * Seed coverage: after the demo-world run (the same run staging's POST /ops/seed-demo queues),
 * every tenant-owned table of every service holds rows for the demo tenants. The inventory is
 * read from each database's catalog (RLS enabled + tenant policy + tenant_id — the query every
 * migrations.test.ts uses), so a new table fails this test until the demo world fills it.
 *
 * `encore test` loads a service's modules lazily, endpoint by endpoint, so Pub/Sub subscribers
 * declared in modules nobody calls would never be registered and the read models they build
 * would stay empty. The test therefore imports every module that declares a Subscription first:
 * the demo world's events then flow exactly as in production.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const SKIP = new Set(["node_modules", "encore.gen", "lib", "scripts"]);

function subscriptionModules(dir = ROOT): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...subscriptionModules(full));
    else if (
      name.endsWith(".ts") &&
      !name.endsWith(".test.ts") &&
      readFileSync(full, "utf8").includes("new Subscription(")
    )
      out.push(full);
  }
  return out.sort();
}

beforeAll(async () => {
  for (const m of subscriptionModules()) await import(m);
});

/** Rows per `service.table` for the demo tenants, from every service's private demoCoverage. */
async function rowsByTable(): Promise<Map<string, number>> {
  const { tenantIds } = await tenancy.demoTenantIds();
  const calls = [
    clients.assistant.demoCoverage({ tenantIds }),
    clients.attendance.demoCoverage({ tenantIds }),
    clients.audit.demoCoverage({ tenantIds }),
    clients.calendar_sync.demoCoverage({ tenantIds }),
    clients.commerce.demoCoverage({ tenantIds }),
    clients.competition.demoCoverage({ tenantIds }),
    clients.development.demoCoverage({ tenantIds }),
    clients.documents.demoCoverage({ tenantIds }),
    clients.facilities.demoCoverage({ tenantIds }),
    clients.files.demoCoverage({ tenantIds }),
    clients.finance.demoCoverage({ tenantIds }),
    clients.frontdesk.demoCoverage({ tenantIds }),
    clients.iam.demoCoverage({ tenantIds }),
    clients.identity.demoCoverage({ tenantIds }),
    clients.medical.demoCoverage({ tenantIds }),
    clients.messaging.demoCoverage({ tenantIds }),
    clients.notifications.demoCoverage({ tenantIds }),
    clients.people.demoCoverage({ tenantIds }),
    clients.reports.demoCoverage({ tenantIds }),
    clients.safety.demoCoverage({ tenantIds }),
    clients.scheduling.demoCoverage({ tenantIds }),
    clients.structure.demoCoverage({ tenantIds }),
    clients.studio.demoCoverage({ tenantIds }),
    clients.wearables.demoCoverage({ tenantIds }),
  ];
  const out = new Map<string, number>();
  for (const r of await Promise.all(calls))
    for (const t of r.tables) out.set(`${r.service}.${t.table}`, t.rows);
  return out;
}

const report = (r: { steps: unknown; coverage: unknown }) =>
  console.log(JSON.stringify({ steps: r.steps, coverage: r.coverage }, null, 1));

// Opt-in (SEED_COVERAGE=1): three full demo-world runs take ~45 min, longer than an Encore Cloud
// build's test budget, so the deploy build skips them; GitHub CI (backend.yml) runs them.
describe.skipIf(!process.env.SEED_COVERAGE)("demo world coverage", () => {
  it("a full reset then the demo world: every tenant-owned table has rows", async () => {
    const r = await tenancy.runDemoSeed({ mode: "reset" });
    report(r);
    expect(r.purge?.services).toBeGreaterThan(20);
    expect(r.tenants.map((t) => t.slug).sort()).toEqual(["ace", "elite"]);
    expect(r.tenants.every((t) => t.created)).toBe(true);
    expect(r.steps.filter((s) => !s.ok)).toEqual([]);
    expect(r.coverage.unreadable).toEqual([]);
    expect(r.coverage.empty).toEqual([]);
    expect(r.coverage.withRows).toBe(r.coverage.tables);
  }, 900_000);

  it("a second run is idempotent: same academies, no new records (only read / audit logs grow)", async () => {
    const before = await tenancy.runDemoSeed({ mode: "seed" });
    const counts = await rowsByTable();
    const again = await tenancy.runDemoSeed({ mode: "seed" });
    report(again);
    expect(again.tenants).toEqual(before.tenants.map((t) => ({ ...t, created: false })));
    expect(again.steps.filter((s) => !s.ok)).toEqual([]);
    expect(again.coverage.empty).toEqual([]);
    const after = await rowsByTable();
    const grew = [...after]
      .filter(([t, n]) => n !== (counts.get(t) ?? 0))
      .map(([t, n]) => `${t} ${counts.get(t) ?? 0}→${n}`);
    console.log(JSON.stringify({ grew }));
    // The "already there?" checks read through the real endpoints, and reads of personal or
    // special-category data are logged by design; nothing else may change.
    const LOGS = /^(audit\.audit_(events|heads)|safety\.access_log|medical\.access_log)$/;
    expect(grew.filter((g) => !LOGS.test(g.split(" ")[0]!))).toEqual([]);
  }, 900_000);

  it("a reset over the populated world wipes it and loads it again, complete", async () => {
    const r = await tenancy.runDemoSeed({ mode: "reset" });
    report(r);
    expect(r.purge?.tenants).toBeGreaterThanOrEqual(2);
    expect(r.purge?.deleted).toBeGreaterThan(1_000);
    expect(r.tenants.every((t) => t.created)).toBe(true);
    expect(r.steps.filter((s) => !s.ok)).toEqual([]);
    expect(r.coverage.empty).toEqual([]);
    console.log(JSON.stringify({ retained: r.purge?.retained }));
  }, 900_000);
});
