import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { ai } from "~encore/clients";

import { opsWorld, type OpsWorld } from "../../academy/scheduling/test-world";
import { AiExternalUsageRow, AiUsageRow } from "./entities";
import { gpuCredits } from "./external";
import { getOrm } from "./orm";
import { GPU_SECOND_MICROS_L4 } from "./prices";

/*
 * ai.meterExternal (video analysis, slice 10): GPU seconds become credits from cost, once per job,
 * in the academy's own rows, never as a question against the call cap.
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
      { capability: "video.analysis", provider: "gpu-fake", refId, gpuSeconds: 900 },
      as,
    );
    expect(r.costMicros).toBe(900 * GPU_SECOND_MICROS_L4);
    expect(r.credits).toBe(27); // 270,000 µ$ ÷ 10,000
    expect(r.charged).toBe(true);
    const again = await ai.meterExternal(
      { capability: "video.analysis", provider: "gpu-fake", refId, gpuSeconds: 900 },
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
    const base = { capability: "video.analysis", provider: "gpu-fake", refId: "x", gpuSeconds: 1 };
    expect(await code(ai.meterExternal({ ...base, capability: "coach.brief" }, as))).toBe(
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
