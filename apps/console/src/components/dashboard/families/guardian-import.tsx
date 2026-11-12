import { useImportGuardians } from "@academorix/api/react";
import {
  GUARDIAN_IMPORT_COLUMNS,
  GUARDIAN_IMPORT_TEMPLATE_CSV,
  MAX_GUARDIAN_IMPORT_ROWS,
  REQUIRED_GUARDIAN_IMPORT_COLUMNS,
} from "@academorix/domain";
import { useMemo, useState } from "react";

import { HoldInvitesOption } from "@/components/platform/hold-invites";
import { HeldInvitesCard } from "@/components/dashboard/setup/held-invites-card";
import { ImportDrawer, type ImportCheck } from "@/components/platform/import-drawer";
import { useT } from "@/lib/i18n";

/*
 * /people/guardians/import (row 12.28) — the shared ImportDrawer over the guardian importer:
 * one guardian ↔ athlete link per row, the athlete named by ID (ATH-000123) or full name.
 * Validate is the server dry run; Confirm links only the valid rows and sends each new guardian
 * the same invite as Link guardian. One idempotency key per import.
 */

export function ImportGuardiansRoute() {
  const t = useT();
  const { mutateAsync } = useImportGuardians();
  const [held, setHeld] = useState(false);

  const fields = useMemo(
    () =>
      GUARDIAN_IMPORT_COLUMNS.map((key) => ({
        key,
        label: t(`console.guardians.import.field.${key}`),
        required: REQUIRED_GUARDIAN_IMPORT_COLUMNS.includes(key),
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
            label: [row.raw.first_name, row.raw.last_name].filter(Boolean).join(" "),
            detail: [row.raw.email, row.raw.athlete].filter(Boolean).join(" · ") || undefined,
            errors: row.errors,
            warnings: row.warnings,
          })),
        };
      }}
      commit={async (csv, idempotencyKey) => {
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey, holdInvites: held });
        return {
          created: r.created.length,
          skipped: r.invalid,
          failed: r.failed,
          jobId: r.jobId,
          queued: r.queued,
        };
      }}
      confirmExtra={<HoldInvitesOption held={held} onChange={setHeld} />}
      copy={{
        willCreate: (count) => t("console.guardians.import.willCreate", { count }),
        willSkip: (count) => t("console.guardians.import.willSkip", { count }),
        imported: (count) => t("console.guardians.import.imported", { count }),
        confirmNote: t("console.guardians.import.confirmNote"),
      }}
      description={t("console.guardians.import.description")}
      fields={fields}
      next={t("console.guardians.import.next")}
      followUp={<HeldInvitesCard />}
      createdLabel={t("console.guardians.import.countLinked")}
      maxRows={MAX_GUARDIAN_IMPORT_ROWS}
      template={{ filename: "guardians-template", csv: GUARDIAN_IMPORT_TEMPLATE_CSV }}
      title={t("console.guardians.import.title")}
    />
  );
}
