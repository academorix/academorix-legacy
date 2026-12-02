/**
 * The carve rule in config's store (Encore suite, ACA-3161): a carve flag with no copy-back is
 * never turned on (global or academy write), reads off even when a stored override says on, and
 * once it was on an OFF write or a removed override is refused.
 */
import { FAIL_CLOSED_CARVE_FLAGS, FLAG_CATALOGUE } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import {
  configAcademy,
  idem,
  operatorAuth,
  type ConfigAcademy,
} from "../../../__tests__/test-world";
import { liftCarveGuardForTest } from "../services/store.service";

/** The fail-closed carves declared on this branch (the others land with their carve). */
const DECLARED = FAIL_CLOSED_CARVE_FLAGS.filter((k) => Object.hasOwn(FLAG_CATALOGUE, k));

const write = (key: string, value: boolean | null, extra: { tenantId?: string } = {}) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: extra.tenantId ? "tenant" : "global",
      key,
      value,
      reason: "carve rule test",
      ...extra,
    },
    { authData: operatorAuth() },
  );

let A: ConfigAcademy;

beforeAll(async () => {
  A = await configAcademy("cfc");
});

afterAll(() => liftCarveGuardForTest(false));

describe("carve flags without a copy-back fail closed (ACA-3161)", () => {
  it("declares the three carves of development", () => {
    expect(DECLARED).toEqual(
      expect.arrayContaining([
        "carve.payroll.enabled",
        "carve.video_allowance.enabled",
        "carve.ai_video_usage.enabled",
      ]),
    );
  });

  it.each(DECLARED)("%s: a global ON is refused", async (key) => {
    await expect(write(key, true)).rejects.toMatchObject({ code: "failed_precondition" });
    expect((await config.platformCapabilityFlag({ key })).on).toBe(false);
  });

  it.each(DECLARED)("%s: an academy ON is refused", async (key) => {
    await expect(write(key, true, { tenantId: A.tenantId })).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it.each(DECLARED)(
    "%s: a stored ON reads off, and once on OFF and a removal are refused",
    async (key) => {
      liftCarveGuardForTest(true);
      await write(key, true);
      liftCarveGuardForTest(false);

      expect((await config.platformCapabilityFlag({ key })).on).toBe(false);
      await expect(write(key, false)).rejects.toMatchObject({ code: "failed_precondition" });
      await expect(write(key, null)).rejects.toMatchObject({ code: "failed_precondition" });

      // Leave the store as it was for the next test file (the history keeps the ON row).
      liftCarveGuardForTest(true);
      await write(key, null);
      liftCarveGuardForTest(false);
    },
  );
});
