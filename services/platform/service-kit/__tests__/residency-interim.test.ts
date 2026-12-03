import { errorCodeOf, interimRegion } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  assertRealDataImportAllowed,
  currentInterimRegion,
  INTERIM_FLAG_UNREADABLE_MESSAGE,
  INTERIM_IMPORT_REFUSED_MESSAGE,
  RESIDENCY_INTERIM_EU_FLAG,
  SELFHOST_REGION_ENV,
  withResidencyRule,
} from "../residency-interim";

/*
 * Interim EU hosting (ACA-3137): the importers' gate as a service calls it (the coded error), and the
 * host rule of the running cell. Runs under `encore test` (errors.ts loads the Encore runtime); the pure
 * rule is ./residency-interim-rule.test.ts.
 */
const paris = interimRegion("eu-interim")!;
const store = (on: boolean) => ({ on, source: "store" as const });

/** What the gate threw (its code and message), or null when it let the import run. */
async function refusalOf(p: Promise<void>): Promise<{ code: unknown; message: string } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return { code: errorCodeOf(e), message: (e as Error).message };
  }
}
const CODE = "residency_interim_import_refused";

describe("assertRealDataImportAllowed", () => {
  it("refuses on the host rule without reading the flag", async () => {
    const read = vi.fn(async () => store(false));
    expect(await refusalOf(assertRealDataImportAllowed(read, true))).toEqual({
      code: CODE,
      message: INTERIM_IMPORT_REFUSED_MESSAGE,
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("refuses with the flag on", async () => {
    expect(await refusalOf(assertRealDataImportAllowed(async () => store(true), false))).toEqual({
      code: CODE,
      message: INTERIM_IMPORT_REFUSED_MESSAGE,
    });
  });

  it("refuses when the read throws or config served defaults (fail closed)", async () => {
    expect(
      await refusalOf(
        assertRealDataImportAllowed(async () => {
          throw new Error("config down");
        }, false),
      ),
    ).toEqual({ code: CODE, message: INTERIM_FLAG_UNREADABLE_MESSAGE });
    expect(
      await refusalOf(
        assertRealDataImportAllowed(async () => ({ on: false, source: "defaults" }), false),
      ),
    ).toEqual({ code: CODE, message: INTERIM_FLAG_UNREADABLE_MESSAGE });
  });

  it("allows the import when the host rule is clear and the store says off", async () => {
    await expect(
      assertRealDataImportAllowed(async () => store(false), false),
    ).resolves.toBeUndefined();
  });

  it("in this test run (no self-hosted eu-west-3 host) the host rule is clear", async () => {
    expect(process.env[SELFHOST_REGION_ENV]).toBeUndefined();
    await expect(assertRealDataImportAllowed(async () => store(false))).resolves.toBeUndefined();
  });
});

describe("the host rule", () => {
  it("is the interim entry only for a self-hosted environment in eu-west-3", () => {
    expect(currentInterimRegion("production-selfhost", "eu-west-3")).toBe(paris);
    expect(currentInterimRegion("production-selfhost", "me-central-1")).toBeNull();
    expect(currentInterimRegion("production-selfhost", undefined)).toBeNull();
    expect(currentInterimRegion("production-aws", "eu-west-3")).toBeNull();
  });

  it("config's flags are unchanged where it does not apply", () => {
    const values = { [RESIDENCY_INTERIM_EU_FLAG]: false };
    expect(withResidencyRule(values)).toBe(values);
    expect(withResidencyRule(values, true)[RESIDENCY_INTERIM_EU_FLAG]).toBe(true);
  });
});
