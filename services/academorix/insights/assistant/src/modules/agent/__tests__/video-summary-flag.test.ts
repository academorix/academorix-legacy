import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ai, assistant, safety, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { fakeAi } from "../../../../../../../platform/ai/src/__tests__/fake-ai";
import { coachedFixture } from "../../../../../../coaching/video-analysis/src/modules/match_analysis/services/access.service";
import { startWorkflow } from "../../../../../../coaching/video-analysis/src/modules/match_analysis/services/pipeline.service";
import { LocalFakeRunner } from "../../../../../../coaching/video-analysis/src/modules/match_analysis/services/runner.service";
import {
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../../../../coaching/video-analysis/src/__tests__/test-world";
import { VIDEO_SUMMARIES_OFF } from "../functions/video.function";

/*
 * video.match-summary (phase 5a), Encore test. `ai.video.summaries` off (the default): refused,
 * nothing read, no model call. On: the facts are the approved, confident numbers the reader may
 * see (a guardian: their own child), and a child without AI consent is never named or measured.
 * The test academy's data region is `uae`: the summaries also wait for the academy's own setting
 * `ai.video.ask.outsideUs`, turned on with the current words accepted (ACA-1422).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string; message?: string }).code ?? String(e);
  }
};

let w: VideoWorld;
// A fresh fake per test: `restore` after each one removes the engine override.
let llm: ReturnType<typeof fakeAi>;
const run = (who: AuthData) =>
  assistant.assistantRun(
    {
      idempotencyKey: idem(),
      capability: "video.match-summary",
      subjectId: w.fixtureId,
      locale: "en",
    },
    { authData: who },
  );

beforeAll(async () => {
  w = await videoWorld("vsum");
  await setTenantFlag(w.tenantId, "video.analysis", true);
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );
  // An approved match: #4 = P3 (consented), confident numbers.
  const coach = w.coach as AuthData & { tenantID: string };
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    { authData: coach },
  );
  await startWorkflow(coach, m.id, await coachedFixture(coach, w.fixtureId), new LocalFakeRunner());
  await video_analysis.setTrackIdentity(
    { idempotencyKey: idem(), id: m.id, trackId: "t2", athleteId: w.p[3]! },
    { authData: coach },
  );
  await video_analysis.approveMatch({ idempotencyKey: idem(), id: m.id }, { authData: coach });
});
beforeEach(() => {
  llm = fakeAi();
});
afterEach(() => llm.restore());
afterAll(async () => {
  await setTenantFlag(w.tenantId, "ai.video.summaries", null);
  await setTenantFlag(w.tenantId, "video.analysis", null);
});

describe("video match summary", () => {
  it("off (the default): refused before anything is read or sent", async () => {
    const before = llm.sent().length;
    await expect(run(w.g3)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_SUMMARIES_OFF,
    });
    expect(llm.sent().length).toBe(before);
  });

  it("on: the guardian's own child's numbers, only with the child's AI consent", async () => {
    await setTenantFlag(w.tenantId, "ai.video.summaries", true);
    // Outside the US the flag alone is not enough: refused before anything is read or sent.
    const sentBefore = llm.sent().length;
    await expect(run(w.g3)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_SUMMARIES_OFF,
    });
    expect(llm.sent().length).toBe(sentBefore);
    const words = (await ai.aiSettings({ authData: w.owner })).videoOutsideUs.wordingVersion;
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
        videoOutsideUs: true,
        acceptedVideoWording: words,
      },
      { authData: w.owner },
    );
    // Without AI consent the child is only counted.
    await run(w.g3);
    const first = llm.sent().at(-1)!;
    expect(first.prompt).not.toContain("P3");
    expect(first.prompt).toContain('"playersWithoutAiConsent":1');
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[3]!, kind: "ai", granted: true },
      { authData: w.g3 },
    );
    await run(w.g3);
    const second = llm.sent().at(-1)!;
    expect(second.prompt).toContain("P3");
    expect(second.prompt).toContain("top_speed_mps");
    // Another family's guardian gets no numbers of P3.
    await run(w.g4);
    expect(llm.sent().at(-1)!.prompt).not.toContain("P3");
    expect(await code(run(w.g3))).toBe("ok");
  });
});
