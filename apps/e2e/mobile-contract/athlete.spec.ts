import { expect, test } from "@playwright/test";

import { athleteReads, list, MOBILE, mobileSignIn, read, sharedReads } from "./support";

/*
 * Spec 050 task 10.2 — Zain (athlete): the reads behind the pilot athlete routes (`/athlete`,
 * `/athlete/me`, `/athlete/goals`, `/athlete/progress`) answer 200 and fit their types, and the
 * journey seed (row 4.27) gives J4 its progress: two active goals and one achieved.
 */
test("Zain: athlete routes read and fit, with the J4 progress seed", async () => {
  const { client } = await mobileSignIn(MOBILE.zain);
  const me = await sharedReads(client);
  const athleteId = me.athleteId;
  expect(athleteId, "Zain's session names his athlete record").toEqual(expect.any(String));
  const p = { athleteId: String(athleteId) };

  await read(client, "GET /studio/my-roles");
  await athleteReads(client, p.athleteId);
  await read(client, "GET /development/athletes/:athleteId/goal-options", p);

  const goals = await read(client, "GET /development/athletes/:athleteId/goals", p);
  expect(Number(goals.activeCount), "seed: two active goals").toBeGreaterThanOrEqual(2);
  const achieved = list(goals.past).filter((g) => g.status === "achieved");
  expect(achieved.length, "seed: one achieved goal").toBeGreaterThanOrEqual(1);
});
