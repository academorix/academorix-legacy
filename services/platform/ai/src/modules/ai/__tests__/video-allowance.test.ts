import { newPublicId, withTenant } from "@academorix/db";
import { aiCreditResetsAt } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, config, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { resetDay } from "../../credits/functions/credits.function";
import { AiCreditAlertRow, AiVideoUsageRow } from "../../../database/entities/entities";
import { ERASED_USER, onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import { purgeVideoUsage } from "../actions/retention.action";
import { usageCutoff } from "../functions/usage-fold.function";
import {
  expireVideoReservations,
  VIDEO_RELEASED_ALREADY,
  VIDEO_RESERVATION_TTL_MS,
  VIDEO_SETTLED_ALREADY,
} from "../actions/video-allowance.action";

/*
 * The Video Analytics allowance (owner decision 2026-11-12, AI-OWNER-DECISIONS item 7): a second
 * pool metered in videos. Reserve when a job is accepted, settle when it finishes, give back when
 * it fails or is cancelled; academy cap → plan videos → packs (oldest first); idempotent per job;
 * the plan's videos per plan and trial, an operator's contract raise; 80% / 100% alerts for this
 * pool on its own; `ai.video.allowance` off writes nothing; tenant from AuthData only.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const tenantFlag = (tenantId: string, key: string, value: boolean | number | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const urls = {
  successUrl: "https://app.academorix.test/settings/ai?done=1",
  cancelUrl: "https://app.academorix.test/settings/ai?done=0",
};

type Plan = "starter" | "pro" | "business" | "enterprise";

async function academy(
  tag: string,
  opts: { on?: boolean; plan?: Plan; status?: "active" | "trialing" } = {},
) {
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
  const owner = as("owner");
  await tenancy.setAcademyPlan(
    { plan: opts.plan ?? "starter", status: opts.status ?? "active" },
    { authData: owner },
  );
  if (opts.on ?? true) await tenantFlag(t.tenantId, "ai.video.allowance", true);
  return { ...t, owner, coach: as("coach"), as };
}
type Academy = Awaited<ReturnType<typeof academy>>;

let n = 0;
const job = () => `vjb_test_${Date.now().toString(36)}_${(n += 1)}`;

const reserve = (who: AuthData, refId: string, minutes = 90) =>
  ai.reserveVideo({ refId, minutes }, { authData: who });
const settle = (who: AuthData, refId: string) => ai.settleVideo({ refId }, { authData: who });
const release = (who: AuthData, refId: string, reason = "failed") =>
  ai.releaseVideo({ refId, reason }, { authData: who });
const meters = (who: AuthData) => ai.aiAllowances({ authData: who });
const rows = async (A: Academy) =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, (em) => em.find(AiVideoUsageRow, {}));
const packs = async (A: Academy) =>
  (await tenancy.videoTopUpBalanceOf({ authData: A.owner })).remaining;

const resets = resetDay(aiCreditResetsAt());
const USED_UP = `This academy's Video Analytics videos for this month are used up. They reset on ${resets}; an owner can add videos in Settings → AI.`;

async function buyVideos(A: Academy, pack = "video_10h") {
  await tenantFlag(A.tenantId, "billing.packs.video", true);
  await tenancy.subscribeAcademyPlan(
    { idempotencyKey: idem(), plan: "starter", interval: "month", ...urls },
    { authData: A.owner },
  );
  return tenancy.buyVideoTopUp({ idempotencyKey: idem(), pack, ...urls }, { authData: A.owner });
}

describe("ai.video.allowance off (the default)", () => {
  it("a reserve writes nothing and answers unmetered; settle and release do the same", async () => {
    const F = await academy("avaf", { on: false });
    const ref = job();
    expect(await reserve(F.coach, ref)).toEqual({
      metered: false,
      refId: ref,
      status: "unmetered",
      videos: 0,
      planVideos: 0,
      topUpVideos: 0,
      changed: false,
    });
    expect((await settle(F.coach, ref)).status).toBe("unmetered");
    expect((await release(F.coach, ref)).status).toBe("unmetered");
    expect(await rows(F)).toHaveLength(0);
    // The meter is not shown either.
    expect((await meters(F.owner)).video).toBeNull();
    // Nothing is on sale and nothing reaches the provider.
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "starter", interval: "month", ...urls },
      { authData: F.owner },
    );
    await expect(
      tenancy.buyVideoTopUp(
        { idempotencyKey: idem(), pack: "video_10h", ...urls },
        { authData: F.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect((await tenancy.academyBilling({ authData: F.owner })).videoTopUps.packs).toEqual([]);
  });
});

describe("videos a month per plan", () => {
  it("Starter has 1: the second job is refused with who can add videos and when they reset", async () => {
    const S = await academy("avas");
    const first = await reserve(S.coach, job());
    expect(first).toMatchObject({
      metered: true,
      status: "reserved",
      videos: 1,
      planVideos: 1,
      topUpVideos: 0,
      changed: true,
    });
    await expect(reserve(S.coach, job())).rejects.toMatchObject({
      code: "resource_exhausted",
      message: USED_UP,
    });
    expect((await meters(S.owner)).video).toMatchObject({
      used: 1,
      reserved: 1,
      allowance: 1,
      remaining: 0,
      packsLeft: 0,
      minutesPerVideo: 120,
    });
  });

  it("a trial has 1, Pro 2, Business 4, Enterprise 12 (D5: 2 / 4 / 8 / 24 footage hours)", async () => {
    const cases: [Plan, "active" | "trialing", number][] = [
      ["pro", "trialing", 1],
      ["pro", "active", 2],
      ["business", "active", 4],
      ["enterprise", "active", 12],
    ];
    for (const [plan, status, want] of cases) {
      const A = await academy(`avap${plan.slice(0, 3)}${status.slice(0, 1)}`, { plan, status });
      expect([plan, status, (await meters(A.owner)).video?.allowance]).toEqual([
        plan,
        status,
        want,
      ]);
    }
  });

  it("an operator's contract figure raises the allowance for that academy only", async () => {
    const E = await academy("avae", { plan: "enterprise" });
    const O = await academy("avao", { plan: "enterprise" });
    await tenantFlag(E.tenantId, "ai.video.contractAllowance", 35);
    expect((await meters(E.owner)).video?.allowance).toBe(35);
    expect((await meters(O.owner)).video?.allowance).toBe(12);
    // A figure below the plan's never lowers it.
    await tenantFlag(O.tenantId, "ai.video.contractAllowance", 5);
    expect((await meters(O.owner)).video?.allowance).toBe(12);
  });

  it("footage over 120 minutes counts ceil(minutes / 120) videos", async () => {
    const B = await academy("avab", { plan: "enterprise" });
    expect((await reserve(B.coach, job(), 120)).videos).toBe(1);
    expect((await reserve(B.coach, job(), 121)).videos).toBe(2);
    expect((await reserve(B.coach, job(), 241)).videos).toBe(3);
    expect((await meters(B.owner)).video).toMatchObject({ used: 6, remaining: 6 });
    // A job too big for what is left (721 minutes = 7 videos) is refused whole.
    await expect(reserve(B.coach, job(), 721)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });

  it("refuses a bad job id or length", async () => {
    const V = await academy("avav");
    // (NaN can't cross the Encore runtime at all; the server's Number.isFinite check covers it.)
    for (const minutes of [0, -5, 24 * 60 + 1])
      await expect(reserve(V.coach, job(), minutes)).rejects.toMatchObject({
        code: "invalid_argument",
      });
    await expect(reserve(V.coach, "bad id!", 30)).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(release(V.coach, job(), "because")).rejects.toMatchObject({
      code: "invalid_argument",
    });
    expect(await rows(V)).toHaveLength(0);
  });
});

describe("reserve, settle, release", () => {
  let P: Academy;
  beforeAll(async () => {
    P = await academy("avar", { plan: "pro" });
  });

  it("a retried reserve answers the first reservation and counts once", async () => {
    const ref = job();
    expect((await reserve(P.coach, ref)).changed).toBe(true);
    const again = await reserve(P.coach, ref, 200);
    expect(again).toMatchObject({ status: "reserved", videos: 1, changed: false });
    expect((await rows(P)).filter((r) => r.refId === ref)).toHaveLength(1);
    expect((await meters(P.owner)).video?.used).toBe(1);
    await release(P.coach, ref, "cancelled");
  });

  it("a failed job gives its video back, once; a new job can then use it", async () => {
    const a = job();
    const b = job();
    await reserve(P.coach, a);
    await reserve(P.coach, b);
    await expect(reserve(P.coach, job())).rejects.toMatchObject({ code: "resource_exhausted" });
    expect(await release(P.coach, a, "failed")).toMatchObject({
      status: "released",
      changed: true,
    });
    expect(await release(P.coach, a, "failed")).toMatchObject({
      status: "released",
      changed: false,
    });
    expect((await meters(P.owner)).video).toMatchObject({ used: 1, remaining: 1 });
    const c = job();
    expect((await reserve(P.coach, c)).status).toBe("reserved");
    // A given-back job can't be settled, and a retried reserve of it answers released.
    await expect(settle(P.coach, a)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_RELEASED_ALREADY,
    });
    expect((await reserve(P.coach, a)).status).toBe("released");
    const row = (await rows(P)).find((r) => r.refId === a);
    expect(row).toMatchObject({ status: "released", releaseReason: "failed" });
    // Clean up for the next test.
    await release(P.coach, b, "cancelled");
    await release(P.coach, c, "cancelled");
  });

  it("a finished job stays spent: settle is idempotent and it can't be given back", async () => {
    const ref = job();
    await reserve(P.coach, ref);
    expect(await settle(P.coach, ref)).toMatchObject({ status: "settled", changed: true });
    expect(await settle(P.coach, ref)).toMatchObject({ status: "settled", changed: false });
    await expect(release(P.coach, ref)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_SETTLED_ALREADY,
    });
    expect((await meters(P.owner)).video).toMatchObject({ used: 1, reserved: 0 });
  });

  it("settling or releasing a job never reserved is not_found while metering is on", async () => {
    await expect(settle(P.coach, job())).rejects.toMatchObject({ code: "not_found" });
    await expect(release(P.coach, job())).rejects.toMatchObject({ code: "not_found" });
  });

  it("parallel reserves never spend the same last video twice", async () => {
    const L = await academy("aval");
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => reserve(L.coach, job())),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await meters(L.owner)).video?.used).toBe(1);
  });
});

describe("packs after the plan, the academy cap first", () => {
  it("past the plan, packs pay oldest first; a failed job gives pack videos back to the pack", async () => {
    const K = await academy("avak");
    const bought = await buyVideos(K, "video_10h");
    expect(bought).toMatchObject({ granted: true, videoTopUps: { remaining: 5 } });
    await reserve(K.coach, job()); // the plan's 1
    const ref = job();
    expect(await reserve(K.coach, ref, 200)).toMatchObject({
      videos: 2,
      planVideos: 0,
      topUpVideos: 2,
    });
    expect(await packs(K)).toBe(3);
    expect((await meters(K.owner)).video).toMatchObject({ used: 3, packsLeft: 3, remaining: 3 });
    await release(K.coach, ref, "failed");
    expect(await packs(K)).toBe(5);
    // A retried release gives nothing more back.
    await release(K.coach, ref, "failed");
    expect(await packs(K)).toBe(5);
  });

  it("a long job splits between the plan and the packs", async () => {
    const Q = await academy("avaq", { plan: "pro" });
    await buyVideos(Q, "video_10h");
    // After subscribing to Starter (1 a month): 2 videos = 1 from the plan + 1 from the pack.
    expect(await reserve(Q.coach, job(), 180)).toMatchObject({ planVideos: 1, topUpVideos: 1 });
    expect(await packs(Q)).toBe(4);
    expect(await reserve(Q.coach, job(), 480)).toMatchObject({ planVideos: 0, topUpVideos: 4 });
    expect(await packs(Q)).toBe(0);
    await expect(reserve(Q.coach, job())).rejects.toMatchObject({ code: "resource_exhausted" });
  });

  it("the academy's own cap stops before the packs, which never lift it", async () => {
    const C = await academy("avac");
    await buyVideos(C, "video_10h");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "billing.credits.video.academyCap",
        value: 2,
      },
      { authData: C.owner },
    );
    await reserve(C.coach, job());
    await reserve(C.coach, job());
    await expect(reserve(C.coach, job())).rejects.toMatchObject({
      code: "resource_exhausted",
      message: expect.stringContaining("reached its own Video Analytics limit"),
    });
    expect((await meters(C.owner)).video).toMatchObject({ academyCap: 2, remaining: 0 });
    expect(await packs(C)).toBe(4);
  });
});

describe("a reservation nobody settles or releases (the video service lost the job)", () => {
  it("is given back as failed after the TTL, pack videos included; settled and fresh jobs stay", async () => {
    const X = await academy("avax");
    await buyVideos(X, "video_10h");
    const done = job();
    await reserve(X.coach, done); // the plan's 1
    await settle(X.coach, done);
    const lost = job();
    expect(await reserve(X.coach, lost, 200)).toMatchObject({ planVideos: 0, topUpVideos: 2 });
    expect(await packs(X)).toBe(3);
    expect((await meters(X.owner)).video).toMatchObject({ used: 3 });
    // The hourly job's per-academy step, called for this academy only (no other test's rows).
    const hour = 3_600_000;
    const at = (ms: number) => new Date(Date.now() + VIDEO_RESERVATION_TTL_MS + ms);
    expect(await expireVideoReservations(X.tenantId, at(-hour))).toBe(0);
    expect(await expireVideoReservations(X.tenantId, at(hour))).toBe(1);
    const all = await rows(X);
    expect(all.find((r) => r.refId === lost)).toMatchObject({
      status: "released",
      releaseReason: "failed",
    });
    expect(all.find((r) => r.refId === done)?.status).toBe("settled");
    expect(await packs(X)).toBe(5);
    expect((await meters(X.owner)).video).toMatchObject({ used: 1 });
    // The video service reporting late changes nothing and gives nothing back twice.
    await expect(settle(X.coach, lost)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_RELEASED_ALREADY,
    });
    expect((await release(X.coach, lost)).changed).toBe(false);
    expect(await expireVideoReservations(X.tenantId, at(hour))).toBe(0);
    expect(await packs(X)).toBe(5);
  });
});

describe("alerts for this pool on its own", () => {
  it("80% and 100% of the videos are sent once each, as video alerts, never as credit alerts", async () => {
    const A = await academy("avaa", { plan: "enterprise" });
    for (let i = 0; i < 10; i += 1) await reserve(A.coach, job()); // 10 of 12 = 83%
    const alerts = async () =>
      withTenant(await getOrm(), { tenantID: A.tenantId }, (em) => em.find(AiCreditAlertRow, {}));
    expect((await alerts()).map((r) => [r.pool, r.threshold])).toEqual([["video", 80]]);
    await reserve(A.coach, job());
    await reserve(A.coach, job()); // 12 of 12
    const all = (await alerts()).map((r) => [r.pool, r.threshold]).sort();
    expect(all).toEqual([
      ["video", 100],
      ["video", 80],
    ]);
  });
});

describe("tenant isolation", () => {
  // RLS fail-closed for ai_video_usage: isolation.test.ts (the unwrapped-query check).
  it("another academy can't settle or release A's job; the same job id there is its own", async () => {
    const A = await academy("avia");
    const B = await academy("avib");
    const ref = job();
    await reserve(A.coach, ref);
    await expect(settle(B.coach, ref)).rejects.toMatchObject({ code: "not_found" });
    await expect(release(B.coach, ref)).rejects.toMatchObject({ code: "not_found" });
    expect((await reserve(B.coach, ref)).changed).toBe(true);
    expect((await rows(A)).map((r) => r.status)).toEqual(["reserved"]);
    expect((await meters(A.owner)).video?.used).toBe(1);
    expect((await meters(B.owner)).video?.used).toBe(1);
  });

  it("the meters are for owners and admins only", async () => {
    const A = await academy("avim");
    await expect(meters(A.coach)).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("retention and member erasure", () => {
  it("an erased member's jobs still count, without their id; past the retention period they go", async () => {
    const R = await academy("avrt", { plan: "business" });
    await reserve(R.coach, job());
    await reserve(R.owner, job());
    const by = async (userId: string) =>
      withTenant(await getOrm(), { tenantID: R.tenantId }, (em) =>
        em.count(AiVideoUsageRow, { userId }),
      );
    await onAccountErased({ version: 1, userId: R.coach.userID });
    expect(await by(R.coach.userID)).toBe(0);
    expect(await by(ERASED_USER)).toBe(1);
    expect((await meters(R.owner)).video?.used).toBe(2);
    // The retention job's per-academy step (the daily job runs it for every academy with usage
    // past `retention.ai.usageMonths`; called for this academy only, so no other test's rows go).
    const month = 31 * 86_400_000;
    expect(
      await purgeVideoUsage(R.tenantId, usageCutoff(new Date(Date.now() + 12 * month), 13)),
    ).toBe(0);
    expect(await rows(R)).toHaveLength(2);
    expect(
      await purgeVideoUsage(R.tenantId, usageCutoff(new Date(Date.now() + 15 * month), 13)),
    ).toBe(2);
    expect(await rows(R)).toHaveLength(0);
  });
});

describe("footage hours per academy (V21, the Ops close-to-footage-hours view)", () => {
  it("shows an academy's videos against its plan, close from 80% and used up at 100%", async () => {
    const F = await academy("avfh", { plan: "business" });
    for (let i = 0; i < 4; i++) await reserve(F.coach, job());
    const r = await ai.aiVideoFootageOperator({ authData: operator });
    expect(r.minutesPerVideo).toBe(120);
    expect(r.closePercent).toBe(80);
    expect(r.resetsAt).toBe(aiCreditResetsAt().toISOString());
    const row = r.academies.find((x) => x.tenantId === F.tenantId);
    expect(row).toMatchObject({
      name: "avfh academy",
      used: 4,
      reserved: 4,
      allowance: 4,
      contract: false,
      packsLeft: 0,
      left: 0,
      total: 4,
      percent: 100,
      standing: "used_up",
    });
    // Used up comes before every other standing.
    const firstOk = r.academies.findIndex((x) => x.standing !== "used_up");
    const idx = r.academies.findIndex((x) => x.tenantId === F.tenantId);
    expect(firstOk === -1 || idx < firstOk).toBe(true);
  });

  it("an operator's contract figure raises the allowance and is marked; an unused academy is left out", async () => {
    const C = await academy("avfc", { plan: "starter" });
    const Q = await academy("avfq", { plan: "starter" });
    await tenantFlag(C.tenantId, "ai.video.contractAllowance", 10);
    for (let i = 0; i < 8; i++) await reserve(C.coach, job());
    const r = await ai.aiVideoFootageOperator({ authData: operator });
    expect(r.academies.find((x) => x.tenantId === C.tenantId)).toMatchObject({
      used: 8,
      allowance: 10,
      contract: true,
      left: 2,
      percent: 80,
      standing: "close",
    });
    expect(r.academies.some((x) => x.tenantId === Q.tenantId)).toBe(false);
  });

  it("platform operators with a second factor only", async () => {
    const F = await academy("avfo");
    const noFactor: AuthData = authAs({ tenantID: null, name: "Op", operator: true });
    for (const who of [F.owner, F.coach, noFactor])
      await expect(ai.aiVideoFootageOperator({ authData: who })).rejects.toMatchObject({
        code: "permission_denied",
      });
  });
});
