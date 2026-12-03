import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { AiPlatformUsageRow, AiUsageRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { residencyGateReads, resetResidencyGateCache } from "../functions/residency-gate";
import { PLATFORM_PEOPLE_TEXT_REFUSED } from "../functions/platform-rule.function";
import { RESIDENCY_MESSAGE } from "../functions/residency-rule";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * ACA-2747 D3 (CTO ruling, 29 Nov): the academy's data region is checked in the engine's own
 * generate path, so every product that calls `ai.generate` (Studio AI, the session draft, the
 * venue draft, the site assistant, the assistant) and every platform call about an academy
 * (`ai.generatePlatform` with `tenantId`) meets the same rule. Refusal paths (region unknown,
 * unreadable, not open), nothing metered or spent on a refusal, tenant isolation (one academy's
 * refusal never reaches another, and the region kept is per academy), and the platform call that
 * names an academy that is not one.
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  return { ...t, owner: as("owner"), coach: as("coach") };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

/**
 * A product's one-shot call, as the callers outside the assistant make it (the caller's session):
 * Studio AI `studio.propose`, the session draft `studio.session-draft`, the venue draft
 * `facilities.venue-draft`, the site assistant `website.section` / `website.translation`. The
 * names are written out: this tier never imports a product service.
 */
const PRODUCT_CAPABILITIES: readonly string[] = [
  "studio.propose",
  "studio.session-draft",
  "facilities.venue-draft",
  "website.section",
  "website.translation",
];

const gen = (who: AuthData, capability = "studio.propose") =>
  ai.generate(
    { capability, system: "Be brief.", prompt: "Suggest a passing drill" },
    { authData: who },
  );

const switchOn = (who: AuthData) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: who },
  );

async function rowsOf(tenantID: string): Promise<number> {
  return withTenant(await getOrm(), { tenantID }, (em) => em.count(AiUsageRow, {}));
}

const platformRows = async (capability: string): Promise<number> =>
  (await getOrm()).em.fork().count(AiPlatformUsageRow, { capability });

/** The session region reads as `region` for academy `tenantID` only; every other academy is real. */
function sessionRegionFor(tenantID: string, region: string | Error) {
  const real = residencyGateReads.sessionRegion;
  return vi.spyOn(residencyGateReads, "sessionRegion").mockImplementation(async (a) => {
    if (a.tenantID !== tenantID) return real(a);
    if (region instanceof Error) throw region;
    return region;
  });
}

const refusedWith = (message: string) => ({ code: "failed_precondition", message });

beforeAll(async () => {
  A = await academy("resga");
  B = await academy("resgb");
  await switchOn(A.owner);
  await switchOn(B.owner);
});

afterEach(() => {
  vi.restoreAllMocks();
  resetResidencyGateCache();
});

describe("data residency in the engine's generate path (ACA-2747 D3)", () => {
  it("serves an academy in this cell's own open region", async () => {
    await expect(gen(A.coach)).resolves.toMatchObject({ aiGenerated: true });
  });

  it("refuses an academy whose region is unknown, with nothing metered or spent", async () => {
    const before = await rowsOf(A.tenantId);
    sessionRegionFor(A.tenantId, "unknown");
    // Every product caller of ai.generate meets it, not one capability.
    for (const capability of PRODUCT_CAPABILITIES)
      await expect(gen(A.coach, capability)).rejects.toMatchObject(
        refusedWith(RESIDENCY_MESSAGE.region_unknown),
      );
    expect(await rowsOf(A.tenantId)).toBe(before);
  });

  it("refuses when the region can't be read, and never keeps the failed read", async () => {
    const spy = sessionRegionFor(A.tenantId, new Error("tenancy down"));
    await expect(gen(A.coach)).rejects.toMatchObject(refusedWith(RESIDENCY_MESSAGE.region_unknown));
    spy.mockRestore();
    await expect(gen(A.coach)).resolves.toMatchObject({ aiGenerated: true });
  });

  it("refuses a region that is not open, and a blank or made-up one", async () => {
    sessionRegionFor(A.tenantId, "ksa");
    await expect(gen(A.coach)).rejects.toMatchObject(
      refusedWith(RESIDENCY_MESSAGE.region_not_open),
    );
    vi.restoreAllMocks();
    resetResidencyGateCache();
    sessionRegionFor(A.tenantId, "");
    await expect(gen(A.coach)).rejects.toMatchObject(refusedWith(RESIDENCY_MESSAGE.region_unknown));
    vi.restoreAllMocks();
    resetResidencyGateCache();
    sessionRegionFor(A.tenantId, "atlantis");
    await expect(gen(A.coach)).rejects.toMatchObject(refusedWith(RESIDENCY_MESSAGE.region_unknown));
  });

  it("isolates academies: A's refusal and A's kept region never reach B", async () => {
    sessionRegionFor(A.tenantId, "unknown");
    const beforeB = await rowsOf(B.tenantId);
    await expect(gen(A.coach)).rejects.toMatchObject(refusedWith(RESIDENCY_MESSAGE.region_unknown));
    await expect(gen(B.coach)).resolves.toMatchObject({ aiGenerated: true });
    expect(await rowsOf(B.tenantId)).toBe(beforeB + 1);
    // Each academy's own region was read for it, never another's.
    const seen = vi.mocked(residencyGateReads.sessionRegion).mock.calls.map(([a]) => a.tenantID);
    expect(new Set(seen)).toEqual(new Set([A.tenantId, B.tenantId]));
  });

  it("reads the region of the session's academy, never one a request names", async () => {
    const spy = sessionRegionFor(A.tenantId, "uae");
    await gen(A.coach);
    for (const [a] of spy.mock.calls) expect(a.tenantID).toBe(A.tenantId);
  });
});

