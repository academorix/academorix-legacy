import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";
import { competitions as competition } from "~encore/clients";

import {
  fixtureChanged,
  type FixtureChangedV1,
} from "../../../../../../coaching/competitions/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import {
  medicalStatusChanged,
  type MedicalStatusChangedV1,
} from "../../../../../../care/medical/src/infra/topics";
import {
  athleteRegistered,
  enrollmentChanged,
  guardianLinked,
  type AthleteRegisteredV1,
  type EnrollmentChangedV1,
  type GuardianLinkedV1,
} from "../../../../../../academy/people/src/infra/topics";
import {
  staffChanged,
  teamChanged,
  type StaffChangedV1,
  type TeamChangedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import {
  EventRow,
  PersonLinkRow,
  RosterRow,
  RsvpRow,
  TeamRow,
  type Event,
} from "../../../database/entities/entities";
import { rosterChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { publishSessionChanges } from "../services/publish.service";
import { addEvent, followTeamCoaches } from "../functions/sessions.function";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../../platform/live/src/infra/topics";

/*
 * scheduling follows its owners' events (every handler an idempotent upsert):
 *
 *   tenancy.team-changed       → teams (name, sport, branch, coaches, level; by revision); a
 *                                coach change reaches the team's future sessions (ACA-2202)
 *   tenancy.staff-changed      → person links (user ↔ staff)
 *   people.enrollment-changed  → roster (+ pending RSVPs for upcoming sessions) → roster-changed
 *   people.athlete-registered  → guardian person links
 *   people.guardian-linked     → guardian person links
 *   medical.status-changed     → roster eligibility (clearance expired ⇒ ineligible)
 *   competition.fixture-changed→ the team's `match` event keyed on the fixture, then
 *                                competition.linkFixtureEvent
 *
 * The internal sync endpoints (syncTeam / syncRoster / syncPersonLinks) stay for the dev seed.
 */

const inTenant = async <T>(tenantId: string, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

// --- teams --------------------------------------------------------------------------------------

export async function onTeamChanged(msg: TeamChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const t = msg.team;
  await retryOnConflict(() =>
    inTenant(msg.tenantId, async (em) => {
      const row = await em.findOne(
        TeamRow,
        { id: t.teamId as never },
        { filters: { scope: false } },
      );
      if (row && row.structureRevision > msg.revision) return; // stale redelivery
      const data = {
        scopeId: t.scopeId as never,
        scopePath: t.scopePath,
        name: t.name,
        sportKey: t.sportKey,
        ageGroup: t.ageGroup || null,
        branchScopeId: (t.branch?.scopeId ?? null) as never,
        branchName: t.branch?.name ?? "",
        coachStaffIds: [
          ...t.coaches.filter((c) => c.role === "head_coach"),
          ...t.coaches.filter((c) => c.role !== "head_coach"),
        ].map((c) => c.staffId),
        status: t.status,
        level: t.level,
        coaches: [
          ...t.coaches.filter((c) => c.role === "head_coach"),
          ...t.coaches.filter((c) => c.role !== "head_coach"),
        ].map((c) => ({
          staffId: c.staffId,
          userId: c.userId,
          name: c.name,
          title: c.title,
          role: c.role,
        })),
        structureRevision: msg.revision,
        updatedAt: new Date(),
      };
      const before = row ? [...row.coachStaffIds] : null;
      if (row) em.assign(row, data);
      else em.create(TeamRow, { id: t.teamId as never, tenantId: msg.tenantId as never, ...data });
      // The team's future sessions follow its coaches (ACA-2202); started ones keep theirs.
      const followed = before
        ? await followTeamCoaches(em, t.teamId, before, data.coachStaffIds, new Date())
        : [];
      await em.flush();
      for (const e of followed)
        await announce(
          recordChanged.publish(recordChange(msg.tenantId, e.scopePath, "event", e.id, "update")),
        );
    }),
  );
}

// --- person links -------------------------------------------------------------------------------

async function setLink(
  em: EntityManager,
  tenantId: string,
  userId: string,
  relation: "guardian" | "self" | "staff",
  targetId: string,
  present: boolean,
) {
  const cur = await em.findOne(PersonLinkRow, {
    userId: userId as never,
    relation,
    targetId,
  });
  if (present && !cur)
    em.create(PersonLinkRow, {
      userId: userId as never,
      relation,
      targetId,
      tenantId: tenantId as never,
      updatedAt: new Date(),
    });
  if (!present && cur) em.remove(cur);
  await em.flush();
}

export async function onStaffChanged(msg: StaffChangedV1): Promise<void> {
  if (msg.version !== 1 || !msg.staff.userId) return;
  await inTenant(msg.tenantId, (em) =>
    setLink(em, msg.tenantId, msg.staff.userId!, "staff", msg.staff.staffId, msg.kind === "saved"),
  );
}

export async function onGuardianLinked(msg: GuardianLinkedV1): Promise<void> {
  if (msg.version !== 1) return;
  await inTenant(msg.tenantId, (em) =>
    setLink(em, msg.tenantId, msg.userId, "guardian", msg.athleteId, msg.kind === "linked"),
  );
}

export async function onAthleteRegistered(msg: AthleteRegisteredV1): Promise<void> {
  if (msg.version !== 1) return;
  await inTenant(msg.tenantId, async (em) => {
    for (const g of msg.guardians)
      await setLink(em, msg.tenantId, g.userId, "guardian", msg.athleteId, true);
  });
}

// --- roster ---------------------------------------------------------------------------------------

/** Add / refresh (or remove) one roster member; RSVPs follow for upcoming sessions. */
export async function applyRosterMember(
  tenantId: string,
  teamId: string,
  member: {
    athleteId: string;
    firstName: string;
    lastName: string;
    dateOfBirth: string | null;
    enrollmentId?: string | null;
    jerseyNumber?: number | null;
    position?: string | null;
  },
  present: boolean,
): Promise<"joined" | "left" | "updated" | "unchanged" | "no_team"> {
  const out = await retryOnConflict(() =>
    inTenant(tenantId, async (em) => {
      const team = await em.findOne(
        TeamRow,
        { id: teamId as never },
        { filters: { scope: false } },
      );
      if (!team) return { r: "no_team" as const, team: null };
      const cur = await em.findOne(RosterRow, {
        teamId: teamId as never,
        athleteId: member.athleteId as never,
      });
      const now = new Date();
      const upcoming = await em.find(
        EventRow,
        { teamId: teamId as never, status: "scheduled", startsAt: { $gt: now } },
        { filters: { scope: false } },
      );
      if (!present) {
        if (!cur) return { r: "unchanged" as const, team };
        em.remove(cur);
        for (const e of upcoming)
          await em.nativeDelete(RsvpRow, {
            eventId: e.id as never,
            athleteId: member.athleteId as never,
            status: "pending",
          });
        await em.flush();
        return { r: "left" as const, team };
      }
      if (cur) {
        Object.assign(cur, {
          firstName: member.firstName,
          lastName: member.lastName,
          dateOfBirth: member.dateOfBirth ?? cur.dateOfBirth,
          enrollmentId: member.enrollmentId ?? cur.enrollmentId,
          jerseyNumber: member.jerseyNumber === undefined ? cur.jerseyNumber : member.jerseyNumber,
          position: member.position === undefined ? cur.position : member.position,
          updatedAt: now,
        });
        await em.flush();
        return { r: "updated" as const, team };
      }
      em.create(RosterRow, {
        teamId: teamId as never,
        athleteId: member.athleteId as never,
        tenantId: tenantId as never,
        firstName: member.firstName,
        lastName: member.lastName,
        dateOfBirth: member.dateOfBirth,
        enrollmentId: member.enrollmentId ?? null,
        jerseyNumber: member.jerseyNumber ?? null,
        position: member.position ?? null,
        eligibility: null,
        updatedAt: now,
      });
      for (const e of upcoming) {
        const has = await em.findOne(RsvpRow, {
          eventId: e.id as never,
          athleteId: member.athleteId as never,
        });
        if (!has)
          em.create(RsvpRow, {
            eventId: e.id,
            athleteId: member.athleteId as never,
            tenantId: tenantId as never,
            scopeId: e.scopeId,
            scopePath: e.scopePath,
            status: "pending",
            note: null,
            respondedBy: null,
            respondedAt: null,
            version: 1,
          });
      }
      await em.flush();
      return { r: "joined" as const, team };
    }),
  );
  if (out.team && (out.r === "joined" || out.r === "left"))
    await rosterChanged.publish({
      version: 1,
      dedupeKey: `roster:${teamId}:${member.athleteId}:${out.r}:${member.enrollmentId ?? ""}`,
      tenantId,
      teamId,
      teamName: out.team.name,
      teamPath: out.team.scopePath,
      joined:
        out.r === "joined"
          ? [
              {
                athleteId: member.athleteId,
                firstName: member.firstName,
                lastName: member.lastName,
                dateOfBirth: member.dateOfBirth,
              },
            ]
          : [],
      left: out.r === "left" ? [member.athleteId] : [],
      occurredAt: new Date().toISOString(),
    });
  return out.r;
}

export async function onEnrollmentChanged(msg: EnrollmentChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  if (msg.kind === "started" && !msg.athlete) {
    warn("enrollment-changed without athlete names; roster waits for a newer message", {
      enrollment: msg.enrollmentId,
    });
    return;
  }
  const r = await applyRosterMember(
    msg.tenantId,
    msg.teamId,
    {
      athleteId: msg.athleteId,
      firstName: msg.athlete?.firstName ?? "",
      lastName: msg.athlete?.lastName ?? "",
      dateOfBirth: msg.athlete?.dateOfBirth ?? null,
      enrollmentId: msg.enrollmentId,
      jerseyNumber: msg.jerseyNumber ?? null,
      position: msg.squadRole && msg.squadRole !== "player" ? msg.squadRole : null,
    },
    msg.kind === "started",
  );
  if (r === "no_team") throw new Error(`team ${msg.teamId} not known yet — retry`); // team-changed will land
}

export async function onMedicalStatus(msg: MedicalStatusChangedV1): Promise<void> {
  const eligibility =
    msg.clearance === "valid" ? "eligible" : msg.clearance === "expired" ? "ineligible" : null;
  await inTenant(msg.tenantId, async (em) => {
    for (const r of await em.find(RosterRow, { athleteId: msg.athleteId as never })) {
      r.eligibility = eligibility;
      r.updatedAt = new Date();
    }
    await em.flush();
  });
}

// --- fixtures → match events ----------------------------------------------------------------------

export async function onFixtureChanged(msg: FixtureChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  const start = new Date(msg.startsAt);
  const end = new Date(msg.endsAt);
  const res = await inTenant(msg.tenantId, async (em) => {
    // Pub/sub is at-least-once: two deliveries of one fixture can run at once. Serialise them per
    // fixture (released at commit) so the second sees the first's event instead of inserting again.
    await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
      `scheduling:fixture:${msg.fixtureId}`,
    ]);
    const team = await em.findOne(
      TeamRow,
      { id: msg.teamId as never },
      { filters: { scope: false } },
    );
    if (!team) return null;
    let e: Event | null = await em.findOne(
      EventRow,
      { fixtureId: msg.fixtureId },
      { filters: { scope: false } },
    );
    let change: "created" | "moved" | "cancelled" | null = null;
    let previous: { start: string; end: string } | null = null;
    if (!e) {
      // An unlinked match event of the team that day is reused (as the fixture seed does).
      const day = msg.startsAt.slice(0, 10);
      const sameDay = await em.find(
        EventRow,
        {
          teamId: team.id as never,
          kind: "match",
          fixtureId: null,
          startsAt: { $gte: new Date(`${day}T00:00:00Z`), $lt: new Date(`${day}T23:59:59Z`) },
        },
        { filters: { scope: false } },
      );
      e = sameDay[0] ?? null;
      if (e) {
        e.fixtureId = msg.fixtureId;
        e.homeAway = msg.homeAway;
      }
    }
    if (!e) {
      if (msg.kind === "cancelled" || msg.status === "cancelled")
        return { team, e: null, change, previous };
      // A team with no coach gets no match event yet: `addEvent` refuses it
      // (`scheduling_session_needs_a_coach`, ACA-2202) and the delivery is retried, so the event
      // lands once team-changed gives the team a coach.
      e = await addEvent(em, msg.tenantId, {
        team,
        kind: "match",
        title: msg.title,
        start,
        end,
        resourceIds: [],
        coachStaffIds: [...team.coachStaffIds],
        seriesId: null,
        key: null,
        notes: null,
        venue: msg.venue || "To be confirmed",
        fixtureId: msg.fixtureId,
        homeAway: msg.homeAway,
      });
      change = "created";
    } else {
      const moved =
        e.startsAt.getTime() !== start.getTime() || e.endsAt.getTime() !== end.getTime();
      if (moved) previous = { start: e.startsAt.toISOString(), end: e.endsAt.toISOString() };
      const status =
        msg.status === "cancelled"
          ? "cancelled"
          : msg.status === "completed"
            ? "completed"
            : "scheduled";
      const changed =
        moved ||
        e.status !== status ||
        e.title !== msg.title ||
        e.venue !== (msg.venue || e.venue) ||
        e.homeAway !== msg.homeAway;
      if (changed) {
        if (status === "cancelled" && e.status !== "cancelled") {
          change = "cancelled";
          e.cancelReason = "Fixture cancelled";
        } else if (moved) change = "moved";
        e.startsAt = start;
        e.endsAt = end;
        e.title = msg.title;
        e.venue = msg.venue || e.venue;
        e.homeAway = msg.homeAway;
        e.status = status;
        e.version += 1;
        e.updatedAt = new Date();
      }
    }
    await em.flush();
    return { team, e, change, previous };
  });
  if (!res) throw new Error(`team ${msg.teamId} not known yet — retry`);
  if (!res.e) return;
  if (res.change)
    await publishSessionChanges(msg.tenantId, res.change, [res.e], {
      previous: res.previous ? new Map([[res.e.id, res.previous]]) : undefined,
      reason: res.change === "cancelled" ? "Fixture cancelled" : null,
    });
  if (msg.eventId !== res.e.id)
    await competition.linkFixtureEvent(
      { tenantId: msg.tenantId, fixtureId: msg.fixtureId, eventId: res.e.id },
      { authData: authAs({ tenantID: msg.tenantId, name: "Scheduling" }) },
    );
}

export const _teams = new Subscription(teamChanged, "scheduling-teams", { handler: onTeamChanged });
export const _staff = new Subscription(staffChanged, "scheduling-staff-links", {
  handler: onStaffChanged,
});
export const _guardians = new Subscription(guardianLinked, "scheduling-guardian-links", {
  handler: onGuardianLinked,
});
export const _athletes = new Subscription(athleteRegistered, "scheduling-athletes", {
  handler: onAthleteRegistered,
});
export const _rosters = new Subscription(enrollmentChanged, "scheduling-rosters", {
  handler: onEnrollmentChanged,
});
export const _medical = new Subscription(medicalStatusChanged, "scheduling-eligibility", {
  handler: onMedicalStatus,
});
export const _fixtures = new Subscription(fixtureChanged, "scheduling-fixtures", {
  handler: onFixtureChanged,
});
