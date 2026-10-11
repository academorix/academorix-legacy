import { withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { people, tenancy } from "~encore/clients";

import { authAs, grant } from "../lib/testing";
import { countTenantRows } from "../lib/seed/tenant-data";
import { SERVICES } from "./demo-run";
import { getOrm } from "./orm";

/* S.66: the sample engine creates real rows across services and removal takes them all back. */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `service.table` → rows for one tenant, every service. */
async function snapshot(tenantId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const t of await countTenantRows(await getOrm(), [tenantId]))
    out.set(`tenancy.${t.table}`, t.rows);
  for (const s of SERVICES)
    for (const t of (await s.coverage({ tenantIds: [tenantId] })).tables)
      out.set(`${s.name}.${t.table}`, t.rows);
  return out;
}

const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

/** Until subscribers stop writing read models (Pub/Sub is asynchronous). */
async function settled(tenantId: string): Promise<Map<string, number>> {
  let prev = await snapshot(tenantId);
  for (let i = 0; i < 30; i++) {
    await sleep(1_000);
    const next = await snapshot(tenantId);
    if (total(next) === total(prev)) return next;
    prev = next;
  }
  return prev;
}

describe("sample data engine", () => {
  it("seeds people, teams, sessions, a register and a plan, then removal leaves zero sample rows", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Sample group",
      slug: `sample-${Date.now().toString(36)}`,
      name: "Sample academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    const owner = authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", t.rootPath)],
      name: "Olivia Owner",
    });
    const before = await settled(t.tenantId);

    const seeded = await tenancy.seedSampleTenant({ size: "minimal" }, { authData: owner });
    expect(seeded.counts).toMatchObject({
      branches: 1,
      teams: 1,
      seasons: 1,
      plans: 1,
      athletes: 3,
      sessions: 1,
      registers: 1,
    });
    const athletes = await people.listAthletes({}, { authData: owner });
    expect(athletes.items.length).toBe(3);
    const loaded = await settled(t.tenantId);
    expect(total(loaded)).toBeGreaterThan(total(before));

    const removed = await tenancy.removeSampleData({ authData: owner });
    expect(removed.counts).toMatchObject({ athletes: 3, teams: 1 });
    expect(removed.rowsDeleted).toBeGreaterThan(0);

    const after = await snapshot(t.tenantId);
    // Every table is back where it was, except append-only logs (audit) that refuse DELETE and
    // write bookkeeping that is not sample data: replay records (expire in 24h), the event outbox.
    const bookkeeping = /^audit\.|idempotency|\.outbox$/;
    const left = [...after]
      .filter(([k, n]) => !bookkeeping.test(k) && n !== (before.get(k) ?? 0))
      .map(([k, n]) => `${k}: ${before.get(k) ?? 0} → ${n}`);
    expect(left).toEqual([]);
    const registry = await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
      em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM sample_records`),
    );
    expect(Number(registry[0]!.n)).toBe(0);
    expect((await people.listAthletes({}, { authData: owner })).items).toEqual([]);
  }, 240_000); // a real seed and removal across every service

  it("removing when nothing was loaded is a no-op", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Empty group",
      slug: `sample-empty-${Date.now().toString(36)}`,
      name: "Empty academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    expect(await tenancy.removeSampleData({ authData: owner })).toEqual({
      counts: {},
      rowsDeleted: 0,
    });
  });
});
