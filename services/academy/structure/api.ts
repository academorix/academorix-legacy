import { newPublicId, withTenant } from "@academorix/db";
import {
  validateSeason,
  checkSeasonTransition,
  validateRegistrationWindow,
  validateAgeRule,
  registrationState,
  parseId,
  parseIsoDate,
  parseIsoDateTime,
  requireMaxLength,
} from "@academorix/domain";
import type { Id, IsoDate, Iso, WindowScope } from "@academorix/domain";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { api, APIError } from "encore.dev/api";

import { getOrm } from "./orm";
import {
  OrganizationRow,
  RegionRow,
  SeasonRow,
  RegistrationWindowRow,
  AgeRuleRow,
  TeamProfileRow,
  type RegistrationWindow,
  type AgeRule,
} from "./entities";
import { seasonChanged, registrationWindowChanged, ageRuleChanged } from "./events";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { idempotencyStore } from "./cache";
import type {
  OrganizationWire,
  RegionWire,
  SeasonWire,
  RegistrationWindowWire,
  AgeRuleWire,
} from "./wire";
import { seasonStatus } from "./season-status";

/** The domain's view of a stored season (status narrowed from text). */
function seasonView(s: {
  name: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  status: string;
  organizationScopeId: Id<"scope">;
}) {
  return {
    name: s.name,
    startsOn: s.startsOn,
    endsOn: s.endsOn,
    status: seasonStatus(s.status),
    organizationScopeId: s.organizationScopeId,
  };
}

// ============================================================================
// Structure Tree API
// ============================================================================

/**
 * List the tenant's structure tree (organizations → branches → teams).
 */
export const adminStructure = api(
  { expose: true, auth: true, method: "GET", path: "/admin/structure" },
  async (): Promise<{ organizations: OrganizationWire[]; regions: RegionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();

      return withTenant(orm, a, async (em) => {
        const [orgRows, regionRows] = await Promise.all([
          em.find(OrganizationRow, {}),
          em.find(RegionRow, {}),
        ]);

        const canManage = can(a, "structure.edit", null);

        return {
          organizations: orgRows.map((o) => ({
            scopeId: o.scopeId,
            name: o.name,
            isDefault: o.isDefault,
            canManage,
          })),
          regions: regionRows.map((r) => ({
            id: r.id,
            name: r.name,
            currency: r.currency,
            taxRate: r.taxRate,
            countries: r.countries,
            canManage,
          })),
        };
      });
    }),
);

// ============================================================================
// Seasons API
// ============================================================================

/**
 * List all seasons for the tenant.
 */
export const adminSeasons = api(
  { expose: true, auth: true, method: "GET", path: "/admin/seasons" },
  async (): Promise<{ seasons: SeasonWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();

      return withTenant(orm, a, async (em) => {
        const rows = await em.find(SeasonRow, {});
        const canManage = can(a, "structure.edit", null);

        return {
          seasons: rows.map((s) => ({
            id: s.id,
            organizationScopeId: s.organizationScopeId,
            name: s.name,
            status: s.status,
            startsOn: s.startsOn,
            endsOn: s.endsOn,
            ageCutoff: s.ageCutoff,
            canManage,
          })),
        };
      });
    }),
);

/**
 * Create a new season.
 */
