import { describe, expect, it } from "vitest";

import {
  isProduction,
  openDevSeedAllowed,
  resetAllowed,
  reviewSeedAllowed,
  seedAllowed,
  type SeedEnvironment,
  type SeedKind,
} from "./policy";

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

  it("staging loads the full demo world and may be wiped (owner decision 2026-10-04)", () => {
    const envs = [
      env("staging", "development", "encore"),
      env("staging", "production", "aws"),
      env(" Staging ", "production", "gcp"),
    ];
    expect(answers(envs, "demo")).toEqual(all(envs, true));
    expect(answers(envs, "test-academy")).toEqual(all(envs, true));
    expect(resets(envs)).toEqual(all(envs, true));
  });

  it("previews (one Encore environment per PR) load the demo world and may be wiped", () => {
    const envs = [env("pr-42", "ephemeral", "encore"), env("pr7", "ephemeral", "aws")];
    expect(answers(envs, "demo")).toEqual(all(envs, true));
    expect(resets(envs)).toEqual(all(envs, true));
  });

  it("staging and previews never open the unauthenticated /dev/seed* endpoints (only /ops/*)", () => {
    const envs = [
      env("staging", "development", "encore"),
      env("staging", "production", "aws"),
      env(" STAGING ", "test", "local"),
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
      env("staging", "production", "aws"),
      env("pr-3", "ephemeral", "encore"),
      env("local", "test", "local"),
    ];
    expect(reviews(yes)).toEqual(all(yes, true));
    const no = [env("ci", "test", "aws"), env("", "", ""), env("pr-1", "ephemeral", "local")];
    expect(reviews(no)).toEqual(all(no, false));
    // Production still refuses everything else.
    const prod = env("production", "production", "aws");
    expect(seedAllowed(prod, "demo")).toBe(false);
    expect(resetAllowed(prod)).toBe(false);
  });
});

describe("the staging family is never production, whatever Encore types it", () => {
  it("staging, staging-aws and staging-* typed production are not production, and gain no seed rights", () => {
    const envs = [
      env("staging-aws", "production", "aws"),
      env("Staging-EU", "production", "encore"),
    ];
    expect(envs.some(isProduction)).toBe(false);
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(resets(envs)).toEqual(all(envs, false));
  });
});
