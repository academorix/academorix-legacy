import {
  businessTypeTerms,
  checkSeasonTransition,
  activeAttributes,
  checkSportDisable,
  nextSeasonStatuses,
  normalizeActiveAttributeKeys,
  registrationState,
  normalizeTerminologyOverrides,
  likePattern,
  parseSearchRequest,
  REGISTRY_SPORTS,
  sport,
  terminology as sportTerminology,
  validateBillingRegion,
  validateBranch,
  validateSeason,
  validateActiveAttributeKeys,
  validateTerminologyOverrides,
  staffPhotoStatus,
  type SeasonStatus,
  type StaffPhotoStatus,
  type SportKey,
  type TenantSport,
  type Terminology,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { config, iam, identity, people, safety, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { memberAvatarMap, type MemberAvatar } from "#lib/member-avatars";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { admitSuspendedRegisterRead, SUSPENDED_REGISTER_READS_FLAG } from "#lib/read-only";
import { blockedAudit, requireStaffCleared } from "#lib/staff-clearance";
import { holdsStaffRole } from "#lib/staff-role";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  ScopeConfigRow,
  ScopeRow,
  TenantRow,
  type Scope,
} from "../../../database/entities/entities";
import type { ScopeNodeWire } from "#lib/contracts/tenancy";
import { getOrm } from "../../../database/orm";
import { teamNameOnCreate } from "./naming-rules";
import {
  loadSeasonRules,
  seasonRegistration,
  windowScopeLabel,
  type AgeRuleWire,
  type WindowWire,
} from "../services/seasons-store.service";
import { publishStaff } from "./structure.action";
import { activateNode, publishScope, saveNode } from "../services/tree.service";
import { driveProvision, startProvisionIn } from "../services/workflows.service";
import { gate } from "./gate";
import { callerName } from "./caller-name";

/*
 * The console's structure screens (BE-2, 2026-09-30): Structure, Seasons, Sports, Regions,
 * Teams, Staff, and the coach's teams. Reads assemble the scope tree (scopes), the structure
 * rows (structure_seasons / _teams / _staff), the profiles added for these screens
 * (structure_regions, structure_nodes) and live counts from people (active enrollments) and
 * scheduling (next session). Reads: `structure.view` (any console role); writes:
 * `structure.edit` (owners / admins). Every write is idempotent and audited, and goes through
 * the existing structure writers so team- / season-changed keep flowing to subscribers.
 *
 * Pilot sizing: an academy that has not saved a commercial region gets one derived from its
 * country and reporting currency; a tree without an `organization` level uses the root as the
 * default organization. Registration windows / age rules per season live in
 * structure_registration_windows / structure_age_rules (seasons-store.ts; written by
 * seasons-rules.ts).
 */

export type Caller = AuthData & { tenantID: string };
export type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

// --- wire ------------------------------------------------------------------------------------------

export interface RegionWire {
  id: string;
  name: string;
  currency: string;
  locale: string;
  timezone: string;
  taxBps: number;
  countries: string[];
}
export interface OrganizationWire {
  scopeId: string;
  name: string;
  isDefault: boolean;
  brandColor: string | null;
}
export interface BranchWire {
  scopeId: string;
  organizationScopeId: string;
  regionId: string;
  name: string;
  address: string;
  city: string;
  sports: string[];
  capacity: number | null;
  facilities: string[];
  location: { lat: number; lng: number } | null;
}
export interface SeasonWire {
  id: string;
  organizationScopeId: string;
  name: string;
  status: string;
  startsOn: string;
  endsOn: string;
  ageCutoff: string;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
}
export interface TeamWire {
  id: string;
  scopeId: string;
  scopePath: string;
  branchScopeId: string;
  seasonId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  status: "active" | "archived";
}
export interface StructureTerminologyWire {
  organization: string;
  branch: string;
  branches: string;
  team: string;
  teams: string;
  athlete: string;
  athletes: string;
  coach: string;
  season: string;
}
export interface TerminologyWire {
  event: string;
  events: string;
  training: string;
  venue: string;
  score: string;
  mvp: string;
  squad: string;
  position: string;
}

export interface StaffWire {
  id: string;
  userId: string;
  displayName: string;
  title: string;
  avatarUrl: string | null;
  /**
   * Deprecated (2026-11-14): always null. The old admin-set profile photo is no longer shown; a
   * staff member's official photo is signed per read by `GET /tenancy/staff/photos/links`.
   */
  photoFileId: string | null;
  sports: string[];
}

// --- the loaded academy ------------------------------------------------------------------------------

interface SeasonProfile {
  id: string;
  name: string;
  status: string;
  startsOn: string;
  endsOn: string;
  organizationScopeId?: string;
  ageCutoff?: string;
}
interface TeamInputRow {
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  status: "active" | "archived";
  seasonId: string | null;
  ageRule: unknown;
  registrationWindow: unknown;
  plan: unknown;
  coaches: { staffId: string; role: "head_coach" | "coach" | "assistant" }[];
}
interface StaffProfile {
  staffId: string;
  userId: string | null;
  name: string;
  title: string;
  email: string | null;
  office: boolean;
  status: "active" | "left";
  /**
   * The retired admin-set photo (a `profile_photo` file), kept for history and never shown since
   * staff official photos (2026-11-14, `staff_official_photos`).
   */
  photoFileId?: string | null;
}

export interface Academy {
  tenant: {
    id: string;
    name: string;
    businessType: string;
    reportingCurrency: string;
    country: string;
  };
  tenantSports: TenantSport[];
  labels: Record<string, { label?: string; pluralLabel?: string }>;
  nodes: Scope[];
  root: Scope;
  organizations: OrganizationWire[];
  regions: RegionWire[];
  /** False while `regions` is the one derived from the tenant (no commercial region saved yet). */
  regionsSaved: boolean;
  branches: (BranchWire & { path: string })[];
  seasons: SeasonWire[];
  windows: WindowWire[];
  ageRules: AgeRuleWire[];
  teams: (TeamWire & { coaches: TeamInputRow["coaches"]; input: TeamInputRow })[];
  staff: StaffProfile[];
}

const COUNTRY_REGION: Record<string, Omit<RegionWire, "id" | "currency">> = {
  AE: { name: "UAE", locale: "en-AE", timezone: "Asia/Dubai", taxBps: 500, countries: ["AE"] },
  SA: {
    name: "Saudi Arabia",
    locale: "ar-SA",
    timezone: "Asia/Riyadh",
    taxBps: 1500,
    countries: ["SA"],
  },
  BH: {
    name: "Bahrain",
    locale: "en-BH",
    timezone: "Asia/Bahrain",
    taxBps: 1000,
    countries: ["BH"],
  },
};

/** The default zone for an academy's country (its regions override it). */
export const countryTimezone = (country: string | null | undefined): string =>
  (COUNTRY_REGION[country ?? "AE"] ?? COUNTRY_REGION.AE!).timezone;

const TITLE_KEY: Record<string, string> = {
  "Head coach": "head_coach",
  Coach: "coach",
  "Assistant coach": "assistant_coach",
  "Front desk": "front_desk",
  Admin: "admin",
};
/** A stored staff title as its key (`head_coach`, `coach` …); unknown labels read as `coach`. */
export const staffTitle = (t: string) => TITLE_KEY[t] ?? (t in TITLE_LABEL ? t : "coach");
const TITLE_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(TITLE_KEY).map(([label, key]) => [key, label]),
);

const nearest = (nodes: readonly Scope[], path: string, type: string): Scope | null =>
  nodes
    .filter(
      (n) =>
        n.type === type &&
        n.status !== "archived" &&
        (path === n.path || path.startsWith(`${n.path}.`)),
    )
    .sort((a, b) => b.path.length - a.path.length)[0] ?? null;

