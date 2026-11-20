import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { API_URL } from "../api/support/env";

/*
 * Athletes a test makes for itself. A test that moves, transfers or archives an athlete would
 * otherwise change the seed's children for every later test (Adam Al Mansoori is the reception,
 * register and family example everywhere), so such a test adds its own through the API as the
 * signed-in persona, the way the console's Register flow does (`POST /people/athletes`).
 */

/** Letters only (the name rule): a surname no seeded athlete has, so a search finds just ours. */
export function uniqueSurname(stem: string): string {
  const letters = Array.from({ length: 6 }, () =>
    String.fromCharCode(97 + Math.floor(Math.random() * 26)),
  ).join("");
  return `${stem}${letters}`;
}

/** A team's id by its name (`GET /tenancy/teams`). */
export async function teamId(page: Page, name: string): Promise<string> {
  const r = await page.request.get(`${API_URL}/tenancy/teams`);
  if (!r.ok()) throw new Error(`teams: ${r.status()} ${await r.text()}`);
  const { teams } = (await r.json()) as { teams: { team: { id: string; name: string } }[] };
  const hit = teams.find((t) => t.team.name === name);
  if (!hit) throw new Error(`team "${name}" is not in the seed`);
  return hit.team.id;
}

/**
 * Register an athlete with one new guardian (an example.com address) and, when `team` is given,
 * an enrolment in that team. Returns the athlete's id.
 */
export async function addAthlete(
  page: Page,
  a: { firstName: string; lastName: string; dateOfBirth?: string; team?: string },
): Promise<string> {
  const enrollment = a.team ? { teamId: await teamId(page, a.team) } : null;
  const r = await page.request.post(`${API_URL}/people/athletes`, {
    headers: { "Idempotency-Key": `e2e-athlete-${randomUUID()}` },
    data: {
      athlete: {
        firstName: a.firstName,
        lastName: a.lastName,
        dateOfBirth: a.dateOfBirth ?? "2017-04-20",
        gender: "male",
      },
      guardians: [
        {
          firstName: "Guardian",
          lastName: a.lastName,
          email: `${a.firstName}.${a.lastName}.family@example.com`.toLowerCase(),
          relationship: "mother",
          isPrimary: true,
        },
      ],
      documents: [],
      enrollment,
      membership: null,
    },
  });
  if (!r.ok())
    throw new Error(`add athlete ${a.firstName} ${a.lastName}: ${r.status()} ${await r.text()}`);
  return ((await r.json()) as { athlete: { id: string } }).athlete.id;
}

/**
 * Archive an athlete a test made (`PUT /people/athletes/:id/status`): archiving ends the
 * enrolments, so the team's place is free again (U10 Boys holds 14 of 16 in the seed).
 */
export async function archiveAthlete(page: Page, id: string): Promise<void> {
  const r = await page.request.put(`${API_URL}/people/athletes/${id}/status`, {
    headers: { "Idempotency-Key": `e2e-archive-${randomUUID()}` },
    data: { action: "archive", reason: "E2E test athlete, archived after the test" },
  });
  if (!r.ok()) throw new Error(`archive ${id}: ${r.status()} ${await r.text()}`);
}

/** Archive every active athlete with this (test-made, unique) surname — a cleanup that also
 * works when the test stopped before it learnt the id. */
export async function archiveBySurname(page: Page, surname: string): Promise<void> {
  const r = await page.request.get(`${API_URL}/people/athletes`, {
    params: { q: surname, limit: 20 },
  });
  if (!r.ok()) throw new Error(`athletes "${surname}": ${r.status()} ${await r.text()}`);
  const { items } = (await r.json()) as {
    items: { athlete: { id: string; lastName: string; status: string } }[];
  };
  for (const { athlete } of items)
    if (athlete.lastName === surname && athlete.status !== "archived")
      await archiveAthlete(page, athlete.id);
}
