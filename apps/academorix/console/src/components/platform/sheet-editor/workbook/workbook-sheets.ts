import { useTrack } from "@academorix/analytics/react";
import {
  useImportAthletes,
  useImportGuardians,
  useImportStaffInvites,
  useImportTeams,
} from "@academorix/api/react";
import {
  ATHLETE_IMPORT_TEMPLATE_CSV,
  GUARDIAN_IMPORT_COLUMNS,
  GUARDIAN_IMPORT_TEMPLATE_CSV,
  IMPORT_COLUMNS,
  MAX_GUARDIAN_IMPORT_ROWS,
  MAX_IMPORT_ROWS,
  MAX_STAFF_IMPORT_ROWS,
  MAX_TEAM_IMPORT_ROWS,
  REQUIRED_GUARDIAN_IMPORT_COLUMNS,
  REQUIRED_IMPORT_COLUMNS,
  REQUIRED_STAFF_IMPORT_COLUMNS,
  REQUIRED_TEAM_IMPORT_COLUMNS,
  STAFF_IMPORT_COLUMNS,
  STAFF_IMPORT_TEMPLATE_CSV,
  TEAM_IMPORT_COLUMNS,
  TEAM_IMPORT_TEMPLATE_CSV,
} from "@academorix/domain";

import { useT } from "@/components/i18n/i18n";

import type { ImportField } from "#components/platform/import-csv";
import type { ImportCheck, ImportCommitResult } from "#components/platform/import-drawer-model";
import { checkHead, createdCounts, importKeys, joinParts } from "#components/platform/import-route-model";
import type { SheetId } from "./workbook-model";

/*
 * The workbook's four sheets: the columns, limits and words come from the same domain constants
 * and message keys as the four stand-alone importers (athletes, guardians, staff invites, teams),
 * and each sheet writes through the importer's own hook: a dry run to check, the real call to
 * commit. The report and result mappers copy those importers', so a sheet reads the same either way.
 */

export interface SheetMeta {
  id: SheetId;
  /** Base of the importer's message keys (its title, field names and sentences). */
  base: string;
  columns: readonly string[];
  required: readonly string[];
  maxRows: number;
  template: { filename: string; csv: string };
  /** Message key of the created count's label when "Created" is the wrong word. */
  createdLabel?: string;
}

export const SHEET_META: Record<SheetId, SheetMeta> = {
  teams: {
    id: "teams",
    base: "console.teams.import",
    columns: TEAM_IMPORT_COLUMNS,
    required: REQUIRED_TEAM_IMPORT_COLUMNS,
    maxRows: MAX_TEAM_IMPORT_ROWS,
    template: { filename: "teams-template", csv: TEAM_IMPORT_TEMPLATE_CSV },
  },
  athletes: {
    id: "athletes",
    base: "console.athletes.import",
    columns: IMPORT_COLUMNS,
    required: REQUIRED_IMPORT_COLUMNS,
    maxRows: MAX_IMPORT_ROWS,
    template: { filename: "athletes-template", csv: ATHLETE_IMPORT_TEMPLATE_CSV },
  },
  guardians: {
    id: "guardians",
    base: "console.guardians.import",
    columns: GUARDIAN_IMPORT_COLUMNS,
    required: REQUIRED_GUARDIAN_IMPORT_COLUMNS,
    maxRows: MAX_GUARDIAN_IMPORT_ROWS,
    template: { filename: "guardians-template", csv: GUARDIAN_IMPORT_TEMPLATE_CSV },
    createdLabel: "console.guardians.import.countLinked",
  },
  staff: {
    id: "staff",
    base: "console.staff.import",
    columns: STAFF_IMPORT_COLUMNS,
    required: REQUIRED_STAFF_IMPORT_COLUMNS,
    maxRows: MAX_STAFF_IMPORT_ROWS,
    template: { filename: "staff-template", csv: STAFF_IMPORT_TEMPLATE_CSV },
    createdLabel: "console.staff.import.countInvited",
  },
};

type Say = (key: string, params?: Record<string, unknown>) => string;

/** The importer's fields with their own labels (the same words as its stand-alone drawer). */
export function sheetFields(meta: SheetMeta, t: Say): ImportField[] {
  const k = importKeys(meta.base);
  return meta.columns.map((key) => ({
    key,
    label: t(k.field(key)),
    required: meta.required.includes(key),
  }));
}