export async function loadAcademy(em: EntityManager, tenantId: string): Promise<Academy> {
  const t = await em.findOne(TenantRow, { id: tenantId as never });
  if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
  const nodes = await em.find(ScopeRow, {}, { orderBy: { createdAt: "asc" } });
  const root = nodes.find((n) => n.parentId == null);
  if (!root) throw coded.notFound("tenancy_academy_not_found", "academy not found");
  const cfg = await em.findOne(ScopeConfigRow, {});
  const profiles = new Map(
    (
      await em.execute<{ scope_id: string; kind: string; profile: Record<string, unknown> }[]>(
        `SELECT scope_id::text AS scope_id, kind, profile FROM structure_nodes WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", tenantId)],
      )
    ).map((r) => [toPublicId("scope", r.scope_id), r.profile]),
  );

  const orgNodes = nodes.filter((n) => n.type === "organization" && n.status !== "archived");
  const organizations: OrganizationWire[] = (orgNodes.length ? orgNodes : [root]).map((n, i) => {
    const p = profiles.get(n.id as never) as
      | { isDefault?: boolean; brandColor?: string | null }
      | undefined;
    return {
      scopeId: n.id,
      name: n.name,
      isDefault: p?.isDefault ?? i === 0,
      brandColor: p?.brandColor ?? null,
    };
  });
  if (!organizations.some((o) => o.isDefault)) organizations[0]!.isDefault = true;
  const defaultOrg = organizations.find((o) => o.isDefault)!;
  const orgOf = (path: string) =>
    (orgNodes.length ? nearest(nodes, path, "organization")?.id : null) ?? defaultOrg.scopeId;

  let regions = (
    await em.execute<{ region_id: string; profile: Omit<RegionWire, "id"> }[]>(
      `SELECT region_id::text AS region_id, profile FROM structure_regions WHERE tenant_id = ?::uuid ORDER BY updated_at, region_id`,
      [fromPublicId("tenant", tenantId)],
    )
  ).map((r) => ({ ...r.profile, id: toPublicId("region", r.region_id) }));
  const regionsSaved = regions.length > 0;
  if (!regionsSaved) {
    const base = COUNTRY_REGION[t.country ?? "AE"] ?? COUNTRY_REGION.AE!;
    regions = [
      {
        ...base,
        id: toPublicId("region", fromPublicId("tenant", t.id)),
        currency: t.reportingCurrency,
        locale: t.defaultLocale ? `${t.defaultLocale}-${t.country ?? "AE"}` : base.locale,
      },
    ];
  }
  const tenantSports = (t.sports ?? []) as TenantSport[];
  const enabledSports = tenantSports.filter((s) => s.enabled).map((s) => s.sportKey as string);

  const branches = nodes
    .filter((n) => n.type === "branch" && n.status !== "archived")
    .map((n) => {
      const p = (profiles.get(n.id as never) ?? {}) as Partial<BranchWire>;
      return {
        scopeId: n.id,
        path: n.path,
        organizationScopeId: orgOf(n.path),
        regionId:
          p.regionId && regions.some((r) => r.id === p.regionId) ? p.regionId : regions[0]!.id,
        name: n.name,
        address: p.address ?? "",
        city: p.city ?? "",
        sports: p.sports ?? enabledSports,
        capacity: p.capacity ?? null,
        facilities: p.facilities ?? [],
        location: p.location ?? null,
      };
    });

  const { windows, ageRules } = await loadSeasonRules(em, fromPublicId("tenant", tenantId));
  const seasons = (
    await em.execute<{ profile: SeasonProfile }[]>(
      `SELECT profile FROM structure_seasons WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    )
  ).map(({ profile: s }): SeasonWire => {
    const own = windows.filter((w) => w.seasonId === s.id);
    return {
      id: s.id,
      organizationScopeId: s.organizationScopeId ?? defaultOrg.scopeId,
      name: s.name,
      status: s.status,
      startsOn: s.startsOn,
      endsOn: s.endsOn,
      ageCutoff: s.ageCutoff ?? `${s.startsOn.slice(0, 4)}-12-31`,
      registrationOpensAt: own.map((w) => w.opensAt).sort()[0] ?? null,
      registrationClosesAt:
        own
          .map((w) => w.closesAt)
          .sort()
          .reverse()[0] ?? null,
    };
  });

  const teams = (
    await em.execute<{ input: TeamInputRow }[]>(
      `SELECT input FROM structure_teams WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    )
  ).flatMap(({ input }) => {
    const scopeId = toPublicId("scope", fromPublicId("team", input.teamId));
    const node = nodes.find((n) => n.id === scopeId);
    if (!node) return [];
    const branch = nearest(nodes, node.path, "branch");
    return [
      {
        id: input.teamId,
        scopeId,
        scopePath: node.path,
        branchScopeId: branch?.id ?? root.id,
        seasonId: input.seasonId ?? "",
        name: input.name,
        sportKey: input.sportKey,
        ageGroup: input.ageGroup,
        level: input.level,
        capacity: input.capacity,
        status: node.status === "archived" ? ("archived" as const) : input.status,
        coaches: input.coaches,
        input,
      },
    ];
  });

  const staff = (
    await em.execute<{ profile: StaffProfile }[]>(
      `SELECT profile FROM structure_staff WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    )
  ).map((r) => r.profile);

  return {
    tenant: {
      id: t.id,
      name: t.name,
      businessType: t.businessType,
      reportingCurrency: t.reportingCurrency,
      country: t.country ?? "AE",
    },
    tenantSports,
    labels: (cfg?.labels ?? {}) as Academy["labels"],
    nodes,
    root,
    organizations,
    regions,
    regionsSaved,
    branches,
    seasons,
    windows,
    ageRules,
    teams,
    staff,
  };
}

export const read = async <T>(a: Caller, fn: (em: EntityManager, x: Academy) => Promise<T> | T) =>
  withTenant(await getOrm(), a, async (em) => fn(em, await loadAcademy(em, a.tenantID)));

export async function enrollmentCounts(tenantId: string, teamIds: string[]) {
  if (teamIds.length === 0) return {} as Record<string, number>;
  try {
    return (await people.teamEnrollmentCounts({ tenantId, teamIds })).counts;
  } catch {
    return {} as Record<string, number>;
  }
}

const stripTeam = ({ coaches: _c, input: _i, ...t }: Academy["teams"][number]): TeamWire => t;
const stripBranch = ({ path: _p, ...b }: Academy["branches"][number]): BranchWire => b;
const teamRef = (t: TeamWire) => ({
  id: t.id,
  name: t.name,
  sportKey: t.sportKey,
  ageGroup: t.ageGroup,
  level: t.level,
});
const liveSeasonIds = (x: Academy) =>
  new Set(
    x.seasons.filter((s) => s.status === "active" || s.status === "upcoming").map((s) => s.id),
  );
const activeSeasonIds = (x: Academy) =>
  new Set(x.seasons.filter((s) => s.status === "active").map((s) => s.id));
const headCoachName = (x: Academy, t: Academy["teams"][number]) => {
  const c = t.coaches.find((k) => k.role === "head_coach") ?? t.coaches[0];
  return c ? (x.staff.find((s) => s.staffId === c.staffId)?.name ?? null) : null;
};
export const canManage = (a: Caller) => can(a, "structure.edit", null);
export const needView = (a: Caller) => requirePermission(a, "structure.view", null);

// --- structure -------------------------------------------------------------------------------------

function levelTerms(x: Academy) {
  const base = businessTypeTerms(x.tenant.businessType);
  const l = x.labels;
  return {
    ...base,
    organization: l.organization?.label ?? base.organization,
    branch: l.branch?.label ?? base.branch,
    branches: l.branch?.pluralLabel ?? l.branch?.label ?? base.branches,
    team: l.team?.label ?? base.team,
    teams: l.team?.pluralLabel ?? l.team?.label ?? base.teams,
  };
}

/** `GET /tenancy/structure` — organizations → branches → teams with counts. */
export const adminStructure = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/structure" },
  async (): Promise<{
    tenant: { id: string; name: string; businessType: string; reportingCurrency: string };
    terminology: StructureTerminologyWire;
    regions: (RegionWire & { branchCount: number })[];
    organizations: {
      organization: OrganizationWire;
      path: string;
      activeSeason: { id: string; name: string } | null;
      branchCount: number;
      teamCount: number;
      athleteCount: number;
      branches: {
        branch: BranchWire;
        path: string;
        region: RegionWire;
        teamCount: number;
        athleteCount: number;
        teams: {
          team: TeamWire;
          seasonName: string;
          athleteCount: number;
          headCoach: string | null;
        }[];
      }[];
    }[];
    canManage: boolean;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("structure", a.tenantID);
      needView(a);
      const x = await read(a, (_em, academy) => academy);
      const counts = await enrollmentCounts(
        a.tenantID,
        x.teams.map((t) => t.id),
      );
      const live = liveSeasonIds(x);
      const active = activeSeasonIds(x);
      const seasonName = (id: string) => x.seasons.find((s) => s.id === id)?.name ?? "";
      const nodePath = (id: string) => x.nodes.find((n) => n.id === id)?.path ?? "";
      const organizations = x.organizations
        .slice()
        .sort((p, q) => Number(q.isDefault) - Number(p.isDefault) || p.name.localeCompare(q.name))
        .map((o) => {
          const branches = x.branches
            .filter((b) => b.organizationScopeId === o.scopeId)
            .sort((p, q) => p.name.localeCompare(q.name))
            .map((b) => {
              const teams = x.teams
                .filter(
                  (t) => t.branchScopeId === b.scopeId && (live.has(t.seasonId) || !t.seasonId),
                )
                .sort((p, q) => p.name.localeCompare(q.name))
                .map((t) => ({
                  team: stripTeam(t),
                  seasonName: seasonName(t.seasonId),
                  athleteCount: counts[t.id] ?? 0,
                  headCoach: headCoachName(x, t),
                }));
              const current = teams.filter((t) => active.has(t.team.seasonId) || !t.team.seasonId);
              return {
                branch: stripBranch(b),
                path: b.path,
                region: x.regions.find((r) => r.id === b.regionId)!,
                teamCount: current.length,
                athleteCount: current.reduce((n, t) => n + t.athleteCount, 0),
                teams,
              };
            });
          const activeSeason = x.seasons.find(
            (s) => s.organizationScopeId === o.scopeId && s.status === "active",
          );
          return {
            organization: o,
            path: nodePath(o.scopeId),
            activeSeason: activeSeason ? { id: activeSeason.id, name: activeSeason.name } : null,
            branchCount: branches.length,
            teamCount: branches.reduce((n, b) => n + b.teamCount, 0),
            athleteCount: branches.reduce((n, b) => n + b.athleteCount, 0),
            branches,
          };
        });
      return {
        tenant: x.tenant,
        terminology: levelTerms(x),
        regions: x.regions.map((r) => ({
          ...r,
          branchCount: x.branches.filter((b) => b.regionId === r.id).length,
        })),
        organizations,
        canManage: canManage(a),
      };
    }),
);

// --- seasons ---------------------------------------------------------------------------------------

export interface AdminSeasonRowWire {
  season: SeasonWire;
  organizationName: string;
  teamCount: number;
  athleteCount: number;
  windowCount: number;
  registration: string | null;
  transitions: { to: string; blockedReason: string | null }[];
}

function seasonRow(x: Academy, s: SeasonWire, counts: Record<string, number>): AdminSeasonRowWire {
  const teams = x.teams.filter((t) => t.seasonId === s.id);
  return {
    season: s,
    organizationName: x.organizations.find((o) => o.scopeId === s.organizationScopeId)?.name ?? "",
    teamCount: teams.length,
    athleteCount: teams.reduce((n, t) => n + (counts[t.id] ?? 0), 0),
    windowCount: x.windows.filter((w) => w.seasonId === s.id).length,
    registration: seasonRegistration(
      x.windows.filter((w) => w.seasonId === s.id),
      new Date(),
    ),
    transitions: nextSeasonStatuses(s.status as SeasonStatus).map((to) => ({
      to,
      blockedReason: checkSeasonTransition(s as never, to, x.seasons as never),
    })),
  };
}

const ORDER: Record<string, number> = { active: 0, upcoming: 1, closed: 2, archived: 3 };

/** `GET /tenancy/seasons` */
export const adminSeasons = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/seasons" },
  async (): Promise<{
    seasons: AdminSeasonRowWire[];
    organizations: { scopeId: string; name: string; isDefault: boolean }[];
    canManage: boolean;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      needView(a);
      const x = await read(a, (_em, academy) => academy);
      const counts = await enrollmentCounts(
        a.tenantID,
        x.teams.map((t) => t.id),
      );
      return {
        seasons: x.seasons
          .slice()
          .sort(
            (p, q) =>
              (ORDER[p.status] ?? 9) - (ORDER[q.status] ?? 9) ||
              q.startsOn.localeCompare(p.startsOn),
          )
          .map((s) => seasonRow(x, s, counts)),
        organizations: x.organizations.map((o) => ({
          scopeId: o.scopeId,
          name: o.name,
          isDefault: o.isDefault,
        })),
        canManage: canManage(a),
      };
    }),
);

/**
 * `GET /tenancy/seasons/:id` — the season with its teams, registration windows and age rules.
 * Age-rule `athletes` is the active enrollment count of the season's teams in that age group;
 * `eligible` equals it (people exposes no date of birth to tenancy, and a team's group is
 * assigned by the cut-off when it is made).
 */
export const adminSeason = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/seasons/:id" },
  async ({
    id,
  }: {
    id: string;
  }): Promise<
    AdminSeasonRowWire & {
      windows: (WindowWire & { state: string; scopeLabel: string })[];
      ageRules: (AgeRuleWire & { athletes: number; eligible: number })[];
      teams: { team: TeamWire; branchName: string; athleteCount: number }[];
      rolloverTargets: { id: string; name: string; startsOn: string }[];
      canManage: boolean;
    }
  > =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      needView(a);
      fromPublicId("season", id);
      const x = await read(a, (_em, academy) => academy);
      const s = x.seasons.find((z) => z.id === id);
      if (!s) throw coded.notFound("tenancy_season_not_found", "season not found");
      const counts = await enrollmentCounts(
        a.tenantID,
        x.teams.map((t) => t.id),
      );
      const branchName = (sid: string) => x.branches.find((b) => b.scopeId === sid)?.name ?? "";
      return {
        ...seasonRow(x, s, counts),
        windows: x.windows
          .filter((w) => w.seasonId === s.id)
          .map((w) => ({
            ...w,
            state: registrationState(w, new Date()),
            scopeLabel: windowScopeLabel(w, (tid) => x.teams.find((t) => t.id === tid)?.name),
          })),
        ageRules: x.ageRules
          .filter((r) => r.seasonId === s.id)
          .map((r) => {
            const n = x.teams
              .filter(
                (t) => t.seasonId === s.id && t.ageGroup.toLowerCase() === r.ageGroup.toLowerCase(),
              )
              .reduce((sum, t) => sum + (counts[t.id] ?? 0), 0);
            return { ...r, athletes: n, eligible: n };
          }),
        teams: x.teams
          .filter((t) => t.seasonId === s.id)
          .sort((p, q) => p.name.localeCompare(q.name))
          .map((t) => ({
            team: stripTeam(t),
            branchName: branchName(t.branchScopeId),
            athleteCount: counts[t.id] ?? 0,
          })),
        rolloverTargets: x.seasons
          .filter(
            (t) =>
              t.id !== s.id &&
              t.organizationScopeId === s.organizationScopeId &&
              t.status === "upcoming" &&
              t.startsOn > s.startsOn,
          )
          .map((t) => ({ id: t.id, name: t.name, startsOn: t.startsOn })),
        canManage: canManage(a),
      };
    }),
);

