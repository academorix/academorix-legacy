import { useImportTeams } from "@academorix/api/react";
import {
  MAX_TEAM_IMPORT_ROWS,
  REQUIRED_TEAM_IMPORT_COLUMNS,
  TEAM_IMPORT_COLUMNS,
  TEAM_IMPORT_TEMPLATE_CSV,
} from "@academorix/domain";

import {
  ImportRoute,
  type ImportResult,
  type ImportSpec,
} from "@/components/platform/import-route";
import { checkHead, createdCounts, joinParts } from "@/components/platform/import-route-model";

/*
 * /teams/import (row 12.28) — the shared ImportDrawer over the team importer: Validate is the
 * server dry run, Confirm creates only the valid rows. One idempotency key per import.
 */

const SPEC: ImportSpec<ImportResult<typeof useImportTeams>> = {
  base: "console.teams.import",
  columns: TEAM_IMPORT_COLUMNS,
  required: REQUIRED_TEAM_IMPORT_COLUMNS,
  maxRows: MAX_TEAM_IMPORT_ROWS,
  template: { filename: "teams-template", csv: TEAM_IMPORT_TEMPLATE_CSV },
  check: (r) => ({
    ...checkHead(r),
    rows: r.rows.map((row) => ({
      line: row.line,
      label: row.raw.name ?? "",
      detail: joinParts([row.raw.branch, row.raw.sport, row.raw.age_group], " · ") || undefined,
      errors: row.errors,
      warnings: [],
    })),
  }),
  commit: createdCounts,
};

export function ImportTeamsRoute() {
  const { mutateAsync } = useImportTeams();
  return <ImportRoute spec={SPEC} write={mutateAsync} />;
}
