import { withGlobal } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import {
  activity,
  assistant,
  attendance,
  audit,
  calendar_sync,
  commerce,
  competition,
  development,
  documents,
  facilities,
  files,
  finance,
  frontdesk,
  iam,
  identity,
  medical,
  community,
  messaging,
  notifications,
  people,
  person_registry,
  reports,
  safety,
  scheduling,
  structure,
  studio,
  video_analysis,
  wearables,
} from "~encore/clients";

import { COVERAGE_EXEMPT } from "#lib/seed/coverage-exempt";
import { DEMO_RPC_LIMIT, mapLimit } from "#lib/seed/map-limit";
import { resetConfirmed } from "#lib/seed/policy";
import { type PurgeAllRequest, type PurgeAllResponse, purgeAllRows } from "#lib/seed/purge-all";
import { buildDemoWorld } from "#lib/seed/demo-world";
import type { PurgeSampleRequest, PurgeSampleResponse } from "#lib/seed/sample-data";
import { openDevSeedHere } from "#lib/seed/open-dev-seed";
import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "#lib/seed/tenant-data";
import type {
  DemoCoverageSummary,
  DemoPurgeSummary,
  DemoRunMode,
  DemoRunResult,
  DemoRunState,
  DemoRunStep,
} from "./demo-run-types.seeder";
import { isDemoTenantRow, seedDemoTenancy, type DemoPasswordSource } from "./dev-seed.seeder";
import { DEMO_RUN_TABLE } from "./demo-run-store.seeder";
import { demoSeedContext, type DemoAreaSeed } from "./demo-world-context.seeder";
import { seedCare } from "./demo-world-care.seeder";
import { seedDevelopment } from "./demo-world-development.seeder";
import { seedMoney } from "./demo-world-money.seeder";
import { seedOperations, seedPrivateCoaching } from "./demo-world-operations.seeder";
import { seedPlatform, seedPlatformExtras } from "./demo-world-platform.seeder";
import { seedRecords } from "./demo-world-records.seeder";
import { runTopUpStep, topUpSteps } from "./demo-topup.seeder";
import { TenantRow } from "../entities/entities";
import { getOrm } from "../orm";
import { coded } from "#lib/errors";

/*
 * The demo-world run: the whole demo world, every service, in one call — used by
 *   - the key-protected staging trigger `POST /ops/seed-demo` / `POST /ops/reset-demo`
 *     (tenancy/demo-ops.ts; queued, run by tenancy's worker subscription),
 *   - `POST /dev/seed-world` (open; local / development only — the same world as staging),
 *   - the seed coverage test (services/platform/service-kit/seed/__tests__/coverage.test.ts) through `runDemoSeed`.
 *
 * It orchestrates the owners' own seeds through `~encore/clients` (never another service's
 * internals): tenancy's tenants, trees, accounts, memberships, grants and Elite's records
 * (tenancy/dev-seed.ts), then each service's private demo seed, then the coverage count of every
 * tenant-owned table. Every step is idempotent (stable keys, "already seeded" checks), so a
 * second run creates no duplicates. A reset is a FULL wipe first (owner decision 2026-10-04):
 * every service's private `purgeAll` empties every app table of its own database — real
 * sign-ups included — then the demo world loads into the empty databases, so every
 * non-production environment ends up identical. Production is refused in code, always.
 *
 * Refused (not_found) wherever the seed policy forbids demo data: never in production.
 */

interface ServiceDemoData {
  name: string;
  coverage: (req: DemoCoverageRequest) => Promise<DemoCoverageResponse>;
  purgeAll: (req: PurgeAllRequest) => Promise<PurgeAllResponse>;
  purgeSample: (req: PurgeSampleRequest) => Promise<PurgeSampleResponse>;
}