async function writeSeasonProfile(em: EntityManager, s: SeasonWire, tenantId: string) {
  const profile: SeasonProfile = {
    id: s.id,
    name: s.name,
    status: s.status,
    startsOn: s.startsOn,
    endsOn: s.endsOn,
    organizationScopeId: s.organizationScopeId,
    ageCutoff: s.ageCutoff,
  };
  await em.execute(
    `UPDATE structure_seasons SET profile = ?::jsonb, updated_at = now() WHERE tenant_id = ?::uuid AND season_id = ?`,
    [JSON.stringify(profile), fromPublicId("tenant", tenantId), fromPublicId("season", s.id)],
  );
}

interface SeasonCreateInput {
  organizationScopeId?: string;
  name: string;
  startsOn: string;
  endsOn: string;
  ageCutoff: string;
}

/** Creates one UPCOMING season (shared by `createSeason` and the onboarding batch). */
async function createSeasonAs(
  a: AuthData & { tenantID: string },
  req: SeasonCreateInput,
  idempotencyKey: string,
): Promise<SeasonWire> {
  const x = await read(a, (_em, academy) => academy);
  const org = req.organizationScopeId ?? x.organizations.find((o) => o.isDefault)!.scopeId;
  if (!x.organizations.some((o) => o.scopeId === org))
    throw coded.notFound("tenancy_organization_not_found", "organization not found");
  const draft = {
    organizationScopeId: org,
    name: req.name.trim(),
    startsOn: req.startsOn,
    endsOn: req.endsOn,
    ageCutoff: req.ageCutoff,
  };
  const why = validateSeason(draft as never, x.seasons as never);
  if (why) throw coded.invalidArgument("tenancy_invalid_argument", why);
  const saved = await tenancy.saveSeason({
    name: draft.name,
    status: "upcoming",
    startsOn: draft.startsOn,
    endsOn: draft.endsOn,
  });
  const s: SeasonWire = {
    ...draft,
    id: saved.id,
    status: "upcoming",
    registrationOpensAt: null,
    registrationClosesAt: null,
  };
  await withTenant(await getOrm(), a, (em) => writeSeasonProfile(em, s, a.tenantID));
  await announce(
    recordChanged.publish(recordChange(a.tenantID, x.root.path, "season", s.id, "create")),
  );
  await recordAudit(a, a.tenantID, {
    action: "season.created",
    scopePath: x.root.path,
    target: { type: "season", id: s.id, label: s.name },
    changes: [
      { field: "startsOn", after: s.startsOn, class: "public" },
      { field: "endsOn", after: s.endsOn, class: "public" },
    ],
    idempotencyKey,
  });
  return s;
}

/** `POST /tenancy/seasons` — a new UPCOMING season (owners / admins). */
export const createSeason = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/seasons" },
  async (req: Idem & SeasonCreateInput): Promise<SeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      requirePermission(a, "structure.edit", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createSeason",
          key: req.idempotencyKey,
        },
        () => createSeasonAs(a, req, req.idempotencyKey),
      );
    }),
);

/** `PUT /tenancy/seasons/:seasonId/status` — UPCOMING → ACTIVE → CLOSED → ARCHIVED. */
export const updateSeasonStatus = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/seasons/:seasonId/status",
  },
  async (req: Idem & { seasonId: string; status: string }): Promise<SeasonWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("seasons", a.tenantID);
      requirePermission(a, "structure.edit", null);
      fromPublicId("season", req.seasonId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateSeasonStatus",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const x = await read(a, (_em, academy) => academy);
          const s = x.seasons.find((z) => z.id === req.seasonId);
          if (!s) throw coded.notFound("tenancy_season_not_found", "season not found");
          const why = checkSeasonTransition(
            s as never,
            req.status as SeasonStatus,
            x.seasons as never,
          );
          if (why) throw coded.failedPrecondition("tenancy_failed_precondition", why);
          await tenancy.saveSeason({
            id: s.id,
            name: s.name,
            status: req.status,
            startsOn: s.startsOn,
            endsOn: s.endsOn,
          });
          const next = { ...s, status: req.status };
          await withTenant(await getOrm(), a, (em) => writeSeasonProfile(em, next, a.tenantID));
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                x.root.path,
                "season",
                s.id,
                req.status === "archived" ? "archive" : "update",
              ),
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "season.status_changed",
            scopePath: x.root.path,
            target: { type: "season", id: s.id, label: s.name },
            changes: [{ field: "status", before: s.status, after: req.status, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return next;
        },
      );
    }),
);

// --- sports ----------------------------------------------------------------------------------------

export interface AdminSportRowWire {
  sportKey: string;
  name: string;
  capabilities: string[];
  enabled: boolean;
  defaults: TerminologyWire;
  overrides: Record<string, string>;
  terminology: TerminologyWire;
  activeEnrollments: number;
  teamCount: number;
  branches: string[];
  disableBlockedReason: string | null;
  /** The sport's attribute set, in registry order. */
  attributes: { key: string; label: string; type: string; group: string }[];
  /** Keys switched on for new assessments (every key when the academy keeps the whole set). */
  activeAttributeKeys: string[];
}

/** `GET /tenancy/sports` — the registry with the academy's overlay. */
export const adminSports = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/sports" },
  async (): Promise<{ sports: AdminSportRowWire[]; canManage: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("sports", a.tenantID);
      needView(a);
      const x = await read(a, (_em, academy) => academy);
      const counts = await enrollmentCounts(
        a.tenantID,
        x.teams.map((t) => t.id),
      );
      const overlay = x.tenantSports;
      const sports = REGISTRY_SPORTS.map((key): AdminSportRowWire => {
        const cfg = sport(key);
        const active = x.teams
          .filter((t) => t.sportKey === key)
          .reduce((n, t) => n + (counts[t.id] ?? 0), 0);
        const enabled = overlay.find((o) => o.sportKey === key)?.enabled ?? false;
        return {
          sportKey: key,
          name: cfg.name,
          capabilities: [...cfg.capabilities],
          enabled,
          defaults: { ...cfg.terminology },
          overrides: (overlay.find((o) => o.sportKey === key)?.terminology ?? {}) as Record<
            string,
            string
          >,
          terminology: { ...sportTerminology(key, overlay) },
          activeEnrollments: active,
          teamCount: x.teams.filter((t) => t.sportKey === key && t.status === "active").length,
          branches: x.branches.filter((b) => b.sports.includes(key)).map((b) => b.name),
          disableBlockedReason: enabled ? checkSportDisable(key, active) : null,
          attributes: cfg.attributeSet.attributes.map((d) => ({
            key: d.key,
            label: d.label,
            type: d.type,
            group: d.group,
          })),
          activeAttributeKeys: activeAttributes(key, overlay).map((d) => d.key),
        };
      }).sort((p, q) => Number(q.enabled) - Number(p.enabled) || p.name.localeCompare(q.name));
      return { sports, canManage: canManage(a) };
    }),
);

async function setOverlay(a: Caller, row: TenantSport): Promise<TenantSport> {
  return withTenant(await getOrm(), a, async (em) => {
    const t = await em.findOneOrFail(TenantRow, { id: a.tenantID as never });
    const list = ((t.sports ?? []) as TenantSport[]).filter((o) => o.sportKey !== row.sportKey);
    t.sports = [...list, row] as never;
    await em.flush();
    return row;
  });
}

