import { useImportAthletes } from "@academorix/api/react";
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS, REQUIRED_IMPORT_COLUMNS } from "@academorix/domain";
import { useMemo } from "react";

import { ImportDrawer, type ImportCheck } from "@/components/platform/import-drawer";
import { useT } from "@/lib/i18n";

/*
 * /athletes/import — the shared ImportDrawer (Upload → Map → Validate → Confirm → Complete)
 * over the athlete importer: the Validate step is the server dry run, Confirm creates only the
 * valid rows. One idempotency key per import.
 */

const TEMPLATE = [
  IMPORT_COLUMNS.join(","),
  "Omar,Haddad,2014-03-09,male,Rania,Haddad,rania.haddad@example.com,+971500000001,mother,U12 Boys,7,",
].join("\r\n");

export function ImportAthletesRoute() {
  const t = useT();
  const importer = useImportAthletes();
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
        const r = await mutateAsync({ csv, dryRun: false, idempotencyKey });
        return { created: r.created.length, skipped: r.report.invalid };
      }}
      copy={{
        willCreate: (count) => `${count} ${t("console.athletes.import.willCreate", { count })}`,
        willSkip: (count) => `${count} ${t("console.athletes.import.willSkip", { count })}`,
        imported: (count) => t("console.athletes.import.imported", { count }),
        skipped: (count) => t("console.athletes.import.skipped", { count }),
        confirmNote: t("console.athletes.import.confirmNote"),
      }}
      description={t("console.athletes.import.description")}
      fields={fields}
      maxRows={MAX_IMPORT_ROWS}
      template={{ filename: "athletes-template", csv: TEMPLATE }}
      title={t("console.athletes.import.title")}
    />
  );
}
