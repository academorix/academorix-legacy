import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import {
  CompAthleteRow,
  CompGuardianRow,
  CompSquadRow,
  CompTeamRow,
  FixtureRow,
} from "../../../database/entities/entities";
import type { Em } from "../functions/model";
import { getOrm } from "../../../database/orm";

/*
 * Read-model upkeep (subscriptions.ts calls the `apply*` functions) and the internal
 * endpoints other services call: team / athlete / squad backfill (people, structure) and
 * `linkFixtureEvent` (scheduling, after it created the match event for a fixture). expose:
 * false, no auth — the calling service names the tenant, like people's own sync endpoints.
 */

export interface CompTeamSync {
  id: string;
  scopePath: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  seasonId: string | null;
  status: string;
}

export async function applyTeam(em: Em, tenantId: string, t: CompTeamSync) {
  fromPublicId("team", t.id);
  const row = await em.findOne(CompTeamRow, { id: t.id as never }, { filters: { scope: false } });
  const data = {
    scopeId: toPublicId("scope", fromPublicId("team", t.id)) as never,
    scopePath: t.scopePath,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    level: t.level,
    seasonId: t.seasonId,
    status: t.status,
    updatedAt: new Date(),
  };
  if (row) Object.assign(row, data);
  else em.create(CompTeamRow, { id: t.id as never, tenantId: tenantId as never, ...data });
  await em.flush();
}

export async function applyAthlete(
  em: Em,
  tenantId: string,
  x: { id: string; firstName: string; lastName: string; selfUserId?: string | null },
) {
  fromPublicId("athlete", x.id);
  const row = await em.findOne(CompAthleteRow, { id: x.id as never });
  if (row) {
    row.firstName = x.firstName;
    row.lastName = x.lastName;
    if (x.selfUserId !== undefined) row.selfUserId = (x.selfUserId ?? null) as never;
    row.updatedAt = new Date();
  } else
    em.create(CompAthleteRow, {
      id: x.id as never,
      tenantId: tenantId as never,
      firstName: x.firstName,
      lastName: x.lastName,
      selfUserId: (x.selfUserId ?? null) as never,
      updatedAt: new Date(),
    });
  await em.flush();
}

export async function applySquad(
  em: Em,
  tenantId: string,
  s: {
    enrollmentId: string;
    athleteId: string;
    teamId: string;
    jersey?: number | null;
    active: boolean;
  },
) {
  fromPublicId("enrollment", s.enrollmentId);
  const row = await em.findOne(CompSquadRow, { enrollmentId: s.enrollmentId as never });
  if (row) {
    row.active = s.active;
    if (s.jersey !== undefined) row.jersey = s.jersey;
    row.updatedAt = new Date();
  } else
    em.create(CompSquadRow, {
      enrollmentId: s.enrollmentId as never,
      tenantId: tenantId as never,
      athleteId: s.athleteId as never,
      teamId: s.teamId as never,
      jersey: s.jersey ?? null,
      active: s.active,
      updatedAt: new Date(),
    });
  await em.flush();
}

export async function applyGuardian(
  em: Em,
  tenantId: string,
  userId: string,
  athleteId: string,
  linked: boolean,
) {
  const row = await em.findOne(CompGuardianRow, {
    userId: userId as never,
    athleteId: athleteId as never,
  });
  if (linked && !row)
    em.create(CompGuardianRow, {
      userId: userId as never,
      athleteId: athleteId as never,
      tenantId: tenantId as never,
      updatedAt: new Date(),
    });
  if (!linked && row) em.remove(row);
  await em.flush();
}

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const syncTeam = api(
  { expose: false, method: "POST", path: "/internal/competition/teams" },
  async (req: { tenantId: string; team: CompTeamSync }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyTeam(em, req.tenantId, req.team));
      return { ok: true };
    }),
);

/**
 * Scheduling links a fixture to the match event it created for it (from `fixture-changed`),
 * and later the Coach Studio lineup on that event.
 */
export const linkFixtureEvent = api(
  { expose: false, method: "POST", path: "/internal/competition/fixture-events" },
  async (req: {
    tenantId: string;
    fixtureId: string;
    eventId: string;
    lineupId?: string | null;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      fromPublicId("event", req.eventId);
      await inTenant(req.tenantId, async (em) => {
        const f = await em.findOne(FixtureRow, { id: req.fixtureId as never });
        if (!f) throw coded.notFound("competition_fixture_not_found", "fixture not found");
        f.eventId = req.eventId as never;
        if (req.lineupId !== undefined) f.lineupId = req.lineupId;
        await em.flush();
      });
      return { ok: true };
    }),
);