/** `PUT /tenancy/sports/:sportKey/enabled` — refused while the sport still has active enrollments. */
export const setSportEnabled = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/sports/:sportKey/enabled",
  },
  async (req: Idem & { sportKey: string; enabled: boolean }): Promise<TenantSport> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("sports", a.tenantID);
      requirePermission(a, "structure.edit", null);
      if (!(REGISTRY_SPORTS as readonly string[]).includes(req.sportKey))
        throw coded.invalidArgument(
          "tenancy_is_not_registry_sport",
          `"${req.sportKey}" is not a registry sport`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setSportEnabled",
          key: req.idempotencyKey,
        },
        async () => {
          const x = await read(a, (_em, academy) => academy);
          const current = x.tenantSports.find((o) => o.sportKey === req.sportKey);
          if (!req.enabled) {
            const teams = x.teams.filter((t) => t.sportKey === req.sportKey).map((t) => t.id);
            const counts = await enrollmentCounts(a.tenantID, teams);
            const active = teams.reduce((n, id) => n + (counts[id] ?? 0), 0);
            const why = checkSportDisable(req.sportKey as SportKey, active);
            if (why) throw coded.failedPrecondition("tenancy_failed_precondition", why);
          }
          const out = await setOverlay(a, {
            ...current,
            sportKey: req.sportKey as SportKey,
            enabled: req.enabled,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, x.root.path, "sport", req.sportKey, "update"),
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "sport.toggled",
            scopePath: x.root.path,
            target: { type: "sport", id: req.sportKey, label: sport(req.sportKey).name },
            changes: [
              {
                field: "enabled",
                before: current?.enabled ?? false,
                after: req.enabled,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

/** `PUT /tenancy/sports/:sportKey/terminology` — `{}` restores the registry wording. */
export const setSportTerminology = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/sports/:sportKey/terminology",
  },
  async (
    req: Idem & { sportKey: string; terminology: Record<string, string> },
  ): Promise<TenantSport> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("sports", a.tenantID);
      requirePermission(a, "structure.edit", null);
      if (!(REGISTRY_SPORTS as readonly string[]).includes(req.sportKey))
        throw coded.invalidArgument(
          "tenancy_is_not_registry_sport",
          `"${req.sportKey}" is not a registry sport`,
        );
      const why = validateTerminologyOverrides(req.terminology as Partial<Terminology>);
      if (why) throw coded.invalidArgument("tenancy_invalid_argument", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setSportTerminology",
          key: req.idempotencyKey,
        },
        async () => {
          const x = await read(a, (_em, academy) => academy);
          const current = x.tenantSports.find((o) => o.sportKey === req.sportKey);
          const overrides = normalizeTerminologyOverrides(
            req.sportKey as SportKey,
            req.terminology as Partial<Terminology>,
          );
          const { terminology: _old, ...row }: TenantSport = {
            enabled: false,
            ...current,
            sportKey: req.sportKey as SportKey,
          };
          const out = await setOverlay(
            a,
            Object.keys(overrides).length ? { ...row, terminology: overrides } : row,
          );
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, x.root.path, "sport", req.sportKey, "update"),
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "sport.terminology_changed",
            scopePath: x.root.path,
            target: { type: "sport", id: req.sportKey, label: sport(req.sportKey).name },
            changes: [{ field: "terminology", after: Object.keys(overrides), class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

/**
 * `PUT /tenancy/sports/:sportKey/attributes` — the academy's active attribute subset. New
 * assessments show only these; historic values keep rendering by their set version. Sending
 * every key clears the subset.
 */
export const setSportAttributes = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/sports/:sportKey/attributes",
  },
  async (req: Idem & { sportKey: string; activeAttributeKeys: string[] }): Promise<TenantSport> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("sports", a.tenantID);
      requirePermission(a, "structure.edit", null);
      if (!(REGISTRY_SPORTS as readonly string[]).includes(req.sportKey))
        throw coded.invalidArgument(
          "tenancy_is_not_registry_sport",
          `"${req.sportKey}" is not a registry sport`,
        );
      const key = req.sportKey as SportKey;
      const why = validateActiveAttributeKeys(key, req.activeAttributeKeys);
      if (why) throw coded.invalidArgument("tenancy_invalid_argument", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setSportAttributes",
          key: req.idempotencyKey,
        },
        async () => {
          const x = await read(a, (_em, academy) => academy);
          const current = x.tenantSports.find((o) => o.sportKey === key);
          const keys = normalizeActiveAttributeKeys(key, req.activeAttributeKeys);
          const { activeAttributeKeys: _old, ...row }: TenantSport = {
            enabled: false,
            ...current,
            sportKey: key,
          };
          const out = await setOverlay(a, keys ? { ...row, activeAttributeKeys: keys } : row);
          await announce(
            recordChanged.publish(recordChange(a.tenantID, x.root.path, "sport", key, "update")),
          );
          await recordAudit(a, a.tenantID, {
            action: "sport.attributes_changed",
            scopePath: x.root.path,
            target: { type: "sport", id: key, label: sport(key).name },
            changes: [
              {
                field: "activeAttributeKeys",
                before: activeAttributes(key, x.tenantSports).map((d) => d.key),
                after: keys ?? sport(key).attributeSet.attributes.map((d) => d.key),
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- branches --------------------------------------------------------------------------------------

async function writeNodeProfile(
  em: EntityManager,
  scopeId: string,
  kind: "branch" | "organization" | "region",
  profile: Record<string, unknown>,
) {
  await em.execute(
    `INSERT INTO structure_nodes (tenant_id, scope_id, kind, profile, updated_at)
     VALUES (${TENANT}, ?, ?, ?::jsonb, now())
     ON CONFLICT (tenant_id, scope_id) DO UPDATE SET profile = structure_nodes.profile || EXCLUDED.profile, updated_at = now()`,
    [fromPublicId("scope", scopeId), kind, JSON.stringify(profile)],
  );
}

interface BranchSaveInput {
  scopeId?: string;
  organizationScopeId: string;
  regionId: string;
  name: string;
  address: string;
  city: string;
  sports: string[];
  capacity: number | null;
  facilities: string[];
}

/** Creates or edits one branch (shared by `upsertBranch` and the onboarding batch). */
async function saveBranchAs(
  a: AuthData & { tenantID: string },
  req: BranchSaveInput,
  idempotencyKey: string,
): Promise<BranchWire> {
  const orm = await getOrm();
  const out = await withTenant(orm, a, async (em) => {
    const x = await loadAcademy(em, a.tenantID);
    const existing = req.scopeId ? x.branches.find((b) => b.scopeId === req.scopeId) : undefined;
    if (req.scopeId && !existing)
      throw coded.notFound("tenancy_branch_not_found", "branch not found");
    const draft = {
      organizationScopeId: req.organizationScopeId,
      regionId: req.regionId,
      name: req.name.trim(),
      address: req.address.trim(),
      city: req.city.trim(),
      sports: [...new Set(req.sports)],
      capacity: req.capacity,
      facilities: req.facilities.map((f) => f.trim()).filter(Boolean),
    };
    const why = validateBranch(
      {
        ...draft,
        sports: req.sports,
        ...(existing ? { scopeId: existing.scopeId } : {}),
      } as never,
      { organizations: x.organizations, regions: x.regions, branches: x.branches } as never,
    );
    if (why) throw coded.invalidArgument("tenancy_invalid_argument", why);
    // Another organization: the branch moves under it with its whole subtree (teams);
    // saveNode rewrites every path below and `moved` tells each service that denormalises
    // `scope_path` (iam grants, people, scheduling, reports …) to rewrite theirs.
    const changesOrg = !!existing && existing.organizationScopeId !== draft.organizationScopeId;
    if (existing) {
      const orphaned = x.teams.find(
        (t) =>
          t.branchScopeId === existing.scopeId &&
          t.status === "active" &&
          !draft.sports.includes(t.sportKey),
      );
      if (orphaned)
        throw coded.failedPrecondition(
          "tenancy_still_plays_here_keep_sport",
          `${orphaned.name} still plays ${sport(orphaned.sportKey).name} here — keep the sport or move the team first`,
        );
    }
    const saved = await saveNode(em, a.tenantID, {
      ...(existing ? { id: existing.scopeId } : {}),
      type: "branch",
      parentId:
        existing && !changesOrg
          ? (x.nodes.find((n) => n.id === existing.scopeId)?.parentId ?? null)
          : draft.organizationScopeId,
      name: draft.name,
    });
    // Active at once (the profile below belongs to it); its provisioning run (BL 14.15),
    // started in this commit, announces `created` and `activated` durably.
    const node = saved.created
      ? ((await activateNode(em, saved.node.id)) ?? saved.node)
      : saved.node;
    if (saved.created) await startProvisionIn(em, a.tenantID, a.userID, node.id);
    const profile = {
      regionId: draft.regionId,
      address: draft.address,
      city: draft.city,
      sports: draft.sports,
      capacity: draft.capacity,
      facilities: draft.facilities,
      location: existing?.location ?? null,
    };
    await writeNodeProfile(em, node.id, "branch", profile);
    return { node, created: saved.created, moved: saved.moved, x, profile };
  });
  if (out.moved) await publishScope(a.tenantID, out.node, "moved", out.moved.from);
  if (out.created) await driveProvision(out.node.id);
  else await publishScope(a.tenantID, out.node, "renamed");
  await recordAudit(a, a.tenantID, {
    action: "branch.saved",
    scopePath: out.node.path,
    target: { type: "branch", id: out.node.id, label: out.node.name },
    changes: [
      { field: "city", after: out.profile.city, class: "public" },
      { field: "sports", after: out.profile.sports, class: "public" },
      ...(out.moved
        ? [
            {
              field: "path",
              before: out.moved.from,
              after: out.moved.to,
              class: "public" as const,
            },
          ]
        : []),
    ],
    idempotencyKey,
  });
  return {
    scopeId: out.node.id,
    organizationScopeId: req.organizationScopeId,
    name: out.node.name,
    ...out.profile,
  };
}

/** `POST /tenancy/branches` — create (no `scopeId`) or edit a branch and its profile. */
export const upsertBranch = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/branches" },
  async (req: Idem & BranchSaveInput): Promise<BranchWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("structure", a.tenantID);
      requirePermission(a, "structure.edit", null);
      if (req.scopeId) fromPublicId("scope", req.scopeId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "upsertBranch",
          key: req.idempotencyKey,
        },
        () => saveBranchAs(a, req, req.idempotencyKey),
      );
    }),
);

// --- regions (the scope level) ----------------------------------------------------------------------

interface RegionBranchWire {
  scopeId: string;
  name: string;
  city: string | null;
  billing: { id: string; name: string; currency: string; taxBps: number; timezone: string } | null;
  teamCount: number;
}
export interface RegionRowWire {
  node: ScopeNodeWire;
  /** The region's commercial profile (ISO-3166 country, ISO-4217 currency, tax, IANA zone). */
  country: string;
  currency: string;
  taxBps: number;
  timezone: string;
  parentName: string;
  branchCount: number;
  branches: RegionBranchWire[];
  currencies: string[];
}
export interface RegionsBoardWire {
  label: string;
  pluralLabel: string;
  levelEnabled: boolean;
  parents: { id: string; name: string; type: string }[];
  regions: RegionRowWire[];
  unassigned: RegionBranchWire[];
  /**
   * The commercial regions branches bill under (currency, tax, locale, time zone) — not scope
   * nodes. `saved` is false for the one derived from the academy's country until it is edited.
   */
  billingRegions: {
    region: RegionWire;
    saved: boolean;
    branches: { scopeId: string; name: string }[];
  }[];
  canManage: boolean;
}

interface RegionProfile {
  country: string;
  currency: string;
  taxBps: number;
  timezone: string;
}

/** Saved commercial profiles of region scope nodes (`structure_nodes`, kind `region`). */
async function regionProfiles(em: EntityManager, tenantId: string) {
  const rows = await em.execute<{ scope_id: string; profile: Partial<RegionProfile> }[]>(
    `SELECT scope_id::text AS scope_id, profile FROM structure_nodes WHERE tenant_id = ?::uuid AND kind = 'region'`,
    [fromPublicId("tenant", tenantId)],
  );
  return new Map(rows.map((r) => [toPublicId("scope", r.scope_id), r.profile]));
}

/** A region without a saved profile shows the academy's country, reporting currency and tax. */
const regionProfile = (x: Academy, saved?: Partial<RegionProfile>): RegionProfile => {
  const base = COUNTRY_REGION[x.tenant.country] ?? COUNTRY_REGION.AE!;
  return {
    country: saved?.country ?? x.tenant.country,
    currency: saved?.currency ?? x.tenant.reportingCurrency,
    taxBps: saved?.taxBps ?? base.taxBps,
    timezone: saved?.timezone ?? base.timezone,
  };
};

/**
 * Whether a region's branches already have invoices (a currency change would orphan them).
 * INTEGRATION(C1): commerce owns invoices and tenancy has no read model of them; asking
 * commerce would be a new synchronous cross-service call, so this answers false until an
 * invoice-by-region read model (event-fed) exists.
 */
async function regionHasInvoices(_a: Caller, _regionId: string): Promise<boolean> {
  return false;
}

async function regionsBoard(a: Caller): Promise<RegionsBoardWire> {
  return read(a, async (em, x) => {
    const cfg = await em.findOne(ScopeConfigRow, {});
    const levelEnabled = (cfg?.enabled ?? []).includes("region");
    const branchRow = (b: Academy["branches"][number]): RegionBranchWire => {
      const r = x.regions.find((z) => z.id === b.regionId);
      return {
        scopeId: b.scopeId,
        name: b.name,
        city: b.city || null,
        billing: r
          ? { id: r.id, name: r.name, currency: r.currency, taxBps: r.taxBps, timezone: r.timezone }
          : null,
        teamCount: x.teams.filter((t) => t.branchScopeId === b.scopeId && t.status === "active")
          .length,
      };
    };
    const regionNodes = x.nodes.filter((n) => n.type === "region");
    const profiles = await regionProfiles(em, a.tenantID);
    const under = (r: Scope, b: { path: string }) => b.path.startsWith(`${r.path}.`);
    const regions = regionNodes.map((r) => {
      const bs = x.branches.filter((b) => under(r, b)).map(branchRow);
      return {
        node: {
          id: r.id,
          tenantId: r.tenantId,
          type: r.type,
          name: r.name,
          path: r.path,
          parentId: r.parentId ?? null,
          status: r.status,
        },
        ...regionProfile(x, profiles.get(r.id)),
        parentName: x.nodes.find((n) => n.id === r.parentId)?.name ?? "",
        branchCount: bs.length,
        branches: bs,
        currencies: [...new Set(bs.flatMap((b) => (b.billing ? [b.billing.currency] : [])))],
      };
    });
    const label = x.labels.region?.label ?? "Region";
    return {
      label,
      pluralLabel: x.labels.region?.pluralLabel ?? `${label}s`,
      levelEnabled,
      parents: [
        x.root,
        ...x.nodes.filter((n) => n.type === "organization" && n.status !== "archived"),
      ].map((n) => ({ id: n.id, name: n.name, type: n.type })),
      regions,
      unassigned: x.branches
        .filter((b) => !regionNodes.some((r) => r.status !== "archived" && under(r, b)))
        .map(branchRow),
      billingRegions: x.regions.map((region) => ({
        region,
        saved: x.regionsSaved,
        branches: x.branches
          .filter((b) => b.regionId === region.id)
          .map((b) => ({ scopeId: b.scopeId, name: b.name })),
      })),
      canManage: canManage(a),
    };
  });
}

/** `GET /tenancy/regions` — the region level with branch counts (workspace roles). */
export const adminRegions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/regions" },
  async (): Promise<RegionsBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("regions", a.tenantID);
      needView(a);
      return regionsBoard(a);
    }),
);

/** `PUT /tenancy/regions/move` — move a branch under a region, or back out (`regionId: null`). */
export const moveBranchToRegion = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/tenancy/regions/move" },
  async (req: Idem & { branchId: string; regionId: string | null }): Promise<RegionsBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("regions", a.tenantID);
      requirePermission(a, "structure.edit", null);
      fromPublicId("scope", req.branchId);
      if (req.regionId) fromPublicId("scope", req.regionId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "moveBranchToRegion",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const moved = await withTenant(await getOrm(), a, async (em) => {
            const nodes = await em.find(ScopeRow, {});
            const b = nodes.find((n) => n.id === req.branchId && n.type === "branch");
            if (!b) throw coded.notFound("tenancy_branch_not_found", "branch not found");
            let parentId: string | null;
            if (req.regionId) {
              const r = nodes.find((n) => n.id === req.regionId && n.type === "region");
              if (!r || r.status === "archived")
                throw coded.notFound("tenancy_region_not_found", "region not found");
              parentId = r.id;
            } else {
              const cur = nodes.find((n) => n.id === b.parentId);
              if (cur?.type !== "region") return null;
              parentId = cur.parentId ?? null;
            }
            const saved = await saveNode(em, a.tenantID, {
              id: b.id,
              type: "branch",
              parentId,
              name: b.name,
            });
            return saved.moved ? { node: saved.node, from: saved.moved.from } : null;
          });
          if (moved) await publishScope(a.tenantID, moved.node, "moved", moved.from);
          return regionsBoard(a);
        },
      );
    }),
);