export const createSeason = api(
  { expose: true, auth: true, method: "POST", path: "/admin/seasons" },
  async (req: {
    idempotencyKey: string;
    organizationScopeId: string;
    name: string;
    startsOn: IsoDate;
    endsOn: IsoDate;
    ageCutoff: IsoDate;
  }): Promise<SeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);

      const orm = await getOrm();
      const orgScopeId = parseId("scope", req.organizationScopeId);
      requireMaxLength(req.name, 120, "name");
      parseIsoDate(req.startsOn, "startsOn");
      parseIsoDate(req.endsOn, "endsOn");
      parseIsoDate(req.ageCutoff, "ageCutoff");

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "createSeason", key: req.idempotencyKey },
        async () => {
          return withTenant(orm, a, async (em) => {
            // Validate against existing seasons
            const existing = await em.find(SeasonRow, {
              organizationScopeId: orgScopeId,
            });

            const draft = {
              organizationScopeId: orgScopeId,
              name: req.name,
              startsOn: req.startsOn,
              endsOn: req.endsOn,
              ageCutoff: req.ageCutoff,
            };

            const reason = validateSeason(draft, existing.map(seasonView));
            if (reason) throw APIError.invalidArgument(reason);

            const season = em.create(SeasonRow, {
              tenantId: parseId("tenant", a.tenantID),
              id: newPublicId("season"),
              organizationScopeId: orgScopeId,
              name: req.name.trim(),
              status: "upcoming",
              startsOn: req.startsOn,
              endsOn: req.endsOn,
              ageCutoff: req.ageCutoff,
              createdAt: new Date(),
              updatedAt: new Date(),
            });

            await em.flush();

            // Publish event
            await seasonChanged.publish({
              version: 1,
              dedupeKey: `season:${season.id}:${Date.now()}`,
              tenantId: a.tenantID,
              season: {
                id: season.id,
                name: season.name,
                status: season.status,
                startsOn: season.startsOn,
                endsOn: season.endsOn,
              },
              teamIds: [],
              occurredAt: new Date().toISOString() as Iso,
            });

            // Live tables: season created
            const org = await em.findOne(OrganizationRow, { scopeId: orgScopeId });
            const orgPath = org?.scopePath ?? a.grantedPaths[0]?.split(".")[0] ?? "";
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, orgPath, "season", season.id, "create"),
              ),
            );

            return {
              id: season.id,
              organizationScopeId: orgScopeId,
              name: season.name,
              status: season.status,
              startsOn: season.startsOn,
              endsOn: season.endsOn,
              ageCutoff: season.ageCutoff,
              canManage: true,
            };
          });
        },
      );
    }),
);

/**
 * Update a season's status (upcoming → active → closed → archived).
 */
export const updateSeasonStatus = api(
  { expose: true, auth: true, method: "POST", path: "/admin/seasons/:id/status" },
  async (req: { id: string; status: string }): Promise<SeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);

      const orm = await getOrm();
      const seasonId = parseId("season", req.id);

      return withTenant(orm, a, async (em) => {
        const season = await em.findOne(SeasonRow, {
          id: seasonId,
        });

        if (!season) throw APIError.notFound("season not found");

        const allSeasons = await em.find(SeasonRow, {});
        const reason = checkSeasonTransition(
          {
            id: season.id,
            name: season.name,
            status: seasonStatus(season.status),
            organizationScopeId: season.organizationScopeId,
          },
          seasonStatus(req.status),
          allSeasons.map((s) => ({
            id: s.id,
            name: s.name,
            status: seasonStatus(s.status),
            organizationScopeId: s.organizationScopeId,
          })),
        );

        if (reason) throw APIError.failedPrecondition(reason);

        season.status = seasonStatus(req.status);
        season.updatedAt = new Date();
        await em.flush();

        const teams = await em.find(TeamProfileRow, { seasonId: season.id });

        // Publish event
        await seasonChanged.publish({
          version: 1,
          dedupeKey: `season:${season.id}:${Date.now()}`,
          tenantId: a.tenantID,
          season: {
            id: season.id,
            name: season.name,
            status: season.status,
            startsOn: season.startsOn,
            endsOn: season.endsOn,
          },
          teamIds: teams.map((t) => t.teamId),
          occurredAt: new Date().toISOString(),
        });

        // Live tables: season updated
        const org = await em.findOne(OrganizationRow, { scopeId: season.organizationScopeId });
        const orgPath = org?.scopePath ?? a.grantedPaths[0]?.split(".")[0] ?? "";
        await announce(
          recordChanged.publish(recordChange(a.tenantID, orgPath, "season", season.id, "update")),
        );

        return {
          id: season.id,
          organizationScopeId: season.organizationScopeId,
          name: season.name,
          status: season.status,
          startsOn: season.startsOn,
          endsOn: season.endsOn,
          ageCutoff: season.ageCutoff,
          canManage: true,
        };
      });
    }),
);

