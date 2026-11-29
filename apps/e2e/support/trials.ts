import { randomUUID } from "node:crypto";

import { expect, request, type APIRequestContext } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { storageStatePath } from "./personas";

/*
 * Trials a test makes for itself. The demo world has only upcoming trial sessions (four days
 * ahead, two invited children each), so a journey that needs a child who has already attended, or
 * a walk-in at a session that has started, opens its own session through the API as the owner.
 * The server accepts only a future start and records attendance only once it has passed, so
 * `startedTrialSession` creates one a few seconds ahead and waits for the start.
 */

/** The owner's API session (the console's own sign-in), whoever the test is signed in as. */
export async function ownerApi(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: API_URL, storageState: storageStatePath("owner") });
}

async function send<T>(
  api: APIRequestContext,
  method: "POST" | "PUT",
  path: string,
  data: unknown,
): Promise<T> {
  const r = await api.fetch(path, {
    method,
    headers: { "Idempotency-Key": `e2e-trial-${randomUUID()}` },
    data,
  });
  if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
  return (await r.json()) as T;
}

export interface TrialistInput {
  firstName: string;
  lastName: string;
}

/**
 * A trial session of `teamName` that has started, with these children invited. Pass `attended`
 * for those who are then recorded as attended (Attended, "Awaiting outcome"); the others stay
 * Invited at a session that has started (the board's "came but not recorded" case).
 */
export async function startedTrialSession(
  api: APIRequestContext,
  teamName: string,
  invited: readonly TrialistInput[],
  attended: readonly TrialistInput[] = [],
): Promise<{ slotId: string }> {
  const teams = (await (await api.get("/tenancy/teams")).json()) as {
    teams: { team: { id: string; name: string } }[];
  };
  const team = teams.teams.find((t) => t.team.name === teamName);
  if (!team) throw new Error(`team "${teamName}" is not in the seed`);
  const startsAt = new Date(Date.now() + 15_000);
  const slot = await send<{ id: string }>(api, "POST", "/people/trials/slots", {
    teamId: team.team.id,
    startsAt: startsAt.toISOString(),
    durationMinutes: 60,
    capacity: 8,
  });
  const ids = new Map<string, string>();
  for (const c of [...invited, ...attended]) {
    const made = await send<{ id: string }>(api, "POST", "/people/trials/candidates", {
      slotId: slot.id,
      child: { ...c, dateOfBirth: "2016-05-14", gender: "male" },
      guardian: {
        firstName: "Guardian",
        lastName: c.lastName,
        email: `${c.firstName}.${c.lastName}.family@example.com`.toLowerCase(),
        phone: null,
      },
      source: "E2E",
    });
    ids.set(`${c.firstName} ${c.lastName}`, made.id);
  }
  // Attendance is recorded only once the session has started (the server's clock).
  await expect
    .poll(() => Date.now() > startsAt.getTime() + 1_000, { timeout: 60_000, intervals: [500] })
    .toBe(true);
  for (const c of attended)
    await send(
      api,
      "PUT",
      `/people/trials/candidates/${ids.get(`${c.firstName} ${c.lastName}`)}/attendance`,
      { attended: true },
    );
  return { slotId: slot.id };
}
