import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, notifications } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { tellReviewers } from "../services/suggestion-hand-off";
import { devWorld, type DevWorld } from "../../../__tests__/test-world";

/*
 * NL10 fallback (suggestion-hand-off.ts): a team with no coaches in development's read model asks
 * iam who approves suggestions there. A coach's approval grant is "own teams", so the call must
 * include the conditional holders: the coach granted on that team is told, a coach of another
 * team is not, nor anyone in another academy.
 */

let w: DevWorld;
let other: DevWorld;
const teamCoach = newPublicId("user");
const otherTeamCoach = newPublicId("user");
const otherAcademyCoach = newPublicId("user");

/** A real coach grant on a team node (what the team page's coach list makes in iam). */
async function coachOn(world: DevWorld, owner: AuthData, userId: string, teamId: string) {
  await identity.addMembership({
    userId,
    tenantId: world.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    {
      idempotencyKey: idem(),
      subjectUserId: userId,
      role: "coach",
      scopeId: toPublicId("scope", fromPublicId("team", teamId)),
    },
    { authData: owner },
  );
}

const told = async (world: DevWorld, userId: string, suggestionId: string) =>
  (
    await notifications.notifications(
      { category: "staff" },
      { authData: authAs({ tenantID: world.tenantId, userID: userId, name: "Coach" }) },
    )
  ).items.filter(
    (n) => n.kind === "card_suggestion_proposed" && n.data.suggestionId === suggestionId,
  );

beforeAll(async () => {
  w = await devWorld("nlten");
  other = await devWorld("nltenb");
  await coachOn(w, w.owner, teamCoach, w.u10.id);
  await coachOn(w, w.owner, otherTeamCoach, w.u12.id);
  await coachOn(other, other.owner, otherAcademyCoach, other.u10.id);
});

describe("card suggestions → reviewers when the team read model has no coaches", () => {
  it("tells the coach whose own-teams grant covers the team, not another team's coach", async () => {
    const suggestionId = newPublicId("suggestion");
    await tellReviewers(
      w.tenantId,
      [{ id: suggestionId, athleteId: w.u10.athletes[0]!, teamId: w.u10.id }],
      null,
    );
    expect(await told(w, teamCoach, suggestionId)).toHaveLength(1);
    expect(await told(w, otherTeamCoach, suggestionId)).toHaveLength(0);
    expect(await told(other, otherAcademyCoach, suggestionId)).toHaveLength(0);
  });

  it("never tells the coach whose own action raised the suggestions", async () => {
    const suggestionId = newPublicId("suggestion");
    await tellReviewers(
      w.tenantId,
      [{ id: suggestionId, athleteId: w.u10.athletes[1]!, teamId: w.u10.id }],
      teamCoach,
    );
    expect(await told(w, teamCoach, suggestionId)).toHaveLength(0);
  });
});