/** Every service with tenant-owned tables except tenancy itself (handled in-process). */
export const SERVICES: readonly ServiceDemoData[] = [
  {
    name: "activity",
    coverage: (r) => activity.demoCoverage(r),
    purgeAll: (r) => activity.purgeAll(r),
    purgeSample: (r) => activity.purgeSample(r),
  },
  {
    name: "assistant",
    coverage: (r) => assistant.demoCoverage(r),
    purgeAll: (r) => assistant.purgeAll(r),
    purgeSample: (r) => assistant.purgeSample(r),
  },
  {
    name: "attendance",
    coverage: (r) => attendance.demoCoverage(r),
    purgeAll: (r) => attendance.purgeAll(r),
    purgeSample: (r) => attendance.purgeSample(r),
  },
  {
    name: "audit",
    coverage: (r) => audit.demoCoverage(r),
    purgeAll: (r) => audit.purgeAll(r),
    purgeSample: (r) => audit.purgeSample(r),
  },
  {
    name: "calendar-sync",
    coverage: (r) => calendar_sync.demoCoverage(r),
    purgeAll: (r) => calendar_sync.purgeAll(r),
    purgeSample: (r) => calendar_sync.purgeSample(r),
  },
  {
    name: "commerce",
    coverage: (r) => commerce.demoCoverage(r),
    purgeAll: (r) => commerce.purgeAll(r),
    purgeSample: (r) => commerce.purgeSample(r),
  },
  {
    name: "competition",
    coverage: (r) => competition.demoCoverage(r),
    purgeAll: (r) => competition.purgeAll(r),
    purgeSample: (r) => competition.purgeSample(r),
  },
  {
    name: "development",
    coverage: (r) => development.demoCoverage(r),
    purgeAll: (r) => development.purgeAll(r),
    purgeSample: (r) => development.purgeSample(r),
  },
  {
    name: "documents",
    coverage: (r) => documents.demoCoverage(r),
    purgeAll: (r) => documents.purgeAll(r),
    purgeSample: (r) => documents.purgeSample(r),
  },
  {
    name: "facilities",
    coverage: (r) => facilities.demoCoverage(r),
    purgeAll: (r) => facilities.purgeAll(r),
    purgeSample: (r) => facilities.purgeSample(r),
  },
  {
    name: "files",
    coverage: (r) => files.demoCoverage(r),
    purgeAll: (r) => files.purgeAll(r),
    purgeSample: (r) => files.purgeSample(r),
  },
  {
    name: "finance",
    coverage: (r) => finance.demoCoverage(r),
    purgeAll: (r) => finance.purgeAll(r),
    purgeSample: (r) => finance.purgeSample(r),
  },
  {
    name: "frontdesk",
    coverage: (r) => frontdesk.demoCoverage(r),
    purgeAll: (r) => frontdesk.purgeAll(r),
    purgeSample: (r) => frontdesk.purgeSample(r),
  },
  {
    name: "iam",
    coverage: (r) => iam.demoCoverage(r),
    purgeAll: (r) => iam.purgeAll(r),
    purgeSample: (r) => iam.purgeSample(r),
  },
  {
    name: "identity",
    coverage: (r) => identity.demoCoverage(r),
    purgeAll: (r) => identity.purgeAll(r),
    purgeSample: (r) => identity.purgeSample(r),
  },
  {
    name: "medical",
    coverage: (r) => medical.demoCoverage(r),
    purgeAll: (r) => medical.purgeAll(r),
    purgeSample: (r) => medical.purgeSample(r),
  },
  {
    name: "community",
    coverage: (r) => community.demoCoverage(r),
    purgeAll: (r) => community.purgeAll(r),
    purgeSample: (r) => community.purgeSample(r),
  },
  {
    name: "messaging",
    coverage: (r) => messaging.demoCoverage(r),
    purgeAll: (r) => messaging.purgeAll(r),
    purgeSample: (r) => messaging.purgeSample(r),
  },
  {
    name: "notifications",
    coverage: (r) => notifications.demoCoverage(r),
    purgeAll: (r) => notifications.purgeAll(r),
    purgeSample: (r) => notifications.purgeSample(r),
  },
  {
    name: "people",
    coverage: (r) => people.demoCoverage(r),
    purgeAll: (r) => people.purgeAll(r),
    purgeSample: (r) => people.purgeSample(r),
  },
  {
    name: "reports",
    coverage: (r) => reports.demoCoverage(r),
    purgeAll: (r) => reports.purgeAll(r),
    purgeSample: (r) => reports.purgeSample(r),
  },
  {
    name: "safety",
    coverage: (r) => safety.demoCoverage(r),
    purgeAll: (r) => safety.purgeAll(r),
    purgeSample: (r) => safety.purgeSample(r),
  },
  {
    name: "scheduling",
    coverage: (r) => scheduling.demoCoverage(r),
    purgeAll: (r) => scheduling.purgeAll(r),
    purgeSample: (r) => scheduling.purgeSample(r),
  },
  {
    name: "structure",
    coverage: (r) => structure.demoCoverage(r),
    purgeAll: (r) => structure.purgeAll(r),
    purgeSample: (r) => structure.purgeSample(r),
  },
  {
    name: "studio",
    coverage: (r) => studio.demoCoverage(r),
    purgeAll: (r) => studio.purgeAll(r),
    purgeSample: (r) => studio.purgeSample(r),
  },
  {
    name: "video-analysis",
    coverage: (r) => video_analysis.demoCoverage(r),
    purgeAll: (r) => video_analysis.purgeAll(r),
    purgeSample: (r) => video_analysis.purgeSample(r),
  },
  {
    name: "wearables",
    coverage: (r) => wearables.demoCoverage(r),
    purgeAll: (r) => wearables.purgeAll(r),
    purgeSample: (r) => wearables.purgeSample(r),
  },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** One step: never throws, records what happened. */
async function step(
  steps: DemoRunStep[],
  name: string,
  fn: () => Promise<string>,
): Promise<boolean> {
  try {
    steps.push({ name, ok: true, detail: await fn() });
    return true;
  } catch (e) {
    warn("demo-world run: step failed", { step: name, error: message(e) });
    steps.push({ name, ok: false, detail: message(e) });
    return false;
  }
}

let demoSlugs: string[] | undefined;
/**
 * The demo academies' slugs, in world order. Building the world is the heavy part of a step, and
 * the slugs never change within a process, so the list is built once.
 */
const demoTenantSlugs = (): string[] =>
  (demoSlugs ??= buildDemoWorld().tenancy.tenants.map((t) => t.slug));

/** The demo tenants of this database (slug of the demo world + the demo flag). */
export async function demoTenants(): Promise<{ id: string; slug: string; accountId: string }[]> {
  const slugs = demoTenantSlugs();
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) => em.find(TenantRow, { slug: { $in: slugs } }));
  return rows
    .filter((r) => isDemoTenantRow(r))
    .map((r) => ({ id: r.id as string, slug: r.slug, accountId: r.accountId as string }));
}

