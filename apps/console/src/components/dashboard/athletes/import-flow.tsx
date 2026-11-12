import { useTrack } from "@academorix/analytics/react";
import { useImportAthletes } from "@academorix/api/react";
import {
  ATHLETE_IMPORT_TEMPLATE_CSV,
  IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  REQUIRED_IMPORT_COLUMNS,
} from "@academorix/domain";
import { useMemo, useState } from "react";

import { HoldInvitesOption } from "@/components/platform/hold-invites";
import { HeldInvitesCard } from "@/components/dashboard/setup/held-invites-card";
import { ImportDrawer, type ImportCheck } from "@/components/platform/import-drawer";
import { useT } from "@/lib/i18n";

/*
 * /athletes/import — the shared ImportDrawer (Upload → Map → Validate → Confirm → Complete)
 * over the athlete importer: the Validate step is the server dry run, Confirm creates only the
 * valid rows. One idempotency key per import.
 */

export function ImportAthletesRoute() {
  const t = useT();
  const importer = useImportAthletes();
  const track = useTrack();
  const [held, setHeld] = useState(false);
  // `mutateAsync` is stable per render of the hook owner; the drawer reads it through a ref.
  const { mutateAsync } = importer;

  const fields = useMemo(
    () =>
      IMPORT_COLUMNS.map((key) => ({
        key,
        label: t(`console.athletes.import.field.${key}`),
        required: REQUIRED_IMPORT_COLUMNS.includes(key),
      })),
    [t],
  );

  return (
    <ImportDrawer
      check={async (csv): Promise<ImportCheck> => {
        const { report: r } = await mutateAsync({ csv, dryRun: true });
        return {
          total: r.total,
          valid: r.valid,
          invalid: r.invalid,
          fileErrors: r.fileErrors,
          ignoredColumns: r.ignoredColumns,
          rows: r.rows.map((row) => ({
            line: row.line,
            label: [row.raw.first_name, row.raw.last_name].filter(Boolean).join(" "),
            detail: [row.raw.date_of_birth, row.raw.team].filter(Boolean).join(" · ") || undefined,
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
      }}
      commit={async (csv, idempotencyKey) => {
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey, holdInvites: held });
        // One event per athlete created inside the request; the result carries ids only, so no
        // sport. A queued import (row 20.14) creates them in the background, untracked here.
        r.created.forEach(() => track("athlete_registered", { sport: "none", source: "import" }));
        return {
          created: r.created.length,
          skipped: r.report.invalid,
          failed: r.failed,
          incomplete: r.incomplete,
          jobId: r.jobId,
          queued: r.queued,
        };
      }}
      confirmExtra={<HoldInvitesOption held={held} onChange={setHeld} />}
      copy={{
        willCreate: (count) => `${count} ${t("console.athletes.import.willCreate", { count })}`,
        willSkip: (count) => `${count} ${t("console.athletes.import.willSkip", { count })}`,
        imported: (count) => t("console.athletes.import.imported", { count }),
        confirmNote: t("console.athletes.import.confirmNote"),
      }}
      description={t("console.athletes.import.description")}
      fields={fields}
      next={t("console.athletes.import.next")}
      followUp={<HeldInvitesCard />}
      maxRows={MAX_IMPORT_ROWS}
      template={{ filename: "athletes-template", csv: ATHLETE_IMPORT_TEMPLATE_CSV }}
      title={t("console.athletes.import.title")}
    />
  );
}
