import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { athleteRegistered, enrollmentChanged, guardianLinked } from "../people/events";
import { scopeChanged } from "../tenancy/events";
import { applyAthlete, applyGuardian, applySquad } from "./internal";
import type { Em } from "./model";
import { getOrm } from "./orm";

/* competition follows people's events into its squads read model (upserts: redelivery-safe). */

const inTenant = async (tenantId: string, fn: (em: Em) => Promise<void>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const _athletes = new Subscription(athleteRegistered, "competition-athletes", {
  handler: async (msg) =>
    inTenant(msg.tenantId, async (em) => {
      await applyAthlete(em, msg.tenantId, {
        id: msg.athleteId,
        firstName: msg.athlete.firstName,
        lastName: msg.athlete.lastName,
      });
      for (const g of msg.guardians)
        await applyGuardian(em, msg.tenantId, g.userId, msg.athleteId, true);
      if (msg.enrollment)
        await applySquad(em, msg.tenantId, {
          enrollmentId: msg.enrollment.enrollmentId,
          athleteId: msg.athleteId,
          teamId: msg.enrollment.teamId,
          active: true,
        });
    }),
});

export const _enrollments = new Subscription(enrollmentChanged, "competition-squads", {
  handler: async (msg) =>
    inTenant(msg.tenantId, (em) =>
      applySquad(em, msg.tenantId, {
        enrollmentId: msg.enrollmentId,
        athleteId: msg.athleteId,
        teamId: msg.teamId,
        active: msg.kind === "started",
      }),
    ),
});

export const _guardians = new Subscription(guardianLinked, "competition-guardians", {
  handler: async (msg) =>
    inTenant(msg.tenantId, (em) =>
      applyGuardian(em, msg.tenantId, msg.userId, msg.athleteId, msg.kind === "linked"),
    ),
});

export const _scopeMoves = new Subscription(scopeChanged, "competition-follow-scopes", {
  handler: async (msg) => {
    if (msg.kind !== "moved" || !msg.oldPath) return;
    await inTenant(msg.tenantId, async (em) => {
      await em.execute(
        `UPDATE comp_teams SET scope_path = ?::ltree || subpath(scope_path, nlevel(?::ltree))
          WHERE scope_path <@ ?::ltree`,
        [msg.path, msg.oldPath, msg.oldPath],
      );
    });
  },
});