/**
 * Rows per tenant-owned table in every service, for the demo tenants. The tables the demo world
 * leaves empty on purpose (platform/service-kit/seed/coverage-exempt.ts, each with its reason) are not counted.
 */
export async function demoCoverage(tenantIds: readonly string[]): Promise<DemoCoverageSummary> {
  const out: DemoCoverageSummary = { tables: 0, withRows: 0, rows: 0, empty: [], unreadable: [] };
  const add = (service: string, tables: { table: string; rows: number }[]) => {
    for (const t of tables) {
      if (`${service}.${t.table}` in COVERAGE_EXEMPT) continue;
      out.tables++;
      out.rows += t.rows;
      if (t.rows > 0) out.withRows++;
      else out.empty.push(`${service}.${t.table}`);
    }
  };
  add("tenancy", await countTenantRows(await getOrm(), tenantIds));
  // Bounded (owner 2026-10-18: ≤4 RPCs in flight): the settle loop calls this every 2 s, and an
  // unbounded fan-out over every service is what tipped the staging instance over mid-seed.
  await mapLimit(SERVICES, DEMO_RPC_LIMIT, async (s) => {
    try {
      add(s.name, (await s.coverage({ tenantIds: [...tenantIds] })).tables);
    } catch (e) {
      out.unreadable.push(`${s.name}: ${message(e)}`);
    }
  });
  out.empty.sort();
  return out;
}

/**
 * Wait until the services' event subscribers have caught up: the demo tenants' row total stops
 * changing between two looks (Pub/Sub is asynchronous; read models fill after the writes).
 */
async function settle(tenantIds: readonly string[], maxMs = 120_000): Promise<number> {
  const until = Date.now() + maxMs;
  let last = -1;
  let rows = (await demoCoverage(tenantIds)).rows;
  while (rows !== last && Date.now() < until) {
    await sleep(2_000);
    last = rows;
    rows = (await demoCoverage(tenantIds)).rows;
  }
  return rows;
}

/**
 * The demo world beyond the tenancy seed and the original per-service seeds, area by area, in
 * dependency order (each area may read what the earlier ones' events built). Elite holds the
 * full world; Ace Tennis Club keeps its tree, people and grants (the tenant-switch case).
 */
