import {
  checkRollover,
  isSportEnabled,
  REGISTRY_SPORTS,
  planRollover,
  registrationState,
  rolloverTeamMap,
  validateAgeRule,
  validateRegistrationWindow,
  type Season,
  type SeasonStatus,
  type Team,
  type WindowScope,
  type TeamLevel,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  enrollmentCounts,
  needView,
  read,
  upsertTeam,
  type Idem,
  type SeasonWire,
  type TeamWire,
} from "./console.action";
import { seasonChanged } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import {
  loadRule,
  loadWindow,
  windowScopeLabel,
  type AgeRuleWire,
  type WindowScopeWire,
  type WindowWire,
} from "../services/seasons-store.service";
import { gate } from "./gate";

/*
 * Season rules (console M3): registration windows, age rules and the year-over-year rollover.
 * Reads `structure.view`; writes `structure.edit` (owners / admins). Every write is idempotent
 * and audited; the rollover creates its teams through `upsertTeam` (the existing team writer),
 * so scope nodes are made and `team-changed` keeps flowing to subscribers.
 */

/** `RolloverItem` with plain-string ids (Encore's parser can't see through the brands). */
export interface RolloverItemWire {
  sourceTeamId: string;
  sourceName: string;
  action: "create" | "skip";
  reason: string | null;
  name: string;
  ageGroup: string;
  sportKey: string;
  branchScopeId: string;
  level: string;
  capacity: number;
}
export interface RolloverPreviewItemWire extends RolloverItemWire {
  branchName: string;
  athletes: number;
}

const STATUSES: readonly SeasonStatus[] = ["upcoming", "active", "closed", "archived"];
const LEVELS: readonly TeamLevel[] = ["foundation", "development", "advanced", "elite"];

/** Narrows a stored string to its union without a cast; a value outside it is a data error. */
function oneOf<T extends string>(list: readonly T[], v: string, what: string): T {
  const found = list.find((x) => x === v);
  if (found === undefined) throw APIError.internal(`unexpected ${what} "${v}"`);
  return found;
}

const seasonOf = (s: SeasonWire): Season => ({
  ...s,
  status: oneOf(STATUSES, s.status, "season status"),
});
const teamOf = (t: TeamWire): Team => ({
  ...t,
  sportKey: oneOf(REGISTRY_SPORTS, t.sportKey, "sport"),
  level: oneOf(LEVELS, t.level, "team level"),
});

/** The request's scope as the domain type; a malformed one is the caller's error. */
function windowScopeOf(scope: WindowScopeWire): WindowScope {
  switch (scope.kind) {
    case "season":
      return { kind: "season" };
    case "team":
      fromPublicId("team", scope.teamId);
      return { kind: "team", teamId: scope.teamId };
    case "programme": {
      const key = REGISTRY_SPORTS.find((k) => k === scope.sportKey);
      if (key === undefined)
        throw coded.invalidArgument(
          "tenancy_is_not_registry_sport",
          `"${scope.sportKey}" is not a registry sport`,
        );
      return { kind: "programme", sportKey: key };
    }
    default:
      throw coded.invalidArgument("tenancy_unknown_window_scope", "unknown window scope");
  }
}

const rolloverPlan = async (a: ReturnType<typeof tenantCaller>, fromId: string, toId: string) => {
  fromPublicId("season", fromId);
  fromPublicId("season", toId);
  const x = await read(a, (_em, xInner2) => xInner2);
  const from = x.seasons.find((s) => s.id === fromId);
  const to = x.seasons.find((s) => s.id === toId);
  if (!from || !to) throw coded.notFound("tenancy_season_not_found", "season not found");
  const why = checkRollover(seasonOf(from), seasonOf(to));
  if (why) throw coded.failedPrecondition("tenancy_failed_precondition", why);
  const plan = planRollover(
    x.teams.map(teamOf),
    seasonOf(from),
    seasonOf(to),
    x.teams.filter((t) => t.seasonId === to.id).map(teamOf),
  );
  return { x, from, to, plan };
};

