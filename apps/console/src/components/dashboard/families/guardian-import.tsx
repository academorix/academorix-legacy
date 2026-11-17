import { useImportGuardians } from "@academorix/api/react";
import {
  GUARDIAN_IMPORT_COLUMNS,
  GUARDIAN_IMPORT_TEMPLATE_CSV,
  MAX_GUARDIAN_IMPORT_ROWS,
  REQUIRED_GUARDIAN_IMPORT_COLUMNS,
} from "@academorix/domain";
import { useState } from "react";

import { HoldInvitesOption } from "@/components/platform/hold-invites";
import { HeldInvitesCard } from "@/components/dashboard/setup/held-invites-card";
import {
  ImportRoute,
  type ImportResult,
  type ImportSpec,
} from "@/components/platform/import-route";
import { checkHead, createdCounts, joinParts } from "@/components/platform/import-route-model";

/*
 * /people/guardians/import (row 12.28) — the shared ImportDrawer over the guardian importer:
 * one guardian ↔ athlete link per row, the athlete named by ID (ATH-000123) or full name.
 * Validate is the server dry run; Confirm links only the valid rows and sends each new guardian
 * the same invite as Link guardian. One idempotency key per import.
 */

const SPEC: ImportSpec<ImportResult<typeof useImportGuardians>> = {
  base: "console.guardians.import",
  columns: GUARDIAN_IMPORT_COLUMNS,
  required: REQUIRED_GUARDIAN_IMPORT_COLUMNS,
  maxRows: MAX_GUARDIAN_IMPORT_ROWS,
  template: { filename: "guardians-template", csv: GUARDIAN_IMPORT_TEMPLATE_CSV },
  createdLabel: "console.guardians.import.countLinked",
  check: (r) => ({
    ...checkHead(r),
    rows: r.rows.map((row) => ({
      line: row.line,
      label: joinParts([row.raw.first_name, row.raw.last_name], " "),
      detail: joinParts([row.raw.email, row.raw.athlete], " · ") || undefined,
      errors: row.errors,
      warnings: row.warnings,
    })),
  }),
  commit: createdCounts,
};

export function ImportGuardiansRoute() {
  const { mutateAsync } = useImportGuardians();
  const [held, setHeld] = useState(false);
  return (
    <ImportRoute
      confirmExtra={<HoldInvitesOption held={held} onChange={setHeld} />}
      followUp={<HeldInvitesCard />}
      spec={SPEC}
      write={(a) => mutateAsync(a.dryRun ? a : { ...a, holdInvites: held })}
    />
  );
}