const AREAS: readonly { name: string; seed: DemoAreaSeed }[] = [
  { name: "area.platform", seed: seedPlatform },
  { name: "area.platform-extras", seed: seedPlatformExtras },
  { name: "area.operations", seed: seedOperations },
  { name: "area.money", seed: seedMoney },
  { name: "area.development", seed: seedDevelopment },
  { name: "area.care", seed: seedCare },
  { name: "area.private-coaching", seed: seedPrivateCoaching },
  { name: "area.records", seed: seedRecords },
];

/** The full wipe: every app table of every service, real sign-ups included; tenancy last. */
async function purgeEverything(): Promise<DemoPurgeSummary> {
  const orm = await getOrm();
  const tenantIds = await withGlobal(orm, async (em) =>
    (await em.find(TenantRow, {}, { fields: ["id"] })).map((t) => t.id as string),
  );
  const out: DemoPurgeSummary = {
    services: 0,
    tenants: tenantIds.length,
    deleted: 0,
    retained: [],
  };
  const add = (r: PurgeAllResponse) => {
    out.services++;
    out.deleted += r.deleted;
    out.retained.push(...r.retained.map((t) => `${r.service}.${t}`));
  };
  const req = { tenantIds };
  // Bounded (owner 2026-10-18: ≤4 RPCs in flight): 26 services each wiping their own database
  // in parallel with no cap is the burst that restarted the staging instance mid-seed.
  for (const r of await mapLimit(SERVICES, DEMO_RPC_LIMIT, (s) => s.purgeAll(req))) add(r);
  add(await person_registry.purgeAll(req));
  add(await purgeAllRows("tenancy", orm, req, { keepGlobal: [DEMO_RUN_TABLE] }));
  return out;
}

const newState = (): DemoRunState => ({
  purge: null,
  tenants: [],
  users: [],
  passwordAccounts: 0,
  steps: [],
  coverage: null,
});

const stepNamesByMode = new Map<DemoRunMode, readonly string[]>();

/**
 * The run's steps, in order — each one bounded unit of work, so the staging worker runs one per
 * Pub/Sub message (tenancy/demo-ops.ts) and no request outlives Cloud Run's patience: the full
 * wipe (reset), the people, one academy's tenancy core each, then the services' seeds, one area
 * per step, and the coverage count last.
 */
export function demoStepNames(mode: Exclude<DemoRunMode, "review">): string[] {
  // Every delivery asks for the list (tenancy/demo-ops.ts): built once per mode and process.
  // A top-up creates no academy and runs none of the base steps (tenancy/demo-topup.ts).
  if (mode === "top-up") return topUpSteps(demoTenantSlugs());
  let names = stepNamesByMode.get(mode);
  if (!names) {
    names = [
      ...(mode === "reset" ? ["purge"] : []),
      "tenancy.people",
      ...demoTenantSlugs().map((slug) => `tenancy.${slug}`),
      "settle",
      "development.goals",
      "commerce",
      "notifications.ops",
      "notifications.competition",
      ...AREAS.map((a) => a.name),
      "coverage",
    ];
    stepNamesByMode.set(mode, names);
  }
  return [...names];
}

/**
 * Run one step against `state` (null before the first) and return the state it leaves. Every
 * step is idempotent (stable keys, "already seeded" checks), so re-running one creates nothing
 * twice. Throws on a hard failure (purge, tenancy, coverage); the services' seeds record a
 * failure in the step list and the run goes on, as before.
 */
