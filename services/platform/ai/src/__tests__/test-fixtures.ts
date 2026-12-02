/*
 * Test fixtures for the ai service's `encore test` files (a test helper: only *.test.ts files
 * import it). The ACA-2554 athlete-data gate (`ai.provider.anthropicAthleteData`) set explicitly
 * (CTO ruling, 2 Dec 2026, g2): no ai test that routes athlete data relies on the environment's
 * default for it (on in development and staging, off in production). A file states the gate it
 * runs under with `athleteDataGateForFile(on)`, and a test that switches it uses
 * `setAthleteDataGate`. Tests never call real providers (fake-ai.ts).
 */
import { afterAll, beforeAll } from "vitest";
import { config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";

/** The gate's flag key (packages/academorix/api `CAPABILITY_FLAGS`). */
export const ATHLETE_DATA_GATE = "ai.provider.anthropicAthleteData";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

/**
 * Stores the gate as a global override: `true` (the academy's own Claude API choice carries
 * athlete data) or `false` (athlete data runs on Bedrock or is refused). `null` removes the
 * override, for an `afterAll` only: a test never runs on the default.
 */
export const setAthleteDataGate = (on: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: ATHLETE_DATA_GATE,
      value: on,
      reason: "test: ACA-2554 athlete-data gate set explicitly",
    },
    { authData: operator },
  );

/** The gate at `on` for the whole file (set before its tests, removed after them). */
export function athleteDataGateForFile(on: boolean): void {
  beforeAll(async () => {
    await setAthleteDataGate(on);
  });
  afterAll(async () => {
    await setAthleteDataGate(null);
  });
}
