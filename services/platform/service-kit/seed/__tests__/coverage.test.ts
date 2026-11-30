import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";
import * as clients from "~encore/clients";

import { authAs, grant } from "../../synthetic-auth";
import { COVERAGE_EXEMPT } from "../coverage-exempt";
import { buildDemoWorld, DEMO_ELIGIBILITY_GAPS } from "../demo-world";

const { tenancy } = clients;

/*
 * Seed coverage: after the demo-world run (the same run staging's POST /ops/seed-demo queues),
 * every tenant-owned table of every service holds rows for the demo tenants, bar the documented
 * exclusions (./coverage-exempt.ts, one reason each). The inventory is
 * read from each database's catalog (RLS enabled + tenant policy + tenant_id — the query every
 * migrations.test.ts uses), so a new table fails this test until the demo world fills it.
 *
 * `encore test` loads a service's modules lazily, endpoint by endpoint, so Pub/Sub subscribers
 * declared in modules nobody calls would never be registered and the read models they build
 * would stay empty. The test therefore imports every module that declares a Subscription first:
 * the demo world's events then flow exactly as in production.
 */

const ROOT = path.resolve(import.meta.dirname, "../../../..");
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

// Importing every subscriber module transpiles most of the app: minutes on a loaded runner.
beforeAll(async () => {
  for (const m of subscriptionModules()) await import(m);
}, 600_000);

/** Rows per `service.table` for the demo tenants, from every service's private demoCoverage. */
async function rowsByTable(): Promise<Map<string, number>> {
  const { tenantIds } = await tenancy.demoTenantIds();
  const calls = [
    clients.activity.demoCoverage({ tenantIds }),
    clients.assistant.demoCoverage({ tenantIds }),
    clients.attendance.demoCoverage({ tenantIds }),
    clients.audit.demoCoverage({ tenantIds }),
    clients.calendar_sync.demoCoverage({ tenantIds }),
    clients.commerce.demoCoverage({ tenantIds }),
    clients.community.demoCoverage({ tenantIds }),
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
    clients.video_analysis.demoCoverage({ tenantIds }),
    clients.wearables.demoCoverage({ tenantIds }),
  ];
  const out = new Map<string, number>();
  for (const r of await Promise.all(calls))
    for (const t of r.tables) out.set(`${r.service}.${t.table}`, t.rows);
  return out;
}

/**
 * What the apps show for Elite, beyond "every table has rows": eligibility, sessions with real
 * titles and spaces, attendance history, player cards, named pickup people.
 */
