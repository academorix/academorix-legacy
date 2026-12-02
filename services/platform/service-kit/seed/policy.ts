/*
 * Where seed data may be loaded and where the database may be wiped. One rule for every seed /
 * wipe path, checked in code against Encore's `appMeta().environment`:
 *
 *   environment                              demo world   full wipe (reset)   open /dev/seed*
 *   local (`encore run`, `encore test`)      yes          yes                 yes
 *   Encore "development" environment         yes          yes                 no
 *   preview (Encore "ephemeral", per PR)     yes          yes                 no
 *   staging (exactly "staging-aws",          yes          yes                 no
 *     whatever its type; plain "staging",
 *     the retired "staging-gcp" and every
 *     other "staging-*" are refused)
 *   production, and anything else            NEVER        NEVER               no
 *
 * OWNER DECISIONS (2026-10-04):
 *   - staging (and every non-production environment) gets the FULL demo world — Elite Sports
 *     Academy + Ace Tennis Club, every persona with a password account, rows in every
 *     tenant-owned table — so every role and every table can be tested end to end, by hand and by
 *     E2E agents. It replaces the earlier rule "staging never loads the demo world".
 *   - `--reset` is a FULL wipe: every row of every app table in every service (real sign-ups
 *     included), then the demo world again, so local, dev, preview and staging end up identical.
 *   - Production is refused in code, always: here, in every private seed / purge endpoint, and
 *     in the key-protected ops trigger, whatever key is presented.
 *
 * Outside a local run (`encore run` / `encore test` on this machine) the seed is reachable only
 * through `POST /ops/seed-demo` /
 * `POST /ops/reset-demo` (tenancy/demo-ops.ts), which require the `SeedKey` secret; the open
 * (unauthenticated) `/dev/seed*` endpoints answer `not_found` there.
 *
 * A refused seed or wipe answers `not_found`, as if the endpoint did not exist.
 *
 * TOP-UP (`mode: "top-up"`, ./top-up.ts): fills only the services added after the world was loaded, for
 * the academies that exist. It is allowed exactly where `seedAllowed` says (the demo world's own rule: the
 * same environments, the same `not_found` refusal, the same SeedKey); it never wipes and is never admitted
 * in production.
 *
 * THE ONE PRODUCTION EXCEPTION — the App Store review academy (`review`, ./review-world.ts):
 * `reviewSeedAllowed` admits it everywhere the demo world may live AND in production, through
 * `POST /ops/seed-demo` with `{ "mode": "review" }` only (SeedKey required). It creates or
 * refreshes exactly one tenant — slug `review`, flagged `is_demo` — and a refresh deletes only
 * that tenant's rows (an explicit `tenant_id` predicate on every statement, the slug asserted
 * first). Every other seed / wipe stays refused in production.
 */

/** The fields of Encore's `EnvironmentMeta` the policy reads. */
export interface SeedEnvironment {
  name: string;
  type: string;
  cloud: string;
}

/**
 * `demo` — the demo world (Elite Sports Academy, Ace Tennis Club, demo accounts and their
 * records). `test-academy` — one empty, clearly labelled academy for testing in staging.
 */
export type SeedKind = "demo" | "test-academy";

export const STAGING_ENVIRONMENT = "staging";

/**
 * The ONLY staging environment that may be seeded and wiped, by EXACT name (ACA-2016, CTO ruling
 * 24 Nov; AWS only since the owner's 1 Dec ruling, no GCP rolls, ACA-3083): `staging-aws`. Plain
 * `staging` (Encore Cloud's old environment) and the retired `staging-gcp` are NOT on the list. Never
 * a prefix match: a look-alike (`staging-aws-2`, `staging-eu`, `staging-prod`) is refused, so a
 * mistyped or new environment cannot become seedable by resembling staging. Fictional data only.
 */
export const STAGING_SEED_ENVIRONMENTS: readonly string[] = ["staging-aws"];

/**
 * The production names, spelled out (CTO ruling 24 Nov; AWS only since 1 Dec, ACA-3083):
 * `isProduction` also catches any other `prod-*` / `production-*` name (the retired
 * `production-gcp` included) and any production-typed environment outside the staging family, but
 * these three are named so a test can prove each is refused.
 */
export const PRODUCTION_ENVIRONMENTS: readonly string[] = ["prod", "production-aws", "production"];

const norm = (s: string) => s.trim().toLowerCase();

/** On the staging allow-list (STAGING_SEED_ENVIRONMENTS): the only way a staging name may seed. */
export const isStaging = (env: SeedEnvironment): boolean =>
  STAGING_SEED_ENVIRONMENTS.includes(norm(env.name));

