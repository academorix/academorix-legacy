import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { AthleteRow, EnrollmentRow, TeamRefRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Internal (expose: false), added for person-registry's Academorix ID links: the SHAREABLE view
 * of one athlete at their home academy — name, date of birth, photo ref, sport history. It is an
 * allow-list built field by field; there is deliberately no medical, safeguarding, contact or
 * guardian field on it, and nothing is spread from the row.
 *
 * Cross-tenant by design: the home tenant is a parameter, because the reader is ANOTHER academy.
 * Only person-registry calls it, and only after it has checked an approved link (family consent)
 * and projected the answer down to the granted fields (`projectShared`). Nothing else may call it.
 */

export interface ShareableProfileWire {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  photoUrl: string | null;
  sportHistory: {
    sportKey: string;
    academyName: string;
    team: string | null;
    from: string;
    to: string | null;
  }[];
  certificates: { title: string; issuedOn: string; issuer: string }[];
}

const isoDate = (d: unknown): string =>
  d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);

export const shareableProfile = api(
  { expose: false, method: "POST", path: "/internal/people/shareable-profile" },
  async (req: {
    homeTenantId: string;
    athleteId: string;
    /** The home academy's display name (person-registry resolves it from tenancy). */
    academyName: string;
  }): Promise<ShareableProfileWire> =>
    guard(async () => {
      fromPublicId("tenant", req.homeTenantId);
      fromPublicId("athlete", req.athleteId);
      const orm = await getOrm();
      return withTenant(orm, { tenantID: req.homeTenantId }, async (em) => {
        const a = await em.findOne(
          AthleteRow,
          { id: req.athleteId as never },
          { filters: { scope: false } },
        );
        if (!a) throw coded.notFound("people_athlete_not_found", "athlete not found");
        const enrollments = await em.find(
          EnrollmentRow,
          { athleteId: a.id as never },
          { filters: { scope: false }, orderBy: { startedOn: "desc" } },
        );
        const teams = enrollments.length
          ? await em.find(
              TeamRefRow,
              { id: { $in: enrollments.map((e) => e.teamId) as never[] } },
              { filters: { scope: false } },
            )
          : [];
        const teamName = new Map(teams.map((t) => [t.id as string, t.name]));
        return {
          firstName: a.firstName,
          lastName: a.lastName,
          dateOfBirth: isoDate(a.dateOfBirth),
          photoUrl: a.photoUrl ?? null,
          sportHistory: enrollments.map((e) => ({
            sportKey: e.sportKey,
            academyName: req.academyName,
            team: teamName.get(e.teamId as string) ?? null,
            from: isoDate(e.startedOn),
            to: e.endedOn ? isoDate(e.endedOn) : null,
          })),
          // Certificates aren't modelled at the home academy yet.
          certificates: [],
        };
      });
    }),
);