async function assertPopulated(tenants: { slug: string; tenantId: string }[]) {
  const elite = tenants.find((t) => t.slug === "elite");
  expect(elite).toBeDefined();
  const owner = {
    authData: authAs({
      tenantID: elite!.tenantId,
      grants: [grant("owner", "elite")],
      name: "Coverage",
    }),
  };
  const DAY = 86_400_000;

  // Eligibility: the placed athletes left out on purpose are the only ones not eligible; the
  // rest are eligible, bar the scripted expiring passport (notifications' expiry-reminder demo:
  // "action needed", not "not eligible").
  const rows = (await clients.people.listAthletes({ limit: 100 }, owner)).items.filter(
    (r) => r.teams.length > 0,
  );
  const world = buildDemoWorld();
  const designated = world.athletes
    .filter((a) => DEMO_ELIGIBILITY_GAPS[a.id])
    .map((a) => `${a.firstName} ${a.lastName} ${a.dateOfBirth}`)
    .sort();
  const notEligible = rows
    .filter((r) => r.eligibility === "ineligible")
    .map((r) => `${r.athlete.firstName} ${r.athlete.lastName} ${r.athlete.dateOfBirth}`)
    .sort();
  console.log(JSON.stringify({ placed: rows.length, notEligible }));
  expect(rows.length).toBeGreaterThan(30);
  expect(notEligible).toEqual(designated);
  const actionNeeded = rows.filter((r) => r.eligibility === "action_needed").length;
  expect(actionNeeded).toBeLessThanOrEqual(2);

  // Attendance history: the squads' athletes have a rate over confirmed registers.
  let rated = 0;
  for (const r of rows) {
    const a = await clients.attendance.athleteAttendance({ athleteId: r.athlete.id }, owner);
    if (a.rate !== null && a.counts.present > 0) rated++;
  }
  expect(rated).toBeGreaterThan(rows.length * 0.8);

  // Sessions, six weeks back to four ahead: named for the sport ("U12 Swim — technique"), and
  // booked on a space.
  const now = Date.now();
  const { items } = await clients.scheduling.events(
    {
      from: new Date(now - 45 * DAY).toISOString(),
      to: new Date(now + 30 * DAY).toISOString(),
    },
    owner,
  );
  const events = items.map((i) => i.event);
  expect(events.filter((e) => Date.parse(e.endsAt) < now).length).toBeGreaterThan(40);
  const generic = /(^|\s)(Today's session|Training|Squad session|Session)$/i;
  expect(events.filter((e) => generic.test(e.title)).map((e) => e.title)).toEqual([]);
  expect(
    events.filter((e) => !e.venue || e.venue === "To be confirmed").map((e) => e.title),
  ).toEqual([]);

  // Player cards: the athletes of the live squads have an assessment history.
  for (const r of rows.slice(0, 12)) {
    const { assessments } = await clients.development.athleteAssessments(
      { athleteId: r.athlete.id },
      owner,
    );
    expect(assessments.length, `${r.athlete.firstName}'s assessments`).toBeGreaterThanOrEqual(2);
  }

  // Pickup lists: guardians carry their names, not "Guardian"; families added named people.
  const adam = rows.find(
    (r) => r.athlete.firstName === "Adam" && r.athlete.lastName === "Al Mansoori",
  );
  const sara = adam?.guardians.find((g) => g.email === "sara@elite.academy");
  expect(sara).toBeDefined();
  const pickup = await clients.safety.pickupOverview(
    { athleteId: adam!.athlete.id },
    {
      authData: authAs({
        tenantID: elite!.tenantId,
        userID: sara!.userId,
        grants: [grant("guardian", "elite")],
        name: "Sara Al Mansoori",
      }),
    },
  );
  const names = pickup.people.map((p) => p.name);
  expect(names).not.toContain("Guardian");
  expect(names.length).toBeGreaterThanOrEqual(3);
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
    expect(r.tenants.map((t) => t.slug).sort()).toEqual(["ace", "dunes", "elite"]);
    expect(r.tenants.every((t) => t.created)).toBe(true);
    expect(r.steps.filter((s) => !s.ok)).toEqual([]);
    expect(r.coverage.unreadable).toEqual([]);
    expect(r.coverage.empty).toEqual([]);
    expect(r.coverage.withRows).toBe(r.coverage.tables);
    await assertPopulated(r.tenants);
  }, 2_700_000); // 45 min: a full demo world load on a standard hosted CI runner

  it("a second run is idempotent: same academies, no new records (only read / audit logs grow)", async () => {
    const before = await tenancy.runDemoSeed({ mode: "seed" });
    const counts = await rowsByTable();
    // The documented exclusions (coverage-exempt.ts) must still name real tenant-owned tables.
    const own = await tenancy.demoCoverage(await tenancy.demoTenantIds());
    const known = new Set([...counts.keys(), ...own.tables.map((t) => `tenancy.${t.table}`)]);
    expect(Object.keys(COVERAGE_EXEMPT).filter((t) => !known.has(t))).toEqual([]);
    const again = await tenancy.runDemoSeed({ mode: "seed" });
    report(again);
    // Growth is checked first: a failing step elsewhere (coverage, an upload) must not hide it.
    const after = await rowsByTable();
    const grew = [...after]
      .filter(([t, n]) => n !== (counts.get(t) ?? 0))
      .map(([t, n]) => `${t} ${counts.get(t) ?? 0}→${n}`);
    console.log(JSON.stringify({ grew }));
    // The "already there?" checks read through the real endpoints, and reads of personal or
    // special-category data are logged by design; nothing else may change.
    const LOGS = /^(audit\.audit_(events|heads)|safety\.access_log|medical\.access_log)$/;
    expect(grew.filter((g) => !LOGS.test(g.split(" ")[0]!))).toEqual([]);
    expect(again.tenants).toEqual(before.tenants.map((t) => ({ ...t, created: false })));
    expect(again.steps.filter((s) => !s.ok)).toEqual([]);
    expect(again.coverage.empty).toEqual([]);
  }, 2_700_000); // 45 min: a full demo world load on a standard hosted CI runner

  it("a reset over the populated world wipes it and loads it again, complete", async () => {
    const r = await tenancy.runDemoSeed({ mode: "reset" });
    report(r);
    expect(r.purge?.tenants).toBeGreaterThanOrEqual(2);
    expect(r.purge?.deleted).toBeGreaterThan(1_000);
    expect(r.tenants.every((t) => t.created)).toBe(true);
    expect(r.steps.filter((s) => !s.ok)).toEqual([]);
    expect(r.coverage.empty).toEqual([]);
    console.log(JSON.stringify({ retained: r.purge?.retained }));
  }, 2_700_000); // 45 min: a full demo world load on a standard hosted CI runner

  it("a top-up over the populated world deletes nothing, creates no academy, and twice is the same rows", async () => {
    const before = await rowsByTable();
    const first = await tenancy.runDemoSeed({ mode: "top-up" });
    const mid = await rowsByTable();
    const again = await tenancy.runDemoSeed({ mode: "top-up" });
    const after = await rowsByTable();
    report(first);
    expect(first.mode).toBe("top-up");
    expect(first.purge).toBeNull();
    expect(first.tenants.every((t) => !t.created)).toBe(true);
    // Flags may be off here (video is on in staging only): a step skips with its reason and the
    // top-up's own coverage step then names what stayed empty; nothing else may fail.
    expect(first.steps.filter((s) => !s.ok && s.name !== "topup.coverage")).toEqual([]);
    // Never deletes: no table of any service shrank.
    expect([...before].filter(([t, n]) => (mid.get(t) ?? 0) < n)).toEqual([]);
    // Twice is the same rows (only read / audit logs grow, as for the base run).
    const LOGS = /^(audit\.audit_(events|heads)|safety\.access_log|medical\.access_log)$/;
    expect(
      [...after].filter(([t, n]) => n !== (mid.get(t) ?? 0) && !LOGS.test(t)).map(([t]) => t),
    ).toEqual([]);
    expect(again.steps.filter((s) => !s.ok && s.name !== "topup.coverage")).toEqual([]);
  }, 2_700_000);
});
