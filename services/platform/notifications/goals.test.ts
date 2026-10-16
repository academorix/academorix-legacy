import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../money/commerce/test-world";
import {
  onGoalAchieved,
  onGoalCheered,
  onGoalDueSoon,
  onGoalProposed,
  onGoalStatusChanged,
} from "./goals";
import { onGuardianLinks } from "./subscriptions";

let W: World;
beforeAll(async () => {
  W = await makeWorld("ngl");
  await onGuardianLinks({
    version: 1,
    dedupeKey: "gl-goals",
    tenantId: W.tenantId,
    athleteId: W.athleteId,
    userId: W.family.userID,
    kind: "linked",
    childCount: 1,
    occurredAt: new Date().toISOString(),
  });
});

const goalsOf = async (who: World["family"]) =>
  (await notifications.notifications({ category: "progress" }, { authData: who })).items.filter(
    (n) => n.kind === "goal_updated",
  );

const base = () => ({
  version: 1 as const,
  dedupeKey: newPublicId("event"),
  tenantId: W.tenantId,
  goalId: newPublicId("goal"),
  athleteId: W.athleteId,
  title: "Sharper passing",
  athleteUserId: null,
  coachUserIds: [W.owner.userID],
  occurredAt: new Date().toISOString(),
});

describe("notifications ← development goals", () => {
  it("a proposal reaches the coaches; approval and achievement reach the family, once each", async () => {
    const p = { ...base(), teamId: null, proposedByRole: "guardian" };
    await onGoalProposed(p);
    await onGoalProposed(p);
    expect((await goalsOf(W.owner)).filter((n) => n.data.goalId === p.goalId)).toHaveLength(1);
    expect((await goalsOf(W.family)).filter((n) => n.data.goalId === p.goalId)).toHaveLength(0);

    const approved = {
      ...base(),
      goalId: p.goalId,
      kind: "approved" as const,
      from: "proposed",
      to: "active",
      dueDate: "2026-12-01",
    };
    await onGoalStatusChanged(approved);
    const achieved = {
      ...base(),
      goalId: p.goalId,
      type: "skill",
      by: "system" as const,
      awardId: null,
    };
    await onGoalAchieved(achieved);
    await onGoalAchieved(achieved);
    const family = (await goalsOf(W.family)).filter((n) => n.data.goalId === p.goalId);
    expect(family.map((n) => n.title).sort()).toEqual(["Goal achieved!", "Goal approved"]);
    expect(family[0]!.deepLink?.mobile).toBe(`/players/${W.athleteId}`);
  });

  it("a cheer reaches only the athlete's own login (none here → silent)", async () => {
    const before = (await goalsOf(W.family)).length;
    await onGoalCheered({ ...base(), cheerId: newPublicId("goalCheer") });
    expect((await goalsOf(W.family)).length).toBe(before);
  });

  it("a goal due in a week reminds the family once, and an unknown message version is ignored", async () => {
    const m = { ...base(), dueDate: "2026-12-08" };
    await onGoalDueSoon(m);
    await onGoalDueSoon(m); // redelivery
    await onGoalDueSoon({ ...base(), dueDate: "2026-12-08", version: 2 as 1 });
    const mine = (await goalsOf(W.family)).filter((n) => n.data.goalId === m.goalId);
    expect(mine.map((n) => n.title)).toEqual(["A goal is due soon"]);
    expect(mine[0]!.deepLink?.mobile).toBe(`/players/${W.athleteId}`);
    // the coaches are not the audience of a reminder
    expect((await goalsOf(W.owner)).filter((n) => n.data.goalId === m.goalId)).toHaveLength(0);
  });
});
