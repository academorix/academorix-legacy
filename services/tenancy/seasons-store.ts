import {
  REGISTRY_SPORTS,
  registrationState,
  sport,
  type RegistrationState,
} from "@academorix/domain";
import { toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * Registration windows and age rules per season (migration 5_season_rules): the row shapes,
 * readers and the pure derived fields the season screens show. Tenant isolation is the caller's
 * `withTenant` + RLS — every read here runs on the transaction's `em` and sees one tenant.
 */

export type WindowScopeWire =
  | { kind: "season" }
  | { kind: "programme"; sportKey: string }
  | { kind: "team"; teamId: string };

export interface WindowWire {
  id: string;
  seasonId: string;
  name: string;
  opensAt: string;
  closesAt: string;
  capacity: number | null;
  registered: number;
  scope: WindowScopeWire;
}
export interface AgeRuleWire {
  id: string;
  seasonId: string;
  ageGroup: string;
  cutoff: string;
  minAge: number | null;
  maxAge: number;
}

interface WindowRow {
  window_id: string;
  season_id: string;
  name: string;
  opens_at: Date | string;
  closes_at: Date | string;
  capacity: number | null;
  registered: number;
  scope: WindowScopeWire;
}
interface RuleRow {
  rule_id: string;
  season_id: string;
  age_group: string;
  cutoff: Date | string;
  min_age: number | null;
  max_age: number;
}

const iso = (v: Date | string) => (v instanceof Date ? v : new Date(v)).toISOString();
const day = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

export const windowFromRow = (r: WindowRow): WindowWire => ({
  id: toPublicId("window", r.window_id),
  seasonId: toPublicId("season", r.season_id),
  name: r.name,
  opensAt: iso(r.opens_at),
  closesAt: iso(r.closes_at),
  capacity: r.capacity,
  registered: r.registered,
  scope: r.scope,
});
export const ruleFromRow = (r: RuleRow): AgeRuleWire => ({
  id: toPublicId("ageRule", r.rule_id),
  seasonId: toPublicId("season", r.season_id),
  ageGroup: r.age_group,
  cutoff: day(r.cutoff),
  minAge: r.min_age,
  maxAge: r.max_age,
});

export const WINDOW_COLUMNS = `window_id::text AS window_id, season_id::text AS season_id, name,
  opens_at, closes_at, capacity, registered, scope`;
export const RULE_COLUMNS = `rule_id::text AS rule_id, season_id::text AS season_id, age_group,
  cutoff::text AS cutoff, min_age, max_age`;

/** Every window / age rule of the transaction's tenant (RLS filters the rest). */
export async function loadSeasonRules(em: EntityManager, tenantUuid: string) {
  const windows = (
    await em.execute<WindowRow[]>(
      `SELECT ${WINDOW_COLUMNS} FROM structure_registration_windows WHERE tenant_id = ?::uuid ORDER BY opens_at, window_id`,
      [tenantUuid],
    )
  ).map(windowFromRow);
  const ageRules = (
    await em.execute<RuleRow[]>(
      `SELECT ${RULE_COLUMNS} FROM structure_age_rules WHERE tenant_id = ?::uuid ORDER BY max_age, rule_id`,
      [tenantUuid],
    )
  ).map(ruleFromRow);
  return { windows, ageRules };
}

export async function loadWindow(
  em: EntityManager,
  tenantUuid: string,
  windowUuid: string,
  seasonUuid: string,
) {
  const rows = await em.execute<WindowRow[]>(
    `SELECT ${WINDOW_COLUMNS} FROM structure_registration_windows WHERE tenant_id = ?::uuid AND window_id = ? AND season_id = ?`,
    [tenantUuid, windowUuid, seasonUuid],
  );
  return rows[0] ? windowFromRow(rows[0]) : null;
}
export async function loadRule(
  em: EntityManager,
  tenantUuid: string,
  ruleUuid: string,
  seasonUuid: string,
) {
  const rows = await em.execute<RuleRow[]>(
    `SELECT ${RULE_COLUMNS} FROM structure_age_rules WHERE tenant_id = ?::uuid AND rule_id = ? AND season_id = ?`,
    [tenantUuid, ruleUuid, seasonUuid],
  );
  return rows[0] ? ruleFromRow(rows[0]) : null;
}

/** What the window admits, as a label ("Whole season", the sport's name, the team's name). */
export function windowScopeLabel(w: WindowWire, teamName: (id: string) => string | undefined) {
  switch (w.scope.kind) {
    case "season":
      return "Whole season";
    case "programme": {
      const { sportKey } = w.scope;
      const key = REGISTRY_SPORTS.find((k) => k === sportKey);
      return key === undefined ? sportKey : sport(key).name;
    }
    case "team":
      return teamName(w.scope.teamId) ?? "Team";
  }
}

const REG_RANK: Record<RegistrationState, number> = { open: 3, full: 2, scheduled: 1, closed: 0 };

/** The most permissive state across a season's windows; null = no windows. */
export function seasonRegistration(windows: readonly WindowWire[], now: Date) {
  const states = windows.map((w) => registrationState(w, now));
  return states.length
    ? states.reduce((best, st) => (REG_RANK[st] > REG_RANK[best] ? st : best))
    : null;
}
