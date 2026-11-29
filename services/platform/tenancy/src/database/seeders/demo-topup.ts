import { appMeta } from "encore.dev";
import { community, identity, tenancy, video_analysis, website } from "~encore/clients";

import { DEMO_ACCOUNTS } from "../../../../../lib/seed/demo-accounts";
import { buildDemoWorld } from "../../../../../lib/seed/demo-world";
import {
  parseTopUpStep,
  TOP_UP_FILLED_TABLES,
  topUpAllowed,
  topUpStepNames,
} from "../../../../../lib/seed/top-up";
import { TOP_UP_OWNERS } from "../../../../../lib/seed/top-up-content";
import { coded } from "../../../../../lib/errors";
import { authAs } from "../../../../../lib/synthetic-auth";
import type { DemoCoverageSummary, DemoRunState, DemoRunStep } from "./demo-run-types";
import { demoSeedContext } from "./demo-world-context";
import { seedCommunityTopUp } from "./demo-topup-community";
import { seedVideoTopUp } from "./demo-topup-video";

/*
 * The demo TOP-UP run (`mode: "top-up"`; lib/seed/top-up.ts says what it is for and the rules it
 * keeps). It is a mode of the demo-world run (tenancy/demo-run.ts), so it shares the trigger
 * (`POST /ops/seed-demo` with `{ "mode": "top-up" }`, SeedKey, rate limit, one run at a time), the
 * chain of short steps and the run record. Steps, in order:
 *
 *   topup.tenants        finds the demo academies that already exist and their people (read only:
 *                        tenancy's registry, identity's member match); creates nothing, and fails the run
 *                        when there is no demo academy (run `seed` first)
 *   topup.website        Academorix's own site: promotions (platform/website, global tables)
 *   topup.site-sync      nothing to seed (no database; see the step's detail)
 *   topup.community.<s>  the academy's community, one step per academy
 *   topup.video.<s>      one analysed match, one step per academy
 *   topup.coverage       counts the rows of the top-up's own tables
 *
 * Every step records what it did or why it did nothing; a step that finds its service already
 * filled changes nothing. Refused wherever the demo world is refused (`topUpAllowed`).
 */

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** One step: never throws, records what happened (the same shape as demo-run.ts). */
async function record(
  steps: DemoRunStep[],
  name: string,
  fn: () => Promise<string>,
): Promise<void> {
  try {
    steps.push({ name, ok: true, detail: await fn() });
  } catch (e) {
    steps.push({ name, ok: false, detail: message(e) });
  }
}

export interface TopUpDeps {
  /** The demo academies of this database (demo-run.ts `demoTenants`). */
  demoTenants(): Promise<{ id: string; slug: string }[]>;
  /** Beats the run's heartbeat (a no-op outside a chain step). */
  beat?: () => Promise<void>;
}

/** Refuses (as not_found) a top-up this environment must never run: the demo world's own rule. */
export function assertTopUpAllowed(): void {
  if (!topUpAllowed(appMeta().environment)) throw coded.notFound("seed_not_available", "not found");
}

/** The step names of a top-up for the demo academies' slugs, in order. */
export const topUpSteps = (slugs: readonly string[]): string[] => topUpStepNames(slugs);

const emptyCoverage = (): DemoCoverageSummary => ({
  tables: 0,
  withRows: 0,
  rows: 0,
  empty: [],
  unreadable: [],
});