/**
 * `PATCH /tenancy/regions/:regionId` — rename a region and edit its commercial profile
 * (country, currency, default tax, time zone). `structure.edit`; a currency change is refused
 * once the region has invoices. The audit records field names with before / after (public
 * business data, no personal data).
 */
export const updateRegion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/tenancy/regions/:regionId",
  },
  async (
    req: Idem & {
      regionId: string;
      name?: string;
      country?: string;
      currency?: string;
      taxBps?: number;
      timezone?: string;
    },
  ): Promise<RegionRowWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("regions", a.tenantID);
      requirePermission(a, "structure.edit", null);
      fromPublicId("scope", req.regionId);
      if (req.country !== undefined && !/^[A-Z]{2}$/.test(req.country))
        throw coded.invalidArgument(
          "tenancy_country_is_two_letter_iso_code",
          "Country is a two-letter ISO code, e.g. AE",
        );
      if (req.currency !== undefined && !/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "tenancy_currency_is_three_letter_iso_code",
          "Currency is a three-letter ISO code, e.g. AED",
        );
      if (
        req.taxBps !== undefined &&
        !(Number.isInteger(req.taxBps) && req.taxBps >= 0 && req.taxBps <= 10_000)
      )
        throw coded.invalidArgument(
          "tenancy_tax_is_whole_number_of_basis",
          "Tax is a whole number of basis points, 0 to 10000",
        );
      if (req.timezone !== undefined) {
        try {
          Intl.DateTimeFormat("en", { timeZone: req.timezone });
        } catch {
          throw coded.invalidArgument(
            "tenancy_time_zone_is_iana_name",
            "Time zone is an IANA name, e.g. Asia/Dubai",
          );
        }
      }
      if (
        req.name === undefined &&
        req.country === undefined &&
        req.currency === undefined &&
        req.taxBps === undefined &&
        req.timezone === undefined
      )
        throw coded.invalidArgument("tenancy_nothing_to_change", "Nothing to change");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateRegion",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const out = await withTenant(await getOrm(), a, async (em) => {
            const r = await em.findOne(ScopeRow, { id: req.regionId as never, type: "region" });
            if (!r || r.status === "archived")
              throw coded.notFound("tenancy_region_not_found", "region not found");
            const x = await loadAcademy(em, a.tenantID);
            const before = regionProfile(x, (await regionProfiles(em, a.tenantID)).get(r.id));
            const after: RegionProfile = {
              country: req.country ?? before.country,
              currency: req.currency ?? before.currency,
              taxBps: req.taxBps ?? before.taxBps,
              timezone: req.timezone ?? before.timezone,
            };
            if (after.currency !== before.currency && (await regionHasInvoices(a, r.id)))
              throw coded.failedPrecondition(
                "tenancy_this_region_already_has_invoices",
                "This region already has invoices, so its currency can't change",
              );
            const renamed = req.name !== undefined && req.name.trim() !== r.name;
            const nameBefore = r.name;
            const saved = renamed
              ? await saveNode(em, a.tenantID, {
                  id: r.id,
                  type: "region",
                  parentId: r.parentId ?? null,
                  name: req.name!,
                })
              : null;
            await writeNodeProfile(em, r.id, "region", { ...after });
            const node = saved?.node ?? r;
            return { node, renamed, nameBefore, before, after };
          });
          if (out.renamed) await publishScope(a.tenantID, out.node, "renamed");
          const changes = [
            ...(out.renamed
              ? [{ field: "name", before: out.nameBefore, after: out.node.name, class: "public" }]
              : []),
            ...(["country", "currency", "taxBps", "timezone"] as const)
              .filter((f) => out.before[f] !== out.after[f])
              .map((f) => ({
                field: f,
                before: out.before[f],
                after: out.after[f],
                class: "public",
              })),
          ];
          await recordAudit(a, a.tenantID, {
            action: "region.updated",
            scopePath: out.node.path,
            target: { type: "region", id: out.node.id, label: out.node.name },
            changes,
            idempotencyKey: req.idempotencyKey,
          });
          const row = (await regionsBoard(a)).regions.find((z) => z.node.id === out.node.id);
          if (!row) throw coded.notFound("tenancy_region_not_found", "region not found");
          return row;
        },
      );
    }),
);

