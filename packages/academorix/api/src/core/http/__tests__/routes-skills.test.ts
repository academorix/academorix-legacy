import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { SKILLS_ROUTES } from "../routes-skills";

/*
 * Skills challenge routes (AI scope wave 2): each client method reaches its video-analysis
 * endpoint with the path ids and the idempotency key, and never sends a tenant or scope.
 */

const challenge = { id: "skc_1", teamId: "tea_1", kind: "keepups" };
const attempt = { id: "ska_1", challengeId: "skc_1", status: "scored" };

function ctx() {
  const video_analysis = {
    skillTeams: vi.fn(async () => ({ teams: [{ id: "tea_1" }] })),
    teamSkillChallenges: vi.fn(async () => ({ challenges: [challenge] })),
    createSkillChallenge: vi.fn(async () => challenge),
    closeSkillChallenge: vi.fn(async () => challenge),
    skillChallenge: vi.fn(async () => ({ challenge, leaderboard: [] })),
    startSkillAttempt: vi.fn(async () => attempt),
    requestSkillUpload: vi.fn(async () => ({ parts: [] })),
    skillUploaded: vi.fn(async () => attempt),
    reviewSkillAttempt: vi.fn(async () => attempt),
    deleteSkillAttempt: vi.fn(async () => ({ ok: true })),
  };
  return { v: video_analysis, c: { enc: { video_analysis } } as unknown as RouteContext };
}

describe("skills routes", () => {
  it("map each method to its endpoint with the path ids and the idempotency key", async () => {
    const { v, c } = ctx();
    expect(await SKILLS_ROUTES.skillTeams!.impl(c)()).toEqual([{ id: "tea_1" }]);
    await SKILLS_ROUTES.teamSkillChallenges!.impl(c)("tea_1");
    expect(v.teamSkillChallenges).toHaveBeenCalledWith("tea_1");

    await SKILLS_ROUTES.createSkillChallenge!.impl(c)({
      idempotencyKey: "k1",
      teamId: "tea_1",
      kind: "keepups",
    });
    expect(v.createSkillChallenge).toHaveBeenCalledWith({
      idempotencyKey: "k1",
      teamId: "tea_1",
      kind: "keepups",
      note: null,
      closesAt: null,
    });

    await SKILLS_ROUTES.closeSkillChallenge!.impl(c)({ idempotencyKey: "k2", id: "skc_1" });
    expect(v.closeSkillChallenge).toHaveBeenCalledWith("skc_1", { idempotencyKey: "k2" });

    await SKILLS_ROUTES.startSkillAttempt!.impl(c)({
      idempotencyKey: "k3",
      id: "skc_1",
      athleteId: "ath_1",
    });
    expect(v.startSkillAttempt).toHaveBeenCalledWith("skc_1", {
      idempotencyKey: "k3",
      athleteId: "ath_1",
    });

    await SKILLS_ROUTES.requestSkillUpload!.impl(c)({
      idempotencyKey: "k4",
      id: "ska_1",
      name: "keepups.mp4",
      mime: "video/mp4",
      sizeBytes: 4096,
      durationS: 42,
    });
    expect(v.requestSkillUpload).toHaveBeenCalledWith("ska_1", {
      idempotencyKey: "k4",
      name: "keepups.mp4",
      mime: "video/mp4",
      sizeBytes: 4096,
      durationS: 42,
    });

    await SKILLS_ROUTES.skillUploaded!.impl(c)({ idempotencyKey: "k5", id: "ska_1" });
    expect(v.skillUploaded).toHaveBeenCalledWith("ska_1", { idempotencyKey: "k5" });

    await SKILLS_ROUTES.reviewSkillAttempt!.impl(c)({
      idempotencyKey: "k6",
      id: "ska_1",
      decision: "reject",
    });
    expect(v.reviewSkillAttempt).toHaveBeenCalledWith("ska_1", {
      idempotencyKey: "k6",
      decision: "reject",
    });

    await SKILLS_ROUTES.deleteSkillAttempt!.impl(c)({ idempotencyKey: "k7", id: "ska_1" });
    expect(v.deleteSkillAttempt).toHaveBeenCalledWith("ska_1", { idempotencyKey: "k7" });
  });

  it("never sends a tenant or a scope", async () => {
    const { v, c } = ctx();
    await SKILLS_ROUTES.createSkillChallenge!.impl(c)({
      idempotencyKey: "k",
      teamId: "tea_1",
      kind: "keepups",
      note: "Both feet",
    });
    const sent = JSON.stringify(v.createSkillChallenge.mock.calls);
    expect(sent).not.toMatch(/tenant|scope/i);
  });
});
