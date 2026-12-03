// Academorix file contract:
// Purpose: the Video Analytics packs' carve to video-allowance (ACA-2796), tenancy's side: with the flag off nothing changes and nothing is handed over; with it on the old internal names forward to video-allowance (deprecation logged), an academy's packs are copied once with their ids, and billing grants there.
// Boundary: encore test world of tenancy + video-allowance + config; two synthetic academies on a paid plan with `billing.packs.video` on; the carve flag set globally for the run and cleared after.
// Runtime: vitest (encore test), written to run on the testbed (not run on the build box: owner rule 1 Dec)
// Governing contract: services/vision/video-allowance/README.md

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, tenancy, video_allowance } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { VIDEO_ALLOWANCE_CARVE_FLAG } from "#lib/carve-flags";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { liftCarveGuardForTest } from "../../../config/src/modules/flags/services/store.service";

const urls = {
  successUrl: "https://app.academorix.test/settings/ai?topup=done",
  cancelUrl: "https://app.academorix.test/settings/ai?topup=cancelled",
};

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const tenantFlag = (tenantId: string, key: string, value: boolean) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const setCarve = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: VIDEO_ALLOWANCE_CARVE_FLAG,
      value,
      reason: "video-allowance carve test",
    },
    { authData: operator },
  );

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Carve ${label}`,
    slug: testSlug(label),
    name: `Carve ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "starter", status: "trialing" }, { authData: owner });
  await tenancy.subscribeAcademyPlan(
    { idempotencyKey: idem(), plan: "starter", interval: "month", ...urls },
    { authData: owner },
  );
  await tenantFlag(t.tenantId, "billing.packs.video", true);
  return { ...t, owner, coach };
}
type Academy = Awaited<ReturnType<typeof academy>>;

const as = (authData: AuthData) => ({ authData });
const buy = (A: Academy) =>
  tenancy.buyVideoTopUp({ idempotencyKey: idem(), pack: "video_10h", ...urls }, as(A.owner));

let A: Academy;
let B: Academy;

beforeAll(async () => {
  // ACA-3161: the carve rule is lifted for this file only, so it can switch the carve flag.
  liftCarveGuardForTest(true);
  await setCarve(false);
  A = await academy("cva");
  B = await academy("cvb");
});

afterAll(async () => {
  await setCarve(null);
  liftCarveGuardForTest(false);
});

describe("carve off (the default everywhere)", () => {
  it("tenancy serves the packs; video-allowance refuses and nothing is handed over", async () => {
    expect(await buy(A)).toMatchObject({ granted: true, videoTopUps: { remaining: 5 } });
    expect(await tenancy.videoTopUpBalanceOf(as(A.owner))).toEqual({ remaining: 5 });
    await expect(video_allowance.videoAllowanceBalance(as(A.owner))).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(tenancy.exportVideoTopUps(as(A.owner))).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });
});

describe("carve on", () => {
  const ref = `vjb_carve_${idem().slice(0, 8)}`;

  beforeAll(async () => {
    // A spend made before the switch must come across with its pack, so its refund still works.
    const s = await tenancy.spendVideoTopUp({ refId: ref, count: 2 }, as(A.coach));
    if (s.spent !== 2) throw new Error(`setup: A spent ${s.spent} videos, not 2`);
    await setCarve(true);
  });

  it("the first call copies A's packs and spends once, ids kept; B gets none of them", async () => {
    expect(await video_allowance.videoAllowanceBalance(as(A.owner))).toMatchObject({
      remaining: 3,
    });
    expect(await video_allowance.videoAllowanceBalance(as(B.owner))).toMatchObject({
      remaining: 0,
    });
    // The export reads as the caller: B's export holds none of A's rows.
    expect(await tenancy.exportVideoTopUps(as(B.owner))).toEqual({ topUps: [], spends: [] });
    const a = await tenancy.exportVideoTopUps(as(A.owner));
    expect(a.topUps).toHaveLength(1);
    expect(a.spends).toEqual([expect.objectContaining({ refId: ref, videos: 2 })]);
    // A second copy attempt changes nothing.
    expect(await video_allowance.videoAllowanceBalance(as(A.owner))).toMatchObject({
      remaining: 3,
    });
  });

  it("the old names forward to video-allowance (one-release aliases)", async () => {
    expect(await tenancy.refundVideoTopUp({ refId: ref }, as(A.coach))).toEqual({ refunded: 2 });
    expect(await tenancy.videoTopUpBalanceOf(as(A.owner))).toEqual({ remaining: 5 });
    expect(await video_allowance.videoAllowanceBalance(as(A.owner))).toMatchObject({
      remaining: 5,
    });
    expect(await tenancy.spendVideoTopUp({ refId: `${ref}b`, count: 1 }, as(A.coach))).toEqual({
      spent: 1,
    });
    expect(await video_allowance.refundVideoAllowance({ refId: `${ref}b` }, as(A.coach))).toEqual({
      refunded: 1,
    });
  });

  it("billing grants in video-allowance and reads the balance there", async () => {
    expect(await buy(B)).toMatchObject({ granted: true, videoTopUps: { remaining: 5 } });
    expect(await video_allowance.videoAllowanceBalance(as(B.owner))).toMatchObject({
      remaining: 5,
    });
    expect((await tenancy.academyBilling(as(B.owner))).videoTopUps.remaining).toBe(5);
    expect(await video_allowance.videoAllowanceBalance(as(A.owner))).toMatchObject({
      remaining: 5,
    });
  });

  it("the old names still validate before forwarding", async () => {
    await expect(
      tenancy.spendVideoTopUp({ refId: "bad ref!", count: 1 }, as(A.coach)),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      tenancy.spendVideoTopUp({ refId: `${ref}c`, count: 0 }, as(A.coach)),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