/** `GET /tenancy/rollover/preview` — what rolling `fromSeasonId` into `toSeasonId` would create. */
export const adminRolloverPreview = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/rollover/preview" },
  async (req: {
    fromSeasonId: string;
    toSeasonId: string;
  }): Promise<{
    from: { id: string; name: string };
    to: { id: string; name: string };
    items: RolloverPreviewItemWire[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      needView(a);
      const { x, from, to, plan } = await rolloverPlan(a, req.fromSeasonId, req.toSeasonId);
      const counts = await enrollmentCounts(
        a.tenantID,
        plan.map((p) => p.sourceTeamId),
      );
      return {
        from: { id: from.id, name: from.name },
        to: { id: to.id, name: to.name },
        items: plan.map((item) => ({
          ...item,
          branchName: x.branches.find((b) => b.scopeId === item.branchScopeId)?.name ?? "",
          athletes: counts[item.sourceTeamId] ?? 0,
        })),
      };
    }),
);

/**
 * `POST /tenancy/rollover` — creates next-season teams for the plan's `create` items (or the
 * chosen `teamIds`); a team the target already has is skipped, so a repeat creates nothing.
 */
export const rolloverSeason = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/rollover" },
  async (
    req: Idem & { fromSeasonId: string; toSeasonId: string; teamIds?: string[] },
  ): Promise<{ created: TeamWire[]; skipped: RolloverItemWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      requirePermission(a, "structure.edit", null);
      fromPublicId("season", req.fromSeasonId);
      fromPublicId("season", req.toSeasonId);
      for (const id of req.teamIds ?? []) fromPublicId("team", id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "rolloverSeason",
          key: req.idempotencyKey,
        },
        async () => {
          const { x, from, to, plan } = await rolloverPlan(a, req.fromSeasonId, req.toSeasonId);
          const wanted = req.teamIds ? new Set(req.teamIds) : null;
          if (wanted)
            for (const id of wanted)
              if (!plan.some((p) => p.sourceTeamId === id))
                throw coded.invalidArgument(
                  "tenancy_team_is_not_in_plan",
                  `Team ${id} isn't in the plan`,
                );
          const created: TeamWire[] = [];
          for (const item of plan) {
            if (item.action !== "create" || (wanted && !wanted.has(item.sourceTeamId))) continue;
            created.push(
              await upsertTeam({
                idempotencyKey: `${req.idempotencyKey.slice(0, 64)}:${item.sourceTeamId}`,
                branchScopeId: item.branchScopeId,
                seasonId: to.id,
                name: item.name,
                sportKey: item.sportKey,
                ageGroup: item.ageGroup,
                level: item.level,
                capacity: item.capacity,
                coaches: [],
              }),
            );
          }
          // Step 2 (§11.3): people opens placements for each source team's athletes.
          const teamMap = rolloverTeamMap(
            plan.filter((p) => !wanted || wanted.has(p.sourceTeamId)),
            [...x.teams.filter((t) => t.seasonId === to.id), ...created],
          );
          const counts = await enrollmentCounts(
            a.tenantID,
            teamMap.map((p) => p.fromTeamId),
          );
          const athletes = teamMap.reduce((n, p) => n + (counts[p.fromTeamId] ?? 0), 0);
          if (teamMap.length > 0)
            await seasonChanged.publish({
              version: 1,
              dedupeKey: `season-rollover:${to.id}:${req.idempotencyKey}`,
              tenantId: a.tenantID,
              kind: "rolled_over",
              season: {
                id: to.id,
                name: to.name,
                status: to.status,
                startsOn: to.startsOn,
                endsOn: to.endsOn,
              },
              teamIds: teamMap.map((p) => p.toTeamId),
              rollover: { fromSeasonId: from.id, toSeasonId: to.id, teamMap },
              occurredAt: new Date().toISOString(),
            });
          await recordAudit(a, a.tenantID, {
            action: "season.rolled_over",
            scopePath: x.root.path,
            target: { type: "season", id: to.id, label: to.name },
            changes: [
              { field: "from", after: from.name, class: "public" },
              { field: "teamsCreated", after: created.length, class: "public" },
              { field: "teamsMapped", after: teamMap.length, class: "public" },
              { field: "athletesToMove", after: athletes, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return {
            created,
            skipped: plan.filter(
              (p) => p.action === "skip" || (wanted !== null && !wanted.has(p.sourceTeamId)),
            ),
          };
        },
      );
    }),
);

/** `POST /tenancy/seasons/:seasonId/windows` — create (no `windowId`) or edit a registration window. */
export const upsertRegistrationWindow = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/seasons/:seasonId/windows",
  },
  async (
    req: Idem & {
      seasonId: string;
      windowId?: string;
      name: string;
      opensAt: string;
      closesAt: string;
      capacity: number | null;
      scope: WindowScopeWire;
    },
  ): Promise<WindowWire & { state: string; scopeLabel: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      requirePermission(a, "structure.edit", null);
      const seasonUuid = fromPublicId("season", req.seasonId);
      const windowUuid = req.windowId
        ? fromPublicId("window", req.windowId)
        : fromPublicId("window", newPublicId("window"));
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "upsertRegistrationWindow",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const x = await read(a, (_em, xInner) => xInner);
          const s = x.seasons.find((z) => z.id === req.seasonId);
          if (!s) throw coded.notFound("tenancy_season_not_found", "season not found");
          const scope = windowScopeOf(req.scope);
          if (scope.kind === "team") {
            if (!x.teams.some((t) => t.id === scope.teamId && t.seasonId === s.id))
              throw coded.invalidArgument(
                "tenancy_that_team_is_not_part",
                `That team isn't part of ${s.name}`,
              );
          } else if (scope.kind === "programme") {
            if (!isSportEnabled(scope.sportKey, x.tenantSports))
              throw coded.invalidArgument(
                "tenancy_is_not_enabled",
                `${scope.sportKey} isn't enabled`,
              );
          }
          const saved = await withTenant(await getOrm(), a, async (em) => {
            const tenantUuid = fromPublicId("tenant", a.tenantID);
            const existing = req.windowId
              ? await loadWindow(em, tenantUuid, windowUuid, seasonUuid)
              : null;
            if (req.windowId && !existing)
              throw coded.notFound(
                "tenancy_registration_window_not_found",
                "Registration window not found",
              );
            const draft = {
              name: req.name.trim(),
              opensAt: req.opensAt,
              closesAt: req.closesAt,
              capacity: req.capacity,
              scope,
              registered: existing?.registered ?? 0,
            };
            const why = validateRegistrationWindow(draft, seasonOf(s));
            if (why) {
              if (s.status === "closed" || s.status === "archived")
                throw coded.failedPrecondition("tenancy_failed_precondition", why);
              throw coded.invalidArgument("tenancy_invalid_argument", why);
            }
            await em.execute(
              `INSERT INTO structure_registration_windows
                 (tenant_id, window_id, season_id, name, opens_at, closes_at, capacity, registered, scope, created_at, updated_at)
               VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?::timestamptz, ?::timestamptz, ?, ?, ?::jsonb, now(), now())
               ON CONFLICT (tenant_id, window_id) DO UPDATE SET
                 name = EXCLUDED.name, opens_at = EXCLUDED.opens_at, closes_at = EXCLUDED.closes_at,
                 capacity = EXCLUDED.capacity, scope = EXCLUDED.scope, updated_at = now()`,
              [
                windowUuid,
                seasonUuid,
                draft.name,
                new Date(draft.opensAt).toISOString(),
                new Date(draft.closesAt).toISOString(),
                draft.capacity,
                draft.registered,
                JSON.stringify(scope),
              ],
            );
            return { existing, w: (await loadWindow(em, tenantUuid, windowUuid, seasonUuid))! };
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                x.root.path,
                "registration_window",
                saved.w.id,
                saved.existing ? "update" : "create",
              ),
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "registration_window.saved",
            scopePath: x.root.path,
            target: { type: "season", id: s.id, label: s.name },
            changes: [
              { field: "window", after: saved.w.name, class: "public" },
              { field: "opensAt", after: saved.w.opensAt, class: "public" },
              { field: "closesAt", after: saved.w.closesAt, class: "public" },
              { field: "capacity", after: saved.w.capacity, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return {
            ...saved.w,
            state: registrationState(saved.w, new Date()),
            scopeLabel: windowScopeLabel(saved.w, (tid) => x.teams.find((t) => t.id === tid)?.name),
          };
        },
      );
    }),
);

