import { newPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { AI_CAP_REACHED, AI_OFF, AI_PLATFORM_OFF } from "../actions/api.action";
import { AiExternalUsageRow, AiUsageRow } from "../../../database/entities/entities";
import { gpuCredits } from "../actions/external.action";
import { getOrm } from "../../../database/orm";
import { GPU_SECOND_MICROS_L4 } from "../functions/prices.function";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * ai.meterExternal (video analysis, slice 10): GPU seconds of the credit-metered GPU work (skills,
 * highlight clips, trial day) become credits from cost, once per job, in the academy's own rows,
 * never as a question against the call cap. A match analysis (`video.analysis`) is paid in Video
 * Analytics videos instead: never metered into credits, admitted on the switches alone.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("aiext");
  B = await opsWorld("aiextb");
});

const rows = async (tenantID: string) =>
  withTenant(await getOrm(), { tenantID }, async (em) => ({
    external: await em.find(AiExternalUsageRow, {}),
    calls: await em.count(AiUsageRow, {}),
  }));

describe("GPU metering into credits", () => {
  it("credits from cost, once per job, no call counted", async () => {
    const refId = newPublicId("videoJob");
    const as = { authData: w.headCoach };
    const r = await ai.meterExternal(
      { capability: "video.skills", provider: "gpu-fake", refId, gpuSeconds: 900 },
      as,
    );
    expect(r.costMicros).toBe(900 * GPU_SECOND_MICROS_L4);
    expect(r.credits).toBe(27); // 270,000 µ$ ÷ 10,000
    expect(r.charged).toBe(true);
    const again = await ai.meterExternal(
      { capability: "video.skills", provider: "gpu-fake", refId, gpuSeconds: 900 },
      as,
    );
    expect(again).toMatchObject({ id: r.id, credits: 27, charged: false });
    const mine = await rows(w.tenantId);
    expect(mine.external).toHaveLength(1);
    expect(mine.external[0]).toMatchObject({ gpuSeconds: 900, credits: 27, refId });
    expect(mine.calls).toBe(0);
    // Academy B has none of it (RLS + the caller's tenant).
    expect((await rows(B.tenantId)).external).toHaveLength(0);
  });

  it("refuses an unknown capability or provider and an out-of-range count", async () => {
    const as = { authData: w.headCoach };
    const base = { capability: "video.skills", provider: "gpu-fake", refId: "x", gpuSeconds: 1 };
    expect(await code(ai.meterExternal({ ...base, capability: "coach.brief" }, as))).toBe(
      "invalid_argument",
    );
    // A match analysis is paid in videos (the allowances pool): never metered into credits.
    expect(await code(ai.meterExternal({ ...base, capability: "video.analysis" }, as))).toBe(
      "invalid_argument",
    );
    expect(await code(ai.meterExternal({ ...base, provider: "openai" }, as))).toBe(
      "invalid_argument",
    );
    expect(await code(ai.meterExternal({ ...base, gpuSeconds: -1 }, as))).toBe("invalid_argument");
    expect(await code(ai.meterExternal({ ...base, gpuSeconds: 1.5 }, as))).toBe("invalid_argument");
    expect(await code(ai.meterExternal({ ...base, refId: "" }, as))).toBe("invalid_argument");
  });

  it("at least one credit once a GPU second ran; none for zero", () => {
    expect(gpuCredits(0, 0)).toBe(0);
    expect(gpuCredits(1, GPU_SECOND_MICROS_L4)).toBe(1);
    expect(gpuCredits(3600, 3600 * GPU_SECOND_MICROS_L4)).toBe(108);
  });
});

describe("GPU work is admitted before it starts (switches, cap, allowance)", () => {
  const operator: AuthData = {
    ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
    secondFactor: "totp",
  };
  const killSwitch = (value: boolean | null) =>
    config.setFlagOverride(
      { idempotencyKey: idem(), layer: "global", key: "ai.engine", value, reason: "test" },
      { authData: operator },
    );
  const settings = (who: AuthData, enabled: boolean, monthlyCap: number | null) =>
    ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled,
        provider: "anthropic",
        monthlyCap,
      },
      { authData: who },
    );
  const admit = (who: AuthData) =>
    ai.admitExternal({ capability: "video.skills" }, { authData: who });
  const admitMatch = (who: AuthData) =>
    ai.admitExternal({ capability: "video.analysis" }, { authData: who });
  const reason = async (p: Promise<unknown>) => {
    try {
      await p;
      return "ok";
    } catch (e) {
      const x = e as { code?: string; message?: string };
      return `${x.code}: ${x.message}`;
    }
  };

  it("refuses while the academy's AI is off, and an unknown capability", async () => {
    const X = await opsWorld("aiextoff");
    expect(await reason(admit(X.headCoach))).toBe(`failed_precondition: ${AI_OFF}`);
    // The switches hold for a match analysis too, though its budget is the videos.
    expect(await reason(admitMatch(X.headCoach))).toBe(`failed_precondition: ${AI_OFF}`);
    await settings(X.owner, true, null);
    expect(await admit(X.headCoach)).toEqual({ ok: true, fromTopUp: false });
    expect(
      await code(ai.admitExternal({ capability: "coach.brief" }, { authData: X.headCoach })),
    ).toBe("invalid_argument");
  });

  it("refuses at the academy's cap, GPU credits counted; model calls count them too", async () => {
    const X = await opsWorld("aiextcap");
    await settings(X.owner, true, 30);
    const meter = () =>
      ai.meterExternal(
        {
          capability: "video.skills",
          provider: "gpu-fake",
          refId: newPublicId("videoJob"),
          gpuSeconds: 900,
        },
        { authData: X.headCoach },
      );
    await meter(); // 27 of 30
    expect((await admit(X.headCoach)).ok).toBe(true);
    await meter(); // 54 of 30
    expect(await reason(admit(X.headCoach))).toBe(`resource_exhausted: ${AI_CAP_REACHED}`);
    // A match analysis is not paid in credits: its Video Analytics reservation is its budget.
    expect(await admitMatch(X.headCoach)).toEqual({ ok: true, fromTopUp: false });
    // A question is refused as well: the GPU credits used the month's cap.
    expect(
      await reason(
        ai.generate(
          { capability: "coach.brief", system: "s", prompt: "Hello" },
          { authData: X.headCoach },
        ),
      ),
    ).toBe(`resource_exhausted: ${AI_CAP_REACHED}`);
    await settings(X.owner, true, null);
    expect((await admit(X.headCoach)).ok).toBe(true);
  });

  it("refuses while the platform kill switch is off", async () => {
    const X = await opsWorld("aiextks");
    await settings(X.owner, true, null);
    await killSwitch(false);
    try {
      expect(await reason(admit(X.headCoach))).toBe(`failed_precondition: ${AI_PLATFORM_OFF}`);
      expect(await reason(admitMatch(X.headCoach))).toBe(`failed_precondition: ${AI_PLATFORM_OFF}`);
    } finally {
      await killSwitch(null);
    }
    expect((await admit(X.headCoach)).ok).toBe(true);
  });
});
