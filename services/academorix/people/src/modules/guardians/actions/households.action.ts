import type { HouseholdConsentStanding } from "@academorix/api";
import type { CommunicationChannel, ConsentKind, Relationship } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { commerce } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { householdReach, visibleAthletes } from "../../athletes/services/access.service";
import {
  buildHouseholds,
  householdStanding,
  pageHouseholds,
  type HouseholdMember,
} from "../functions/household-grouping.function";
import { getOrm } from "../../../database/orm";
import {
  adminRow,
  consentSummary,
  guardianViews,
  loadBundle,
} from "../../athletes/services/views.service";
import type { AdminHouseholdPageWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";

/*
 * `GET /people/households` — the console's Families page in one read (it used to fetch the
 * athlete list and then every athlete's page). Households are the connected components over
 * guardian ↔ athlete links (`buildHouseholds`, ./household-grouping.ts). Needs `households.view`
 * (owner decisions 2026-10-18, `householdReach`): owner, admin, branch manager, front desk, on
 * the athletes homed in their scope; coaches and `athletes.view`-only roles (finance, medical) are denied. Balances are commerce's (sum of what is still due on payable invoices), fetched
 * best effort: if commerce can't answer, balances are null and the page still loads.
 */

interface HouseholdsRequest {
  q?: Query<"q">;
  branchScopeId?: Query<"branchScopeId">;
  owing?: Query<boolean, "owing">;
  missingConsents?: Query<boolean, "missingConsents">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

export const households = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/households" },
  async (req: HouseholdsRequest): Promise<AdminHouseholdPageWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("families", a.tenantID);
      const reach = householdReach(a);
      if (
        req.limit !== undefined &&
        (!Number.isInteger(req.limit) || req.limit < 1 || req.limit > 100)
      )
        throw coded.invalidArgument("people_limit_is_1_100", "limit is 1–100");
      const orm = await getOrm();
      const members = await withTenant(orm, a, async (em) => {
        const athletes = await visibleAthletes(em, a, reach, {});
        const b = await loadBundle(
          em,
          athletes.map((x) => x.id),
        );
        return athletes.map((x): HouseholdMember => {
          const row = adminRow(b, x.id);
          const consents = consentSummary(b, x.id);
          return {
            athleteId: x.id as HouseholdMember["athleteId"],
            firstName: row.athlete.firstName,
            lastName: row.athlete.lastName,
            age: row.age,
            teams: row.teams.map((t) => t.name),
            status: row.athlete.status as HouseholdMember["status"],
            branches: row.branches as HouseholdMember["branches"],
            balance: null,
            // ACA-2584: who stands behind each answer, never paper counted as the guardian's.
            consents: {
              photo: householdStanding(consents.photo),
              medical: householdStanding(consents.medical),
              transport: householdStanding(consents.transport),
            } satisfies Record<ConsentKind, HouseholdConsentStanding>,
            guardians: guardianViews(b, x.id).map((g) => ({
              userId: g.userId as HouseholdMember["guardians"][number]["userId"],
              name: `${g.user.firstName} ${g.user.lastName}`.trim(),
              email: g.user.email,
              phone: g.user.phone,
              relationship: g.relationship as Relationship,
              isPrimary: g.isPrimary,
              isPayer: g.isPayer,
              communication: {
                channels: g.communication.channels as CommunicationChannel[],
                language: g.communication.language === "ar" ? "ar" : "en",
              },
            })),
          };
        });
      });

      const owed = await balancesOf(members.map((m) => m.athleteId));
      const withBalances = members.map((m) => ({ ...m, balance: owed.get(m.athleteId) ?? null }));
      try {
        const page = pageHouseholds(buildHouseholds(withBalances), {
          ...(req.q ? { q: req.q } : {}),
          ...(req.branchScopeId ? { branchScopeId: req.branchScopeId as never } : {}),
          ...(req.owing ? { owing: true } : {}),
          ...(req.missingConsents ? { missingConsents: true } : {}),
          ...(req.cursor ? { cursor: req.cursor } : {}),
          ...(req.limit !== undefined ? { limit: req.limit } : {}),
        });
        return page as unknown as AdminHouseholdPageWire;
      } catch (e) {
        if (e instanceof RangeError)
          throw coded.invalidArgument("people_invalid_argument", e.message);
        throw e;
      }
    }),
);

async function balancesOf(
  athleteIds: readonly string[],
): Promise<Map<string, { amountMinor: number; currency: string }>> {
  const out = new Map<string, { amountMinor: number; currency: string }>();
  for (let i = 0; i < athleteIds.length; i += 500) {
    try {
      const r = await commerce.athleteBalances({ athleteIds: athleteIds.slice(i, i + 500) });
      for (const b of r.balances)
        out.set(b.athleteId, { amountMinor: b.amountMinor, currency: b.currency });
    } catch (e) {
      warn("households: commerce balances unavailable", { error: String(e) });
      return new Map();
    }
  }
  return out;
}