export async function runDemoStep(
  name: string,
  prior: DemoRunState | null,
  source: DemoPasswordSource,
  opts: { beat?: () => Promise<void> } = {},
): Promise<DemoRunState> {
  assertDemoSeedAllowed();
  if (name.startsWith("topup.")) return runTopUpStep(name, prior, { demoTenants, beat: opts.beat });
  const state = prior ?? newState();
  const { steps } = state;
  const tenantIds = state.tenants.map((t) => t.tenantId);

  if (name === "purge") {
    state.purge = await purgeEverything();
  } else if (name === "tenancy.people") {
    const seeded = await seedDemoTenancy(source, { slugs: [] });
    state.users = seeded.users;
    state.passwordAccounts = seeded.passwordAccounts;
    steps.push({ name, ok: true, detail: `${seeded.users.length} people` });
  } else if (name.startsWith("tenancy.")) {
    const slug = name.slice("tenancy.".length);
    const seeded = await seedDemoTenancy(source, { slugs: [slug], users: state.users });
    const t = seeded.tenants[0];
    if (t) {
      state.tenants = [
        ...state.tenants.filter((x) => x.slug !== slug),
        { slug, tenantId: t.tenantId, created: t.created },
      ];
    }
    steps.push({
      name,
      ok: true,
      detail: !t
        ? "skipped (slug held by an academy the seed did not create)"
        : `${t.created ? "new" : "existing"}, ${seeded.grants} grants` +
          (seeded.world
            ? `, ${seeded.world.athletes} athletes, ${seeded.world.sessions} sessions`
            : "") +
          (seeded.world?.skipped.length
            ? `; skipped: ${seeded.world.skipped.slice(0, 5).join("; ")}`
            : ""),
    });
  } else if (name === "settle") {
    // The next seeds read what the first one's events built (rosters, invoices, guardian links).
    await step(steps, "settle", async () => `${await settle(tenantIds)} rows`);
  } else if (name === "development.goals") {
    // Goals need development's read models, which people's events build asynchronously: ask
    // again for a while (a no-op for academies that already have goals).
    await step(steps, name, async () => {
      let r = await development.seedGoalsDemo({ tenantIds });
      for (let i = 0; i < 15 && r.goals === 0 && r.alreadySeeded === 0; i++) {
        await sleep(2_000);
        r = await development.seedGoalsDemo({ tenantIds });
      }
      return `${r.goals} goals in ${r.tenants} academies (${r.alreadySeeded} already seeded)`;
    });
  } else if (name === "commerce") {
    await step(steps, name, async () => {
      const r = await commerce.seedCommerceDemo({ tenantIds });
      return `${r.tenants} seeded, ${r.skipped} skipped${r.errors.length ? `; ${r.errors.slice(0, 3).join("; ")}` : ""}`;
    });
  } else if (name === "notifications.ops") {
    await step(steps, name, async () => {
      const r = await notifications.seedOpsDemo({ tenantIds });
      return `${r.seeded} academies`;
    });
  } else if (name === "notifications.competition") {
    await step(steps, name, async () => {
      const r = await notifications.seedCompetitionDemo({ tenantIds });
      return `${r.seeded} academies`;
    });
  } else if (name === "coverage") {
    await step(steps, "settle", async () => `${await settle(tenantIds)} rows`);
    const coverage = await demoCoverage(tenantIds);
    state.coverage = coverage;
    steps.push({
      name: "coverage",
      ok: coverage.empty.length === 0 && coverage.unreadable.length === 0,
      detail: `${coverage.withRows}/${coverage.tables} tenant-owned tables have rows`,
    });
  } else {
    const area = AREAS.find((a) => a.name === name);
    if (!area) throw new Error(`unknown demo-world step "${name}"`);
    // Elite holds the full world; nothing to do when its slug was taken (tenancy step skipped).
    // Built once for the step and shared by the context and the area (ctx.world).
    const now = new Date();
    const world = buildDemoWorld(now);
    const elite = state.tenants.find((t) => t.slug === world.tenant.slug);
    if (elite) {
      const rootPath =
        world.tenancy.trees.get(world.tenant.id)?.find((n) => n.parentId === null)?.path ??
        elite.slug;
      const ctx = demoSeedContext({
        tenantId: elite.tenantId,
        slug: elite.slug,
        rootPath,
        users: state.users,
        now,
        world,
        beat: opts.beat,
      });
      await step(steps, "settle", async () => `${await settle(tenantIds)} rows`);
      await step(steps, area.name, () => area.seed(ctx));
    }
  }
  return state;
}

/** The run's answer once its last step ran. */
export function demoRunResult(mode: DemoRunMode, state: DemoRunState): DemoRunResult {
  return {
    mode,
    purge: state.purge,
    tenants: state.tenants,
    users: state.users.length,
    passwordAccounts: state.passwordAccounts,
    steps: state.steps,
    coverage: state.coverage ?? { tables: 0, withRows: 0, rows: 0, empty: [], unreadable: [] },
  };
}

/** The whole demo world in one call (local / tests; see the header): every step in turn. */
export async function runDemoWorld(
  mode: Exclude<DemoRunMode, "review">,
  source: DemoPasswordSource,
  progress?: DemoWorldProgress,
): Promise<DemoRunResult> {
  assertDemoSeedAllowed();
  let state: DemoRunState | null = null;
  const names = demoStepNames(mode);
  for (const [i, name] of names.entries()) {
    await progress?.onStepStart?.(name, i, names.length);
    state = await runDemoStep(name, state, source, { beat: progress?.onBeat });
    await progress?.onStepDone?.(name, i, names.length, state.steps);
  }
  return demoRunResult(mode, state ?? newState());
}