describe("a platform call about one academy (ai.generatePlatform, tenantId)", () => {
  const platformAuth = () => ({
    authData: authAs({ tenantID: null, name: "Academorix operator assist" }),
  });
  // ACA-2896: support text runs on Bedrock, or on the Claude API only when its caller removed
  // people's details (`redacted`). Bedrock is off here, so the region checks below use a redacted ticket.
  const triage = (tenantId: string | undefined, redacted = true) =>
    ai.generatePlatform(
      {
        bucket: "operator",
        capability: "operator.ticket-triage",
        system: "Triage.",
        prompt: "A ticket",
        redacted,
        ...(tenantId === undefined ? {} : { tenantId }),
      },
      platformAuth(),
    );

  it("stays refused for support text that is not redacted while Bedrock is off (fail closed): the region is never read, nothing metered", async () => {
    const before = await platformRows("operator.ticket-triage");
    const spy = vi.spyOn(residencyGateReads, "tenantRegion");
    await expect(triage(A.tenantId, false)).rejects.toMatchObject(
      refusedWith(PLATFORM_PEOPLE_TEXT_REFUSED),
    );
    // No claim at all is the same refusal.
    await expect(
      ai.generatePlatform(
        {
          bucket: "operator",
          capability: "operator.ticket-triage",
          system: "Triage.",
          prompt: "A ticket",
          tenantId: A.tenantId,
        },
        platformAuth(),
      ),
    ).rejects.toMatchObject(refusedWith(PLATFORM_PEOPLE_TEXT_REFUSED));
    expect(spy).not.toHaveBeenCalled();
    expect(await platformRows("operator.ticket-triage")).toBe(before);
  });

  it("checks the named academy's region: served in its own region", async () => {
    await expect(triage(A.tenantId)).resolves.toMatchObject({ aiGenerated: true });
  });

  it("refuses an academy whose region is unknown, with nothing metered", async () => {
    const before = await platformRows("operator.ticket-triage");
    vi.spyOn(residencyGateReads, "tenantRegion").mockResolvedValue("unknown");
    await expect(triage(A.tenantId)).rejects.toMatchObject(
      refusedWith(RESIDENCY_MESSAGE.region_unknown),
    );
    expect(await platformRows("operator.ticket-triage")).toBe(before);
  });

  it("refuses an id that is not an academy's (nothing read) and an academy that doesn't exist", async () => {
    const spy = vi.spyOn(residencyGateReads, "tenantRegion");
    await expect(triage("nope")).rejects.toMatchObject(
      refusedWith(RESIDENCY_MESSAGE.region_unknown),
    );
    await expect(triage(newPublicId("tenant"))).rejects.toMatchObject(
      refusedWith(RESIDENCY_MESSAGE.region_unknown),
    );
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("refuses a call carrying an academy's data that names no academy", async () => {
    await expect(triage(undefined)).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("isolates academies: A's unknown region never refuses B", async () => {
    const real = residencyGateReads.tenantRegion;
    vi.spyOn(residencyGateReads, "tenantRegion").mockImplementation(async (id) =>
      id === A.tenantId ? "unknown" : real(id),
    );
    await expect(triage(A.tenantId)).rejects.toMatchObject(
      refusedWith(RESIDENCY_MESSAGE.region_unknown),
    );
    await expect(triage(B.tenantId)).resolves.toMatchObject({ aiGenerated: true });
  });
});