/**
 * Upsert a registration window for a season.
 */
export const upsertRegistrationWindow = api(
  { expose: true, auth: true, method: "POST", path: "/admin/windows" },
  async (req: {
    idempotencyKey: string;
    id?: string | null;
    seasonId: string;
    teamId?: string | null;
    name: string;
    opensAt: string;
    closesAt: string;
    capacity?: number | null;
    scope?: string;
  }): Promise<RegistrationWindowWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);

      const orm = await getOrm();
      const seasonId = parseId("season", req.seasonId);
      const teamId = req.teamId ? parseId("team", req.teamId) : null;
      requireMaxLength(req.name, 120, "name");
      parseIsoDateTime(req.opensAt, "opensAt");
      parseIsoDateTime(req.closesAt, "closesAt");
      if (req.scope !== undefined && req.scope !== "team" && req.scope !== "season")
        throw APIError.invalidArgument(`unknown window scope "${req.scope}"`);
      if (req.scope === "team" && !teamId)
        throw APIError.invalidArgument("a team window needs a teamId");
      const scope: "team" | "season" = teamId ? "team" : "season";

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "upsertRegistrationWindow", key: req.idempotencyKey },
        async () => {
          return withTenant(orm, a, async (em) => {
            const season = await em.findOne(SeasonRow, { id: seasonId });

            if (!season) throw APIError.notFound("season not found");

            const current = req.id
              ? await em.findOne(RegistrationWindowRow, { id: parseId("window", req.id) })
              : null;
            if (req.id && !current) throw APIError.notFound("registration window not found");

            const windowScope: WindowScope = teamId ? { kind: "team", teamId } : { kind: "season" };
            const draft = {
              name: req.name,
              opensAt: req.opensAt,
              closesAt: req.closesAt,
              capacity: req.capacity ?? null,
              registered: current?.registered ?? 0,
              scope: windowScope,
            };

            const reason = validateRegistrationWindow(draft, {
              status: seasonStatus(season.status),
              endsOn: season.endsOn,
              name: season.name,
            });

            if (reason) throw APIError.invalidArgument(reason);

            let window: RegistrationWindow;

            if (current) {
              window = current;
              Object.assign(window, {
                name: req.name.trim(),
                opensAt: new Date(req.opensAt),
                closesAt: new Date(req.closesAt),
                capacity: req.capacity ?? null,
                scope,
                updatedAt: new Date(),
              });
            } else {
              window = em.create(RegistrationWindowRow, {
                tenantId: parseId("tenant", a.tenantID),
                id: newPublicId("window"),
                seasonId,
                teamId,
                name: req.name.trim(),
                opensAt: new Date(req.opensAt),
                closesAt: new Date(req.closesAt),
                capacity: req.capacity ?? null,
                registered: 0,
                scope,
                createdAt: new Date(),
                updatedAt: new Date(),
              });
            }

            await em.flush();

            const state = registrationState(
              {
                opensAt: window.opensAt.toISOString(),
                closesAt: window.closesAt.toISOString(),
                capacity: window.capacity ?? null,
                registered: window.registered,
              },
              new Date(),
            );

            // The shared event is per team: a season-wide window has no team to patch.
            if (window.teamId) {
              await registrationWindowChanged.publish({
                version: 1,
                dedupeKey: `window:${window.id}:${Date.now()}`,
                tenantId: a.tenantID,
                teamId: window.teamId,
                revision: Date.now(),
                registrationWindow: {
                  id: window.id,
                  name: window.name,
                  capacity: window.capacity ?? null,
                  registered: window.registered,
                  closesAt: window.closesAt.toISOString(),
                },
                occurredAt: new Date().toISOString(),
              });
            }

            // Live tables: registration window created or updated
            const windowOp = current ? "update" : "create";
            const ws = await em.findOne(SeasonRow, { id: window.seasonId });
            const org = ws
              ? await em.findOne(OrganizationRow, { scopeId: ws.organizationScopeId })
              : null;
            const orgPath = org?.scopePath ?? a.grantedPaths[0]?.split(".")[0] ?? "";
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, orgPath, "registration_window", window.id, windowOp),
              ),
            );

            return {
              id: window.id,
              seasonId: window.seasonId,
              teamId: window.teamId ?? null,
              name: window.name,
              opensAt: window.opensAt.toISOString(),
              closesAt: window.closesAt.toISOString(),
              capacity: window.capacity ?? null,
              registered: window.registered,
              scope: window.scope,
              state,
              canManage: true,
              blockedReason: null,
            };
          });
        },
      );
    }),
);

