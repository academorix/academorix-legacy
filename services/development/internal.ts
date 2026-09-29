import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import { guard } from "../lib/errors";
import {
  DevAthleteRow,
  DevEnrollmentRow,
  DevGuardianRow,
  DevMarkRow,
  DevTeamRow,
  DevTenantRow,
} from "./entities";
import type { Em } from "./model";
import { getOrm } from "./orm";

/*
 * Read-model upkeep. The owners' events (subscriptions.ts) call the `apply*` functions; the
 * internal endpoints below (expose: false, no auth — the tenant is named by the calling
 * service, like people's own sync endpoints) let an owner backfill or send what its events
 * don't carry yet (gender, photo consent, a team's season). Never reachable from outside.
 */

export interface DevTeamSync {
  id: string;
  scopePath: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  seasonId: string | null;
  seasonName: string | null;
  seasonStartsOn: string | null;
  status: string;
  /** usr_… of the team's coaches; omitted keeps what is stored. */
  coachUserIds?: string[];
  /** The season's last day; omitted keeps what is stored. */
  seasonEndsOn?: string | null;
}

export interface DevAthleteSync {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  /** male | female; null keeps what is stored. */
  gender?: string | null;
  /** The guardian's effective photo consent; omitted keeps what is stored. */
  photoConsent?: boolean;
  /** The athlete's own login; omitted keeps what is stored. */
  selfUserId?: string | null;
  status?: string;
}

export interface DevEnrollmentSync {
  id: string;
  athleteId: string;
  teamId: string;
  sportKey: string;
  seasonId: string | null;
  startedOn: string;
  endedOn: string | null;
  /** The team node's path; defaults to the team read model's. */
  scopePath?: string | null;
}

const teamScopeId = (teamId: string) => toPublicId("scope", fromPublicId("team", teamId));

/** Tenants this service has seen (global, ids only) — the daily goals job iterates them. */
export async function rememberTenant(em: Em, tenantId: string): Promise<void> {
  await em.execute(
    `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING`,
    [fromPublicId("tenant", tenantId)],
  );
}

export async function applyTeam(em: Em, tenantId: string, t: DevTeamSync) {
  fromPublicId("team", t.id);
  const row = await em.findOne(DevTeamRow, { id: t.id as never }, { filters: { scope: false } });
  const data = {
    scopeId: teamScopeId(t.id) as never,
    scopePath: t.scopePath,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    level: t.level,
    seasonId: t.seasonId,
    seasonName: t.seasonName,
    seasonStartsOn: t.seasonStartsOn,
    status: t.status,
    updatedAt: new Date(),
    ...(t.coachUserIds !== undefined ? { coachUserIds: t.coachUserIds } : {}),
    ...(t.seasonEndsOn !== undefined ? { seasonEndsOn: t.seasonEndsOn } : {}),
  };
  if (row) Object.assign(row, data);
  else
    em.create(DevTeamRow, {
      id: t.id as never,
      tenantId: tenantId as never,
      coachUserIds: [],
      seasonEndsOn: null,
      ...data,
    });
  await rememberTenant(em, tenantId);
  await em.flush();
}

export async function applyAthlete(em: Em, tenantId: string, x: DevAthleteSync) {
  fromPublicId("athlete", x.id);
  const row = await em.findOne(DevAthleteRow, { id: x.id as never });
  if (row) {
    Object.assign(row, {
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      updatedAt: new Date(),
    });
    if (x.gender) row.gender = x.gender;
    if (x.photoConsent !== undefined) row.photoConsent = x.photoConsent;
    if (x.selfUserId !== undefined) row.selfUserId = (x.selfUserId ?? null) as never;
    if (x.status) row.status = x.status;
  } else
    em.create(DevAthleteRow, {
      id: x.id as never,
      tenantId: tenantId as never,
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      gender: x.gender ?? null,
      photoConsent: x.photoConsent ?? false,
      selfUserId: (x.selfUserId ?? null) as never,
      status: x.status ?? "active",
      updatedAt: new Date(),
    });
  await em.flush();
}

