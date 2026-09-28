import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { attendanceSubmitted } from "../attendance/events";
import { athleteRegistered, enrollmentChanged, guardianLinked } from "../people/events";
import { scopeChanged } from "../tenancy/events";
import { wearableSessionImported } from "../wearables/events";
import {
  applyAthlete,
  applyEnrollment,
  applyGuardian,
  applyRegister,
  endEnrollment,
} from "./internal";
import type { Em } from "./model";
import { applyWearableSession } from "./results";
import { getOrm } from "./orm";

/*
 * development follows its owners' events into its read models. Every handler is an upsert
 * keyed on the owner's ids, so at-least-once redelivery is safe.
 */

const inTenant = async (tenantId: string, fn: (em: Em) => Promise<void>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const _athletes = new Subscription(athleteRegistered, "development-athletes", {
  handler: async (msg) =>
    inTenant(msg.tenantId, async (em) => {
      await applyAthlete(em, msg.tenantId, {
        id: msg.athleteId,
        firstName: msg.athlete.firstName,
        lastName: msg.athlete.lastName,
        dateOfBirth: msg.athlete.dateOfBirth,
      });
      for (const g of msg.guardians)
        await applyGuardian(em, msg.tenantId, g.userId, msg.athleteId, true);
      if (msg.enrollment)
        await applyEnrollment(em, msg.tenantId, {
          id: msg.enrollment.enrollmentId,
          athleteId: msg.athleteId,
          teamId: msg.enrollment.teamId,
          sportKey: msg.enrollment.sportKey,
          seasonId: msg.enrollment.seasonId,
          startedOn: msg.enrollment.startedOn,
          endedOn: null,
          scopePath: msg.scopePath,
        });
    }),
});

export const _enrollments = new Subscription(enrollmentChanged, "development-enrollments", {
  handler: async (msg) =>
    inTenant(msg.tenantId, async (em) => {
      if (msg.kind === "ended") return endEnrollment(em, msg.enrollmentId, msg.on);
      await applyEnrollment(em, msg.tenantId, {
        id: msg.enrollmentId,
        athleteId: msg.athleteId,
        teamId: msg.teamId,
        sportKey: msg.sportKey,
        seasonId: msg.seasonId,
        startedOn: msg.on,
        endedOn: null,
        scopePath: msg.scopePath,
      });
    }),
});

export const _guardians = new Subscription(guardianLinked, "development-guardians", {
  handler: async (msg) =>
    inTenant(msg.tenantId, (em) =>
      applyGuardian(em, msg.tenantId, msg.userId, msg.athleteId, msg.kind === "linked"),
    ),
});

export const _registers = new Subscription(attendanceSubmitted, "development-attendance", {
  handler: async (msg) =>
    inTenant(msg.tenantId, (em) =>
      applyRegister(em, msg.tenantId, {
        eventId: msg.eventId,
        teamId: msg.teamId,
        absentAthleteIds: msg.absentAthleteIds,
        at: new Date(msg.occurredAt),
      }),
    ),
});

/** A scope move rewrites the denormalised scope_path of the team + enrollment read models. */
export const _scopeMoves = new Subscription(scopeChanged, "development-follow-scopes", {
  handler: async (msg) => {
    if (msg.kind !== "moved" || !msg.oldPath) return;
    await inTenant(msg.tenantId, async (em) => {
      for (const t of ["dev_teams", "dev_enrollments"])
        await em.execute(
          `UPDATE ${t} SET scope_path = ?::ltree || subpath(scope_path, nlevel(?::ltree))
            WHERE scope_path <@ ?::ltree`,
          [msg.path, msg.oldPath, msg.oldPath],
        );
    });
  },
});

/** Wearable data → pending card suggestions (coach-approved, pre-fill only). */
export const _wearables = new Subscription(
  wearableSessionImported,
  "development-wearable-suggestions",
  {
    handler: async (msg) =>
      inTenant(msg.tenantId, async (em) => {
        await applyWearableSession(em, msg);
      }),
  },
);
