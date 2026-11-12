import { useImportStaffInvites } from "@academorix/api/react";
import {
  MAX_STAFF_IMPORT_ROWS,
  REQUIRED_STAFF_IMPORT_COLUMNS,
  STAFF_IMPORT_COLUMNS,
  STAFF_IMPORT_TEMPLATE_CSV,
} from "@academorix/domain";
import { useMemo } from "react";

import { ImportDrawer, type ImportCheck } from "@/components/platform/import-drawer";
import { useT } from "@/lib/i18n";

/*
 * /people/staff/import and /people/coaches/import (row 12.28) — the shared ImportDrawer over the
 * staff importer: one invite per row (email, name, role). Validate is the server dry run (with
 * the plan's staff-login room); Confirm invites only the valid rows. One idempotency key per import.
 */

export function ImportStaffRoute() {
  const t = useT();
  const { mutateAsync } = useImportStaffInvites();

  const fields = useMemo(
    () =>
      STAFF_IMPORT_COLUMNS.map((key) => ({
        key,
        label: t(`console.staff.import.field.${key}`),
        required: REQUIRED_STAFF_IMPORT_COLUMNS.includes(key),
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
            label: row.raw.email ?? "",
            detail: [row.raw.name, row.raw.role].filter(Boolean).join(" · ") || undefined,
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
        willCreate: (count) => t("console.staff.import.willCreate", { count }),
        willSkip: (count) => t("console.staff.import.willSkip", { count }),
        imported: (count) => t("console.staff.import.imported", { count }),
        confirmNote: t("console.staff.import.confirmNote"),
      }}
      description={t("console.staff.import.description")}
      fields={fields}
      next={t("console.staff.import.next")}
      createdLabel={t("console.staff.import.countInvited")}
      maxRows={MAX_STAFF_IMPORT_ROWS}
      template={{ filename: "staff-template", csv: STAFF_IMPORT_TEMPLATE_CSV }}
      title={t("console.staff.import.title")}
    />
  );
}
