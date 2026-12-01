import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, safety, tenancy, video_analysis } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { coachedFixture } from "../../../../coaching/video-analysis/src/modules/match_analysis/services/access.service";
import { startWorkflow } from "../../../../coaching/video-analysis/src/modules/match_analysis/services/pipeline.service";
import { LocalFakeRunner } from "../../../../coaching/video-analysis/src/modules/match_analysis/services/runner.service";
import {
  setTenantFlag,
  videoWorld,
  type VideoWorld,
} from "../../../../coaching/video-analysis/src/__tests__/test-world";
import { Handles } from "../modules/chat/functions/handles.function";
import {
  VIDEO_ASK_OFF,
  videoAskOn,
  videoAskTools,
} from "../modules/agent/functions/video-ask.function";

/*
 * "Ask about this match" (AI scope wave 2, `ai.video.ask`), Encore test. The tool answers from a
 * match's event list and stats as the coach, with clip time ranges.
 * - Flag off (the default): not offered, its read is not_found, availability says no.
 * - A UAE academy (data region `uae`, every academy today): not offered and refused before
 *   anything is read while its own setting `ai.video.ask.outsideUs` is off (the default); offered
 *   once an owner turns it on with the current words accepted (ACA-1422).
 * - Gate off (the academy's AI switch): refused before anything is read (no read, no model call).
 * - Per-child AI consent: a confirmed player without it is never named; with it, their first name.
 * - Unnamed tracks (unconfirmed, opponents): no shirt number and no stats, in the read and in the
 *   facts (C9, DPIA §6).
 * - Another academy's match, another team's coach: not_found.
 * The US-region path is driven with a stand-in region (no US region exists yet: tenancy's
 * the registry has no `us` id; a stand-in region plays it), everything else is real.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

type Caller = AuthData & { tenantID: string; userID: string };
let A: VideoWorld;
let B: VideoWorld;
const us = { region: () => Promise.resolve("us") };
const caller = (w: VideoWorld, who: AuthData = w.coach) =>
  ({ ...who, tenantID: w.tenantId }) as Caller;
const ask = (who: Caller, fixtureId: string, input: Record<string, unknown> = {}, deps = us) =>
  videoAskTools(who, deps)[0]!.run(
    { match: "r1", ...input },
    {
      handles: new Handles([["r1", { kind: "fixture", id: fixtureId, label: "this match" }]]),
      locale: "en",
    },
  );
/** The academy's own `ai.video.ask.outsideUs` (ACA-1422), with the words accepted or not. */
const outsideUs = (w: VideoWorld, on: boolean, acceptedVideoWording: string | null) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
      videoOutsideUs: on,
      acceptedVideoWording,
    },
    { authData: w.owner },
  );
const aiSwitch = (w: VideoWorld, enabled: boolean) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );

async function analysed(w: VideoWorld): Promise<void> {
  await setTenantFlag(w.tenantId, "video.analysis", true);
  await aiSwitch(w, true);
  const c = caller(w);
  const m = await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: w.fixtureId },
    { authData: w.coach },
  );
  await startWorkflow(c, m.id, await coachedFixture(c, w.fixtureId), new LocalFakeRunner());
  // #4 is P3 (video consent from their guardian; no AI consent yet).
  const ids = await video_analysis.matchIdentities({ id: m.id }, { authData: w.coach });
  const t = ids.identities.find((x) => x.suggestedAthleteId === w.p[3])!;
  await video_analysis.setTrackIdentity(
    { idempotencyKey: idem(), id: m.id, trackId: t.trackId, athleteId: w.p[3]! },
    { authData: w.coach },
  );
}

beforeAll(async () => {
  A = await videoWorld("vask");
  B = await videoWorld("vasb");
  await analysed(A);
  await analysed(B);
});
afterAll(async () => {
  for (const w of [A, B])
    for (const k of ["video.analysis", "ai.video.ask"]) await setTenantFlag(w.tenantId, k, null);
});

