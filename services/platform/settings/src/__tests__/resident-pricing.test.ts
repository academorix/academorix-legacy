import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { installTestDefinitions, provisionAcademy } from "./test-fixtures";

/* Resident pricing keys (owner decision 2026-10-18): off by default, validated, per academy. */

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let B: Academy;

const entry = async (a: Academy, key: string) =>
  (await settings.effective({ scope: "tenant" }, { authData: a.owner })).entries.find(
    (e) => e.key === key,
  )!;

const put = (a: Academy, key: string, value: unknown) =>
  settings.putValue({ idempotencyKey: idem(), scope: "tenant", key, value }, { authData: a.owner });

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("rpa");
  B = await provisionAcademy("rpb");
});

describe("resident pricing settings", () => {
  it("are off by default with no discounts", async () => {
    expect((await entry(A, "pricing.residents.enabled")).value).toBe(false);
    expect((await entry(A, "pricing.residents.discounts")).value).toEqual({});
    expect((await entry(A, "pricing.residents.proof")).value).toEqual([
      "emirates_id",
      "gcc_id",
      "national_id",
      "passport",
    ]);
  });

  it("refuse a malformed discount or an unknown proof type", async () => {
    await expect(
      put(A, "pricing.residents.discounts", { pln_x: { percent: 500 } }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(put(A, "pricing.residents.proof", ["medical_form"])).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("tenant B cannot see tenant A's setting", async () => {
    await put(A, "pricing.residents.enabled", true);
    await put(A, "pricing.residents.discounts", { pln_01JQTEST: { percent: 20 } });
    expect((await entry(A, "pricing.residents.enabled")).value).toBe(true);
    expect((await entry(B, "pricing.residents.enabled")).value).toBe(false);
    expect((await entry(B, "pricing.residents.discounts")).value).toEqual({});
  });
});
