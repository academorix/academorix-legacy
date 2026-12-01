import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  PREVIEW_SIGNING,
  PROVIDER_SELECTION,
  ProviderModeError,
  fakesAllowed,
  providerEnvKind,
  providerMode,
  selectProviderMode,
} from "../provider-mode";

const LOCAL = { name: "local", type: "development", cloud: "local" };
const TEST = { name: "test", type: "test", cloud: "local" };
const PREVIEW = { name: "pr42", type: "ephemeral", cloud: "encore" };
const DEV = { name: "dev", type: "development", cloud: "encore" };
const STAGING = { name: "staging", type: "development", cloud: "encore" };
const STAGING_AWS = { name: "staging-aws", type: "development", cloud: "aws" };
const PROD = { name: "production", type: "production", cloud: "encore" };
const PROD_AWS = { name: "prod-aws", type: "production", cloud: "aws" };

describe("provider selection (provider-fakes safety rule 1)", () => {
  it("previews select the fake providers; every other environment the live ones", () => {
    expect(selectProviderMode(PREVIEW)).toBe("fake");
    for (const env of [LOCAL, TEST, DEV, STAGING, STAGING_AWS, PROD, PROD_AWS])
      expect(selectProviderMode(env), env.name).toBe("live");
  });

  it("selecting fake in staging fails at startup", () => {
    const bad = { ...PROVIDER_SELECTION, staging: "fake" as const };
    expect(() => selectProviderMode(STAGING, bad)).toThrow(ProviderModeError);
    // A staging environment of another type (a preview named "staging") is still staging.
    expect(() => selectProviderMode({ ...STAGING, type: "ephemeral" }, bad)).toThrow(
      ProviderModeError,
    );
  });

  it("selecting fake in production fails at startup", () => {
    const bad = { ...PROVIDER_SELECTION, production: "fake" as const };
    expect(() => selectProviderMode(PROD, bad)).toThrow(ProviderModeError);
    expect(() => selectProviderMode(PROD_AWS, bad)).toThrow(ProviderModeError);
    // A preview named "production" is production, whatever its type.
    expect(() =>
      selectProviderMode({ name: "production", type: "ephemeral", cloud: "encore" }, bad),
    ).toThrow(ProviderModeError);
  });

  it("selecting fake for a local run or an Encore development environment fails too", () => {
    expect(() => selectProviderMode(LOCAL, { ...PROVIDER_SELECTION, local: "fake" })).toThrow(
      ProviderModeError,
    );
    expect(() => selectProviderMode(DEV, { ...PROVIDER_SELECTION, development: "fake" })).toThrow(
      ProviderModeError,
    );
  });

  it("this test process started in live mode (tests install fakes one by one)", () => {
    expect(providerMode()).toBe("live");
  });

  it("maps environments to their selection row", () => {
    expect(providerEnvKind(LOCAL)).toBe("local");
    expect(providerEnvKind(TEST)).toBe("test");
    expect(providerEnvKind(PREVIEW)).toBe("preview");
    expect(providerEnvKind(DEV)).toBe("development");
    expect(providerEnvKind(STAGING)).toBe("staging");
    expect(providerEnvKind(PROD)).toBe("production");
  });
});

describe("fakesAllowed (override hooks, fakes, test-only endpoints)", () => {
  it("admits `encore test` and previews only", () => {
    expect(fakesAllowed(TEST)).toBe(true);
    expect(fakesAllowed(PREVIEW)).toBe(true);
    for (const env of [LOCAL, DEV, STAGING, STAGING_AWS, PROD, PROD_AWS])
      expect(fakesAllowed(env), env.name).toBe(false);
  });

  it("refuses a local ephemeral run (only a cloud preview is a preview)", () => {
    expect(fakesAllowed({ name: "pr1", type: "ephemeral", cloud: "local" })).toBe(false);
  });
});

describe("the e2e replay signer uses the same fixed values", () => {
  it("apps/academorix/journeys/src/__tests__/preview/support/signing.ts holds every PREVIEW_SIGNING value", () => {
    const signer = readFileSync(
      new URL("../../../../apps/academorix/journeys/src/__tests__/preview/support/signing.ts", import.meta.url),
      "utf8",
    );
    for (const [name, value] of Object.entries(PREVIEW_SIGNING))
      expect(signer.includes(`"${value}"`), name).toBe(true);
  });
});

describe("the staging family keeps the staging provider kind even when typed production", () => {
  it("staging-aws / staging-eu typed production are staging, not production", () => {
    expect(providerEnvKind({ name: "staging-aws", type: "production", cloud: "aws" })).toBe(
      "staging",
    );
    expect(providerEnvKind({ name: "staging-eu", type: "production", cloud: "encore" })).toBe(
      "staging",
    );
  });
});
