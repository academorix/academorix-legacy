import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { can, tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { ScopeRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Coaches on an academy website (sites revamp, content contract §4): what the website may know
 * about the staff members an academy chose in a `coaches` section. Only an active staff record
 * with an account appears; never an email, a title, a photo id or any other free text. The first
 * name is the default public label the editor offers; the sports are the registry keys of the
 * active teams the person coaches. Whether the person is shown at all is their own answer
 * ("Show me on the academy website", marketing's `marketing.website.showMe`), which marketing
 * checks: this read only states the facts.
 *
 *   siteStaff                  internal, no caller: marketing passes the tenant it resolved from
 *                              the website host (never client input) and the chosen `stf_…` refs.
 *   siteStaffChoicesAllowed    internal, as the signed-in editor: which refs that member may
 *                              choose (`structure.view` at the academy), like `siteChoicesAllowed`.
 */

/** Refs read per call (a coaches section holds far fewer). */
export const MAX_SITE_STAFF = 50;

export interface SiteStaffFacts {
  ref: string;
  /** usr_… of the person (marketing reads their own answer with it); never sent to the public. */
  userId: string;
  /** The first word of the staff record's name; the editor's default public label. */
  firstName: string;
  /** Sport keys of the active teams they coach, in first-seen order. */
  sports: string[];
}

interface Profile {
  staffId: string;
  userId: string | null;
  name: string;
  status?: string;
}

interface TeamInputJson {
  teamId: string;
  sportKey: string;
  status: string;
  coaches?: { staffId: string; role?: string }[];
}

const SPORT_KEY = /^[a-z_]{2,30}$/;

/** A uuid list as one Postgres array literal for `= ANY(?::uuid[])` (the ORM would expand an array). */
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

/** The first word of a name (pure). */
export const firstNameOf = (name: string): string => name.trim().split(/\s+/)[0] ?? "";

/** A team IS a `team` scope node: the same uuid under the two public prefixes. */
const teamScope = (teamRef: string): string | null => {
  const id = tryFromPublicId("team", teamRef);
  return id ? toPublicId("scope", id) : null;
};

/** `POST /internal/tenancy/site-staff` — the chosen staff that may appear, with their sports. */
export const siteStaff = api(
  { expose: false, method: "POST", path: "/internal/tenancy/site-staff" },
  async (req: { tenantId: string; refs: string[] }): Promise<{ staff: SiteStaffFacts[] }> =>
    guard(async () => {
      const refs = [...new Set(req.refs)].slice(0, MAX_SITE_STAFF);
      const ids = refs.flatMap((r) => tryFromPublicId("staff", r) ?? []);
      if (!ids.length) return { staff: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const tenant = fromPublicId("tenant", req.tenantId);
        const people = await em.execute<{ profile: Profile }[]>(
          `SELECT profile FROM structure_staff WHERE tenant_id = ?::uuid AND staff_id = ANY(?::uuid[])`,
          [tenant, pgArray(ids)],
        );
        const active = people
          .map((r) => r.profile)
          .filter((p) => (p.status ?? "active") === "active" && !!p.userId);
        if (!active.length) return { staff: [] };
        const teams = await em.execute<{ input: TeamInputJson }[]>(
          `SELECT input FROM structure_teams WHERE tenant_id = ?::uuid AND input->>'status' = 'active'`,
          [tenant],
        );
        const nodes = await em.find(ScopeRow, {
          id: { $in: teams.flatMap((t) => teamScope(t.input.teamId) ?? []) } as never,
        });
        const archived = new Set(nodes.filter((n) => n.status === "archived").map((n) => n.id));
        const uuidOf = (ref: string) => tryFromPublicId("staff", ref);
        // Sorted, so the answer never depends on the order Postgres returns the teams in.
        const sportsOf = (staffUuid: string) =>
          [
            ...new Set(
              teams
                .map((t) => t.input)
                .filter(
                  (t) =>
                    !archived.has(teamScope(t.teamId) ?? "") &&
                    (t.coaches ?? []).some((c) => uuidOf(c.staffId) === staffUuid) &&
                    SPORT_KEY.test(t.sportKey),
                )
                .map((t) => t.sportKey),
            ),
          ].sort();
        const byUuid = new Map(active.map((p) => [uuidOf(p.staffId), p]));
        return {
          // The academy's order, as chosen.
          staff: refs.flatMap((ref) => {
            const id = uuidOf(ref);
            const p = id ? byUuid.get(id) : undefined;
            if (!id || !p?.userId) return [];
            return [
              { ref, userId: p.userId, firstName: firstNameOf(p.name), sports: sportsOf(id) },
            ];
          }),
        };
      });
    }),
);

/**
 * Of the `stf_…` refs, those the signed-in editor may choose for the website: active staff of
 * their own academy, with `structure.view` at the academy (the staff list's own permission).
 * Another academy's ref, a leaver or a malformed id is simply not allowed.
 */
export const siteStaffChoicesAllowed = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/tenancy/site-staff-choices-allowed",
  },
  async (req: { refs: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      // At the academy (its root node), not "anywhere": a grant on one branch or team doesn't
      // let the caller pick any staff member for the public site. No root, no answer.
      const root = a.grantedPaths[0]?.split(".")[0] ?? null;
      if (!root || !can(a, "structure.view", root)) return { allowed: [] };
      const ids = [...new Set(req.refs)]
        .slice(0, 200)
        .flatMap((r) => tryFromPublicId("staff", r) ?? []);
      if (!ids.length) return { allowed: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ staff_id: string }[]>(
          `SELECT staff_id::text AS staff_id FROM structure_staff
            WHERE tenant_id = ?::uuid AND staff_id = ANY(?::uuid[])
              AND coalesce(profile->>'status', 'active') = 'active'`,
          [fromPublicId("tenant", a.tenantID), pgArray(ids)],
        ),
      );
      const ok = new Set(rows.map((r) => toPublicId("staff", r.staff_id)));
      return { allowed: req.refs.filter((r) => ok.has(r)) };
    }),
);