/** What a caller that watches the run (the start-and-poll endpoints, dev-seed-runs.ts) hears. */
export interface DemoWorldProgress {
  onStepStart?(name: string, index: number, total: number): void | Promise<void>;
  onStepDone?(
    name: string,
    index: number,
    total: number,
    steps: DemoRunStep[],
  ): void | Promise<void>;
  /** A long step is still alive (the same beat the chained worker uses). */
  onBeat?: () => Promise<void>;
}

// --- endpoints -----------------------------------------------------------------------------------

/**
 * Private: run the demo world now and answer when it is done. The staging worker
 * (tenancy/demo-ops.ts) and the seed coverage test use it; the sign-in accounts get the
 * `DemoAccountPassword` secret (left passwordless where it is unset — tests, local).
 */
export const runDemoSeed = api(
  { expose: false, method: "POST", path: "/internal/tenancy/demo/run" },
  async (req: { mode: DemoRunMode }): Promise<DemoRunResult> => {
    assertDemoSeedAllowed();
    if (req.mode !== "seed" && req.mode !== "reset" && req.mode !== "top-up")
      throw coded.invalidArgument("tenancy_mode_is_seed_or_reset", "mode is seed, reset or top-up");
    return runDemoWorld(req.mode, { password: null, useDemoPasswordSecret: true });
  },
);

export interface SeedWorldRequest {
  /** Your local choice (12+ characters) for the sign-in accounts; omit for passwordless. */
  demoPassword?: string;
  /** Wipe EVERY app table of every service first. */
  reset?: boolean;
  /** With `reset`: this environment's name (`local` for `encore run`). */
  confirm?: string;
  /** Fill only the services added after the world was loaded (a top-up); never with `reset`. */
  topUp?: boolean;
}

/**
 * `POST /dev/seed-world` — the whole demo world (what staging gets) on a local / development
 * backend. Open like the other `/dev/seed*` endpoints, and like them not_found anywhere else.
 */
export const seedWorld = api(
  // Public only because of the local-dev guard (openDevSeedHere): the local seed script calls it;
  // every deployed environment answers not_found (CTO ruling 28 Nov, ACA-2654).
  { expose: true, auth: false, method: "POST", path: "/dev/seed-world", sensitive: true },
  async (req: SeedWorldRequest): Promise<DemoRunResult> => {
    if (!openDevSeedHere()) throw coded.notFound("tenancy_not_found", "not found");
    const { mode, source } = devSeedWorldRequest(req);
    return runDemoWorld(mode, source);
  },
);

/**
 * What an open `/dev/seed-world…` request asks for, checked: not_found outside a local run
 * (openDevSeedHere, again: the helper is exported), a password of 12+ characters, a reset only with this environment's name, a top-up
 * never with a reset. Shared by the one-request seed above and the start-and-poll pair
 * (dev-seed-runs.ts), so the world is the same either way.
 */
export function devSeedWorldRequest(req: SeedWorldRequest): {
  mode: Exclude<DemoRunMode, "review">;
  source: DemoPasswordSource;
} {
  if (!openDevSeedHere()) throw coded.notFound("tenancy_not_found", "not found");
  if (req.demoPassword !== undefined && req.demoPassword.length < 12)
    throw coded.invalidArgument(
      "tenancy_demopassword_must_be_at_least_12",
      "demoPassword must be at least 12 characters",
    );
  if (req.reset && !resetConfirmed(appMeta().environment, req.confirm))
    throw coded.invalidArgument(
      "tenancy_reset_wipes_every_app_table_confirm",
      "a reset wipes every app table: confirm with this environment's name",
    );
  if (req.topUp && req.reset)
    throw coded.invalidArgument(
      "tenancy_mode_is_seed_or_reset",
      "a top-up never wipes: ask for a top-up or a reset, not both",
    );
  return {
    mode: req.topUp ? "top-up" : req.reset ? "reset" : "seed",
    source: { password: req.demoPassword ?? null, useDemoPasswordSecret: false },
  };
}

/** The demo tenants' ids, for the coverage test. Private. */
export const demoTenantIds = api(
  { expose: false, method: "GET", path: "/internal/tenancy/demo/tenants" },
  async (): Promise<{ tenantIds: string[] }> => {
    assertDemoSeedAllowed();
    return { tenantIds: (await demoTenants()).map((t) => t.id) };
  },
);
