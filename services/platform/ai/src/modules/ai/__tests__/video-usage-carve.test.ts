// Academorix file contract:
// Purpose: ai's side of the Video Analytics usage carve (ACA-2797): the export hands over only the caller's academy's rows and stamps them, it is refused with the carve off, ai's old names forward with the carve on, and ai's hourly expiry leaves handed-over rows to video-allowance.
// Boundary: encore test world of ai with video-allowance, tenancy and config; synthetic academies; `carve.ai_video_usage.enabled` switched globally per test (off everywhere by default).
// Runtime: vitest (encore test), written to run on the testbed (not run on the build box: owner rule 1 Dec)
// Governing contract: services/vision/video-allowance/README.md

import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, config, tenancy, video_allowance } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { VIDEO_USAGE_CARVE_FLAG } from "#lib/carve-flags";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import {
  expireVideoReservations,
  VIDEO_RESERVATION_TTL_MS,
} from "../actions/video-allowance.action";
import { liftCarveGuardForTest } from "../../../../../config/src/modules/flags/services/store.service";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

async function setFlag(key: string, value: boolean | null) {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "ai video usage carve test" },
    { authData: operator },
  );
}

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
type Academy = Awaited<ReturnType<typeof academy>>;

const as = (authData: AuthData) => ({ authData });
let n = 0;
const job = () => `vjb_carve_${Date.now().toString(36)}_${(n += 1)}`;

const carvedAt = async (A: Academy, refId: string) =>
  (
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ carved_at: Date | null }[]>(
        "SELECT carved_at FROM ai_video_usage WHERE ref_id = ?",
        [refId],
      ),
    )
  )[0]?.carved_at ?? null;

let A: Academy;
let B: Academy;
const refA = job();
const refB = job();

beforeAll(async () => {
  // ACA-3161: the carve rule is lifted for this file only, so it can switch the carve flag.
  liftCarveGuardForTest(true);
  await setFlag(VIDEO_USAGE_CARVE_FLAG, false);
  await setFlag("ai.video.allowance", true);
  A = await academy("vca");
  B = await academy("vcb");
  // Reserved in ai while the carve is off.
  for (const [who, refId] of [
    [A, refA],
    [B, refB],
  ] as const) {
    const r = await ai.reserveVideo({ refId, minutes: 60 }, as(who.coach));
    if (r.status !== "reserved") throw new Error(`setup: ${refId} was not reserved`);
  }
});

afterAll(async () => {
  await setFlag("ai.video.allowance", null);
  await setFlag(VIDEO_USAGE_CARVE_FLAG, null);
  liftCarveGuardForTest(false);
});

describe("ai video usage carve (ACA-2797)", () => {
  it("the export is refused with the carve off and stamps nothing", async () => {
    await expect(ai.exportVideoUsage(as(A.owner))).rejects.toMatchObject({
      code: "failed_precondition",
    });
    expect(await carvedAt(A, refA)).toBeNull();
  });

  it("the export hands over the caller's academy's rows only, and stamps them", async () => {
    await setFlag(VIDEO_USAGE_CARVE_FLAG, true);
    try {
      const out = await ai.exportVideoUsage(as(A.owner));
      expect(out.jobs.map((j) => j.refId)).toEqual([refA]);
      expect(await carvedAt(A, refA)).not.toBeNull();
      expect(await carvedAt(B, refB)).toBeNull();
    } finally {
      await setFlag(VIDEO_USAGE_CARVE_FLAG, false);
    }
  });

  it("with the carve on, ai's old names forward to video-allowance (copied rows answer)", async () => {
    await setFlag(VIDEO_USAGE_CARVE_FLAG, true);
    try {
      expect(await ai.settleVideo({ refId: refA }, as(A.coach))).toMatchObject({
        metered: true,
        status: "settled",
        changed: true,
      });
      expect((await video_allowance.videoUsageMonth(as(A.owner))).used).toBe(1);
    } finally {
      await setFlag(VIDEO_USAGE_CARVE_FLAG, false);
    }
  });

  it("ai's expiry leaves handed-over rows to video-allowance while the carve is on", async () => {
    const later = new Date(Date.now() + VIDEO_RESERVATION_TTL_MS + 60_000);
    // B's row was never handed over: ai still gives it back.
    expect(await expireVideoReservations(B.tenantId, later, true)).toBe(1);
    // A's was: with uncarvedOnly ai leaves it (it is settled there anyway, and stamped here).
    expect(await expireVideoReservations(A.tenantId, later, true)).toBe(0);
  });
});
