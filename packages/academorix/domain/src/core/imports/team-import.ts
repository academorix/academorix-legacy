import { parseCsv, type FieldError } from "../people/athlete-drafts";
import type { TeamLevel } from "../people/people";

/*
 * Team CSV import (row 12.28): the same Upload → Map → Validate → Confirm flow as athletes,
 * over the team fields the "New team" form asks for. Pure — the server re-runs it with the
 * academy's branches, enabled sports and existing teams and creates only rows without errors.
 * A team already in the branch (same name) is an error, so retrying a half-finished import
 * never creates a duplicate.
 */

export const TEAM_IMPORT_COLUMNS = [
  "name",
  "branch",
  "sport",
  "age_group",
  "level",
  "capacity",
  "season",
] as const;
export type TeamImportColumn = (typeof TEAM_IMPORT_COLUMNS)[number];
export const REQUIRED_TEAM_IMPORT_COLUMNS: readonly TeamImportColumn[] = [
  "name",
  "sport",
  "age_group",
];
export const TEAM_LEVELS: readonly TeamLevel[] = ["foundation", "development", "advanced", "elite"];
export const MAX_TEAM_IMPORT_ROWS = 200;
/** Same defaults as the "New team" form. */
export const TEAM_IMPORT_DEFAULTS = { level: "development" as TeamLevel, capacity: 18 };

/** Example rows are fictional; `branch` stays empty because branch names are the academy's own. */
export const TEAM_IMPORT_TEMPLATE_CSV = [
  TEAM_IMPORT_COLUMNS.join(","),
  "U10 Blue,,football,U10,foundation,16,",
  "U14 Elite,,football,U14,elite,20,",
].join("\r\n");

export interface TeamImportRow {
  name: string;
  branchScopeId: string;
  sportKey: string;
  ageGroup: string;
  level: TeamLevel;
  capacity: number;
  /** The season the team belongs to (`ssn_…`), null when the column is empty or absent. */
  seasonId: string | null;
}

export interface TeamImportRowResult {
  line: number;
  raw: Partial<Record<TeamImportColumn, string>>;
  row: TeamImportRow | null;
  errors: readonly FieldError[];
}

export interface TeamImportReport {
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly TeamImportRowResult[];
  total: number;
  valid: number;
  invalid: number;
}

export interface TeamImportContext {
  /** Branches the caller may create teams in, matched by (case-insensitive) name. */
  branches: readonly { scopeId: string; name: string }[];
  /** Enabled sports, matched by key or (case-insensitive) name. */
  sports: readonly { key: string; name: string }[];
  /** Teams already in the academy (duplicate check on branch + name). */
  existing: readonly { branchScopeId: string; name: string }[];
  /**
   * The academy's seasons, matched by (case-insensitive) name. Optional: a file may name no
   * season (J7). A closed or archived season can't take a new team.
   */
  seasons?: readonly { id: string; name: string; status: string }[];
}

const norm = (s: string) => s.trim().toLowerCase();

