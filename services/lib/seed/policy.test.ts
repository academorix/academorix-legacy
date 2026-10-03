import { describe, expect, it } from "vitest";

import { seedAllowed, type SeedEnvironment, type SeedKind } from "./policy";

const env = (name: string, type: string, cloud: string): SeedEnvironment => ({ name, type, cloud });

/** Each environment with what the policy answers for `kind`, so a failure names the case. */
const answers = (envs: readonly SeedEnvironment[], kind: SeedKind) =>
  envs.map((e) => ({ ...e, allowed: seedAllowed(e, kind) }));
const all = (envs: readonly SeedEnvironment[], allowed: boolean) =>
  envs.map((e) => ({ ...e, allowed }));

describe("seed policy (which environments may load seed data)", () => {
  it("local runs and the Encore development environment may load the demo world", () => {
    const envs = [
      env("local", "development", "local"), // encore run
      env("local", "test", "local"), // encore test
      env("dev", "development", "encore"),
      env("development", "development", "aws"),
    ];
    expect(answers(envs, "demo")).toEqual(all(envs, true));
    expect(answers(envs, "test-academy")).toEqual(all(envs, true));
  });

  it("staging never loads the demo world, only the labelled test academy", () => {
    const envs = [
      env("staging", "development", "encore"),
      env("staging", "production", "aws"),
      env(" Staging ", "production", "gcp"),
    ];
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(answers(envs, "test-academy")).toEqual(all(envs, true));
  });

  it("production, previews and anything else never seed", () => {
    const envs = [
      env("production", "production", "aws"),
      env("prod", "production", "encore"),
      env("pr-42", "ephemeral", "encore"),
      env("local", "production", "local"),
      env("ci", "test", "aws"),
    ];
    expect(answers(envs, "demo")).toEqual(all(envs, false));
    expect(answers(envs, "test-academy")).toEqual(all(envs, false));
  });
});
