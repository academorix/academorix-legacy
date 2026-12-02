/**
 * @file academy-capability-flag.test.ts
 * @description config's `academyCapabilityFlag` against the real store (ACA-683 promotion #8d
 * d4b, CTO 1 Dec): `staffPhoto.hideUnacknowledgedPublished` resolves PER ACADEMY, and OFF at
 * either level is OFF.
 *
 *   platform off → inert for every academy · platform on + academy off → inert for that academy ·
 *   academy on → active for that academy only · a key that is not per academy, or a tenant id that
 *   is no `ten_…`, is refused.
 *
 * Purpose: the endpoint every gated files / Showcase path reads, with no member behind it.
 * Boundary: Encore test (written for the test track, not run on box 1); the pure rule is
 * services/platform/service-kit/__tests__/academy-capability.test.ts.
 * Runtime: encore test.
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO d4b addendum, 1 Dec.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

const KEY = "staffPhoto.hideUnacknowledgedPublished";
const op = operatorAuth();

const set = (value: boolean | null, tenantId?: string) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: tenantId ? "tenant" : "global",
      key: KEY,
      value,
      ...(tenantId ? { tenantId } : {}),
      reason: "per-academy staff photo flag test (ACA-683 #8d d4b)",
    },
    { authData: op },
  );

const on = async (tenantId: string) =>
  (await config.academyCapabilityFlag({ key: KEY, tenantId })).on;

describe("academyCapabilityFlag (ACA-683 #8d d4b)", () => {
  let A: ConfigAcademy;
  let B: ConfigAcademy;

  beforeAll(async () => {
    A = await configAcademy("acapa");
    B = await configAcademy("acapb");
  });

  afterEach(async () => {
    await set(null);
    await set(null, A.tenantId);
    await set(null, B.tenantId);
  });

  it("off by default for every academy", async () => {
    expect(await config.academyCapabilityFlag({ key: KEY, tenantId: A.tenantId })).toEqual({
      on: false,
      source: "store",
    });
    expect(await on(B.tenantId)).toBe(false);
  });

  it("academy on: active for that academy only", async () => {
    await set(true, A.tenantId);
    expect(await on(A.tenantId)).toBe(true);
    expect(await on(B.tenantId)).toBe(false);
  });

  it("platform off: inert for every academy, an academy turned on included", async () => {
    await set(true, A.tenantId);
    await set(false);
    expect(await on(A.tenantId)).toBe(false);
    expect(await on(B.tenantId)).toBe(false);
  });

  it("platform on + academy off: inert for that academy, active for the other", async () => {
    await set(true);
    await set(false, A.tenantId);
    expect(await on(A.tenantId)).toBe(false);
    expect(await on(B.tenantId)).toBe(true);
  });

  it("refuses a platform-only key and a tenant id that is no ten_ id", async () => {
    await expect(
      config.academyCapabilityFlag({ key: "identity.operatorSignIn", tenantId: A.tenantId }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      config.academyCapabilityFlag({ key: KEY, tenantId: "usr_x" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
