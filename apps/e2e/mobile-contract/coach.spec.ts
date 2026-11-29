import { expect, test } from "@playwright/test";

import { asRecord } from "../api/support/api-client";
import { list, MOBILE, mobileSignIn, read, sharedReads, week } from "./support";

/*
 * Spec 050 task 10.2 — Lina (coach): the reads behind the pilot coach routes (`/coach`,
 * `/coach/me`, `/events/[id]`, `/attendance/[eventId]`, `/safety/session/[eventId]`,
 * `/safety/verify/[eventId]`) answer 200 and fit their types, and the journey seed (row 4.27)
 * gives J3 a session today. The owner snapshot and reception board on `/coach` are gated by a
 * permission Lina does not hold, so they are not read here.
 */
test("Lina: coach routes read and fit, with a session today", async () => {
  const { client } = await mobileSignIn(MOBILE.lina);
  await sharedReads(client);

  const teams = list((await read(client, "GET /tenancy/my-teams")).teams);
  expect(teams.length, "seed: Lina coaches a team").toBeGreaterThanOrEqual(1);
  const teamId = String(asRecord(teams[0]?.team).id);
  await read(client, "GET /tenancy/teams/:teamId", { teamId });
  await read(client, "GET /people/teams/:teamId/roster", { teamId });

  const items = list((await read(client, "GET /events", {}, { ...week(), view: "coach" })).items);
  await read(client, "GET /competition/fixtures");
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const today = items
    .map((i) => asRecord(i.event))
    .filter((e) => {
      const at = Date.parse(String(e.startsAt));
      return at >= start.getTime() && at < start.getTime() + 86_400_000 && e.status !== "cancelled";
    });
  expect(today.length, "seed: Lina has a session today (J3)").toBeGreaterThanOrEqual(1);

  const eventId = String(today[0]?.id);
  await read(client, "GET /events/:id", { id: eventId });
  await read(client, "GET /wearables/events/:eventId/load", { eventId });
  await read(client, "GET /attendance/:eventId", { eventId });
  await read(client, "GET /safety/sessions/:eventId", { eventId });
});
