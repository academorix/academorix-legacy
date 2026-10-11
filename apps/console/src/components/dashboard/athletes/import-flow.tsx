import { type ImportResult } from "@academorix/api";
import { useImportAthletes } from "@academorix/api/react";
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS } from "@academorix/domain";
import {
  ArrowDownToLine,
  CircleCheck,
  CircleExclamation,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Description, Label, TextArea, TextField } from "@heroui/react";
import { type Translate } from "@academorix/i18n";
import { type AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { downloadCsv } from "../crud/csv";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { errorSentence, notify } from "@/components/platform/notify";
import { withCsvCell } from "./import-csv";
import { StepNote } from "./register-flow";
/*
 * /athletes/import — CSV bulk import (focus tier): Upload → Check (a server dry run: per-row
 * errors and warnings) → Confirm (creates only the valid rows). One idempotency key per
 * import; the file never leaves the browser except to the import endpoint.
 */

interface ImportValues {
  [k: string]: unknown;
  idempotencyKey: string;
  fileName: string;
  csv: string;
  /** The csv the dry run below was made for (a new file needs a new check). */
  checkedCsv: string;
  valid: number;
  invalid: number;
  fileErrors: number;
}

const TEMPLATE = [
  IMPORT_COLUMNS.join(","),
  "Omar,Haddad,2014-03-09,male,Rania,Haddad,rania.haddad@example.com,+971500000001,mother,U12 Boys,7",
].join("\r\n");

function UploadStep({ values, set, errors, showErrors }: StepRenderProps<ImportValues, null>) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const read = (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    void file
      .text()
      .then((text) => {
        set("csv", text);
        set("fileName", file.name);
      })
      .finally(() => setReading(false));
  };
  return (
    <div className="space-y-4">
      <StepNote>
        {t("console.athletes.import.rowsNote", { max: MAX_IMPORT_ROWS })}{" "}
        <span className="type-data">{IMPORT_COLUMNS.join(", ")}</span>.{" "}
        {t("console.athletes.import.formatNote")}
      </StepNote>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          accept=".csv,text/csv"
          aria-label={t("console.athletes.import.csvFile")}
          className="sr-only"
          type="file"
          onChange={(e) => read(e.target.files?.[0])}
        />
        <Button isPending={reading} variant="secondary" onPress={() => input.current?.click()}>
          {t("console.athletes.import.chooseFile")}
        </Button>
        <Button variant="ghost" onPress={() => downloadCsv("athletes-template", TEMPLATE)}>
          <ArrowDownToLine aria-hidden className="size-4" />
          {t("console.athletes.import.downloadTemplate")}
        </Button>
        {values.fileName ? <span className="type-small text-muted">{values.fileName}</span> : null}
      </div>
      <TextField
        className="w-full"
        isInvalid={showErrors && Boolean(errors.csv)}
        name="csv"
        value={values.csv}
        onChange={(v) => {
          set("csv", v);
          if (values.fileName) set("fileName", "");
        }}
      >
        <Label>{t("console.athletes.import.paste")}</Label>
        <TextArea className="type-data w-full text-xs" rows={8} />
        <Description>{t("console.athletes.import.headerRow")}</Description>
      </TextField>
      {showErrors && errors.csv ? <StepNote tone="danger">{errors.csv}</StepNote> : null}
    </div>
  );
}