/**
 * Upsert an age rule for a season.
 */
export const upsertAgeRule = api(
  { expose: true, auth: true, method: "POST", path: "/admin/age-rules" },
  async (req: {
    idempotencyKey: string;
    id?: string | null;
    seasonId: string;
    ageGroup: string;
    cutoff: IsoDate;
    minAge?: number | null;
    maxAge: number;
  }): Promise<AgeRuleWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.edit", null);

      const orm = await getOrm();
      const seasonId = parseId("season", req.seasonId);
      requireMaxLength(req.ageGroup, 40, "ageGroup");
      parseIsoDate(req.cutoff, "cutoff");

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "upsertAgeRule", key: req.idempotencyKey },
        async () => {
          return withTenant(orm, a, async (em) => {
            const season = await em.findOne(SeasonRow, { id: seasonId });

            if (!season) throw APIError.notFound("season not found");

            const existing = await em.find(AgeRuleRow, { seasonId });

            const draft = {
              id: req.id ?? undefined,
              ageGroup: req.ageGroup,
              cutoff: req.cutoff,
              minAge: req.minAge ?? null,
              maxAge: req.maxAge,
            };

            const reason = validateAgeRule(draft, existing);
            if (reason) throw APIError.invalidArgument(reason);

            let rule: AgeRule;

            if (req.id) {
              rule = await em.findOneOrFail(AgeRuleRow, { id: parseId("ageRule", req.id) });
              Object.assign(rule, {
                ageGroup: req.ageGroup.trim(),
                cutoff: req.cutoff,
                minAge: req.minAge ?? null,
                maxAge: req.maxAge,
                updatedAt: new Date(),
              });
            } else {
              rule = em.create(AgeRuleRow, {
                tenantId: parseId("tenant", a.tenantID),
                id: newPublicId("ageRule"),
                seasonId,
                ageGroup: req.ageGroup.trim(),
                cutoff: req.cutoff,
                minAge: req.minAge ?? null,
                maxAge: req.maxAge,
                createdAt: new Date(),
                updatedAt: new Date(),
              });
            }

            await em.flush();

            // The shared event is per team: the rule applies to the season's teams in that age group.
            const teams = await em.find(TeamProfileRow, { seasonId });
            const group = rule.ageGroup.toLowerCase();
            for (const team of teams.filter((t) => t.ageGroup.toLowerCase() === group)) {
              await ageRuleChanged.publish({
                version: 1,
                dedupeKey: `age-rule:${rule.id}:${team.teamId}:${Date.now()}`,
                tenantId: a.tenantID,
                teamId: team.teamId,
                revision: Date.now(),
                ageRule: { cutoff: rule.cutoff, minAge: rule.minAge ?? null, maxAge: rule.maxAge },
                occurredAt: new Date().toISOString(),
              });
            }

            // Live tables: age rule created or updated
            const ruleOp = req.id ? "update" : "create";
            const ar = await em.findOne(SeasonRow, { id: seasonId });
            const org = ar
              ? await em.findOne(OrganizationRow, { scopeId: ar.organizationScopeId })
              : null;
            const orgPath = org?.scopePath ?? a.grantedPaths[0]?.split(".")[0] ?? "";
            await announce(
              recordChanged.publish(recordChange(a.tenantID, orgPath, "age_rule", rule.id, ruleOp)),
            );

            return {
              id: rule.id,
              seasonId: rule.seasonId,
              ageGroup: rule.ageGroup,
              cutoff: rule.cutoff,
              minAge: rule.minAge ?? null,
              maxAge: rule.maxAge,
              canManage: true,
            };
          });
        },
      );
    }),
);
