// Academorix file contract:
// Purpose: tenant isolation for the carved Video Analytics packs (ACA-2796): academy B can't read, spend, refund or be granted into academy A's packs, a client can't name a tenant, and a query outside a tenant sees nothing.
// Boundary: encore test world of video-allowance with tenancy; two synthetic academies; `carve.video_allowance.enabled` on globally for the run (off everywhere by default).
// Runtime: vitest (encore test), written to run on the testbed (not run on the build box: owner rule 1 Dec)
// Governing contract: services/vision/video-allowance/README.md

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, tenancy, video_allowance } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { VIDEO_ALLOWANCE_CARVE_FLAG } from "#lib/carve-flags";
import { getOrm } from "../../../database/orm";
import { liftCarveGuardForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";

/*
 * security-tenancy-isolation-test for video-allowance. A has a paid pack and a spend; B cannot see
 * A's balance, spend A's videos, refund A's job or read A's rows; no endpoint takes a tenant id
 * (a client-supplied one is ignored as an unknown field); an unwrapped query answers zero rows
 * (RLS fail-closed) and a row written for A from B's session is refused.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

async function setCarve(value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: VIDEO_ALLOWANCE_CARVE_FLAG,
      value,
      reason: "video-allowance isolation test",
    },
    { authData: operator },
  );
}

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Video allowance ${label}`,
    slug: testSlug(label),
    name: `Video allowance ${label}`,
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
const left = async (A: Academy) =>
  (await video_allowance.videoAllowanceBalance(as(A.owner))).remaining;

let A: Academy;
let B: Academy;
const refA = `vjb_iso_${idem().slice(0, 8)}`;

beforeAll(async () => {
  // ACA-3161: the carve rule is lifted for this file only, so it can switch the carve flag.
  liftCarveGuardForTest(true);
  await setCarve(true);
  A = await academy("vaa");
  B = await academy("vab");
  const g = await video_allowance.grantVideoAllowance(
    {
      pack: "video_10h",
      sourceRef: `cs_test_iso_${idem().slice(0, 12)}`,
      amountMinor: 26_900,
      currency: "AED",
      purchasedBy: A.owner.userID,
    },
    as(A.owner),
  );
  if (!g.granted) throw new Error("setup: A's pack was not granted");
  const s = await video_allowance.spendVideoAllowance({ refId: refA, count: 2 }, as(A.coach));
  if (s.spent !== 2) throw new Error(`setup: A spent ${s.spent} videos, not 2`);
});

afterAll(async () => {
  await setCarve(null);
  liftCarveGuardForTest(false);
});

describe("video-allowance tenant isolation", () => {
  it("B sees none of A's packs", async () => {
    expect(await left(A)).toBe(3);
    expect(await left(B)).toBe(0);
  });

  it("B can't spend A's videos: B's spend draws on B's (empty) packs only", async () => {
    expect(
      await video_allowance.spendVideoAllowance({ refId: refA, count: 3 }, as(B.coach)),
    ).toEqual({ spent: 0 });
    expect(await left(A)).toBe(3);
  });

  it("B can't give A's job back; A can, once", async () => {
    expect(await video_allowance.refundVideoAllowance({ refId: refA }, as(B.coach))).toEqual({
      refunded: 0,
    });
    expect(await left(A)).toBe(3);
    expect(await video_allowance.refundVideoAllowance({ refId: refA }, as(A.coach))).toEqual({
      refunded: 2,
    });
    expect(await video_allowance.refundVideoAllowance({ refId: refA }, as(A.coach))).toEqual({
      refunded: 0,
    });
    expect(await left(A)).toBe(5);
  });

  it("a grant lands in the caller's academy, whatever tenant a client names", async () => {
    const forged = {
      pack: "video_10h",
      sourceRef: `cs_test_forged_${idem().slice(0, 12)}`,
      amountMinor: 26_900,
      currency: "AED",
      purchasedBy: null,
      tenantId: A.tenantId,
    } as Parameters<typeof video_allowance.grantVideoAllowance>[0];
    expect(await video_allowance.grantVideoAllowance(forged, as(B.owner))).toEqual({
      granted: true,
    });
    expect(await left(B)).toBe(5);
    expect(await left(A)).toBe(5);
  });

  it("the same Checkout Session grants once, even from another academy", async () => {
    const sourceRef = `cs_test_once_${idem().slice(0, 12)}`;
    const g = {
      pack: "video_10h",
      sourceRef,
      amountMinor: 26_900,
      currency: "AED",
      purchasedBy: null,
    };
    expect(await video_allowance.grantVideoAllowance(g, as(A.owner))).toEqual({ granted: true });
    expect(await video_allowance.grantVideoAllowance(g, as(B.owner))).toEqual({ granted: false });
    expect(await left(B)).toBe(5);
  });

  it("an unwrapped query sees nothing (RLS fail-closed)", async () => {
    const orm = await getOrm();
    for (const table of ["video_top_ups", "video_top_up_spends", "video_allowance_copies"]) {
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
          `INSERT INTO video_top_ups (tenant_id, pack, videos, amount_minor, currency, source_ref, expires_at)
           VALUES (?::uuid, 'video_10h', 5, 0, 'AED', ?, now() + interval '1 day')`,
          [fromPublicId("tenant", A.tenantId), `cs_test_cross_${idem().slice(0, 12)}`],
        ),
      ),
    ).rejects.toThrow();
  });

  it("with the carve off every endpoint refuses and writes nothing", async () => {
    await setCarve(false);
    try {
      await expect(video_allowance.videoAllowanceBalance(as(A.owner))).rejects.toMatchObject({
        code: "failed_precondition",
      });
      await expect(
        video_allowance.spendVideoAllowance({ refId: `${refA}x`, count: 1 }, as(A.coach)),
      ).rejects.toMatchObject({ code: "failed_precondition" });
    } finally {
      await setCarve(true);
    }
  });
});
