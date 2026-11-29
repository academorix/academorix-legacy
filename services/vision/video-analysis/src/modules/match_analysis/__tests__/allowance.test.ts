import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import {
  AiVideoAllowance,
  allowanceFor,
  videoAllowance,
  videoAllowanceRegistered,
} from "../services/allowance";

/*
 * The Video Analytics allowance wiring (integration item a): the video service's hook is the real
 * platform/ai ledger (`ai.reserveVideo` / `ai.settleVideo` / `ai.releaseVideo`), registered at
 * module load, so the batch runner is no longer refused for a missing allowance. The fake runner
 * is never metered. A job that was never reserved (the switch was off when it started) settles
 * and releases as unmetered instead of failing the job.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

async function academy(tag: string, allowanceOn: boolean) {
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
  // Starter: one video a month.
  await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, { authData: owner });
  if (allowanceOn)
    await config.setFlagOverride(
      {
        idempotencyKey: idem(),
        layer: "tenant",
        tenantId: t.tenantId,
        key: "ai.video.allowance",
        value: true,
        reason: "test",
      },
      { authData: operator },
    );
  return { coach: as("coach") };
}

let n = 0;
const job = () => `vjb_alw_${Date.now().toString(36)}_${(n += 1)}`;

describe("the Video Analytics allowance hook", () => {
  it("is registered at module load: the real ledger, not the unmetered default", () => {
    expect(videoAllowanceRegistered()).toBe(true);
    expect(videoAllowance()).toBeInstanceOf(AiVideoAllowance);
  });

  it("reserves, settles and releases through the ledger; a used-up month refuses the next job", async () => {
    const A = await academy("valw", true);
    const hook = videoAllowance();
    const first = job();
    expect(await hook.reserve(A.coach, first, 90)).toEqual({ metered: true, refId: first });
    expect(await hook.settle(A.coach, first)).toEqual({ metered: true, refId: first });
    // A settled job's videos stay spent: the ledger refuses to give them back.
    await expect(hook.release(A.coach, first, "failed")).rejects.toMatchObject({
      code: "failed_precondition",
    });
    // Starter's one video is used: the next job is refused before anything runs.
    await expect(hook.reserve(A.coach, job(), 30)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });

  it("a released job gives its video back; a job never reserved settles and releases unmetered", async () => {
    const A = await academy("valx", true);
    const hook = videoAllowance();
    const lost = job();
    expect(await hook.reserve(A.coach, lost, 120)).toEqual({ metered: true, refId: lost });
    expect(await hook.release(A.coach, lost, "cancelled")).toEqual({ metered: true, refId: lost });
    // The video came back: the next job fits Starter's one again.
    const next = job();
    expect((await hook.reserve(A.coach, next, 60)).metered).toBe(true);
    // Never reserved (started while the switch was off): no error for the job that finished.
    const old = job();
    expect(await hook.settle(A.coach, old)).toEqual({ metered: false, refId: old });
    expect(await hook.release(A.coach, old, "failed")).toEqual({ metered: false, refId: old });
  });

  it("with the switch off nothing is metered; the fake runner is never metered", async () => {
    const off = await academy("valo", false);
    const ref = job();
    expect(await videoAllowance().reserve(off.coach, ref, 90)).toEqual({
      metered: false,
      refId: ref,
    });
    const on = await academy("valf", true);
    const fake = allowanceFor("fake");
    expect(fake).not.toBeInstanceOf(AiVideoAllowance);
    expect(await fake.reserve(on.coach, job(), 90)).toMatchObject({ metered: false });
    expect(allowanceFor("batch")).toBeInstanceOf(AiVideoAllowance);
  });
});
