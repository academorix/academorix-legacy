import { describe, expect, it, vi } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import { testSlug } from "../../../../../../lib/testing";
import { marksSourceInUse, siteMarksOf } from "../services/site-marks";
import { NO_MARKS_SOURCE } from "../../../../../../lib/site-marks-source";

/*
 * The production guard of the demo verification marks (SI30), under a production environment: the write
 * is refused even for a demo-seeded academy, and the reader answers no marks even when rows exist. The
 * environment is faked here only (the shared config says "production" for this file's calls); the
 * other marks tests run under the test environment.
 */
vi.mock("../../../../../../lib/env-config", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../../../../lib/env-config")>();
  return { ...real, envConfig: () => ({ ...real.envConfig(), name: "production" as const }) };
});

describe("demo marks in production", () => {
  it("the write is refused, whoever asks, and the reader uses no stand-in", async () => {
    const demo = await tenancy.provisionTenant({
      accountId: null,
      accountName: "prod group",
      slug: testSlug("mkprod"),
      name: "prod academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: { demoWorld: true },
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    await expect(
      marketing.setSiteDemoMarks({
        tenantId: demo.tenantId,
        academy: { verified: true, checkedOn: "2026-11-10" },
        coaches: [],
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    // No registered source and production: the default that says nothing, never the demo stand-in.
    expect(marksSourceInUse()).toBe(NO_MARKS_SOURCE);
    expect(
      await siteMarksOf(demo.tenantId, [{ ref: "stf_AAAAAAAAAAAA", key: "keyAAAAAAAAA" }]),
    ).toBeNull();
  });
});
