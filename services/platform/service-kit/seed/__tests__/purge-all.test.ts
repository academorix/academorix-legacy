import { describe, expect, it } from "vitest";

import { getOrm } from "../../../tenancy/src/database/orm";
import { assertResetAllowed, purgeAllRows } from "../purge-all";

/*
 * The full wipe refuses production in code, before it touches anything — whatever the caller.
 * (Each service's `purgeAll` calls purgeAllRows with Encore's own environment.)
 */

const production = [
  { name: "production", type: "production", cloud: "aws" },
  { name: "prod", type: "development", cloud: "encore" },
  { name: "eu-live", type: "production", cloud: "gcp" },
];

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("purgeAll in production", () => {
  it("is refused as not_found before any statement runs", async () => {
    const orm = await getOrm();
    for (const env of production) {
      expect(() => assertResetAllowed(env)).toThrow("not found");
      expect(await code(purgeAllRows("tenancy", orm, { tenantIds: [] }, {}, env))).toBe(
        "not_found",
      );
    }
  });

  it("is allowed where the demo world may live", () => {
    expect(() =>
      assertResetAllowed({ name: "staging-aws", type: "production", cloud: "aws" }),
    ).not.toThrow();
    // The retired staging-gcp is refused (owner 1 Dec: no GCP rolls; ACA-3083).
    expect(() =>
      assertResetAllowed({ name: "staging-gcp", type: "production", cloud: "gcp" }),
    ).toThrow("not found");
    expect(() =>
      assertResetAllowed({ name: "pr-3", type: "ephemeral", cloud: "encore" }),
    ).not.toThrow();
  });
});
