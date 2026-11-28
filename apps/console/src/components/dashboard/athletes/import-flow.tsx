import { useTrack } from "@academorix/analytics/react";
import { useAthleteImports, useImportAthletes } from "@academorix/api/react";
import {
  ATHLETE_IMPORT_TEMPLATE_CSV,
  IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  REQUIRED_IMPORT_COLUMNS,
} from "@academorix/domain";
import { useState } from "react";

import { HoldInvitesOption } from "@/components/platform/hold-invites";
import { HeldInvitesCard } from "@/components/dashboard/setup/held-invites-card";
import { AthleteImportsUndo } from "./import-undo";
import {
  ImportRoute,
  type ImportResult,
  type ImportSpec,
} from "@/components/platform/import-route";
import { checkHead, joinParts } from "@/components/platform/import-route-model";

/*
 * /athletes/import — the shared ImportDrawer (Upload → Map → Validate → Confirm → Complete)
 * over the athlete importer: the Validate step is the server dry run, Confirm creates only the
 * valid rows. One idempotency key per import. "Recent imports", each with its own undo
 * (ACA-688), sits under the first step and on the last one, which then waits for the person.
 */

const SPEC: ImportSpec<ImportResult<typeof useImportAthletes>> = {
  base: "console.athletes.import",
  columns: IMPORT_COLUMNS,
  required: REQUIRED_IMPORT_COLUMNS,
  maxRows: MAX_IMPORT_ROWS,
  template: { filename: "athletes-template", csv: ATHLETE_IMPORT_TEMPLATE_CSV },
  counted: true,
  check: ({ report: r }, t) => ({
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
  }),
  commit: (r) => ({
    created: r.created.length,
    skipped: r.report.invalid,
    failed: r.failed,
    incomplete: r.incomplete,
    jobId: r.jobId,
    queued: r.queued,
  }),
};

export function ImportAthletesRoute() {
  const { mutateAsync } = useImportAthletes();
  const track = useTrack();
  const [held, setHeld] = useState(false);
  // The last step waits for the person only when there is an import to offer an undo for (owners and admins).
  const imports = useAthleteImports();
  return (
    <ImportRoute
      confirmExtra={<HoldInvitesOption held={held} onChange={setHeld} />}
      followUp={
        <>
          <HeldInvitesCard />
          <AthleteImportsUndo />
        </>
      }
      holdComplete={(imports.data?.items.length ?? 0) > 0}
      spec={SPEC}
      uploadExtra={<AthleteImportsUndo />}
      write={async (a) => {
        if (a.dryRun) return mutateAsync(a);
        const r = await mutateAsync({ ...a, holdInvites: held });
        // One event per athlete created inside the request; the result carries ids only, so no
        // sport. A queued import (row 20.14) creates them in the background, untracked here.
        r.created.forEach(() => track("athlete_registered", { sport: "none", source: "import" }));
        return r;
      }}
    />
  );
}