/**
 * `staging` or any `staging-*` (staging-aws, the retired staging-gcp, the old `staging`, a re-created
 * staging-eu …): the staging family. Used to keep such an environment out of production when Encore
 * types it "production", and out of the development and preview rules below. Membership of the
 * family grants nothing: seeding keys on the exact names in STAGING_SEED_ENVIRONMENTS (isStaging).
 */
export const isStagingFamily = (env: SeedEnvironment): boolean =>
  norm(env.name) === STAGING_ENVIRONMENT || norm(env.name).startsWith(`${STAGING_ENVIRONMENT}-`);

/**
 * Production by name or by type: the names in PRODUCTION_ENVIRONMENTS, any other `prod-*` /
 * `production-*` name, whatever type the environment declares, or a production-typed environment
 * that isn't in the staging family.
 */
export const isProduction = (env: SeedEnvironment): boolean =>
  PRODUCTION_ENVIRONMENTS.includes(norm(env.name)) ||
  /^(production|prod)(-|$)/.test(norm(env.name)) ||
  (env.type === "production" && !isStagingFamily(env));

/** Local development / test runs, or an Encore environment of type "development". */
const isDevelopment = (env: SeedEnvironment): boolean =>
  !isStagingFamily(env) &&
  !isProduction(env) &&
  (env.type === "development" || (env.cloud === "local" && env.type === "test"));

/** An Encore preview environment (one per pull request). */
export const isPreview = (env: SeedEnvironment): boolean =>
  !isStagingFamily(env) && !isProduction(env) && env.type === "ephemeral" && env.cloud !== "local";

/** Whether `kind` may be seeded in `env`. Production and unknown environments never seed. */
export function seedAllowed(env: SeedEnvironment, _kind: SeedKind): boolean {
  return isDevelopment(env) || isPreview(env) || isStaging(env);
}

/** Whether every app table may be wiped (`--reset`). Exactly where seeding is allowed. */
export function resetAllowed(env: SeedEnvironment): boolean {
  return seedAllowed(env, "demo");
}

/**
 * The Encore environment types a local run declares: `encore run` ("development") and `encore test`
 * ("test"). Only half of the open-seed rule: the cloud must also be "local" (openDevSeedAllowed).
 */
export const OPEN_DEV_SEED_TYPES: readonly string[] = ["development", "test"];

/**
 * Whether the open (unauthenticated) `/dev/seed*` endpoints may run: a local run only. Two checks,
 * BOTH required (CTO ruling 28 Nov, ACA-2654): the cloud is exactly "local" AND the type is one of
 * OPEN_DEV_SEED_TYPES ("development" or "test"); a staging-family or production name is refused on
 * top. Type "test" alone never opens them: `encore test` in a cloud (gcp, aws, encore) is refused.
 * A cloud environment — Encore "development" included — is reachable from the internet, so it
 * seeds through the SeedKey-protected `/ops/*` triggers instead.
 */
export function openDevSeedAllowed(env: SeedEnvironment): boolean {
  const localCloud = env.cloud === "local";
  const localType = OPEN_DEV_SEED_TYPES.includes(env.type);
  return localCloud && localType && !isStagingFamily(env) && !isProduction(env);
}

/** A reset's typed confirmation must name the environment it wipes (`{ "confirm": "staging-aws" }`). */
export function resetConfirmed(env: SeedEnvironment, confirm: string | undefined): boolean {
  return !!confirm && norm(confirm) === norm(env.name) && norm(env.name) !== "";
}

/**
 * Whether the App Store review academy (one isolated `review` tenant) may be created or
 * refreshed: wherever the demo world may live, and in production — its only production seed.
 * An unknown environment still never seeds.
 */
export function reviewSeedAllowed(env: SeedEnvironment): boolean {
  return seedAllowed(env, "demo") || isProduction(env);
}

/**
 * Whether an email to a demo-world address (fictional, `isDemoWorldAddress`) must be skipped
 * instead of handed to the real provider (ACA-2016): wherever the demo world may live, production
 * (the App Store review academy's people), and EVERY staging name, the old `staging` and any
 * `staging-*` included, whatever its seed rights, so no staging environment ever sends real mail
 * to a made-up address.
 */
export function demoAddressesSuppressed(env: SeedEnvironment): boolean {
  return reviewSeedAllowed(env) || isStagingFamily(env);
}

/**
 * Whether the demo world may PUBLISH a demo academy website (the Elite site at
 * `elite.<sites apex>`, tenancy/demo-world-site.ts). Staging and the other non-production demo
 * environments only: production never publishes a demo site, whatever the seed mode (the review
 * academy included), the key or the policy answers above. `envName` is `envConfig().name` — a
 * second, independent check, so a production-typed environment named oddly is still refused.
 */
export function demoSiteSeedAllowed(env: SeedEnvironment, envName: string): boolean {
  if (norm(envName) === "production" || isProduction(env)) return false;
  return seedAllowed(env, "demo");
}
