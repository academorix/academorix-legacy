import { useImportTeams } from "@academorix/api/react";
import {
  MAX_TEAM_IMPORT_ROWS,
  REQUIRED_TEAM_IMPORT_COLUMNS,
  TEAM_IMPORT_COLUMNS,
  TEAM_IMPORT_TEMPLATE_CSV,
} from "@academorix/domain";
import { useMemo } from "react";

import { ImportDrawer, type ImportCheck } from "@/components/platform/import-drawer";
import { useT } from "@/lib/i18n";

/*
 * /teams/import (row 12.28) — the shared ImportDrawer over the team importer: Validate is the
 * server dry run, Confirm creates only the valid rows. One idempotency key per import.
 */

export function ImportTeamsRoute() {
  const t = useT();
  const { mutateAsync } = useImportTeams();

  const fields = useMemo(
    () =>
      TEAM_IMPORT_COLUMNS.map((key) => ({
        key,
        label: t(`console.teams.import.field.${key}`),
        required: REQUIRED_TEAM_IMPORT_COLUMNS.includes(key),
      })),
    [t],
  );

  return (
    <ImportDrawer
      check={async (csv): Promise<ImportCheck> => {
        const r = await mutateAsync({ csv, dryRun: true });
        return {
          total: r.total,
          valid: r.valid,
          invalid: r.invalid,
          fileErrors: r.fileErrors,
          ignoredColumns: r.ignoredColumns,
          rows: r.rows.map((row) => ({
            line: row.line,
            label: row.raw.name ?? "",
            detail:
              [row.raw.branch, row.raw.sport, row.raw.age_group].filter(Boolean).join(" · ") ||
              undefined,
            errors: row.errors,
            warnings: [],
          })),
        };
      }}
      commit={async (csv, idempotencyKey) => {
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey });
        return {
          created: r.created.length,
          skipped: r.invalid,
          failed: r.failed,
          jobId: r.jobId,
          queued: r.queued,
        };
      }}
      copy={{
        willCreate: (count) => t("console.teams.import.willCreate", { count }),
        willSkip: (count) => t("console.teams.import.willSkip", { count }),
        imported: (count) => t("console.teams.import.imported", { count }),
        skipped: (count) => t("console.teams.import.skipped", { count }),
        confirmNote: t("console.teams.import.confirmNote"),
      }}
      description={t("console.teams.import.description")}
      fields={fields}
      maxRows={MAX_TEAM_IMPORT_ROWS}
      template={{ filename: "teams-template", csv: TEAM_IMPORT_TEMPLATE_CSV }}
      title={t("console.teams.import.title")}
    />
  );
}
