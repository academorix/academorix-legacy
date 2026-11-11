import {
  defaultImportSeasonId,
  sport,
  validateTeamImport,
  type SportKey,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard, rowFailureReason } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { checkTeamInput, loadAcademy, saveTeamAs } from "./console";
import { getOrm } from "./orm";

/*
 * `POST /tenancy/teams/import` (row 12.28) — the team CSV behind the console's ImportDrawer.
 * Dry run = the per-row report (`validateTeamImport` against the branches the caller may
 * create teams in, the academy's enabled sports and its existing teams); a commit creates every
 * valid row through the same path as "New team". The whole commit is idempotent on its key, and
 * a retry after a partial failure is safe too: rows already created now read as duplicates.
 */

const MAX_CSV_BYTES = 500_000;

interface ImportTeamsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
}

export interface TeamImportRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
}

export interface TeamImportResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: TeamImportRowWire[];
  /** Public team ids created by a commit (empty on a dry run). */
  created: string[];
  /** Rows not created, each with a reason safe to show (empty on a dry run). */
  failed: { line: number; reason: string }[];
}

export const importTeams = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/teams/import" },
  async (req: ImportTeamsRequest): Promise<TeamImportResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.csv.length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "tenancy_file_is_too_large_500_kb",
          "the file is too large (500 KB max)",
        );
      const run = async (): Promise<TeamImportResultWire> => {
        const orm = await getOrm();
        const x = await withTenant(orm, a, (em) => loadAcademy(em, a.tenantID));
        const branches = x.branches.filter(
          (b) => can(a, "teams.create", b.path) || can(a, "structure.edit", b.path),
        );
        if (!branches.length)
          throw coded.permissionDenied(
            "tenancy_missing_permission_teams_create",
            "missing permission teams.create",
          );
        const report = validateTeamImport(req.csv, {
          branches,
          sports: x.tenantSports
            .filter((s) => s.enabled)
            .map((s) => ({ key: s.sportKey, name: sport(s.sportKey as SportKey).name })),
          existing: x.teams.map((t) => ({ branchScopeId: t.branchScopeId, name: t.name })),
          seasons: x.seasons.map((s) => ({ id: s.id, name: s.name, status: s.status })),
        });
        const wire = {
          total: report.total,
          valid: report.valid,
          invalid: report.invalid,
          fileErrors: [...report.fileErrors],
          ignoredColumns: [...report.ignoredColumns],
          rows: report.rows.map((r) => ({
            line: r.line,
            raw: r.raw as Record<string, string>,
            errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
          })),
        };
        if (req.dryRun) return { ...wire, dryRun: true, created: [], failed: [] };
        if (report.fileErrors.length)
          throw coded.failedPrecondition("tenancy_failed_precondition", report.fileErrors[0]!);
        if (!report.valid)
          throw coded.failedPrecondition(
            "tenancy_no_valid_rows_to_import",
            "No valid rows to import",
          );
        const created: string[] = [];
        const failed: { line: number; reason: string }[] = [];
        // Each row stands alone; a retry of the file is safe (a created team reads as a duplicate).
        for (const r of report.rows) {
          if (!r.row) continue;
          try {
            // The file may name a season (J7). People only enrols into a team that is in a season,
            // so a team imported without one could not take athletes: place it in the academy's
            // current season when that is clear.
            const input = {
              ...r.row,
              seasonId: r.row.seasonId ?? defaultImportSeasonId(x.seasons),
              coaches: [],
            };
            checkTeamInput(input);
            const team = await saveTeamAs(a, input, `${req.idempotencyKey}:${r.line}`);
            created.push(team.id);
          } catch (e) {
            failed.push({ line: r.line, reason: rowFailureReason(e, "importTeams row") });
          }
        }
        return { ...wire, dryRun: false, created, failed };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            { tenant: a.tenantID, op: "importTeams", key: req.idempotencyKey },
            run,
          );
    }),
);
