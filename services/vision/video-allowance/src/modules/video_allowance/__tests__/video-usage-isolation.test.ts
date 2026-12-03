// Academorix file contract:
// Purpose: tenant isolation for the carved Video Analytics usage ledger (ACA-2797): academy B can't read, settle, release or see academy A's video jobs, a client can't name a tenant, and a query outside a tenant sees nothing.
// Boundary: encore test world of video-allowance with ai and tenancy; two synthetic academies; `carve.ai_video_usage.enabled` and `ai.video.allowance` on globally for the run (both off everywhere by default).
// Runtime: vitest (encore test), written to run on the testbed (not run on the build box: owner rule 1 Dec)
// Governing contract: services/vision/video-allowance/README.md

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, config, tenancy, video_allowance } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { VIDEO_USAGE_CARVE_FLAG } from "#lib/carve-flags";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { liftCarveGuardForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";

/*
 * security-tenancy-isolation-test for the usage ledger. A reserves a job; B cannot settle or
 * release it, B's reserve of the same job id is B's own job, B's month shows none of A's videos;
 * no endpoint takes a tenant id (a client-supplied one is ignored as an unknown field); an
 * unwrapped query answers zero rows (RLS fail-closed) and a row for A from B's session is refused.
 * ai's old names forward here with the carve on (one-release aliases) and answer the same rows.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

async function setFlag(key: string, value: boolean | null) {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "video usage isolation test" },
    { authData: operator },
  );
}

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Video usage ${label}`,
    slug: testSlug(label),
    name: `Video usage ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  return { ...t, owner, coach };
}
type Academy = Awaited<ReturnType<typeof academy>>;

const as = (authData: AuthData) => ({ authData });

let A: Academy;
let B: Academy;
const refA = `vjb_use_${idem().slice(0, 8)}`;

beforeAll(async () => {
  // ACA-3161: the carve rule is lifted for this file only, so it can switch the carve flag.
  liftCarveGuardForTest(true);
  await setFlag(VIDEO_USAGE_CARVE_FLAG, true);
  await setFlag("ai.video.allowance", true);
  A = await academy("vua");
  B = await academy("vub");
  const r = await video_allowance.reserveVideoUsage({ refId: refA, minutes: 90 }, as(A.coach));
  if (!r.metered || r.status !== "reserved") throw new Error("setup: A's job was not reserved");
});

afterAll(async () => {
  await setFlag("ai.video.allowance", null);
  await setFlag(VIDEO_USAGE_CARVE_FLAG, null);
  liftCarveGuardForTest(false);
});

describe("video usage tenant isolation", () => {
  it("B's month shows none of A's videos", async () => {
    expect((await video_allowance.videoUsageMonth(as(A.owner))).used).toBe(1);
    expect((await video_allowance.videoUsageMonth(as(B.owner))).used).toBe(0);
  });

  it("B can't settle or release A's job", async () => {
    await expect(
      video_allowance.settleVideoUsage({ refId: refA }, as(B.coach)),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      video_allowance.releaseVideoUsage({ refId: refA, reason: "cancelled" }, as(B.coach)),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await video_allowance.videoUsageMonth(as(A.owner))).reserved).toBe(1);
  });

  it("the same job id in B is B's own job, whatever tenant a client names", async () => {
    const forged = { refId: refA, minutes: 30, tenantId: A.tenantId } as Parameters<
      typeof video_allowance.reserveVideoUsage
    >[0];
    const r = await video_allowance.reserveVideoUsage(forged, as(B.coach));
    expect(r).toMatchObject({ metered: true, status: "reserved", changed: true });
    expect((await video_allowance.videoUsageMonth(as(A.owner))).used).toBe(1);
    expect((await video_allowance.videoUsageMonth(as(B.owner))).used).toBe(1);
  });

  it("ai's old names forward here with the carve on (deprecated aliases)", async () => {
    expect(await ai.settleVideo({ refId: refA }, as(A.coach))).toMatchObject({
      metered: true,
      status: "settled",
      changed: true,
    });
    expect((await video_allowance.settleVideoUsage({ refId: refA }, as(A.coach))).changed).toBe(
      false,
    );
  });

  it("an unwrapped query sees nothing (RLS fail-closed)", async () => {
    const orm = await getOrm();
    for (const table of ["video_usage", "video_usage_alerts", "video_usage_copies"]) {
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`),
      );
      expect(rows[0]?.n, table).toBe("0");
    }
  });

  it("a row for A written from B's session is refused", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute(
          `INSERT INTO video_usage (id, tenant_id, user_id, ref_id, minutes, videos, plan_videos,
             top_up_videos, status, created_at)
           VALUES (gen_random_uuid(), ?::uuid, gen_random_uuid(), ?, 30, 1, 1, 0, 'reserved', now())`,
          [fromPublicId("tenant", A.tenantId), `vjb_cross_${idem().slice(0, 8)}`],
        ),
      ),
    ).rejects.toThrow();
  });

  it("with the carve off every endpoint refuses and writes nothing", async () => {
    await setFlag(VIDEO_USAGE_CARVE_FLAG, false);
    try {
      await expect(
        video_allowance.reserveVideoUsage({ refId: `${refA}x`, minutes: 30 }, as(A.coach)),
      ).rejects.toMatchObject({ code: "failed_precondition" });
      await expect(video_allowance.videoUsageMonth(as(A.owner))).rejects.toMatchObject({
        code: "failed_precondition",
      });
    } finally {
      await setFlag(VIDEO_USAGE_CARVE_FLAG, true);
    }
  });
});