/** `PUT /tenancy/regions/:regionId/archive` — refused while it still holds active branches. */
export const archiveRegion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/regions/:regionId/archive",
  },
  async (req: Idem & { regionId: string }): Promise<ScopeNodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("regions", a.tenantID);
      requirePermission(a, "structure.edit", null);
      fromPublicId("scope", req.regionId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveRegion",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const node = await withTenant(await getOrm(), a, async (em) => {
            const r = await em.findOne(ScopeRow, { id: req.regionId as never, type: "region" });
            if (!r) throw coded.notFound("tenancy_region_not_found", "region not found");
            const counted = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM scopes
                WHERE tenant_id = ?::uuid AND type = 'branch' AND status <> 'archived' AND path <@ ?::ltree AND path <> ?::ltree`,
              [fromPublicId("tenant", a.tenantID), r.path, r.path],
            );
            if ((counted[0]?.n ?? 0) > 0)
              throw coded.failedPrecondition(
                "tenancy_move_its_branches_out_first_region",
                "Move its branches out first — a region with active branches can't be archived",
              );
            r.status = "archived";
            r.updatedAt = new Date();
            await em.flush();
            return r;
          });
          await publishScope(a.tenantID, node, "archived");
          return {
            id: node.id,
            tenantId: node.tenantId,
            type: node.type,
            name: node.name,
            path: node.path,
            parentId: node.parentId ?? null,
            status: node.status,
          };
        },
      );
    }),
);

interface SaveBillingRegionRequest extends Idem {
  /** `reg_…` of the commercial region to edit; omitted creates one. */
  id?: string;
  name: string;
  currency: string;
  locale: string;
  timezone: string;
  taxBps: number;
  countries: string[];
  /** Branches (scope ids) that bill under this region from now on; others keep theirs. */
  branchIds?: string[];
}

/**
 * `POST /tenancy/billing-regions` — create or edit a commercial region (currency, tax, locale,
 * time zone, countries) and optionally move branches under it (`structure.edit`). The commercial
 * `Region` stays on each branch; this edits what it says. The first save materialises the region
 * derived from the academy's country so branches that point at it keep pointing at it. Issued
 * invoices keep the currency / tax they were issued with. Returns the refreshed Regions board.
 */
export const saveBillingRegion = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/billing-regions" },
  async (req: SaveBillingRegionRequest): Promise<RegionsBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("regions", a.tenantID);
      requirePermission(a, "structure.edit", null);
      if (req.id) fromPublicId("region", req.id);
      const branchIds = [...new Set(req.branchIds ?? [])];
      for (const b of branchIds) fromPublicId("scope", b);
      const draft = {
        name: (req.name ?? "").trim(),
        currency: (req.currency ?? "").trim(),
        locale: (req.locale ?? "").trim(),
        timezone: (req.timezone ?? "").trim(),
        taxBps: req.taxBps,
        countries: [...new Set((req.countries ?? []).map((c) => c.trim()))],
      };
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveBillingRegion",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const saved = await withTenant(await getOrm(), a, async (em) => {
            const x = await loadAcademy(em, a.tenantID);
            const before = req.id ? x.regions.find((r) => r.id === req.id) : undefined;
            if (req.id && !before)
              throw coded.notFound("tenancy_billing_region_not_found", "billing region not found");
            const why = validateBillingRegion(draft, x.regions, req.id);
            if (why) throw coded.invalidArgument("tenancy_invalid_argument", why);
            for (const b of branchIds)
              if (!x.branches.some((z) => z.scopeId === b))
                throw coded.notFound("tenancy_branch_not_found", "branch not found");
            const upsert = (id: string, profile: Omit<RegionWire, "id">) =>
              em.execute(
                `INSERT INTO structure_regions (tenant_id, region_id, profile, updated_at)
                 VALUES (${TENANT}, ?::uuid, ?::jsonb, now())
                 ON CONFLICT (tenant_id, region_id) DO UPDATE SET profile = EXCLUDED.profile, updated_at = now()`,
                [fromPublicId("region", id), JSON.stringify(profile)],
              );
            // The first save keeps the derived region (branches may already point at it).
            if (!x.regionsSaved)
              for (const { id, ...profile } of x.regions) await upsert(id, profile);
            const id = req.id ?? newPublicId("region");
            await upsert(id, draft);
            // Pin every branch to the region it bills under today: an unpinned branch falls back
            // to the first region, and an edit reorders the list (ORDER BY updated_at).
            for (const b of x.branches)
              await writeNodeProfile(em, b.scopeId, "branch", {
                regionId: branchIds.includes(b.scopeId) ? id : b.regionId,
              });
            return { id, before, rootPath: x.root.path };
          });
          await recordAudit(a, a.tenantID, {
            action: "region.billing_saved",
            scopePath: saved.rootPath,
            target: { type: "region", id: saved.id, label: draft.name },
            changes: (
              [
                ["name", saved.before?.name, draft.name],
                ["currency", saved.before?.currency, draft.currency],
                ["locale", saved.before?.locale, draft.locale],
                ["timezone", saved.before?.timezone, draft.timezone],
                ["taxBps", saved.before?.taxBps, draft.taxBps],
                ["countries", saved.before?.countries, draft.countries],
              ] as const
            )
              .filter(([, b, n]) => JSON.stringify(b) !== JSON.stringify(n))
              .map(([field, b, n]) => ({
                field,
                ...(b === undefined ? {} : { before: b }),
                after: n,
                class: "public" as const,
              })),
            reason: branchIds.length ? `${branchIds.length} branch(es) now bill under it` : null,
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                saved.rootPath,
                "region",
                saved.id,
                req.id ? "update" : "create",
              ),
            ),
          );
          return regionsBoard(a);
        },
      );
    }),
);

// --- teams -----------------------------------------------------------------------------------------

/*
 * Next / upcoming sessions are scheduling's: the http adapter joins `GET /events` onto these
 * rows (one call per screen), so tenancy never imports scheduling's wire types.
 */

export interface AdminTeamRowWire {
  team: TeamWire;
  branchName: string;
  headCoach: string | null;
  athleteCount: number;
  attendanceRate: number | null;
}

/** `GET /tenancy/teams` — every team with its branch, head coach, roster size and next session. */
export const adminTeams = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/teams" },
  async (): Promise<{ teams: AdminTeamRowWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("teams", a.tenantID);
      needView(a);
      const x = await read(a, (_em, academy) => academy);
      const counts = await enrollmentCounts(
        a.tenantID,
        x.teams.map((t) => t.id),
      );
      const branchName = (sid: string) => x.branches.find((b) => b.scopeId === sid)?.name ?? "";
      return {
        teams: x.teams
          .slice()
          .sort(
            (p, q) =>
              Number(p.status === "archived") - Number(q.status === "archived") ||
              p.name.localeCompare(q.name),
          )
          .map((t) => ({
            team: stripTeam(t),
            branchName: branchName(t.branchScopeId),
            headCoach: headCoachName(x, t),
            athleteCount: counts[t.id] ?? 0,
            attendanceRate: null,
          })),
      };
    }),
);

/**
 * `POST /tenancy/teams` — create (no `teamId`: a new `team` node under the branch) or edit a
 * team's profile and coaches. `teams.create` on the branch (owners / admins / branch managers).
 * `namePrefix` (create only, ACA-1841): one of the academy's team naming rules, filled with the
 * age group, kept in front of the name; without it the name is saved exactly as typed.
 */
export const upsertTeam = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/teams" },
  async (req: Idem & TeamSaveInput & TeamNaming): Promise<TeamWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("teams", a.tenantID);
      // A name prefix reads the flag and the academy's rules: only for a caller who may save the
      // team at all (the check `saveTeamAs` makes again).
      if (req.namePrefix) await requireMayCreateTeam(a, req.branchScopeId);
      const named = { ...req, name: await teamNameOnCreate(a.tenantID, req) };
      checkTeamInput(named);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "upsertTeam",
          key: req.idempotencyKey,
        },
        () => saveTeamAs(a, named, req.idempotencyKey),
      );
    }),
);

/** The naming-rule part of a team create (ACA-1841). */
export interface TeamNaming {
  /**
   * The academy's team prefix staff kept (as offered, `{ageGroup}` filled in), in front of the
   * name, never twice. Create only; omit to keep the name exactly as typed.
   */
  namePrefix?: string | null;
}

export interface TeamSaveInput {
  teamId?: string;
  branchScopeId: string;
  seasonId: string | null;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  status?: "active" | "archived";
  coaches: { staffId: string; role: "head_coach" | "assistant" }[];
}

/** Shape checks shared by `upsertTeam` and the team import (row 12.28). */
export function checkTeamInput(req: TeamSaveInput): void {
  fromPublicId("scope", req.branchScopeId);
  if (req.teamId) fromPublicId("team", req.teamId);
  if (req.seasonId) fromPublicId("season", req.seasonId);
  if (!(REGISTRY_SPORTS as readonly string[]).includes(req.sportKey))
    throw coded.invalidArgument(
      "tenancy_is_not_registry_sport",
      `"${req.sportKey}" is not a registry sport`,
    );
  if (!["foundation", "development", "advanced", "elite"].includes(req.level))
    throw coded.invalidArgument(
      "tenancy_level_is_foundation_development_advanced",
      "level is foundation, development, advanced or elite",
    );
  if (!req.ageGroup.trim())
    throw coded.invalidArgument("tenancy_team_needs_age_group", "a team needs an age group");
  // Before the scope node is written: saveTeam refusing these later left a live, empty team
  // under the branch (and the branch could no longer be archived).
  if (!req.name.trim())
    throw coded.invalidArgument("tenancy_team_needs_name", "a team needs a name");
  if (!Number.isInteger(req.capacity) || req.capacity < 0)
    throw coded.invalidArgument(
      "tenancy_capacity_must_be_whole_number",
      "capacity must be a whole number",
    );
  if (req.coaches.filter((c) => c.role === "head_coach").length > 1)
    throw coded.invalidArgument("tenancy_one_head_coach_per_team", "one head coach per team");
}

/** `teams.create` (or `structure.edit`) on the branch, or a refusal. */
function requireTeamCreatePermission(a: AuthData, branchPath: string): void {
  if (!can(a, "teams.create", branchPath) && !can(a, "structure.edit", branchPath))
    throw coded.permissionDenied(
      "tenancy_missing_permission_teams_create",
      "missing permission teams.create",
    );
}

/** The same permission check ahead of any naming-rule read: the branch, then the permission. */
async function requireMayCreateTeam(
  a: AuthData & { tenantID: string },
  branchScopeId: string,
): Promise<void> {
  await withTenant(await getOrm(), a, async (em) => {
    const x = await loadAcademy(em, a.tenantID);
    const branch = x.branches.find((b) => b.scopeId === branchScopeId);
    if (!branch) throw coded.notFound("tenancy_branch_not_found", "branch not found");
    requireTeamCreatePermission(a, branch.path);
  });
}

/**
 * Creates or edits one team for the caller (permission checked on the branch). Not idempotent
 * by itself: the caller wraps it (`upsertTeam`) or makes retries safe (the import refuses a
 * name already in the branch). `auditKey` ties the audit entry to the request.
 */
export async function saveTeamAs(
  a: AuthData & { tenantID: string },
  req: TeamSaveInput,
  auditKey: string,
): Promise<TeamWire> {
  const orm = await getOrm();
  const prep = await withTenant(orm, a, async (em) => {
    const x = await loadAcademy(em, a.tenantID);
    const branch = x.branches.find((b) => b.scopeId === req.branchScopeId);
    if (!branch) throw coded.notFound("tenancy_branch_not_found", "branch not found");
    requireTeamCreatePermission(a, branch.path);
    if (req.seasonId && !x.seasons.some((s) => s.id === req.seasonId))
      throw coded.notFound("tenancy_season_not_found", "season not found");
    for (const c of req.coaches)
      if (!x.staff.some((s) => s.staffId === c.staffId && s.status === "active"))
        throw coded.invalidArgument(
          "tenancy_coach_is_not_on_staff_list",
          "a coach isn't on the staff list",
        );
    const existing = req.teamId ? x.teams.find((t) => t.id === req.teamId) : undefined;
    if (req.teamId && !existing) throw coded.notFound("tenancy_team_not_found", "team not found");
    // Only coaches newly put on the team pass the vetting gate (§14.6).
    await requireStaffCleared(
      req.coaches
        .map((c) => c.staffId)
        .filter((id) => !existing?.coaches.some((c) => c.staffId === id)),
      (r) => safety.staffClearance(r),
      (b) =>
        recordAudit(a, a.tenantID, blockedAudit(existing?.scopePath ?? branch.path, "team", b)),
    );
    let teamId = existing?.id;
    if (!existing) {
      const saved = await saveNode(em, a.tenantID, {
        type: "team",
        parentId: branch.scopeId,
        name: req.name,
      });
      const node = (await activateNode(em, saved.node.id)) ?? saved.node;
      // BL 14.15: `created` / `activated` go out through the node's provisioning run.
      await startProvisionIn(em, a.tenantID, a.userID, node.id);
      teamId = toPublicId("team", fromPublicId("scope", node.id));
      return { node, teamId, existing: null };
    }
    if (existing.name !== req.name.trim()) {
      const saved = await saveNode(em, a.tenantID, {
        id: existing.scopeId,
        type: "team",
        parentId: x.nodes.find((n) => n.id === existing.scopeId)?.parentId ?? null,
        name: req.name,
      });
      return { node: saved.node, teamId: teamId!, existing };
    }
    return { node: null, teamId: teamId!, existing };
  });
  if (prep.node) {
    if (prep.existing) await publishScope(a.tenantID, prep.node, "renamed");
    else await driveProvision(prep.node.id);
  }
  const snap = await tenancy.saveTeam({
    teamId: prep.teamId,
    name: req.name.trim(),
    sportKey: req.sportKey,
    ageGroup: req.ageGroup.trim(),
    level: req.level,
    capacity: req.capacity,
    status: req.status ?? "active",
    seasonId: req.seasonId,
    ageRule: (prep.existing?.input.ageRule ?? null) as never,
    registrationWindow: (prep.existing?.input.registrationWindow ?? null) as never,
    plan: (prep.existing?.input.plan ?? null) as never,
    coaches: req.coaches.map((c) => ({
      staffId: c.staffId,
      role: c.role === "head_coach" ? "head_coach" : "assistant",
    })),
  });
  await announce(
    recordChanged.publish(
      recordChange(
        a.tenantID,
        snap.scopePath,
        "team",
        snap.teamId,
        prep.existing ? "update" : "create",
      ),
    ),
  );
  await recordAudit(a, a.tenantID, {
    action: prep.existing ? "team.updated" : "team.created",
    scopePath: snap.scopePath,
    target: { type: "team", id: snap.teamId, label: snap.name },
    changes: [
      { field: "sportKey", after: req.sportKey, class: "public" },
      { field: "coaches", after: req.coaches.length, class: "public" },
    ],
    idempotencyKey: auditKey,
  });
  return {
    id: snap.teamId,
    scopeId: snap.scopeId,
    scopePath: snap.scopePath,
    branchScopeId: snap.branch?.scopeId ?? req.branchScopeId,
    seasonId: req.seasonId ?? "",
    name: snap.name,
    sportKey: snap.sportKey,
    ageGroup: snap.ageGroup,
    level: snap.level,
    capacity: snap.capacity,
    status: snap.status as "active" | "archived",
  };
}

// --- onboarding: the whole structure step in one call -----------------------------------------------

export interface OnboardingStructureResult {
  branchScopeIds: string[];
  seasonId: string;
  teamsCreated: number;
  teamsSkipped: number;
}

/**
 * `POST /tenancy/onboarding/structure` — the wizard's Structure step (feedback #12, #29): the
 * branches, the school year and the template teams in one request, instead of one round trip
 * (and one auth check) per record. Everything is validated before the first write, so a bad
 * row (a missing city) refuses the whole step and nothing is half-created; the writes then run
 * in-process in order, each with a key derived from this request's, and a retry of the same
 * request returns the first answer. Records that already exist are reused (branch by scope id,
 * a live season, a team by name). The first branch gets the teams.
 */
export const applyOnboardingStructure = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/onboarding/structure",
  },
  async (
    req: Idem & {
      organizationScopeId: string;
      regionId: string;
      sports: string[];
      branches: { scopeId?: string; name: string; city: string }[];
      season: { name: string; startsOn: string; endsOn: string; ageCutoff: string };
      teams: {
        name: string;
        sportKey: string;
        ageGroup: string;
        level: string;
        capacity: number;
      }[];
    },
  ): Promise<OnboardingStructureResult> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("structure", a.tenantID);
      requirePermission(a, "structure.edit", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "applyOnboardingStructure",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const key = req.idempotencyKey;
          if (req.branches.length === 0)
            throw coded.invalidArgument("tenancy_branch_is_needed", "a branch is needed");
          for (const b of req.branches) {
            if (b.scopeId) fromPublicId("scope", b.scopeId);
            if (!b.name.trim())
              throw coded.invalidArgument("tenancy_branch_needs_name", "a branch needs a name");
            if (!b.city.trim())
              throw coded.invalidArgument("tenancy_branch_needs_city", "a branch needs a city");
          }
          const x = await read(a, (_em, academy) => academy);
          if (!x.organizations.some((o) => o.scopeId === req.organizationScopeId))
            throw coded.notFound("tenancy_organization_not_found", "organization not found");
          const live = x.seasons.find(
            (s) =>
              s.organizationScopeId === req.organizationScopeId &&
              s.status !== "archived" &&
              s.status !== "closed",
          );
          const draftSeason = {
            organizationScopeId: req.organizationScopeId,
            ...req.season,
            name: req.season.name.trim(),
          };
          if (!live) {
            const why = validateSeason(draftSeason as never, x.seasons as never);
            if (why) throw coded.invalidArgument("tenancy_invalid_argument", why);
          }
          // Existing team names are skipped (a retry or a re-run of the step).
          const have = new Set(x.teams.map((t) => t.name));
          const teams = req.teams.filter((t) => !have.has(t.name.trim()));
          for (const t of teams)
            checkTeamInput({
              branchScopeId: req.organizationScopeId, // shape check only; the real branch is written below
              seasonId: null,
              coaches: [],
              ...t,
            });

          const branchScopeIds: string[] = [];
          for (const [i, b] of req.branches.entries()) {
            // By id, else by name (a re-run of the step): edited, never duplicated.
            const existing = b.scopeId
              ? x.branches.find((e) => e.scopeId === b.scopeId)
              : x.branches.find(
                  (e) =>
                    e.organizationScopeId === req.organizationScopeId &&
                    e.name.trim().toLowerCase() === b.name.trim().toLowerCase(),
                );
            if (b.scopeId && !existing)
              throw coded.notFound("tenancy_branch_not_found", "branch not found");
            const saved = await saveBranchAs(
              a,
              {
                ...(existing ? { scopeId: existing.scopeId } : {}),
                organizationScopeId: req.organizationScopeId,
                regionId: existing?.regionId ?? req.regionId,
                name: b.name,
                address: existing?.address ?? "",
                city: b.city,
                sports: req.sports,
                capacity: existing?.capacity ?? null,
                facilities: existing?.facilities ?? [],
              },
              `${key}:branch:${i}`,
            );
            branchScopeIds.push(saved.scopeId);
          }
          const seasonId = live?.id ?? (await createSeasonAs(a, draftSeason, `${key}:season`)).id;
          let created = 0;
          for (const [i, t] of teams.entries()) {
            await saveTeamAs(
              a,
              {
                branchScopeId: branchScopeIds[0]!,
                seasonId,
                coaches: [],
                ...t,
                name: t.name.trim(),
              },
              `${key}:team:${i}`,
            );
            created += 1;
          }
          await recordAudit(a, a.tenantID, {
            action: "structure.onboarding_applied",
            scopePath: x.root.path,
            target: { type: "scope", id: req.organizationScopeId, label: "onboarding" },
            changes: [
              { field: "branches", after: branchScopeIds.length, class: "public" },
              { field: "teams", after: created, class: "public" },
            ],
            idempotencyKey: key,
          });
          return {
            branchScopeIds,
            seasonId,
            teamsCreated: created,
            teamsSkipped: req.teams.length - created,
          };
        },
      );
    }),
);

// --- staff -----------------------------------------------------------------------------------------

const staffWire = (s: StaffProfile, x: Academy): StaffWire => ({
  id: s.staffId,
  userId: s.userId ?? "",
  displayName: s.name,
  title: staffTitle(s.title),
  avatarUrl: null,
  // Deprecated (2026-11-14): the admin-set `profile_photo` is no longer shown; official photos
  // are signed per read through `GET /tenancy/staff/photos/links` (staff-photos.ts).
  photoFileId: null,
  sports: [
    ...new Set(
      x.teams
        .filter((t) => t.status === "active" && t.coaches.some((c) => c.staffId === s.staffId))
        .map((t) => t.sportKey),
    ),
  ],
});

/** A staff row's official photo state from presence flags (the ids never leave the query). */
const officialPhotoOf = (p?: { approved: boolean; pending: boolean; rejected: boolean }) =>
  staffPhotoStatus(
    p && {
      approvedFileId: p.approved ? "approved" : null,
      pendingFileId: p.pending ? "pending" : null,
      rejectedAt: p.rejected ? "rejected" : null,
    },
  );

/** `GET /tenancy/staff` — the staff directory with their teams (console roles). */
export const adminStaff = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/staff" },
  async (): Promise<{
    staff: {
      staff: StaffWire;
      /** The member's character avatar (preset ids); absent / null = their default. */
      avatar?: MemberAvatar | null;
      /**
       * Their official photo's state in this academy (staff-photos.ts; never a file id or URL).
       * "Photo needed" = `!hasApproved`. Sign the photo with `GET /tenancy/staff/photos/links`.
       */
      officialPhoto?: { status: StaffPhotoStatus; hasApproved: boolean };
      /**
       * Credential status words per kind (valid / expiring / expired / missing / unverified), from
       * safety in one call for the page; never a reference, issuer, date or document. Absent when
       * safety didn't answer (the list still loads).
       */
      credentials?: { kind: string; status: string }[];
      email: string;
      phone: string | null;
      teams: {
        id: string;
        name: string;
        sportKey: string;
        ageGroup: string;
        level: string;
        role: string;
      }[];
    }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      needView(a);
      const { x, photos } = await read(a, async (em, academy) => ({
        x: academy,
        // One extra query: each staff record's official photo state (RLS keeps it to the tenant).
        photos: new Map(
          (
            await em.execute<
              { staff_id: string; approved: boolean; pending: boolean; rejected: boolean }[]
            >(
              `SELECT staff_id::text AS staff_id,
                      (approved_file_id IS NOT NULL AND left_at IS NULL) AS approved,
                      (pending_file_id IS NOT NULL) AS pending,
                      (rejected_at IS NOT NULL) AS rejected
                 FROM staff_official_photos WHERE tenant_id = ?::uuid`,
              [fromPublicId("tenant", a.tenantID)],
            )
          ).map((r) => [toPublicId("staff", r.staff_id), r]),
        ),
      }));
      const active = x.staff.filter((s) => s.status === "active");
      const avatars = await memberAvatarMap(
        active.map((s) => s.userId),
        (req) => identity.memberAvatars(req),
      );
      // One call for the whole page; the list never fails for want of it.
      const credentials = new Map<string, { kind: string; status: string }[]>();
      if (active.length > 0) {
        try {
          const r = await safety.staffCredentialStatus({ staffIds: active.map((s) => s.staffId) });
          for (const row of r.staff) credentials.set(row.staffId, row.credentials);
        } catch {
          /* credentials stay absent */
        }
      }
      return {
        staff: active
          .sort((p, q) => p.name.localeCompare(q.name))
          .map((s) => ({
            staff: staffWire(s, x),
            avatar: (s.userId && avatars.get(s.userId)) || null,
            officialPhoto: officialPhotoOf(photos.get(s.staffId)),
            ...(credentials.has(s.staffId) ? { credentials: credentials.get(s.staffId)! } : {}),
            email: s.email ?? "",
            phone: null,
            teams: x.teams
              .filter((t) => t.status === "active")
              .flatMap((t) => {
                const c = t.coaches.find((k) => k.staffId === s.staffId);
                return c
                  ? [{ ...teamRef(t), role: c.role === "head_coach" ? "head_coach" : "assistant" }]
                  : [];
              }),
          })),
      };
    }),
);

export interface StaffSearchHitWire {
  kind: "staff";
  /** The staff id (opens Staff 360). */
  id: string;
  title: string;
  /** The title key (`head_coach`, `coach` …). */
  subtitle: string | null;
}

/**
 * `GET /tenancy/search/staff?q=` — command-center staff hits by name or email (spec 051 2.4), up to
 * `limit` (1–10, default 5). Same reach as the directory (`structure.view`); empty without it, so
 * the merged ⌘K search never fails for a coach. Only the name and title leave — no email or phone.
 */
export const searchStaff = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/search/staff" },
  async (req: {
    q: Query<"q">;
    limit?: Query<number, "limit">;
  }): Promise<{ items: StaffSearchHitWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      const parsed = parseSearchRequest(req.q, req.limit);
      if ("error" in parsed) throw coded.invalidArgument("tenancy_invalid_argument", parsed.error);
      if (!can(a, "structure.view", null)) return { items: [] };
      const like = likePattern(parsed.term);
      // Matches on the trigram-indexed expressions of migration 25; RLS keeps it to the tenant.
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ profile: StaffProfile }[]>(
          `SELECT profile FROM structure_staff
            WHERE tenant_id = ?::uuid AND profile->>'status' = 'active'
              AND (profile->>'name' ILIKE ? OR profile->>'email' ILIKE ?)
            ORDER BY profile->>'name' LIMIT ?`,
          [fromPublicId("tenant", a.tenantID), like, like, parsed.limit],
        ),
      );
      return {
        items: rows.map(({ profile: s }) => ({
          kind: "staff",
          id: s.staffId,
          title: s.name,
          subtitle: staffTitle(s.title),
        })),
      };
    }),
);

// --- a branch's staff and notes (X.35) -----------------------------------------------------------

export interface BranchNotesWire {
  notes: string;
  notesEditedBy: string | null;
  notesEditedAt: string | null;
}
export interface BranchStaffWire extends BranchNotesWire {
  staff: {
    staffId: string;
    name: string;
    /** The console role granted at the branch (`branch_manager`, `coach` …). */
    role: string;
    email: string;
    teams: { id: string; name: string; sportKey: string; ageGroup: string; level: string }[];
  }[];
}

async function branchNotes(em: EntityManager, tenantId: string, branchId: string) {
  const rows = await em.execute<{ profile: Partial<BranchNotesWire> }[]>(
    `SELECT profile FROM structure_nodes WHERE tenant_id = ?::uuid AND scope_id = ?::uuid AND kind = 'branch'`,
    [fromPublicId("tenant", tenantId), fromPublicId("scope", branchId)],
  );
  const p = rows[0]?.profile ?? {};
  return {
    notes: p.notes ?? "",
    notesEditedBy: p.notesEditedBy ?? null,
    notesEditedAt: p.notesEditedAt ?? null,
  };
}

/**
 * `GET /tenancy/branches/:branchId/staff` — the people granted a role at or under the branch
 * (iam), with their directory entry and the branch teams they coach, plus the branch notes
 * (`structure.view`). A granted user with no staff profile is not listed (no name to show).
 */
export const branchStaff = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/branches/:branchId/staff",
  },
  async (req: { branchId: string }): Promise<BranchStaffWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      needView(a);
      fromPublicId("scope", req.branchId);
      const { x, notes } = await read(a, async (em, academy) => ({
        x: academy,
        notes: await branchNotes(em, a.tenantID, req.branchId),
      }));
      const branch = x.branches.find((b) => b.scopeId === req.branchId);
      if (!branch) throw coded.notFound("tenancy_branch_not_found", "branch not found");
      const { holders } = await iam.pathHolders({ scopePath: branch.path });
      const teams = x.teams.filter(
        (t) => t.branchScopeId === branch.scopeId && t.status === "active",
      );
      return {
        ...notes,
        staff: holders
          .flatMap((h) => {
            const s = x.staff.find((z) => z.userId === h.userId && z.status === "active");
            return s ? [{ s, role: h.role }] : [];
          })
          .sort((p, q) => p.s.name.localeCompare(q.s.name))
          .map(({ s, role }) => ({
            staffId: s.staffId,
            name: s.name,
            role,
            email: s.email ?? "",
            teams: teams.filter((t) => t.coaches.some((c) => c.staffId === s.staffId)).map(teamRef),
          })),
      };
    }),
);

/**
 * `PUT /tenancy/branches/:branchId/notes` — replace the branch's internal notes (owners /
 * admins, `structure.edit`). The audit records that the notes changed, never their text.
 */
export const saveBranchNotes = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/branches/:branchId/notes",
  },
  async (req: Idem & { branchId: string; notes: string }): Promise<BranchNotesWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("structure", a.tenantID);
      requirePermission(a, "structure.edit", null);
      fromPublicId("scope", req.branchId);
      const notes = req.notes.trim();
      if (notes.length > 4000)
        throw coded.invalidArgument(
          "tenancy_notes_are_4000_characters_at_most",
          "Notes are 4000 characters at most",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveBranchNotes",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const out = await withTenant(await getOrm(), a, async (em) => {
            const x = await loadAcademy(em, a.tenantID);
            const branch = x.branches.find((b) => b.scopeId === req.branchId);
            if (!branch) throw coded.notFound("tenancy_branch_not_found", "branch not found");
            const had = (await branchNotes(em, a.tenantID, req.branchId)).notes !== "";
            const saved: BranchNotesWire = {
              notes,
              notesEditedBy: await callerName(a),
              notesEditedAt: new Date().toISOString(),
            };
            await writeNodeProfile(em, req.branchId, "branch", { ...saved });
            return { saved, had, branch };
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, out.branch.path, "scope", out.branch.scopeId, "update"),
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "branch.notes_saved",
            scopePath: out.branch.path,
            target: { type: "branch", id: out.branch.scopeId, label: out.branch.name },
            changes: [{ field: "notes", before: out.had, after: notes !== "", class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out.saved;
        },
      );
    }),
);

/**
 * `PUT /tenancy/staff/:staffId` — edit a staff member's name and title (owners / admins,
 * `structure.edit`). The sign-in email stays the account's. Same values twice is a no-op;
 * teams they coach get a fresh snapshot (`publishStaff`). Audited `staff.updated`.
 */
export const updateStaff = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/tenancy/staff/:staffId" },
  async (req: Idem & { staffId: string; name: string; title: string }): Promise<StaffWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      requirePermission(a, "structure.edit", null);
      fromPublicId("staff", req.staffId);
      const name = req.name.trim();
      if (!name) throw coded.invalidArgument("tenancy_staff_need_name", "staff need a name");
      if (name.length > 120)
        throw coded.invalidArgument(
          "tenancy_name_is_at_most_120_characters",
          "a name is at most 120 characters",
        );
      if (!(req.title in TITLE_LABEL))
        throw coded.invalidArgument(
          "tenancy_title_is_head_coach_coach_assistant",
          "title is head_coach, coach, assistant_coach, front_desk or admin",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateStaff",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above (academy-wide); the not-found is the row's own
          // existence in this academy.
          const x = await read(a, (_em, academy) => academy);
          const s = x.staff.find((z) => z.staffId === req.staffId && z.status === "active");
          if (!s) throw coded.notFound("tenancy_staff_member_not_found", "staff member not found");
          const before = { name: s.name, title: staffTitle(s.title) };
          if (before.name === name && before.title === req.title) return staffWire(s, x);
          await withTenant(await getOrm(), a, async (em) => {
            await em.execute(
              `UPDATE structure_staff
                  SET profile = profile || jsonb_build_object('name', ?::text, 'title', ?::text),
                      revision = revision + 1, updated_at = now()
                WHERE tenant_id = ?::uuid AND staff_id = ?`,
              [
                name,
                req.title,
                fromPublicId("tenant", a.tenantID),
                fromPublicId("staff", s.staffId),
              ],
            );
            await publishStaff(a.tenantID, em, s.staffId);
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, x.root.path, "staff", s.staffId, "update"),
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "staff.updated",
            scopePath: x.root.path,
            target: { type: "staff", id: s.staffId, label: name },
            changes: [
              { field: "name", before: before.name, after: name, class: "pii" },
              { field: "title", before: before.title, after: req.title, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return staffWire({ ...s, name, title: req.title }, x);
        },
      );
    }),
);

// --- the coach's teams (mobile) --------------------------------------------------------------------

/**
 * ACA-3482: a suspended academy's coach still takes the register and reads the team's medical
 * status, so the coach's teams and the team carry `safety-read` and answer while suspended only
 * behind `safety.suspendedRegisterReads` (lib/read-only.ts `admitSuspendedRegisterRead`).
 */
const registerReadsFlag = () =>
  config.platformCapabilityFlag({ key: SUSPENDED_REGISTER_READS_FLAG });

/** `GET /tenancy/my-teams` — the teams the caller coaches (their staff record's assignments). */
export const myTeams = api(
  {
    expose: true,
    tags: ["safety-read"],
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/my-teams",
  },
  async (): Promise<{
    teams: {
      team: TeamWire;
      branchName: string;
      role: string;
      athleteCount: number;
    }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await admitSuspendedRegisterRead(a.tenantStatus, registerReadsFlag);
      await gate.requireModule("teams", a.tenantID);
      const x = await read(a, (_em, academy) => academy);
      const me = x.staff.find((s) => s.userId === a.userID && s.status === "active");
      const mine = x.teams.filter(
        (t) =>
          t.status === "active" &&
          ((me && t.coaches.some((c) => c.staffId === me.staffId)) ||
            a.grants.some(
              (g) =>
                (g.role === "coach" || g.role === "head_coach") &&
                (t.scopePath === g.scopePath || t.scopePath.startsWith(`${g.scopePath}.`)),
            )),
      );
      const counts = await enrollmentCounts(
        a.tenantID,
        mine.map((t) => t.id),
      );
      const branchName = (sid: string) => x.branches.find((b) => b.scopeId === sid)?.name ?? "";
      return {
        teams: mine
          .sort((p, q) => p.name.localeCompare(q.name))
          .map((t) => {
            const c = me ? t.coaches.find((k) => k.staffId === me.staffId) : undefined;
            return {
              team: stripTeam(t),
              branchName: branchName(t.branchScopeId),
              role: c?.role === "head_coach" ? "head_coach" : "assistant",
              athleteCount: counts[t.id] ?? 0,
            };
          }),
      };
    }),
);

/**
 * `GET /tenancy/teams/:teamId` — the team, its coaches and upcoming sessions (the roster is
 * people's; the http adapter joins `GET /people/athletes?teamId=`). Staff reach on the team.
 */
export const teamDetail = api(
  {
    expose: true,
    tags: ["safety-read"],
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/teams/:teamId",
  },
  async ({
    teamId,
  }: {
    teamId: string;
  }): Promise<{
    team: TeamWire;
    branchName: string;
    seasonName: string;
    coaches: (StaffWire & { role: string })[];
    canManage: boolean;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await admitSuspendedRegisterRead(a.tenantStatus, registerReadsFlag);
      await gate.requireModule("teams", a.tenantID);
      fromPublicId("team", teamId);
      const x = await read(a, (_em, academy) => academy);
      const t = x.teams.find((z) => z.id === teamId);
      // A staff grant on (or above) the team: a guardian's grant sits on the academy root and
      // must not open every team (api-e2e, ACA-482).
      const reach =
        t &&
        (can(a, "structure.view", t.scopePath) ||
          holdsStaffRole(
            a.grants.filter(
              (g) =>
                a.grantedPaths.includes(g.scopePath) &&
                (t.scopePath === g.scopePath || t.scopePath.startsWith(`${g.scopePath}.`)),
            ),
          ));
      if (!t || !reach) throw coded.notFound("tenancy_team_not_found", "team not found");
      return {
        team: stripTeam(t),
        branchName: x.branches.find((b) => b.scopeId === t.branchScopeId)?.name ?? "",
        seasonName: x.seasons.find((s) => s.id === t.seasonId)?.name ?? "",
        coaches: t.coaches.flatMap((c) => {
          const s = x.staff.find((z) => z.staffId === c.staffId);
          return s
            ? [{ ...staffWire(s, x), role: c.role === "head_coach" ? "head_coach" : "assistant" }]
            : [];
        }),
        canManage: can(a, "structure.edit", t.scopePath),
      };
    }),
);

export { TITLE_LABEL as STAFF_TITLE_LABELS };

/**
 * The caller's own staff record in the active academy — created, or refreshed if they already
 * have one (the profile is merged, so a refresh never drops a field). The caller must hold a
 * staff role grant here; nobody can create a record for someone else. Used by `joinStaff` (an
 * accepted invite) and by a first official-photo submit (staff-photos.ts: the founding owner of a
 * self-serve academy has no record until then). Runs in the caller's tenant transaction.
 */
export async function ensureOwnStaffRecord(
  em: EntityManager,
  a: Caller,
  req: { name: string; title: string; email: string | null; office: boolean },
  /** The caller asked iam (`activeStaff`) already: custom-role staff pass too (staff photos). */
  opts: { staffVerified?: boolean } = {},
): Promise<{ staffId: string }> {
  if (!opts.staffVerified && !holdsStaffRole(a.grants))
    throw coded.permissionDenied(
      "tenancy_no_staff_role_in_this_academy",
      "no staff role in this academy",
    );
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const rows = await em.execute<{ staff_id: string }[]>(
    `SELECT staff_id::text AS staff_id FROM structure_staff WHERE tenant_id = ?::uuid AND profile->>'userId' = ? LIMIT 1`,
    [tenantUuid, a.userID],
  );
  const staffId = rows[0] ? toPublicId("staff", rows[0].staff_id) : newPublicId("staff");
  const profile: StaffProfile = {
    staffId,
    userId: a.userID,
    name: req.name.trim() || (await callerName(a)),
    title: TITLE_LABEL[req.title] ?? req.title,
    email: req.email,
    office: req.office,
    status: "active",
  };
  await em.execute(
    `INSERT INTO structure_staff (tenant_id, staff_id, profile, revision, updated_at)
     VALUES (${TENANT}, ?, ?::jsonb, 1, now())
     ON CONFLICT (tenant_id, staff_id) DO UPDATE
       SET profile = structure_staff.profile || EXCLUDED.profile, revision = structure_staff.revision + 1, updated_at = now()`,
    [fromPublicId("staff", staffId), JSON.stringify(profile)],
  );
  await publishStaff(a.tenantID, em, staffId);
  return { staffId };
}

/**
 * Internal (iam, when a staff invite is accepted): the caller's own staff record in the active
 * academy — created, or refreshed if they already have one. The caller must already hold a
 * staff role grant here (the invite gave it); nobody can create a record for someone else.
 */
export const joinStaff = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/tenancy/structure/join-staff",
    tags: ["writes-as-caller"],
  },
  async (req: {
    name: string;
    title: string;
    email: string | null;
    office: boolean;
  }): Promise<{ staffId: string }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, (em) => ensureOwnStaffRecord(em, a, req));
    }),
);
