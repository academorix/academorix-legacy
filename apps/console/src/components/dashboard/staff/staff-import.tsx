import { useImportStaffInvites } from "@academorix/api/react";
import {
  MAX_STAFF_IMPORT_ROWS,
  REQUIRED_STAFF_IMPORT_COLUMNS,
  STAFF_IMPORT_COLUMNS,
  STAFF_IMPORT_TEMPLATE_CSV,
} from "@academorix/domain";

import {
  ImportRoute,
  type ImportResult,
  type ImportSpec,
} from "@/components/platform/import-route";
import { checkHead, createdCounts, joinParts } from "@/components/platform/import-route-model";

/*
 * /people/staff/import and /people/coaches/import (row 12.28) — the shared ImportDrawer over the
 * staff importer: one invite per row (email, name, role). Validate is the server dry run (with
 * the plan's staff-login room); Confirm invites only the valid rows. One idempotency key per import.
 */

const SPEC: ImportSpec<ImportResult<typeof useImportStaffInvites>> = {
  base: "console.staff.import",
  columns: STAFF_IMPORT_COLUMNS,
  required: REQUIRED_STAFF_IMPORT_COLUMNS,
  maxRows: MAX_STAFF_IMPORT_ROWS,
  template: { filename: "staff-template", csv: STAFF_IMPORT_TEMPLATE_CSV },
  createdLabel: "console.staff.import.countInvited",
  check: (r) => ({
    ...checkHead(r),
    rows: r.rows.map((row) => ({
      line: row.line,
      label: row.raw.email ?? "",
      detail: joinParts([row.raw.name, row.raw.role], " · ") || undefined,
      errors: row.errors,
      warnings: [],
    })),
  }),
  commit: createdCounts,
};

export function ImportStaffRoute() {
  const { mutateAsync } = useImportStaffInvites();
  return <ImportRoute spec={SPEC} write={mutateAsync} />;
}
