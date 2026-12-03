import { describe, expect, it } from "vitest";

import {
  demoAddressesSuppressed,
  isProduction,
  OPEN_DEV_SEED_TYPES,
  PRODUCTION_ENVIRONMENTS,
  STAGING_SEED_ENVIRONMENTS,
  openDevSeedAllowed,
  resetAllowed,
  reviewSeedAllowed,
  seedAllowed,
  type SeedEnvironment,
  type SeedKind,
} from "../policy";

const env = (name: string, type: string, cloud: string): SeedEnvironment => ({ name, type, cloud });

/** Each environment with what the policy answers, so a failure names the case. */
const answers = (envs: readonly SeedEnvironment[], kind: SeedKind) =>
  envs.map((e) => ({ ...e, allowed: seedAllowed(e, kind) }));
const resets = (envs: readonly SeedEnvironment[]) =>
  envs.map((e) => ({ ...e, allowed: resetAllowed(e) }));
const open = (envs: readonly SeedEnvironment[]) =>
  envs.map((e) => ({ ...e, allowed: openDevSeedAllowed(e) }));
const all = (envs: readonly SeedEnvironment[], allowed: boolean) =>
  envs.map((e) => ({ ...e, allowed }));

describe("seed policy (which environments may load seed data or be wiped)", () => {
  it("local runs and the Encore development environment: demo world and wipe", () => {
    const envs = [
      env("local", "development", "local"), // encore run
      env("local", "test", "local"), // encore test
      env("dev", "development", "encore"),
      env("development", "development", "aws"),
    ];
    expect(answers(envs, "demo")).toEqual(all(envs, true));
    expect(answers(envs, "test-academy")).toEqual(all(envs, true));
    expect(resets(envs)).toEqual(all(envs, true));
  });

  it("only a local run opens the unauthenticated /dev/seed* endpoints — never a cloud dev env", () => {
    const local = [env("local", "development", "local"), env("local", "test", "local")];
    expect(open(local)).toEqual(all(local, true));
    const cloud = [
      env("dev", "development", "encore"),
      env("development", "development", "aws"),
      env("local", "development", "gcp"), // named "local" but in a cloud: still refused
    ];
    expect(open(cloud)).toEqual(all(cloud, false));
  });

  it("staging-aws loads the full demo world and may be wiped, by exact name (ACA-2016; AWS only, ACA-3083)", () => {
    const envs = [
      env("staging-aws", "production", "aws"), // production-typed, still the staging family
      env(" Staging-AWS ", "production", "aws"),
      env("staging-aws", "development", "aws"),
    ];
    expect(envs.some(isProduction)).toBe(false);
    expect(STAGING_SEED_ENVIRONMENTS).toEqual(["staging-aws"]);
    expect(answers(envs, "demo")).toEqual(all(envs, true));
    expect(answers(envs, "test-academy")).toEqual(all(envs, true));
    expect(resets(envs)).toEqual(all(envs, true));
    // Still only through the SeedKey-protected /ops/* triggers.
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("the retired staging-gcp is NOT seedable, whatever its type (owner 1 Dec: no GCP rolls; ACA-3083)", () => {
    const envs = [
      env("staging-gcp", "production", "gcp"),
      env("staging-gcp", "development", "gcp"),
      env(" Staging-GCP ", "production", "gcp"),
      env("staging-gcp", "development", "aws"),
    ];
    expect(envs.some(isProduction)).toBe(false); // still the staging family: refused, not production
    expect(STAGING_SEED_ENVIRONMENTS).not.toContain("staging-gcp");
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(answers(envs, "test-academy")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("plain staging (the old environment awaiting deletion) is NOT seedable, whatever its type (CTO 24 Nov)", () => {
    const envs = [
      env("staging", "development", "encore"),
      env("staging", "production", "aws"),
      env(" Staging ", "production", "gcp"),
      env("staging", "ephemeral", "encore"),
    ];
    expect(envs.some(isProduction)).toBe(false); // still not production: only refused for seeding
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(answers(envs, "test-academy")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("a look-alike of a staging name is refused, whatever type it declares (ACA-2016)", () => {
    const envs = [
      env("staging-gcp-2", "production", "gcp"),
      env("staging-gcp-live", "development", "gcp"),
      env("staging-prod", "production", "aws"),
      env("staging-eu", "production", "gcp"),
      env("staging-eu", "development", "encore"),
      env("staging-x", "ephemeral", "encore"),
    ];
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(answers(envs, "test-academy")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("the three production names are refused, spelled out and by every type (CTO 24 Nov; AWS only, ACA-3083)", () => {
    expect(PRODUCTION_ENVIRONMENTS).toEqual(["prod", "production-aws", "production"]);
    const envs = PRODUCTION_ENVIRONMENTS.flatMap((name) =>
      ["production", "development", "ephemeral", "test"].map((type) => env(name, type, "aws")),
    );
    expect(envs.every(isProduction)).toBe(true);
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(answers(envs, "test-academy")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("a prod-* or production-* name is production whatever type it declares (ACA-2016)", () => {
    const envs = [
      env("production-aws", "development", "aws"),
      env("production-gcp", "development", "gcp"),
      env("Production-GCP", "ephemeral", "gcp"),
      env("prod-eu", "test", "local"),
    ];
    expect(envs.every(isProduction)).toBe(true);
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("previews (one Encore environment per PR) load the demo world and may be wiped", () => {
    const envs = [env("pr-42", "ephemeral", "encore"), env("pr7", "ephemeral", "aws")];
    expect(answers(envs, "demo")).toEqual(all(envs, true));
    expect(resets(envs)).toEqual(all(envs, true));
  });

  it("staging and previews never open the unauthenticated /dev/seed* endpoints (only /ops/*)", () => {
    const envs = [
      env("staging-gcp", "development", "gcp"),
      env("staging-aws", "production", "aws"),
      env(" STAGING-GCP ", "test", "local"),
      env("pr-42", "ephemeral", "encore"),
    ];
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("production never seeds, never wipes — by name or by type", () => {
    const envs = [
      env("production", "production", "aws"),
      env("prod", "production", "encore"),
      env("Production", "development", "aws"), // misconfigured type: the name still wins
      env("prod", "ephemeral", "encore"),
      env("eu-live", "production", "gcp"),
    ];
    expect(envs.every(isProduction)).toBe(true);
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(answers(envs, "test-academy")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("an unknown or misconfigured environment never seeds or wipes", () => {
    const envs = [
      env("local", "production", "local"),
      env("ci", "test", "aws"),
      env("qa", "production", "encore"),
      env("", "", ""),
      env("stagingx", "production", "aws"),
      env("pr-1", "ephemeral", "local"),
    ];
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
    expect(open(envs)).toEqual(all(envs, false));
  });

  it("the App Store review academy: production too (its only seed), never an unknown environment", () => {
    const reviews = (envs: readonly SeedEnvironment[]) =>
      envs.map((e) => ({ ...e, allowed: reviewSeedAllowed(e) }));
    const yes = [
      env("production", "production", "aws"),
      env("prod", "development", "encore"),
      env("staging-aws", "production", "aws"),
      env("pr-3", "ephemeral", "encore"),
      env("local", "test", "local"),
    ];
    expect(reviews(yes)).toEqual(all(yes, true));
    const no = [
      env("ci", "test", "aws"),
      env("", "", ""),
      env("pr-1", "ephemeral", "local"),
      env("staging", "production", "aws"), // the old environment awaiting deletion
      env("staging-gcp", "production", "gcp"), // retired (ACA-3083)
    ];
    expect(reviews(no)).toEqual(all(no, false));
    // Production still refuses everything else.
    const prod = env("production", "production", "aws");
    expect(seedAllowed(prod, "demo")).toBe(false);
    expect(resetAllowed(prod)).toBe(false);
  });
});

describe("the one local-dev guard of the four open tenancy seeds (CTO 28 Nov, ACA-2654)", () => {
  // openDevSeedHere (lib/seed/open-dev-seed.ts) answers openDevSeedAllowed(appMeta().environment):
  // these are the metas tenancy/dev-seed-guard.test.ts runs seed, seedWorld, startSeedWorld and
  // devFoundingChoice under, so the policy and the endpoint test agree case for case.
  it("admits only Encore's local cloud running encore run or encore test", () => {
    const local = [env("local", "development", "local"), env("local", "test", "local")];
    expect(open(local)).toEqual(all(local, true));
  });

  it("refuses every staging-like and production meta, whatever type or name it declares", () => {
    const deployed = [
      env("staging-gcp", "production", "gcp"),
      env("staging-gcp", "development", "gcp"),
      env("staging-aws", "production", "aws"),
      env("dev", "development", "encore"),
      env("pr-7", "ephemeral", "aws"),
      env("local", "development", "gcp"),
      env("production", "production", "aws"),
      env("production-aws", "production", "aws"),
      env("production-gcp", "production", "gcp"),
    ];
    expect(open(deployed)).toEqual(all(deployed, false));
  });

  it("a local cloud with a production or staging name, or a production / preview type, is refused", () => {
    const odd = [
      env("production", "development", "local"),
      env("staging-gcp", "test", "local"),
      env("local", "production", "local"),
      env("local", "ephemeral", "local"),
    ];
    expect(open(odd)).toEqual(all(odd, false));
  });

  it("type test opens nothing outside the local cloud: both checks are required (CTO 28 Nov)", () => {
    expect(OPEN_DEV_SEED_TYPES).toEqual(["development", "test"]);
    const testInACloud = [
      env("local", "test", "gcp"),
      env("local", "test", "aws"),
      env("local", "test", "encore"),
      env("ci", "test", "gcp"),
      env("ci", "test", "aws"),
      env("ci", "test", "encore"),
    ];
    expect(open(testInACloud)).toEqual(all(testInACloud, false));
  });
});

describe("the staging family is never production, whatever Encore types it", () => {
  it("staging and staging-* typed production are not production; only the exact staging names seed (ACA-2016)", () => {
    const named = [env("staging-aws", "production", "aws")];
    const others = [
      env("staging-gcp", "production", "gcp"), // retired (ACA-3083)
      env("Staging-EU", "production", "encore"),
      env("staging-x", "production", "aws"),
    ];
    expect([...named, ...others].some(isProduction)).toBe(false);
    expect(answers(named, "demo")).toEqual(all(named, true));
    expect(answers(others, "demo")).toEqual(all(others, false));
    expect(resets(others)).toEqual(all(others, false));
  });
});

describe("demo-world addresses are never mailed for real on any staging name (ACA-2016)", () => {
  it("suppressed on every staging name, the demo-world environments and production's review academy", () => {
    const yes = [
      env("staging-gcp", "production", "gcp"),
      env("staging-aws", "production", "aws"),
      env("staging", "development", "encore"), // the old environment: not seedable, still never mailed
      env("staging-eu", "production", "gcp"),
      env("local", "development", "local"),
      env("pr-9", "ephemeral", "encore"),
      env("production-gcp", "production", "gcp"),
      env("production-aws", "production", "aws"),
    ];
    expect(yes.map((e) => ({ ...e, suppressed: demoAddressesSuppressed(e) }))).toEqual(
      yes.map((e) => ({ ...e, suppressed: true })),
    );
  });

  it("an unknown environment is not covered", () => {
    expect(demoAddressesSuppressed(env("ci", "test", "aws"))).toBe(false);
  });
});