function CheckStep({ values, set, errors, showErrors }: StepRenderProps<ImportValues, null>) {
  const t = useT();
  const dry = useImportAthletes();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    dry
      .mutateAsync({ csv: values.csv, dryRun: true })
      .then((r) => {
        if (!live) return;
        setResult(r);
        set("checkedCsv", values.csv);
        set("valid", r.report.valid);
        set("invalid", r.report.invalid);
        set("fileErrors", r.report.fileErrors.length);
      })
      .catch((e: unknown) => live && setError(errorSentence(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.csv]);

  const rows = useMemo(
    () =>
      [...(result?.report.rows ?? [])].sort(
        (a, b) => (b.errors.length ? 1 : 0) - (a.errors.length ? 1 : 0) || a.line - b.line,
      ),
    [result],
  );

  if (error) return <StepNote tone="danger">{error}</StepNote>;
  if (!result)
    return (
      <p aria-busy="true" className="type-small text-muted" role="status">
        {values.fileName
          ? t("console.athletes.import.checkingFile", { file: values.fileName })
          : t("console.athletes.import.checking")}
      </p>
    );
  const r = result.report;
  return (
    <div className="space-y-4">
      {r.fileErrors.length ? (
        <StepNote tone="danger">{r.fileErrors.join(" ")}</StepNote>
      ) : (
        <dl className="grid grid-cols-3 gap-3">
          {[
            [t("console.athletes.import.rows"), r.total],
            [t("console.athletes.import.ready"), r.valid],
            [t("console.athletes.import.withErrors"), r.invalid],
          ].map(([label, n]) => (
            <div key={label} className="rounded-md bg-surface-secondary p-3">
              <dt className="type-label text-muted">{label}</dt>
              <dd className="type-data text-lg">{n}</dd>
            </div>
          ))}
        </dl>
      )}
      {r.ignoredColumns.length ? (
        <StepNote>
          {t("console.athletes.import.ignoredColumns", { columns: r.ignoredColumns.join(", ") })}
        </StepNote>
      ) : null}
      {rows.length ? (
        <ul
          aria-label={t("console.athletes.import.resultsLabel")}
          className="divide-y divide-separator rounded-lg border border-separator"
        >
          {rows.map((row) => (
            <li key={row.line} className="space-y-1 px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">
                  {[row.raw.first_name, row.raw.last_name].filter(Boolean).join(" ") || "—"}
                  <span className="type-small ms-2 font-normal text-muted">
                    {t("console.athletes.import.line", { n: row.line })}
                    {row.raw.date_of_birth ? ` · ${row.raw.date_of_birth}` : ""}
                    {row.raw.team ? ` · ${row.raw.team}` : ""}
                  </span>
                </p>
                {row.errors.length ? null : (
                  <span className="type-small inline-flex items-center gap-1 text-success">
                    <CircleCheck aria-hidden className="size-3.5" />
                    {t("console.athletes.import.ready")}
                  </span>
                )}
              </div>
              {row.errors.length ? (
                <ul className="type-small space-y-0.5 text-danger">
                  {row.errors.map((e, i) => (
                    <li key={i} className="flex items-start gap-1">
                      <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        {e.code === "import.ageRange" && e.params
                          ? t("console.athletes.import.ageRange", {
                              team: e.params.team ?? "",
                              from: e.params.from ?? "",
                              to: e.params.to ?? "",
                            })
                          : e.field
                            ? t("console.athletes.import.errorField", {
                                field: e.field.replace(/_/g, " "),
                                message: e.message,
                              })
                            : t("console.athletes.import.error", { message: e.message })}
                        {e.code === "import.ageRange" && e.params?.suggestedTeam ? (
                          <Button
                            className="ms-2"
                            size="sm"
                            variant="secondary"
                            onPress={() => {
                              set(
                                "csv",
                                withCsvCell(values.csv, row.line, "team", e.params!.suggestedTeam!),
                              );
                              if (values.fileName) set("fileName", "");
                            }}
                          >
                            {t("console.athletes.import.useAgeGroup", {
                              team: e.params.suggestedTeam,
                            })}
                          </Button>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {row.warnings.length ? (
                <ul className="type-small space-y-0.5 text-warning">
                  {row.warnings.map((w, i) => (
                    <li key={i} className="flex items-start gap-1">
                      <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      <span>{t("console.athletes.import.warning", { message: w.message })}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {showErrors && errors.check ? <StepNote tone="danger">{errors.check}</StepNote> : null}
      <p className="type-small text-muted">{t("console.athletes.import.fixHint")}</p>
    </div>
  );
}

const makeImportFlow = (t: Translate<AcademorixMessageKey>) =>
  defineCreateFlow<ImportValues, null>({
    id: "m2.import-athletes",
    resource: "athletes",
    tier: "focus",
    module: "M2",
    title: t("console.athletes.import.title"),
    description: t("console.athletes.import.description"),
    submitLabel: t("console.athletes.import.title"),
    review: false,
    draft: false,
    initialValues: () => ({
      idempotencyKey: crypto.randomUUID(),
      fileName: "",
      csv: "",
      checkedCsv: "",
      valid: 0,
      invalid: 0,
      fileErrors: 0,
    }),
    steps: [
      {
        id: "upload",
        title: t("console.athletes.import.upload"),
        render: (p) => <UploadStep {...p} />,
        validate: (v): Record<string, string> =>
          v.csv.trim() ? {} : { csv: t("console.athletes.import.needCsv") },
      },
      {
        id: "check",
        title: t("console.athletes.import.check"),
        description: t("console.athletes.import.checkHint"),
        render: (p) => <CheckStep {...p} />,
        validate: (v): Record<string, string> =>
          v.checkedCsv !== v.csv
            ? { check: t("console.athletes.import.waitCheck") }
            : v.fileErrors
              ? { check: t("console.athletes.import.fixFile") }
              : v.valid === 0
                ? { check: t("console.athletes.import.noneReady") }
                : {},
      },
      {
        id: "confirm",
        title: t("console.athletes.import.confirm"),
        render: ({ values }) => (
          <div className="space-y-3">
            <p className="text-base">
              <span className="type-data font-semibold">{values.valid}</span>{" "}
              {t("console.athletes.import.willCreate", { count: values.valid })}
              {values.invalid ? (
                <>
                  ; <span className="type-data">{values.invalid}</span>{" "}
                  {t("console.athletes.import.willSkip", { count: values.invalid })}
                </>
              ) : null}
              .
            </p>
            <StepNote>{t("console.athletes.import.confirmNote")}</StepNote>
          </div>
        ),
      },
    ],
  });

export function ImportAthletesRoute() {
  const t = useT();
  const importFlow = useMemo(() => makeImportFlow(t), [t]);
  const commit = useImportAthletes();
  return (
    <CreateFlow
      data={null}
      flow={importFlow}
      onSubmit={async (v) => {
        const r = await commit.mutateAsync({
          csv: v.csv,
          dryRun: false,
          idempotencyKey: v.idempotencyKey,
        });
        notify.success(t("console.athletes.import.imported", { count: r.created.length }), {
          description: r.report.invalid
            ? t("console.athletes.import.skipped", { count: r.report.invalid })
            : undefined,
        });
      }}
    />
  );
}