/** "12 teams imported": the importer's own sentence for a count. */
export const sheetImported = (meta: SheetMeta, t: Say, count: number) =>
  t(importKeys(meta.base).imported, { count });

export interface SheetWriter {
  /** A server dry run of the mapped file: nothing is created. */
  check(csv: string): Promise<ImportCheck>;
  /** Creates the valid rows; `key` is stable for this sheet of this workbook. */
  commit(csv: string, key: string): Promise<ImportCommitResult>;
}

/**
 * The four writers. `held` is the workbook's "hold family invite emails" choice: it goes with the
 * athletes' and guardians' commits only (staff invites are not family invites).
 */
export function useSheetWriters(held: boolean): Record<SheetId, SheetWriter> {
  const t = useT() as Say;
  const track = useTrack();
  const teams = useImportTeams().mutateAsync;
  const athletes = useImportAthletes().mutateAsync;
  const guardians = useImportGuardians().mutateAsync;
  const staff = useImportStaffInvites().mutateAsync;

  return {
    teams: {
      check: async (csv) => {
        const r = await teams({ csv, dryRun: true });
        return {
          ...checkHead(r),
          rows: r.rows.map((row) => ({
            line: row.line,
            label: row.raw.name ?? "",
            detail:
              joinParts([row.raw.branch, row.raw.sport, row.raw.age_group], " · ") || undefined,
            errors: row.errors,
            warnings: [],
          })),
        };
      },
      commit: async (csv, key) =>
        createdCounts(await teams({ csv, dryRun: false, idempotencyKey: key })),
    },
    athletes: {
      check: async (csv) => {
        const { report: r } = await athletes({ csv, dryRun: true });
        return {
          ...checkHead(r),
          rows: r.rows.map((row) => ({
            line: row.line,
            label: joinParts([row.raw.first_name, row.raw.last_name], " "),
            detail: joinParts([row.raw.date_of_birth, row.raw.team], " · ") || undefined,
            // An age-group mismatch reads as a sentence and offers the right team (3.13).
            errors: row.errors.map((e) =>
              e.code === "import.ageRange" && e.params
                ? {
                    message: t("console.athletes.import.ageRange", {
                      team: e.params.team ?? "",
                      from: e.params.from ?? "",
                      to: e.params.to ?? "",
                    }),
                    fix: e.params.suggestedTeam
                      ? {
                          label: t("console.athletes.import.useAgeGroup", {
                            team: e.params.suggestedTeam,
                          }),
                          field: "team",
                          value: e.params.suggestedTeam,
                        }
                      : undefined,
                  }
                : e,
            ),
            warnings: row.warnings.map((w) => w.message),
          })),
        };
      },
      commit: async (csv, key) => {
        const r = await athletes({ csv, dryRun: false, idempotencyKey: key, holdInvites: held });
        // One event per athlete created inside the request, as the stand-alone import sends it.
        r.created.forEach(() => track("athlete_registered", { sport: "none", source: "import" }));
        return {
          created: r.created.length,
          skipped: r.report.invalid,
          failed: r.failed,
          incomplete: r.incomplete,
          jobId: r.jobId,
          queued: r.queued,
        };
      },
    },
    guardians: {
      check: async (csv) => {
        const r = await guardians({ csv, dryRun: true });
        return {
          ...checkHead(r),
          rows: r.rows.map((row) => ({
            line: row.line,
            label: joinParts([row.raw.first_name, row.raw.last_name], " "),
            detail: joinParts([row.raw.email, row.raw.athlete], " · ") || undefined,
            errors: row.errors,
            warnings: row.warnings,
          })),
        };
      },
      commit: async (csv, key) =>
        createdCounts(
          await guardians({ csv, dryRun: false, idempotencyKey: key, holdInvites: held }),
        ),
    },
    staff: {
      check: async (csv) => {
        const r = await staff({ csv, dryRun: true });
        return {
          ...checkHead(r),
          rows: r.rows.map((row) => ({
            line: row.line,
            label: row.raw.email ?? "",
            detail: joinParts([row.raw.name, row.raw.role], " · ") || undefined,
            errors: row.errors,
            warnings: [],
          })),
        };
      },
      commit: async (csv, key) =>
        createdCounts(await staff({ csv, dryRun: false, idempotencyKey: key })),
    },
  };
}
