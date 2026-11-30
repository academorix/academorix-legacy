import { deepLinkFor, kindChannels } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { suggestionNotices } from "../functions/suggestion-notices.function";

/*
 * NL10: new player-card suggestions tell the team's approving coaches, once per team per batch,
 * in-app only; never a family (they hold no approval grant), never the person who raised them.
 */

const AT = "2026-11-11T10:00:00.000Z";
const reviewersByTeam = new Map([
  ["tea_u12", ["usr_coach", "usr_head", "usr_coach"]],
  ["tea_u14", ["usr_head"]],
]);

describe("card suggestion notices", () => {
  it("one in-app notice per approving coach per team, never the person who recorded it", () => {
    const out = suggestionNotices({
      suggestions: [
        { id: "sug_b", athleteId: "ath_1", teamId: "tea_u12" },
        { id: "sug_a", athleteId: "ath_2", teamId: "tea_u12" },
        { id: "sug_c", athleteId: "ath_3", teamId: "tea_u14" },
      ],
      reviewersByTeam,
      actorUserId: "usr_coach",
      at: AT,
    });
    expect(out.map((i) => i.recipientUserId).sort()).toEqual(["usr_head", "usr_head"]);
    const u12 = out.find((i) => (i.data as { suggestionId?: string }).suggestionId === "sug_a")!;
    expect(u12).toMatchObject({
      category: "staff",
      kind: "card_suggestion_proposed",
      // Several athletes: no single child tied to it.
      data: { suggestionId: "sug_a", athleteId: "", count: 2 },
    });
    expect(kindChannels(u12)).toEqual(["in_app"]);
    expect(deepLinkFor(u12)?.console).toBe("/development/performance");
  });

  it("names the athlete id when the batch is about one athlete (a wearable sync)", () => {
    const [i] = suggestionNotices({
      suggestions: [{ id: "sug_1", athleteId: "ath_1", teamId: "tea_u14" }],
      reviewersByTeam,
      actorUserId: null,
      at: AT,
    });
    expect(i!.data).toEqual({ suggestionId: "sug_1", athleteId: "ath_1", count: 1 });
  });

  it("carries no attribute, value, basis or name, and the copy is kind-only", () => {
    const out = suggestionNotices({
      suggestions: [{ id: "sug_1", athleteId: "ath_1", teamId: "tea_u12" }],
      reviewersByTeam,
      actorUserId: null,
      at: AT,
    });
    for (const i of out) {
      expect(i.title).toBe("Card suggestion");
      expect(i.body).toBe("A player card has a suggestion to review.");
      const s = JSON.stringify(i);
      for (const leak of ["pace", "shooting", "New PB", "P90", "Dana"])
        expect(s).not.toContain(leak);
    }
  });

  it("a retried batch keeps its keys; a team with no approver tells nobody", () => {
    const batch = {
      suggestions: [
        { id: "sug_2", athleteId: "ath_1", teamId: "tea_u12" },
        { id: "sug_1", athleteId: "ath_1", teamId: "tea_u12" },
      ],
      reviewersByTeam,
      actorUserId: null,
      at: AT,
    };
    expect(suggestionNotices(batch).map((i) => i.dedupeKey)).toEqual(
      suggestionNotices({ ...batch, suggestions: [...batch.suggestions].reverse() }).map(
        (i) => i.dedupeKey,
      ),
    );
    expect(
      suggestionNotices({
        ...batch,
        suggestions: [{ id: "sug_9", athleteId: "ath_1", teamId: "tea_u16" }],
      }),
    ).toEqual([]);
  });
});
