import { seedAllowed, type SeedEnvironment } from "./policy";

/*
 * The demo TOP-UP: a mode of the demo-world run (`mode: "top-up"`, tenancy/demo-run.ts,
 * tenancy/demo-topup.ts) that fills ONLY the services added after the demo world was first loaded,
 * for the demo academies that already exist, without wiping or reseeding anything.
 *
 *   website         Academorix's own site (Ops > Website): a few promotions. Global (no tenant).
 *   site-sync       nothing: co-editing runs in memory, the shared draft is marketing's.
 *   community       the Elite Sports Academy community: posts, comments, reactions, follows.
 *   video-analysis  one analysed match (the local fake runner's canned result, no footage).
 *
 * Rules, all kept by code (tenancy/demo-topup*.ts) and tested (tenancy/demo-topup.test.ts):
 *   - the same environments as the demo world (`seedAllowed`, ./policy.ts): never production, an
 *     unknown environment never; the same `not_found` refusal; nothing here widens that policy;
 *   - idempotent: run twice = the same rows; a service that already holds rows for an academy is
 *     left alone (or, when every row it holds is one of the top-up's own, resumed);
 *   - never deletes and never updates a row that exists (inserts through the owning service's
 *     own endpoints, as the demo people, or an INSERT ... ON CONFLICT DO NOTHING);
 *   - every tenant row goes through the same tenant-scoped path the base seed uses (the service's
 *     endpoints with server-built AuthData, or `withTenant`); the global website tables through the
 *     service's own private endpoint.
 */

/** The run mode's name (`DemoRunMode`, `POST /ops/seed-demo` body `{ "mode": "top-up" }`). */
export const TOP_UP_MODE = "top-up" as const;

/** The services a top-up touches, in step order. */
export const TOP_UP_SERVICES = ["website", "site-sync", "community", "video-analysis"] as const;
export type TopUpService = (typeof TOP_UP_SERVICES)[number];

/**
 * Whether a top-up may run in `env`: exactly where the demo world may (local, Encore
 * "development", preview, staging); production and an unknown environment never. Reuses
 * `seedAllowed`, so there is one rule and one refusal.
 */
export function topUpAllowed(env: SeedEnvironment): boolean {
  return seedAllowed(env, "demo");
}

/**
 * The tenant-owned tables the top-up is meant to fill, by service: the top-up's own coverage
 * count reports one with no rows as empty. Every other table of these services stays empty on
 * purpose (coverage-exempt.ts says why, table by table).
 */
export const TOP_UP_FILLED_TABLES: Readonly<Record<"community" | "video-analysis", string[]>> = {
  community: ["athlete_facts", "comments", "follows", "posts", "reactions", "rules_acceptances"],
  "video-analysis": [
    "video_events",
    "video_jobs",
    "video_matches",
    "video_player_metrics",
    "video_track_identities",
  ],
};

/** The steps of a top-up run for these academy slugs, in order. */
export function topUpStepNames(slugs: readonly string[]): string[] {
  return [
    "topup.tenants",
    "topup.website",
    "topup.site-sync",
    ...slugs.map((s) => `topup.community.${s}`),
    ...slugs.map((s) => `topup.video.${s}`),
    "topup.coverage",
  ];
}

/** `topup.community.elite` → ["community", "elite"]; null for any other name. */
export function parseTopUpStep(name: string): { area: string; slug: string | null } | null {
  if (!name.startsWith("topup.")) return null;
  const [area, slug] = name.slice("topup.".length).split(".");
  return area ? { area, slug: slug ?? null } : null;
}
