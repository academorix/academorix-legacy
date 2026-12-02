import { ageOn, orderGuardians } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { loadViewer } from "../../athletes/services/access.service";
import { getOrm } from "../../../database/orm";
import {
  athleteWire,
  enrollmentWire,
  guardianUserWire,
  linkDomain,
  loadBundle,
  teamRefWire,
} from "../../athletes/services/views.service";
import type { FamilyPeopleWire, HouseholdGuardianWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";

/*
 * The family's reads, scoped by guardian links (never by a parameter): my children (their
 * active placements, whether I pay) and my household (everyone linked to any of my children,
 * one row per person — me first, then primaries, then by name). Invoices and payment methods
 * come from commerce.
 */

/** `GET /people/family` — the people half of the family overview. */
export const family = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/family" },
  async (): Promise<FamilyPeopleWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const kids = [...v.childIds];
        const b = await loadBundle(em, kids);
        const now = new Date();
        const children = kids
          .map((id) => b.athletes.get(id))
          .filter((x): x is NonNullable<typeof x> => !!x && x.status !== "archived")
          .sort((x, y) => x.dateOfBirth.localeCompare(y.dateOfBirth))
          .map((x) => ({
            athlete: athleteWire(x),
            age: ageOn(x.dateOfBirth, now),
            enrollments: b.enrollments
              .filter((e) => e.athleteId === x.id && !e.endedOn)
              .map((e) => ({
                ...enrollmentWire(e),
                team: teamRefWire(b.teams.get(e.teamId), e.teamId),
              })),
            isPayer: x.payerUserId === a.userID,
          }));
        const byUser = new Map<string, HouseholdGuardianWire>();
        for (const c of children) {
          const own = b.links.filter((l) => l.athleteId === c.athlete.id);
          const links = orderGuardians(
            own.map((l) =>
              linkDomain(l, b.consents?.get(c.athlete.id), own, c.athlete.dateOfBirth),
            ),
          );
          for (const l of links) {
            const row = byUser.get(l.userId) ?? {
              user: guardianUserWire(b.guardians.get(l.userId), l.userId),
              isYou: l.userId === a.userID,
              children: [],
            };
            row.children.push({
              athleteId: c.athlete.id,
              firstName: c.athlete.firstName,
              relationship: l.relationship,
              isPrimary: l.isPrimary,
              isPayer: b.athletes.get(c.athlete.id)?.payerUserId === l.userId,
              canPickUp: l.canPickUp,
            });
            byUser.set(l.userId, row);
          }
        }
        const guardians = [...byUser.values()].sort(
          (x, y) =>
            Number(y.isYou) - Number(x.isYou) ||
            Number(y.children.some((c) => c.isPrimary)) -
              Number(x.children.some((c) => c.isPrimary)) ||
            x.user.firstName.localeCompare(y.user.firstName),
        );
        return { children, guardians };
      });
    }),
);
