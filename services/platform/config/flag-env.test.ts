import { FLAG_CATALOGUE, layerFlags } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { selectEnvName } from "../../lib/env-config";
import { flagEnvFor } from "./store";

/*
 * Which catalogue environment each Encore environment reads (by name and by type), and the
 * platform AI kill switch's default there with no stored override (owner decision 2026-11-14: on
 * from launch; the engine still trusts it only when read from the flag store, so it fails closed).
 */

const ENVIRONMENTS = [
  { env: { name: "local", type: "development", cloud: "local" }, flags: "development" },
  { env: { name: "test", type: "test", cloud: "local" }, flags: "development" },
  { env: { name: "staging", type: "development", cloud: "encore" }, flags: "staging" },
  { env: { name: "pr12", type: "ephemeral", cloud: "encore" }, flags: "staging" },
  { env: { name: "staging-aws", type: "development", cloud: "aws" }, flags: "staging" },
  { env: { name: "production", type: "production", cloud: "encore" }, flags: "production" },
  { env: { name: "prod-aws", type: "production", cloud: "aws" }, flags: "production" },
  // Selected by type: any production-type environment reads the production defaults.
  { env: { name: "prod-me", type: "production", cloud: "aws" }, flags: "production" },
] as const;

describe("flag environment per Encore environment", () => {
  for (const { env, flags } of ENVIRONMENTS)
    it(`${env.name} (${env.type}, ${env.cloud}) reads the ${flags} catalogue`, () => {
      expect(flagEnvFor(selectEnvName(env))).toBe(flags);
    });
});

describe("ai.engine with no stored override", () => {
  for (const { env } of ENVIRONMENTS)
    it(`is on in ${env.name} (owner decision 2026-11-14: AI from day 1)`, () => {
      const values = layerFlags(FLAG_CATALOGUE, flagEnvFor(selectEnvName(env)), { global: {} });
      expect(values["ai.engine"]).toBe(true);
    });

  it("a global override is the way off in production; an academy cannot change it", () => {
    expect(layerFlags(FLAG_CATALOGUE, "production", { global: {} })["ai.engine"]).toBe(true);
    expect(
      layerFlags(FLAG_CATALOGUE, "production", { global: { "ai.engine": false } })["ai.engine"],
    ).toBe(false);
    // An academy cannot switch it off (or on) for itself.
    expect(
      layerFlags(FLAG_CATALOGUE, "production", { tenant: { "ai.engine": false } })["ai.engine"],
    ).toBe(true);
  });
});