/** `POST /tenancy/seasons/:seasonId/age-rules` — create (no `ruleId`) or edit an age rule. */
export const upsertAgeRule = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/seasons/:seasonId/age-rules",
  },
  async (
    req: Idem & {
      seasonId: string;
      ruleId?: string;
      ageGroup: string;
      cutoff?: string;
      minAge: number | null;
      maxAge: number;
    },
  ): Promise<AgeRuleWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      requirePermission(a, "structure.edit", null);
      const seasonUuid = fromPublicId("season", req.seasonId);
      const ruleUuid = req.ruleId
        ? fromPublicId("ageRule", req.ruleId)
        : fromPublicId("ageRule", newPublicId("ageRule"));
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "upsertAgeRule",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const x = await read(a, (_em, academy) => academy);
          const s = x.seasons.find((z) => z.id === req.seasonId);
          if (!s) throw coded.notFound("tenancy_season_not_found", "season not found");
          if (s.status === "closed" || s.status === "archived")
            throw coded.failedPrecondition(
              "tenancy_is_its_age_rules_are_fixed",
              `${s.name} is ${s.status} — its age rules are fixed`,
            );
          const saved = await withTenant(await getOrm(), a, async (em) => {
            const tenantUuid = fromPublicId("tenant", a.tenantID);
            const existing = req.ruleId
              ? await loadRule(em, tenantUuid, ruleUuid, seasonUuid)
              : null;
            if (req.ruleId && !existing)
              throw coded.notFound("tenancy_age_rule_not_found", "Age rule not found");
            const draft = {
              ageGroup: req.ageGroup.trim().toUpperCase(),
              cutoff: req.cutoff ?? s.ageCutoff,
              minAge: req.minAge,
              maxAge: req.maxAge,
            };
            const why = validateAgeRule(
              { ...draft, ...(existing ? { id: existing.id } : {}) },
              x.ageRules.filter((r) => r.seasonId === s.id),
            );
            if (why) throw coded.invalidArgument("tenancy_invalid_argument", why);
            await em.execute(
              `INSERT INTO structure_age_rules
                 (tenant_id, rule_id, season_id, age_group, cutoff, min_age, max_age, created_at, updated_at)
               VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?::date, ?, ?, now(), now())
               ON CONFLICT (tenant_id, rule_id) DO UPDATE SET
                 age_group = EXCLUDED.age_group, cutoff = EXCLUDED.cutoff, min_age = EXCLUDED.min_age,
                 max_age = EXCLUDED.max_age, updated_at = now()`,
              [ruleUuid, seasonUuid, draft.ageGroup, draft.cutoff, draft.minAge, draft.maxAge],
            );
            return { existing, r: (await loadRule(em, tenantUuid, ruleUuid, seasonUuid))! };
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                x.root.path,
                "age_rule",
                saved.r.id,
                saved.existing ? "update" : "create",
              ),
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "age_rule.saved",
            scopePath: x.root.path,
            target: { type: "season", id: s.id, label: s.name },
            changes: [
              { field: "ageGroup", after: saved.r.ageGroup, class: "public" },
              { field: "minAge", after: saved.r.minAge, class: "public" },
              { field: "maxAge", after: saved.r.maxAge, class: "public" },
              { field: "cutoff", after: saved.r.cutoff, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return saved.r;
        },
      );
    }),
);
