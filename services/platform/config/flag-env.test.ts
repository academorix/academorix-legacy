import { FLAG_CATALOGUE, layerFlags } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { selectEnvName } from "../../lib/env-config";
import { flagEnvFor } from "./store";

/*
 * Which catalogue environment each Encore environment reads (by name and by type), and the
 * platform AI kill switch's default there with no stored override (on in staging, off in
 * production until the AI addendum is signed; the engine trusts it only when read from the flag
 * store, so it fails closed).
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

describe("production is recognised by name as well as by type", () => {
  const NAMED = [
    { name: "prod", type: "development", cloud: "aws" },
    { name: "prod-aws", type: "development", cloud: "aws" },
    { name: "production", type: "development", cloud: "encore" },
  ] as const;
  for (const env of NAMED)
    it(`${env.name} with Encore type ${env.type} still reads the production catalogue`, () => {
      expect(flagEnvFor(selectEnvName(env))).toBe("production");
    });

  it("a staging or local name is not production", () => {
    expect(selectEnvName({ name: "staging-aws", type: "development", cloud: "aws" })).toBe(
      "staging",
    );
    expect(selectEnvName({ name: "local", type: "development", cloud: "local" })).toBe("local");
  });
});

describe("staging-only flags per environment (ai.agent, the community module)", () => {
  const MATRIX = [
    { env: { name: "local", type: "development", cloud: "local" }, agent: false, community: true },
    {
      env: { name: "staging", type: "development", cloud: "encore" },
      agent: true,
      community: true,
    },
    {
      env: { name: "staging-aws", type: "development", cloud: "aws" },
      agent: true,
      community: true,
    },
    {
      env: { name: "production", type: "production", cloud: "encore" },
      agent: false,
      community: false,
    },
    { env: { name: "prod-aws", type: "production", cloud: "aws" }, agent: false, community: false },
    // By name alone (Encore type not production): still off.
    {
      env: { name: "prod-aws", type: "development", cloud: "aws" },
      agent: false,
      community: false,
    },
  ] as const;
  for (const { env, agent, community } of MATRIX)
    it(`${env.name} (${env.type}): ai.agent ${agent ? "on" : "off"}, community ${community ? "on" : "off"}`, () => {
      const values = layerFlags(FLAG_CATALOGUE, flagEnvFor(selectEnvName(env)), { global: {} });
      expect(values["ai.agent"]).toBe(agent);
      expect(values["community"]).toBe(community);
    });
});

describe("ai.engine with no stored override (AI addendum section 7 unsigned)", () => {
  for (const { env, flags } of ENVIRONMENTS)
    it(`is ${flags === "production" ? "off" : "on"} in ${env.name}`, () => {
      const values = layerFlags(FLAG_CATALOGUE, flagEnvFor(selectEnvName(env)), { global: {} });
      expect(values["ai.engine"]).toBe(flags !== "production");
    });

  it("a global override is the way on in production; an academy cannot change it", () => {
    expect(layerFlags(FLAG_CATALOGUE, "production", { global: {} })["ai.engine"]).toBe(false);
    expect(layerFlags(FLAG_CATALOGUE, "staging", { global: {} })["ai.engine"]).toBe(true);
    expect(
      layerFlags(FLAG_CATALOGUE, "production", { global: { "ai.engine": true } })["ai.engine"],
    ).toBe(true);
    // An academy cannot switch it on (or off) for itself.
    expect(
      layerFlags(FLAG_CATALOGUE, "production", { tenant: { "ai.engine": true } })["ai.engine"],
    ).toBe(false);
    expect(
      layerFlags(FLAG_CATALOGUE, "staging", { tenant: { "ai.engine": false } })["ai.engine"],
    ).toBe(true);
  });
});