/** Run one top-up step against `prior` (null before the first) and return the state it leaves. */
export async function runTopUpStep(
  name: string,
  prior: DemoRunState | null,
  deps: TopUpDeps,
): Promise<DemoRunState> {
  assertTopUpAllowed();
  const state: DemoRunState = prior ?? {
    purge: null,
    tenants: [],
    users: [],
    passwordAccounts: 0,
    steps: [],
    coverage: null,
  };
  const { steps } = state;
  const parsed = parseTopUpStep(name);
  if (!parsed) throw new Error(`unknown top-up step "${name}"`);

  if (name === "topup.tenants") {
    const found = await deps.demoTenants();
    if (found.length === 0)
      throw new Error(
        "no demo academy exists here: run the demo world first (seed), then the top-up",
      );
    state.tenants = found.map((t) => ({ slug: t.slug, tenantId: t.id, created: false }));
    // Who is who, read only: the members of each academy among the demo people, by email.
    const world = buildDemoWorld();
    const emails = [
      ...new Set([
        ...DEMO_ACCOUNTS.map((a) => a.email),
        ...world.tenancy.people.map((p) => p.email),
        ...Object.values(TOP_UP_OWNERS),
      ]),
    ].map((e) => e.toLowerCase());
    const byEmail = new Map<string, string>();
    for (const t of found) {
      const r = await identity.matchMembersByEmail({ tenantId: t.id, emails });
      for (const m of r.matches) byEmail.set(m.email.toLowerCase(), m.userId);
    }
    state.users = [...byEmail].map(([email, userId]) => ({ email, userId }));
    steps.push({
      name,
      ok: true,
      detail: `${found.length} academies (${found.map((t) => t.slug).join(", ")}), ${state.users.length} people`,
    });
  } else if (name === "topup.website") {
    await record(steps, name, async () => {
      const r = await website.seedWebsiteDemo();
      return `${r.created} promotions added, ${r.existing} already there (price catalogue and provider wording left to Ops)`;
    });
  } else if (name === "topup.site-sync") {
    steps.push({
      name,
      ok: true,
      detail:
        "nothing to seed: co-editing has no database (the shared draft is marketing's, memory per instance, nothing durable)",
    });
  } else if (name === "topup.coverage") {
    await record(steps, name, async () => {
      const c = await topUpCoverage(state.tenants.map((t) => t.tenantId));
      state.coverage = c;
      if (c.empty.length || c.unreadable.length)
        throw new Error(
          `${c.withRows}/${c.tables} top-up tables have rows; empty: ${c.empty.join(", ") || "none"}` +
            (c.unreadable.length ? `; unreadable: ${c.unreadable.join("; ")}` : ""),
        );
      return `${c.withRows}/${c.tables} top-up tables have rows`;
    });
  } else if (parsed.area === "community" || parsed.area === "video") {
    const t = state.tenants.find((x) => x.slug === parsed.slug);
    if (!t) {
      steps.push({ name, ok: true, detail: "skipped: not a demo academy of this database" });
    } else {
      // The same context the area seeds get (demo-world-context.ts): server-built callers.
      const now = new Date();
      const world = buildDemoWorld(now);
      const root = await tenancy.rootScope({ authData: authAs({ tenantID: t.tenantId }) });
      const ctx = demoSeedContext({
        tenantId: t.tenantId,
        slug: t.slug,
        rootPath: root.path,
        users: state.users,
        now,
        world,
        beat: deps.beat,
      });
      await record(steps, name, () =>
        parsed.area === "community" ? seedCommunityTopUp(ctx) : seedVideoTopUp(ctx),
      );
    }
  } else {
    throw new Error(`unknown top-up step "${name}"`);
  }
  return state;
}

/**
 * Rows of the tables the top-up fills, over the demo academies: `empty` names the ones with none
 * (every other table of these services stays empty on purpose, see coverage-exempt.ts).
 */
export async function topUpCoverage(tenantIds: readonly string[]): Promise<DemoCoverageSummary> {
  const out = emptyCoverage();
  const req = { tenantIds: [...tenantIds] };
  const reads: [string, () => Promise<{ tables: { table: string; rows: number }[] }>][] = [
    ["community", () => community.demoCoverage(req)],
    ["video-analysis", () => video_analysis.demoCoverage(req)],
  ];
  for (const [service, read] of reads) {
    try {
      const rows = new Map((await read()).tables.map((t) => [t.table, t.rows]));
      for (const t of rows.values()) out.rows += t;
      for (const table of TOP_UP_FILLED_TABLES[service as keyof typeof TOP_UP_FILLED_TABLES]) {
        out.tables++;
        if ((rows.get(table) ?? 0) > 0) out.withRows++;
        else out.empty.push(`${service}.${table}`);
      }
    } catch (e) {
      out.unreadable.push(`${service}: ${message(e)}`);
    }
  }
  out.empty.sort();
  return out;
}