export async function applyEnrollment(em: Em, tenantId: string, e: DevEnrollmentSync) {
  fromPublicId("enrollment", e.id);
  const team = await em.findOne(
    DevTeamRow,
    { id: e.teamId as never },
    { filters: { scope: false } },
  );
  const scopePath = e.scopePath ?? team?.scopePath;
  if (!scopePath) throw APIError.failedPrecondition("unknown team: sync the team first");
  const row = await em.findOne(
    DevEnrollmentRow,
    { id: e.id as never },
    { filters: { scope: false } },
  );
  const data = {
    scopeId: teamScopeId(e.teamId) as never,
    scopePath,
    athleteId: e.athleteId as never,
    teamId: e.teamId as never,
    sportKey: e.sportKey,
    seasonId: e.seasonId,
    startedOn: e.startedOn,
    endedOn: e.endedOn,
    updatedAt: new Date(),
  };
  if (row) Object.assign(row, data);
  else em.create(DevEnrollmentRow, { id: e.id as never, tenantId: tenantId as never, ...data });
  await em.flush();
}

export async function endEnrollment(em: Em, enrollmentId: string, endedOn: string) {
  const row = await em.findOne(
    DevEnrollmentRow,
    { id: enrollmentId as never },
    { filters: { scope: false } },
  );
  if (row) {
    row.endedOn = endedOn;
    row.updatedAt = new Date();
    await em.flush();
  }
}

export async function applyGuardian(
  em: Em,
  tenantId: string,
  userId: string,
  athleteId: string,
  linked: boolean,
) {
  const row = await em.findOne(DevGuardianRow, {
    userId: userId as never,
    athleteId: athleteId as never,
  });
  if (linked && !row)
    em.create(DevGuardianRow, {
      userId: userId as never,
      athleteId: athleteId as never,
      tenantId: tenantId as never,
      updatedAt: new Date(),
    });
  if (!linked && row) em.remove(row);
  await em.flush();
}

/** One register's marks: absent ids are misses, everyone else on the roster attended. */
export async function applyRegister(
  em: Em,
  tenantId: string,
  input: { eventId: string; teamId: string; absentAthleteIds: string[]; at: Date },
) {
  const roster = await em.find(
    DevEnrollmentRow,
    { teamId: input.teamId as never, endedOn: null },
    { filters: { scope: false } },
  );
  const absent = new Set(input.absentAthleteIds);
  const ids = new Set([...roster.map((e) => e.athleteId as string), ...absent]);
  for (const athleteId of ids) {
    const row = await em.findOne(DevMarkRow, {
      eventId: input.eventId as never,
      athleteId: athleteId as never,
    });
    if (row) {
      row.attended = !absent.has(athleteId);
      row.at = input.at;
    } else
      em.create(DevMarkRow, {
        eventId: input.eventId as never,
        athleteId: athleteId as never,
        tenantId: tenantId as never,
        attended: !absent.has(athleteId),
        at: input.at,
      });
  }
  await em.flush();
}

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const syncTeam = api(
  { expose: false, method: "POST", path: "/internal/development/teams" },
  async (req: { tenantId: string; team: DevTeamSync }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyTeam(em, req.tenantId, req.team));
      return { ok: true };
    }),
);

export const syncAthlete = api(
  { expose: false, method: "POST", path: "/internal/development/athletes" },
  async (req: { tenantId: string; athlete: DevAthleteSync }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyAthlete(em, req.tenantId, req.athlete));
      return { ok: true };
    }),
);

export const syncEnrollment = api(
  { expose: false, method: "POST", path: "/internal/development/enrollments" },
  async (req: { tenantId: string; enrollment: DevEnrollmentSync }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyEnrollment(em, req.tenantId, req.enrollment));
      return { ok: true };
    }),
);

export const syncGuardian = api(
  { expose: false, method: "POST", path: "/internal/development/guardians" },
  async (req: {
    tenantId: string;
    userId: string;
    athleteId: string;
    linked: boolean;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      fromPublicId("user", req.userId);
      fromPublicId("athlete", req.athleteId);
      await inTenant(req.tenantId, (em) =>
        applyGuardian(em, req.tenantId, req.userId, req.athleteId, req.linked),
      );
      return { ok: true };
    }),
);

export const syncAcademy = api(
  { expose: false, method: "POST", path: "/internal/development/academy" },
  async (req: { tenantId: string; name: string }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, async (em) => {
        const row = await em.findOne(DevTenantRow, { tenantId: req.tenantId as never });
        if (row) {
          row.academyName = req.name;
          row.updatedAt = new Date();
        } else
          em.create(DevTenantRow, {
            tenantId: req.tenantId as never,
            academyName: req.name,
            updatedAt: new Date(),
          });
        await em.flush();
      });
      return { ok: true };
    }),
);
