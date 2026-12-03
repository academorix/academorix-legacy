import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { skillChallengeSettling } from "../../coaching/skills";
import { trialVideoSettling } from "../../vision/trial-video";
import { videoMatchProcessing } from "../../vision/video";
import { skillsKeys } from "../skills";
import { trialVideoKeys } from "../trial-video";
import { videoKeys } from "../video";

/*
 * ACA-183: the skills, trial-day and match video reads and plain writes are generated. Each read
 * sits under its domain root; the three polls stop once the analysis settles; the uploads stay
 * hand-written and say why.
 */

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated skills, trial video and match video hooks", () => {
  it("every read sits under its root, each under its own name", () => {
    for (const [root, specs] of [
      ["skills", endpointSpecs.skills],
      ["trial-video", endpointSpecs.trialVideo],
      ["video", endpointSpecs.video],
    ] as const) {
      const reads = Object.values(specs).filter((s) => s.method === "GET");
      const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
      expect(new Set(prefixes).size).toBe(prefixes.length);
      for (const s of reads) expect(endpointKey(s, {})[0]).toBe(root);
    }
  });

  it("a write refreshes its root, and what the hand-written hook refreshed besides", () => {
    for (const w of Object.values(endpointSpecs.skills).filter((s) => s.method !== "GET"))
      expect(invalidationKeys(w)[0]).toEqual(["skills"]);
    for (const w of Object.values(endpointSpecs.trialVideo).filter((s) => s.method !== "GET"))
      expect(invalidationKeys(w)).toEqual([["trial-video"], ["trials"], ["audit"]]);
    for (const w of Object.values(endpointSpecs.video).filter((s) => s.method !== "GET"))
      expect(invalidationKeys(w)[0]).toEqual(["video"]);
    expect(invalidationKeys(endpointSpecs.skills.reviewSkillAttempt)).toEqual([
      ["skills"],
      ["athlete"],
      ["development"],
    ]);
    expect(invalidationKeys(endpointSpecs.video.approveMatch)).toEqual([
      ["video"],
      ["athlete"],
      ["development"],
    ]);
    expect(invalidationKeys(endpointSpecs.video.openMomentInStudio)).toEqual([
      ["video"],
      ["studio"],
    ]);
  });

  it("the *Keys objects are the generated keys", () => {
    expect(skillsKeys.team("team_1")).toEqual(
      endpointKey(endpointSpecs.skills.teamSkillChallenges, { teamId: "team_1" }),
    );
    expect(trialVideoKeys.slot("slot_1")).toEqual(
      endpointKey(endpointSpecs.trialVideo.trialVideoSlot, { slotId: "slot_1" }),
    );
    expect(videoKeys.match("vm_1")).toEqual(
      endpointKey(endpointSpecs.video.videoMatch, { id: "vm_1" }),
    );
  });

  it("the polls stop once the analysis settles", () => {
    const attempts = (status: string) => ({ attempts: [{ status }] }) as never;
    expect(skillChallengeSettling(attempts("processing"))).toBe(true);
    expect(skillChallengeSettling(attempts("counted"))).toBe(false);
    expect(skillChallengeSettling(undefined)).toBe(false);
    expect(trialVideoSettling({ session: { status: "analysing" } } as never)).toBe(true);
    expect(trialVideoSettling({ session: { status: "review" } } as never)).toBe(false);
    expect(trialVideoSettling({ session: null })).toBe(false);
    expect(videoMatchProcessing({ status: "processing" } as never)).toBe(true);
    expect(videoMatchProcessing({ status: "approved" } as never)).toBe(false);
  });

  it("the generated hooks carry the poll and the no-retry options", () => {
    expect(read("../../generated/hooks/skills.ts")).toContain(
      "skillChallengeSettling(data) ? 3000",
    );
    const trial = read("../../generated/hooks/trial-video.ts");
    expect(trial).toContain("trialVideoSettling(data) ? 4000");
    expect(trial.match(/retry: false/g)?.length).toBe(3);
    expect(read("../../generated/hooks/video.ts")).toContain("videoMatchProcessing(data) ? 3000");
  });

  it("the hand files keep the uploads and a bearer-link POST, each with a reason", () => {
    for (const file of ["skills.tsx", "trial-video.tsx", "video.tsx"])
      expect(read(`../${file}`)).toContain("Stays here, with its reason");
  });
});