/** A team's coach as the Website editor's Results panel shows it ("enters the score"). */
export interface TeamCoachFacts {
  teamRef: string;
  staffId: string;
  /** usr_… (the console draws their approved official photo with it). */
  userId: string;
  /** The staff record's name as the academy keeps it (console staff only, never public). */
  name: string;
}

/**
 * `POST /internal/tenancy/team-coaches` — the first active coach of each team with an account,
 * the head coach first (canvas EditorResults "On the team's page": who enters the score after each
 * match). Internal, no caller: the calling service passes the tenant from its own caller's session
 * and team refs it already read. Never sent to the public site.
 */
export const teamCoaches = api(
  { expose: false, method: "POST", path: "/internal/tenancy/team-coaches" },
  async (req: { tenantId: string; teamRefs: string[] }): Promise<{ coaches: TeamCoachFacts[] }> =>
    guard(async () => {
      const ids = [...new Set(req.teamRefs)]
        .slice(0, 200)
        .flatMap((r) => tryFromPublicId("team", r) ?? []);
      if (!ids.length) return { coaches: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const tenant = fromPublicId("tenant", req.tenantId);
        const teams = await em.execute<{ input: TeamInputJson }[]>(
          `SELECT input FROM structure_teams WHERE tenant_id = ?::uuid AND team_id = ANY(?::uuid[])`,
          [tenant, pgArray(ids)],
        );
        const staffIds = [
          ...new Set(
            teams.flatMap((t) =>
              (t.input.coaches ?? []).flatMap((c) => tryFromPublicId("staff", c.staffId) ?? []),
            ),
          ),
        ];
        if (!staffIds.length) return { coaches: [] };
        const people = await em.execute<{ profile: Profile }[]>(
          `SELECT profile FROM structure_staff WHERE tenant_id = ?::uuid AND staff_id = ANY(?::uuid[])`,
          [tenant, pgArray(staffIds)],
        );
        const byUuid = new Map(
          people
            .map((r) => r.profile)
            .filter((p) => (p.status ?? "active") === "active" && !!p.userId)
            .map((p) => [tryFromPublicId("staff", p.staffId), p]),
        );
        const head = (r?: string) => (r === "head_coach" ? 0 : 1);
        return {
          coaches: teams.flatMap(({ input: t }) => {
            const p = [...(t.coaches ?? [])]
              .sort((x, y) => head(x.role) - head(y.role))
              .map((c) => byUuid.get(tryFromPublicId("staff", c.staffId) ?? ""))
              .find((x) => !!x);
            return p?.userId
              ? [{ teamRef: t.teamId, staffId: p.staffId, userId: p.userId, name: p.name }]
              : [];
          }),
        };
      });
    }),
);
