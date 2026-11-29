import { SITE_GROUP_FLOOR } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import type { AuthData } from "../../../../../../lib/auth-data";
import { can, tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { ScopeRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/** A uuid list as one Postgres array literal for `= ANY(?::uuid[])` (the ORM would expand an array). */
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

/*
 * What an academy website may show about the teams and branches the academy chose, one by one,
 * in its site document (plan sites-builder-2026-11-12 §6, review F1). Numbers and enums only:
 * never a team, branch or staff name, an address or any free text written for staff — the site
 * shows the public label the academy typed in the document instead.
 *
 *   siteTeams / siteBranches   internal, no caller: marketing passes the tenant it resolved from
 *                              the website host (never client input) and the chosen refs.
 *   siteChoicesAllowed         internal, as the signed-in editor: which of the refs that member may
 *                              read (review F6), so the editor can't publish what it can't see.
 */

type Availability = "open" | "few" | "full";

export interface SiteTeamFacts {
  ref: string;
  minAge: number | null;
  maxAge: number | null;
  /** The team's plan price (integer minor units) and the plan ref for commerce's period. */
  fee: { amountMinor: number; currency: string; planRef: string } | null;
  availability: Availability | null;
}

export interface SiteBranchFacts {
  ref: string;
  sports: string[];
  location: { lat: number; lng: number } | null;
}

interface TeamInputJson {
  teamId: string;
  capacity: number;
  status: string;
  ageRule: { minAge: number | null; maxAge: number } | null;
  registrationWindow: { capacity: number | null; registered: number; closesAt: string } | null;
  plan: { id: string; price: { amountMinor: number; currency: string } } | null;
}

const refUuid = (kind: "team" | "scope", ref: string): string | null => {
  try {
    return fromPublicId(kind, ref);
  } catch {
    return null;
  }
};

/**
 * The availability word (never a count), from the registration window: none without a window
 * with a capacity, or once it has closed; "few" only for groups of 10 or more (20 % or less
 * left), so a small group's word never tells one child's arrival or departure.
 */
export function availabilityOf(
  w: TeamInputJson["registrationWindow"],
  now: Date,
): Availability | null {
  if (!w || w.capacity === null || w.capacity < SITE_GROUP_FLOOR) return null;
  if (new Date(w.closesAt).getTime() < now.getTime()) return null;
  const left = w.capacity - w.registered;
  if (left <= 0) return "full";
  if (w.capacity >= 10 && left / w.capacity <= 0.2) return "few";
  return "open";
}

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** A team IS a `team` scope node: the same uuid under the two public prefixes. */
const teamScope = (teamRef: string): string | null => {
  const id = refUuid("team", teamRef);
  return id ? toPublicId("scope", id) : null;
};

/** The chosen teams that may appear: active, not archived, at least `SITE_GROUP_FLOOR` places. */
export const siteTeams = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-teams" },
  async (req: { tenantId: string; refs: string[] }): Promise<{ teams: SiteTeamFacts[] }> =>
    guard(async () => {
      const ids = req.refs.slice(0, 50).flatMap((r) => refUuid("team", r) ?? []);
      if (!ids.length) return { teams: [] };
      const now = new Date();
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const tenant = fromPublicId("tenant", req.tenantId);
        const rows = await em.execute<{ input: TeamInputJson }[]>(
          `SELECT input FROM structure_teams WHERE tenant_id = ?::uuid AND team_id = ANY(?::uuid[])`,
          [tenant, pgArray(ids)],
        );
        const nodes = await em.find(ScopeRow, {
          id: { $in: rows.flatMap((r) => teamScope(r.input.teamId) ?? []) } as never,
        });
        const archived = new Set(nodes.filter((n) => n.status === "archived").map((n) => n.id));
        return {
          teams: rows
            .map((r) => r.input)
            .filter(
              (t) =>
                t.status === "active" &&
                !archived.has(teamScope(t.teamId) ?? "") &&
                Number.isInteger(t.capacity) &&
                t.capacity >= SITE_GROUP_FLOOR,
            )
            .map((t) => ({
              ref: t.teamId,
              minAge: t.ageRule?.minAge ?? null,
              maxAge: t.ageRule?.maxAge ?? null,
              fee: t.plan
                ? {
                    amountMinor: t.plan.price.amountMinor,
                    currency: t.plan.price.currency,
                    planRef: t.plan.id,
                  }
                : null,
              availability: availabilityOf(t.registrationWindow, now),
            })),
        };
      });
    }),
);

/** The chosen branches: sports and the map pin (rounded to ~11 m); never a name or address. */
export const siteBranches = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-branches" },
  async (req: { tenantId: string; refs: string[] }): Promise<{ branches: SiteBranchFacts[] }> =>
    guard(async () => {
      const ids = req.refs.slice(0, 50).flatMap((r) => refUuid("scope", r) ?? []);
      if (!ids.length) return { branches: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.execute<
          { scope_id: string; sports: unknown; lat: unknown; lng: unknown }[]
        >(
          `SELECT scope_id::text AS scope_id, profile->'sports' AS sports,
                  profile->'location'->'lat' AS lat, profile->'location'->'lng' AS lng
             FROM structure_nodes
            WHERE tenant_id = ?::uuid AND kind = 'branch' AND scope_id = ANY(?::uuid[])`,
          [fromPublicId("tenant", req.tenantId), pgArray(ids)],
        );
        const live = new Set(
          (
            await em.find(ScopeRow, {
              id: { $in: rows.map((r) => toPublicId("scope", r.scope_id)) } as never,
            })
          )
            .filter((n) => n.status !== "archived")
            .map((n) => n.id),
        );
        return {
          branches: rows.flatMap((r) => {
            const ref = req.refs.find((x) => refUuid("scope", x) === r.scope_id);
            if (!ref || !live.has(ref)) return [];
            const lat = Number(r.lat);
            const lng = Number(r.lng);
            return [
              {
                ref,
                sports: Array.isArray(r.sports)
                  ? r.sports.filter(
                      (s): s is string => typeof s === "string" && /^[a-z_]{2,30}$/.test(s),
                    )
                  : [],
                location:
                  r.lat !== null && r.lng !== null && Number.isFinite(lat) && Number.isFinite(lng)
                    ? { lat: round4(lat), lng: round4(lng) }
                    : null,
              },
            ];
          }),
        };
      });
    }),
);

/**
 * Of the refs (`tea_…` teams, `scp_…` branches), those the signed-in caller may read: teams with
 * `teams.view` at the team's node, branches with `structure.view` at the branch's node. The
 * tenant is the caller's own; another academy's ref is simply not allowed.
 */
export const siteChoicesAllowed = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/site-choices-allowed" },
  async (req: { refs: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller() as AuthData;
      const scopeIds = req.refs.slice(0, 200).flatMap((r) => {
        if (r.startsWith("tea_")) return teamScope(r) ?? [];
        if (r.startsWith("scp_") && refUuid("scope", r)) return [r];
        return [];
      });
      if (!scopeIds.length) return { allowed: [] };
      const nodes = await withTenant(await getOrm(), a, (em) =>
        em.find(ScopeRow, { id: { $in: scopeIds } as never }),
      );
      const allowed = new Set<string>();
      for (const n of nodes) {
        if (n.type === "team" && can(a, "teams.view", n.path))
          allowed.add(toPublicId("team", fromPublicId("scope", n.id)));
        if (n.type === "branch" && can(a, "structure.view", n.path)) allowed.add(n.id);
      }
      return { allowed: req.refs.filter((r) => allowed.has(r)) };
    }),
);