describe("ask about this match (ai.video.ask)", () => {
  it("off (the default): not offered, the read is not_found, availability says no", async () => {
    expect(await videoAskOn(caller(A), us)).toBe(false);
    expect(
      await code(
        video_analysis.videoMatchEvents({ fixtureId: A.fixtureId }, { authData: A.coach }),
      ),
    ).toBe("not_found");
    await expect(ask(caller(A), A.fixtureId)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_ASK_OFF,
    });
    const av = await assistant.assistantAvailability({ authData: A.coach });
    expect(av.features?.videoAsk ?? false).toBe(false);
  });

  it("a UAE academy (region uae): never offered, refused before anything is read", async () => {
    await setTenantFlag(A.tenantId, "ai.video.ask", true);
    expect((await tenancy.academyDataRegion({ authData: A.coach })).region).toBe("uae");
    expect(await videoAskOn(caller(A))).toBe(false);
    await expect(ask(caller(A), A.fixtureId, {}, {} as typeof us)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_ASK_OFF,
    });
    expect((await assistant.assistantAvailability({ authData: A.coach })).features?.videoAsk).toBe(
      false,
    );
  });

  it("a UAE academy with its own setting on (words accepted): offered; off again: refused", async () => {
    // `ai.video.ask` is on for A from the case above; the region `uae` needs the academy setting.
    await expect(outsideUs(A, true, null)).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await videoAskOn(caller(A))).toBe(false);
    const words = (await ai.aiSettings({ authData: A.owner })).videoOutsideUs.wordingVersion;
    await outsideUs(A, true, words);
    try {
      expect(await videoAskOn(caller(A))).toBe(true);
      expect(
        (await assistant.assistantAvailability({ authData: A.coach })).features?.videoAsk,
      ).toBe(true);
      // An unknown region is refused whatever the setting says.
      expect(await videoAskOn(caller(A), { region: () => Promise.resolve("unknown") })).toBe(false);
      // Academy B's setting is its own: the flag alone does not open it.
      await setTenantFlag(B.tenantId, "ai.video.ask", true);
      expect(await videoAskOn(caller(B))).toBe(false);
    } finally {
      await outsideUs(A, false, null);
      await setTenantFlag(B.tenantId, "ai.video.ask", null);
    }
    expect(await videoAskOn(caller(A))).toBe(false);
    await expect(ask(caller(A), A.fixtureId, {}, {} as typeof us)).rejects.toMatchObject({
      code: "failed_precondition",
      message: VIDEO_ASK_OFF,
    });
  });

  it("gate off (the academy's AI switch): refused before the read", async () => {
    await aiSwitch(A, false);
    try {
      // A made-up fixture would be not_found if it were read: the gate answers first.
      expect(await code(ask(caller(A), "fxt_notreadatall"))).toBe("failed_precondition");
    } finally {
      await aiSwitch(A, true);
    }
  });

  it("no AI consent: the confirmed child is never named; with it, their first name", async () => {
    const before = JSON.stringify((await ask(caller(A), A.fixtureId)).model);
    expect(before).not.toContain("P3");
    expect(before).toContain('"playersWithoutAiConsent":1');
    expect(before).toMatch(/"clip":"\d\d:\d\d–\d\d:\d\d"/);
    // Opponents stay anonymous tracks (DPIA section 6, the skills lane's ingest rule): no event is
    // tied to one, so none is labelled, numbered or sided "theirs".
    expect(before).not.toContain('"side":"theirs"');
    expect(before).toContain('"player":null');
    expect(before).not.toMatch(/#\d|\(opponent\)/);
    expect(before).not.toMatch(/ath_|fxt_|vmt_/);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: A.p[3]!, kind: "ai", granted: true },
      { authData: A.g3 },
    );
    const after = (await ask(caller(A), A.fixtureId)).model as {
      players: { player: string; side: string }[];
      playersWithoutAiConsent: number;
    };
    expect(after.players.some((p) => p.player === "P3" && p.side === "ours")).toBe(true);
    expect(after.playersWithoutAiConsent).toBe(0);
    // Filters: only shots of ours.
    const shots = (await ask(caller(A), A.fixtureId, { kinds: ["shot"], side: "ours" })).model as {
      events: { kind: string; side: string }[];
    };
    expect(shots.events.every((e) => e.kind === "shot" && e.side === "ours")).toBe(true);
  });

  it("the read carries a shirt number and stats only for a named track", async () => {
    const r = await video_analysis.videoMatchEvents(
      { fixtureId: A.fixtureId },
      { authData: A.coach },
    );
    const tracks = r.match!.tracks;
    const named = new Set(tracks.filter((t) => t.athleteId).map((t) => t.trackId));
    // Only #4 (P3) is confirmed; the fake result measured every track, both teams.
    expect(named.size).toBe(1);
    expect(r.match!.metrics.length).toBeGreaterThan(0);
    expect(r.match!.metrics.filter((x) => !named.has(x.trackId))).toEqual([]);
    expect(tracks.filter((t) => !t.athleteId && t.shirtNumber !== null)).toEqual([]);
    const model = JSON.stringify((await ask(caller(A), A.fixtureId)).model) as string;
    expect(model).not.toMatch(/#\d|\(opponent\)/);
  });

  it("another academy's match and another team's coach: not_found", async () => {
    await setTenantFlag(B.tenantId, "ai.video.ask", true);
    expect(await code(ask(caller(A), B.fixtureId))).toBe("not_found");
    expect(await code(ask(caller(B), A.fixtureId))).toBe("not_found");
    expect(await code(ask(caller(A, A.otherCoach), A.fixtureId))).toBe("not_found");
    expect(await code(ask(caller(A, A.g3), A.fixtureId))).toBe("not_found");
  });
});
