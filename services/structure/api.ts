import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  validateSeason,
  checkSeasonTransition,
  validateRegistrationWindow,
  validateAgeRule,
  registrationState,
  parseId,
} from "@academorix/domain";
import type { Id, IsoDate, Iso } from "@academorix/domain";
import { requirePermission, tenantCaller } from "../lib/authz";
import { guard } from "../lib/errors";
import { idempotent } from "../lib/idempotency";
import { api, APIError } from "encore.dev/api";

import { getOrm } from "./orm";
import {
  OrganizationRow,
  BranchRow,
  RegionRow,
  SeasonRow,
  RegistrationWindowRow,
  AgeRuleRow,
} from "./entities";
import { seasonChanged, registrationWindowChanged, ageRuleChanged } from "./events";
import { idempotencyStore } from "./cache";
import type {
  OrganizationWire,
  RegionWire,
  SeasonWire,
  RegistrationWindowWire,
  AgeRuleWire,
} from "./wire";
import { seasonStatus } from "./season-status";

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

        const canManage = requirePermission(a, "structure.edit", null);

        return {
          organizations: orgRows.map((o) => ({
            scopeId: o.scopeId as Id<"scope">,
            name: o.name,
            isDefault: o.isDefault,
            canManage,
          })),
          regions: regionRows.map((r) => ({
            id: r.id as Id<"region">,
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
        const canManage = requirePermission(a, "structure.edit", null);

        return {
          seasons: rows.map((s) => ({
            id: toPublicId("season", s.id) as Id<"season">,
            organizationScopeId: toPublicId("scope", s.organizationScopeId) as Id<"scope">,
            name: s.name,
            status: s.status,
            startsOn: s.startsOn.toISOString().split("T")[0] as IsoDate,
            endsOn: s.endsOn.toISOString().split("T")[0] as IsoDate,
            ageCutoff: s.ageCutoff.toISOString().split("T")[0] as IsoDate,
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

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "createSeason", key: req.idempotencyKey },
        async () => {
          return withTenant(orm, a, async (em) => {
            // Validate against existing seasons
            const existing = await em.find(SeasonRow, {
              organizationScopeId: fromPublicId("scope", orgScopeId),
            });

            const draft = {
              organizationScopeId: req.organizationScopeId,
              name: req.name,
              startsOn: req.startsOn,
              endsOn: req.endsOn,
              ageCutoff: req.ageCutoff,
            };

            const reason = validateSeason(draft, existing);
            if (reason) throw APIError.invalidArgument(reason);

            const seasonId = fromPublicId("season", toPublicId("season", crypto.randomUUID()));
            const season = em.create(SeasonRow, {
              tenantId: fromPublicId("tenant", a.tenantID),
              id: seasonId,
              organizationScopeId: fromPublicId("scope", req.organizationScopeId),
              name: req.name.trim(),
              status: "upcoming",
              startsOn: new Date(req.startsOn),
              endsOn: new Date(req.endsOn),
              ageCutoff: new Date(req.ageCutoff),
              createdAt: new Date(),
              updatedAt: new Date(),
            });

            await em.flush();

            // Publish event
            await seasonChanged.publish({
              version: 1,
              dedupeKey: `season:${season.id}:${Date.now()}`,
              tenantId: a.tenantID as Id<"tenant">,
              revision: 1,
              season: {
                id: toPublicId("season", season.id) as Id<"season">,
                name: season.name,
                status: season.status,
                startsOn: req.startsOn,
                endsOn: req.endsOn,
                organizationScopeId: req.organizationScopeId,
              },
              teamIds: [],
              occurredAt: new Date().toISOString() as Iso,
            });

            return {
              id: toPublicId("season", season.id) as Id<"season">,
              organizationScopeId: req.organizationScopeId,
              name: season.name,
              status: season.status,
              startsOn: req.startsOn,
              endsOn: req.endsOn,
              ageCutoff: req.ageCutoff,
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
          id: fromPublicId("season", seasonId),
        });

        if (!season) throw APIError.notFound("season not found");

        const allSeasons = await em.find(SeasonRow, {});
        const reason = checkSeasonTransition(
          {
            id: req.id,
            name: season.name,
            status: seasonStatus(season.status),
            organizationScopeId: toPublicId("scope", season.organizationScopeId) as Id<"scope">,
          },
          seasonStatus(req.status),
          allSeasons.map((s) => ({
            id: toPublicId("season", s.id) as Id<"season">,
            name: s.name,
            status: seasonStatus(s.status),
            organizationScopeId: toPublicId("scope", s.organizationScopeId) as Id<"scope">,
          })),
        );

        if (reason) throw APIError.failedPrecondition(reason);

        season.status = req.status;
        season.updatedAt = new Date();
        await em.flush();

        // Publish event
        await seasonChanged.publish({
          version: 1,
          dedupeKey: `season:${season.id}:${Date.now()}`,
          tenantId: a.tenantID as Id<"tenant">,
          revision: Date.now(),
          season: {
            id: req.id,
            name: season.name,
            status: season.status,
            startsOn: season.startsOn.toISOString().split("T")[0] as IsoDate,
            endsOn: season.endsOn.toISOString().split("T")[0] as IsoDate,
            organizationScopeId: toPublicId("scope", season.organizationScopeId) as Id<"scope">,
          },
          teamIds: [],
          occurredAt: new Date().toISOString() as Iso,
        });

        return {
          id: req.id,
          organizationScopeId: toPublicId("scope", season.organizationScopeId) as Id<"scope">,
          name: season.name,
          status: season.status,
          startsOn: season.startsOn.toISOString().split("T")[0] as IsoDate,
          endsOn: season.endsOn.toISOString().split("T")[0] as IsoDate,
          ageCutoff: season.ageCutoff.toISOString().split("T")[0] as IsoDate,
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

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "upsertRegistrationWindow", key: req.idempotencyKey },
        async () => {
          return withTenant(orm, a, async (em) => {
            const season = await em.findOne(SeasonRow, {
              id: fromPublicId("season", seasonId),
            });

            if (!season) throw APIError.notFound("season not found");

            const draft = {
              name: req.name,
              opensAt: req.opensAt,
              closesAt: req.closesAt,
              capacity: req.capacity ?? null,
              registered: 0,
              scope: req.scope ?? "season",
            };

            const reason = validateRegistrationWindow(draft, {
              status: seasonStatus(season.status),
              endsOn: season.endsOn.toISOString().split("T")[0],
              name: season.name,
            });

            if (reason) throw APIError.invalidArgument(reason);

            let window: RegistrationWindowRow;
            let created = false;

            if (req.id) {
              window = await em.findOneOrFail(RegistrationWindowRow, {
                id: fromPublicId("window", req.id),
              });
              Object.assign(window, {
                name: req.name.trim(),
                opensAt: new Date(req.opensAt),
                closesAt: new Date(req.closesAt),
                capacity: req.capacity ?? null,
                scope: draft.scope,
                updatedAt: new Date(),
              });
            } else {
              created = true;
              window = em.create(RegistrationWindowRow, {
                tenantId: fromPublicId("tenant", a.tenantID),
                id: fromPublicId("window", crypto.randomUUID()),
                seasonId: fromPublicId("season", req.seasonId),
                teamId: req.teamId ? fromPublicId("team", req.teamId) : null,
                name: req.name.trim(),
                opensAt: new Date(req.opensAt),
                closesAt: new Date(req.closesAt),
                capacity: req.capacity ?? null,
                registered: 0,
                scope: draft.scope,
                createdAt: new Date(),
                updatedAt: new Date(),
              });
            }

            await em.flush();

            const state = registrationState(
              {
                opensAt: window.opensAt.toISOString(),
                closesAt: window.closesAt.toISOString(),
                capacity: window.capacity,
                registered: window.registered,
              },
              new Date(),
            );

            // Publish event
            await registrationWindowChanged.publish({
              version: 1,
              dedupeKey: `window:${window.id}:${Date.now()}`,
              tenantId: a.tenantID as Id<"tenant">,
              revision: Date.now(),
              windowId: toPublicId("window", window.id) as Id<"window">,
              window: {
                id: toPublicId("window", window.id) as Id<"window">,
                seasonId: req.seasonId,
                teamId: req.teamId ?? null,
                name: window.name,
                opensAt: window.opensAt.toISOString() as Iso,
                closesAt: window.closesAt.toISOString() as Iso,
                capacity: window.capacity,
                registered: window.registered,
                scope: window.scope,
              },
              occurredAt: new Date().toISOString() as Iso,
            });

            return {
              id: toPublicId("window", window.id) as Id<"window">,
              seasonId: req.seasonId,
              teamId: req.teamId ?? null,
              name: window.name,
              opensAt: window.opensAt.toISOString() as Iso,
              closesAt: window.closesAt.toISOString() as Iso,
              capacity: window.capacity,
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

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "upsertAgeRule", key: req.idempotencyKey },
        async () => {
          return withTenant(orm, a, async (em) => {
            const season = await em.findOne(SeasonRow, {
              id: fromPublicId("season", seasonId),
            });

            if (!season) throw APIError.notFound("season not found");

            const existing = await em.find(AgeRuleRow, {
              seasonId: fromPublicId("season", seasonId),
            });

            const draft = {
              id: req.id,
              ageGroup: req.ageGroup,
              cutoff: req.cutoff,
              minAge: req.minAge ?? null,
              maxAge: req.maxAge,
            };

            const reason = validateAgeRule(draft, existing);
            if (reason) throw APIError.invalidArgument(reason);

            let rule: AgeRuleRow;
            let created = false;

            if (req.id) {
              rule = await em.findOneOrFail(AgeRuleRow, {
                id: fromPublicId("ageRule", req.id),
              });
              Object.assign(rule, {
                ageGroup: req.ageGroup.trim(),
                cutoff: new Date(req.cutoff),
                minAge: req.minAge ?? null,
                maxAge: req.maxAge,
                updatedAt: new Date(),
              });
            } else {
              created = true;
              rule = em.create(AgeRuleRow, {
                tenantId: fromPublicId("tenant", a.tenantID),
                id: fromPublicId("ageRule", crypto.randomUUID()),
                seasonId: fromPublicId("season", req.seasonId),
                ageGroup: req.ageGroup.trim(),
                cutoff: new Date(req.cutoff),
                minAge: req.minAge ?? null,
                maxAge: req.maxAge,
                createdAt: new Date(),
                updatedAt: new Date(),
              });
            }

            await em.flush();

            // Publish event
            await ageRuleChanged.publish({
              version: 1,
              dedupeKey: `age-rule:${rule.id}:${Date.now()}`,
              tenantId: a.tenantID as Id<"tenant">,
              revision: Date.now(),
              ruleId: toPublicId("ageRule", rule.id) as Id<"ageRule">,
              rule: {
                id: toPublicId("ageRule", rule.id) as Id<"ageRule">,
                seasonId: req.seasonId,
                ageGroup: rule.ageGroup,
                cutoff: rule.cutoff.toISOString().split("T")[0] as IsoDate,
                minAge: rule.minAge,
                maxAge: rule.maxAge,
              },
              occurredAt: new Date().toISOString() as Iso,
            });

            return {
              id: toPublicId("ageRule", rule.id) as Id<"ageRule">,
              seasonId: req.seasonId,
              ageGroup: rule.ageGroup,
              cutoff: rule.cutoff.toISOString().split("T")[0] as IsoDate,
              minAge: rule.minAge,
              maxAge: rule.maxAge,
              canManage: true,
            };
          });
        },
      );
    }),
);