export function validateTeamImport(text: string, ctx: TeamImportContext): TeamImportReport {
  const parsed = parseCsv(text);
  const empty = (fileErrors: string[], ignoredColumns: string[] = []): TeamImportReport => ({
    fileErrors,
    ignoredColumns,
    rows: [],
    total: 0,
    valid: 0,
    invalid: 0,
  });
  if (parsed.length === 0) return empty(["The file is empty"]);
  const index = new Map<TeamImportColumn, number>();
  const ignored: string[] = [];
  parsed[0]!.cells.forEach((cell, i) => {
    const h = cell.toLowerCase().replace(/[\s-]+/g, "_");
    if ((TEAM_IMPORT_COLUMNS as readonly string[]).includes(h) && !index.has(h as TeamImportColumn))
      index.set(h as TeamImportColumn, i);
    else ignored.push(cell);
  });
  const missing = REQUIRED_TEAM_IMPORT_COLUMNS.filter((c) => !index.has(c));
  const body = parsed.slice(1);
  const fileErrors: string[] = [];
  if (missing.length)
    fileErrors.push(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  if (body.length === 0) fileErrors.push("No teams below the header row");
  if (body.length > MAX_TEAM_IMPORT_ROWS)
    fileErrors.push(`At most ${MAX_TEAM_IMPORT_ROWS} teams per file — this one has ${body.length}`);
  if (fileErrors.length) return empty(fileErrors, ignored);

  const taken = new Set(ctx.existing.map((t) => `${t.branchScopeId}|${norm(t.name)}`));
  const onlyBranch = ctx.branches.length === 1 ? ctx.branches[0]! : null;

  const rows = body.map(({ line, cells }): TeamImportRowResult => {
    const raw: Partial<Record<TeamImportColumn, string>> = {};
    for (const [col, i] of index) raw[col] = cells[i] ?? "";
    const get = (c: TeamImportColumn) => raw[c]?.trim() ?? "";
    const errors: FieldError[] = [];

    const name = get("name");
    if (!name) errors.push({ field: "name", message: "A team needs a name" });
    else if (name.length > 80) errors.push({ field: "name", message: "At most 80 characters" });

    const branchCell = get("branch");
    const branch = branchCell
      ? ctx.branches.find((b) => norm(b.name) === norm(branchCell))
      : onlyBranch;
    if (!branch)
      errors.push({
        field: "branch",
        message: branchCell ? `No branch called "${branchCell}"` : "Name the branch",
      });

    const sportCell = get("sport");
    const sport = ctx.sports.find(
      (s) => s.key === norm(sportCell) || norm(s.name) === norm(sportCell),
    );
    if (!sport)
      errors.push({
        field: "sport",
        message: sportCell ? `"${sportCell}" isn't a sport this academy runs` : "Name the sport",
      });

    const ageGroup = get("age_group");
    if (!ageGroup) errors.push({ field: "age_group", message: "A team needs an age group" });

    const levelCell = norm(get("level"));
    const level = levelCell
      ? (TEAM_LEVELS as readonly string[]).includes(levelCell)
        ? (levelCell as TeamLevel)
        : null
      : TEAM_IMPORT_DEFAULTS.level;
    if (!level)
      errors.push({ field: "level", message: `Level is one of ${TEAM_LEVELS.join(", ")}` });

    const capCell = get("capacity");
    const capacity = capCell ? Number(capCell) : TEAM_IMPORT_DEFAULTS.capacity;
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200)
      errors.push({ field: "capacity", message: "Capacity is a whole number from 1 to 200" });

    const seasonCell = get("season");
    let seasonId: string | null = null;
    if (seasonCell) {
      const found = (ctx.seasons ?? []).find((x) => norm(x.name) === norm(seasonCell));
      if (!found) errors.push({ field: "season", message: `No season called "${seasonCell}"` });
      else if (found.status === "closed" || found.status === "archived")
        errors.push({ field: "season", message: `"${found.name}" is ${found.status}` });
      else seasonId = found.id;
    }

    if (branch && name) {
      const key = `${branch.scopeId}|${norm(name)}`;
      if (taken.has(key))
        errors.push({ field: "name", message: `"${name}" is already a team in ${branch.name}` });
      else taken.add(key); // a second row with the same name in the file is a duplicate too
    }

    return {
      line,
      raw,
      errors,
      row:
        errors.length || !branch || !sport || !level
          ? null
          : {
              name,
              branchScopeId: branch.scopeId,
              sportKey: sport.key,
              ageGroup,
              level,
              capacity,
              seasonId,
            },
    };
  });
  const valid = rows.filter((r) => r.row).length;
  return {
    fileErrors: [],
    ignoredColumns: ignored,
    rows,
    total: rows.length,
    valid,
    invalid: rows.length - valid,
  };
}

/**
 * The season a team imported without one lands in: the active season, else the only upcoming
 * one. Null when there is none or the choice is ambiguous (two upcoming seasons): the team is
 * then created without a season and must be placed in one before athletes can join it.
 */
export function defaultImportSeasonId(
  seasons: readonly { id: string; status: string }[],
): string | null {
  const active = seasons.filter((x) => x.status === "active");
  if (active.length === 1) return active[0]!.id;
  if (active.length > 1) return null;
  const upcoming = seasons.filter((x) => x.status === "upcoming");
  return upcoming.length === 1 ? upcoming[0]!.id : null;
}
