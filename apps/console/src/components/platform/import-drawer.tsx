import { useJob } from "@academorix/api/react";
import { parseCsv } from "@academorix/domain";
import {
  ArrowDownToLine,
  CircleCheck,
  CircleExclamation,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Description, Label, TextArea, TextField } from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { downloadCsv } from "@/components/dashboard/crud/csv";
import {
  ProgressTabs,
  ResourceDrawer,
  RouteDrawer,
  useOverlayLayer,
  useRouteOverlay,
  type ProgressStatus,
} from "@/components/dashboard/drawer";
import { JobProgress } from "@/components/dashboard/notifications/running-jobs";
import { SelectField } from "@/components/dashboard/pickers";
import { useT } from "@/lib/i18n";

import {
  applyMapping,
  autoMap,
  csvCell,
  missingRequired,
  type ImportField,
  type ImportMapping,
} from "./import-csv";
import { errorSentence, notify } from "./notify";
import { Notice } from "./notice";

/*
 * ImportDrawer (spec 056 §11): the one import flow. A drawer stepper — Upload → Map →
 * Validate → Confirm → Complete — with back / step / close in the header and back / next /
 * finish in the footer. The caller supplies the importer's fields, a dry-run `check` and a
 * `commit`; the file never leaves the browser except to those two calls.
 */

export interface ImportRowReport {
  line: number;
  label: string;
  detail?: string;
  /** `fix` offers a one-click rewrite of one cell of this row (e.g. "Use U12 Boys"). */
  errors: readonly {
    field?: string;
    message: string;
    fix?: { label: string; field: string; value: string };
  }[];
  warnings: readonly string[];
}

export interface ImportCheck {
  total: number;
  valid: number;
  invalid: number;
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly ImportRowReport[];
}

/**
 * What a commit answers. A commit is a background job (row 20.14): a small file finishes inside
 * the request (`created` counts it, with the rows the server could not create and why); a larger
 * one is `queued` — `created` is 0 and the job (`jobId`) reports its progress, and any rows it
 * could not import, here and in the notification centre's "Running" group.
 */
export interface ImportCommitResult {
  created: number;
  skipped: number;
  /** Rows not created, each with a reason safe to show; running the import again retries them. */
  failed?: readonly { line: number; reason: string }[];
  /** Created, but a follow-up (invite, notice) did not all go out. */
  incomplete?: readonly { line: number; reason: string }[];
  jobId?: string | null;
  queued?: boolean;
}

export interface ImportDrawerProps {
  title: string;
  description?: string;
  fields: readonly ImportField[];
  maxRows: number;
  template: { filename: string; csv: string };
  /** A server dry run of the mapped file: nothing is created. */
  check(csv: string): Promise<ImportCheck>;
  /** Creates the valid rows; `idempotencyKey` is stable for one import. */
  commit(csv: string, idempotencyKey: string): Promise<ImportCommitResult>;
  /** Plural-aware sentences: "12 athletes will be created". */
  copy: {
    willCreate(count: number): string;
    willSkip(count: number): string;
    imported(count: number): string;
    skipped(count: number): string;
    confirmNote: string;
  };
  /** The server writes nothing while any row has errors: Next waits for a clean file. */
  allOrNothing?: boolean;
  /** An option of this import (a switch), shown under the summary on the Confirm step. */
  confirmExtra?: ReactNode;
  /** A follow-up action, shown on the Complete step. */
  completeExtra?: ReactNode;
}

const STEPS = ["upload", "map", "validate", "confirm", "complete"] as const;
const NONE = "";

function Body(props: ImportDrawerProps) {
  const { fields, commit, copy } = props;
  const checkRef = useRef(props.check);
  checkRef.current = props.check;
  const t = useT();
  const layer = useOverlayLayer();
  const { handleSuccess } = useRouteOverlay();
  const fileInput = useRef<HTMLInputElement>(null);
  const key = useRef(crypto.randomUUID());

  const [step, setStep] = useState(0);
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [report, setReport] = useState<ImportCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [done, setDone] = useState<ImportCommitResult | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  const parsed = useMemo(() => parseCsv(csv).map((r) => r.cells), [csv]);
  const headers = parsed[0] ?? [];
  const mapped = useMemo(() => applyMapping(parsed, fields, mapping), [parsed, fields, mapping]);
  const missing = missingRequired(fields, mapping);

  // Unsaved while there is a file in flight; a finished import has nothing to lose.
  useEffect(() => layer.setDirty(csv.trim() !== "" && step < 4), [layer, csv, step]);

  const read = (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    void file
      .text()
      .then((text) => {
        setCsv(text);
        setFileName(file.name);
      })
      .finally(() => setReading(false));
  };

  // Validate runs the dry run whenever the mapped file changes.
  const runCheck = useCallback(() => {
    let live = true;
    setReport(null);
    setCheckError(null);
    checkRef
      .current(mapped)
      .then((r) => live && setReport(r))
      .catch((e: unknown) => live && setCheckError(errorSentence(e)));
    return () => {
      live = false;
    };
  }, [mapped]);
  useEffect(() => (step === 2 ? runCheck() : undefined), [step, runCheck]);

  const rowCount = Math.max(parsed.length - 1, 0);
  const tooMany = rowCount > props.maxRows;
  const canLeaveValidate =
    Boolean(report) &&
    !report!.fileErrors.length &&
    report!.valid > 0 &&
    // An all-or-nothing import (the server refuses a file with errors) waits for a clean file.
    (!props.allOrNothing || report!.invalid === 0);

  const next = async () => {
    setShowErrors(true);
    if (step === 0) {
      if (!csv.trim() || headers.length === 0 || rowCount === 0 || tooMany) return;
      setMapping(autoMap(headers, fields));
    }
    if (step === 1 && missing.length) return;
    if (step === 2 && !canLeaveValidate) return;
    if (step === 3) {
      setCommitting(true);
      try {
        const r = await commit(mapped, key.current);
        setDone(r);
        // A queued import answers at once; the bell's "Running" group follows it from here.
        if (r.queued) notify.info(t("console.import.queuedToast"));
        else notify.success(copy.imported(r.created));
      } catch (e) {
        notify.danger(errorSentence(e));
        return;
      } finally {
        setCommitting(false);
      }
    }
    setShowErrors(false);
    setStep(step + 1);
  };

  const statusOf = (i: number): ProgressStatus =>
    i < step ? "completed" : i === step ? "in-progress" : "not-started";
  const labels = STEPS.map((s) => t(`console.import.step.${s}`));
  const stepError =
    step === 0 && showErrors
      ? !csv.trim()
        ? t("console.import.needCsv")
        : headers.length === 0 || rowCount === 0
          ? t("console.import.noRows")
          : tooMany
            ? t("console.import.tooMany", { max: props.maxRows, count: rowCount })
            : null
      : null;

  const options = [
    { id: NONE, label: t("console.import.skipColumn") },
    ...headers.map((h, i) => ({
      id: String(i),
      label: h || t("console.import.columnN", { n: i + 1 }),
    })),
  ];

  const primaryLabel = [
    t("console.import.next"),
    t("console.import.next"),
    t("console.import.next"),
    t("console.import.start"),
    t("console.import.finish"),
  ][step]!;

  return (
    <ResourceDrawer
      hideCancel={step === 4}
      subtitle={t("console.import.stepOf", {
        n: step + 1,
        total: STEPS.length,
        name: labels[step]!,
      })}
      title={props.title}
      toolbar={
        <ProgressTabs
          current={step}
          label={t("console.import.stepsLabel")}
          steps={STEPS.map((id, i) => ({ id, title: labels[i]!, status: statusOf(i) }))}
          onSelect={(i) => {
            if (i < step && step < 4) setStep(i);
          }}
        />
      }
      primary={{
        label: primaryLabel,
        isPending: committing,
        isDisabled: (step === 2 && !canLeaveValidate) || (step === 1 && missing.length > 0),
        onPress: step === 4 ? () => handleSuccess() : () => void next(),
      }}
      onBack={step > 0 && step < 4 ? () => setStep(step - 1) : undefined}
      footerStart={
        step > 0 && step < 4 ? (
          <Button variant="ghost" onPress={() => setStep(step - 1)}>
            {t("console.import.back")}
          </Button>
        ) : null
      }
    >
      {step === 0 ? (
        <div className="space-y-4">
          {props.description ? <p className="type-small text-muted">{props.description}</p> : null}
          <Notice kind="info">
            {t("console.import.rowsNote", { max: props.maxRows })}{" "}
            <span className="type-data">{fields.map((f) => f.key).join(", ")}</span>
          </Notice>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              accept=".csv,text/csv"
              aria-label={t("console.import.csvFile")}
              className="sr-only"
              type="file"
              onChange={(e) => read(e.target.files?.[0])}
            />
            <Button
              isPending={reading}
              variant="secondary"
              onPress={() => fileInput.current?.click()}
            >
              {t("console.import.chooseFile")}
            </Button>
            <Button
              variant="ghost"
              onPress={() => downloadCsv(props.template.filename, props.template.csv)}
            >
              <ArrowDownToLine aria-hidden className="size-4" />
              {t("console.import.downloadTemplate")}
            </Button>
            {fileName ? <span className="type-small text-muted">{fileName}</span> : null}
          </div>
          <TextField
            className="w-full"
            isInvalid={Boolean(stepError)}
            name="csv"
            value={csv}
            onChange={(v) => {
              setCsv(v);
              setFileName("");
            }}
          >
            <Label>{t("console.import.paste")}</Label>
            <TextArea className="type-data w-full type-caption" rows={8} />
            <Description>{t("console.import.headerRow")}</Description>
          </TextField>
          {stepError ? (
            <p className="type-small text-danger" role="alert">
              {stepError}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === 1 ? (
        <div className="space-y-4">
          <p className="type-small text-muted">{t("console.import.mapHint")}</p>
          <ul className="divide-y divide-separator rounded-lg border border-separator">
            {fields.map((f) => {
              const unmapped = (mapping[f.key] ?? -1) < 0;
              return (
                <li key={f.key} className="grid items-center gap-2 px-4 py-3 sm:grid-cols-2">
                  <p className="font-medium">
                    {f.label}
                    {f.required ? (
                      <span className="type-small ms-2 font-normal text-muted">
                        {t("console.import.required")}
                      </span>
                    ) : null}
                  </p>
                  <SelectField
                    hideLabel
                    errorMessage={
                      showErrors && f.required && unmapped
                        ? t("console.import.mapRequired")
                        : undefined
                    }
                    label={t("console.import.mapFieldLabel", { field: f.label })}
                    options={options}
                    value={unmapped ? NONE : String(mapping[f.key])}
                    onChange={(v) => setMapping((m) => ({ ...m, [f.key]: v ? Number(v) : -1 }))}
                  />
                </li>
              );
            })}
          </ul>
          {showErrors && missing.length ? (
            <p className="type-small text-danger" role="alert">
              {t("console.import.missing", { fields: missing.map((f) => f.label).join(", ") })}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === 2 ? (
        <ValidateStep
          checkError={checkError}
          report={report}
          onFix={
            // shortcut: maps the dry run's line to a parsed row, so a quoted cell with a line
            // break shifts it; use a row index from the server if that ever matters.
            (line, field, value) => {
              const col = mapping[field] ?? -1;
              const rowAt = parsed[line - 1];
              if (col < 0 || !rowAt) return;
              const next = parsed.map((r) => [...r]);
              next[line - 1]![col] = value;
              setCsv(next.map((r) => r.map(csvCell).join(",")).join("\r\n"));
              setFileName("");
            }
          }
        />
      ) : null}

      {step === 3 ? (
        <div className="space-y-3">
          <p className="type-body">
            {copy.willCreate(report?.valid ?? 0)}
            {report?.invalid ? `; ${copy.willSkip(report.invalid)}` : ""}.
          </p>
          <Notice kind="info">{copy.confirmNote}</Notice>
          {props.confirmExtra}
        </div>
      ) : null}

      {step === 4 && done?.queued ? (
        <QueuedImport
          copy={copy}
          extra={props.completeExtra}
          jobId={done.jobId ?? null}
          skipped={report?.invalid ?? 0}
        />
      ) : null}

      {step === 4 && done && !done.queued ? (
        <div className="space-y-3" role="status">
          <p className="flex items-center gap-2 type-body font-semibold text-success">
            <CircleCheck aria-hidden className="size-5" />
            {copy.imported(done.created)}
          </p>
          {report?.invalid ? (
            <p className="type-small text-muted">{copy.skipped(done.skipped || report.invalid)}</p>
          ) : null}
          {done.failed?.length ? (
            <div className="space-y-1" role="alert">
              <p className="type-small font-semibold text-danger">
                {t("console.import.failedRows", { count: done.failed.length })}
              </p>
              <ul className="type-small list-disc space-y-0.5 ps-5 text-muted">
                {done.failed.map((f) => (
                  <li key={f.line}>
                    {t("console.import.failedRow", { n: f.line, reason: f.reason })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {done.incomplete?.length ? (
            <div className="space-y-1" role="status">
              <p className="type-small font-semibold text-warning">
                {t("console.import.incompleteRows", { count: done.incomplete.length })}
              </p>
              <ul className="type-small list-disc space-y-0.5 ps-5 text-muted">
                {done.incomplete.map((f) => (
                  <li key={f.line}>
                    {t("console.import.failedRow", { n: f.line, reason: f.reason })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {props.completeExtra}
        </div>
      ) : null}
    </ResourceDrawer>
  );
}

/**
 * The Complete step of a queued import (row 20.14): the job's live progress (the same bar as the
 * bell's "Running" group), then its outcome. Closing the drawer doesn't stop it.
 */
function QueuedImport({
  jobId,
  skipped,
  copy,
  extra,
}: {
  jobId: string | null;
  skipped: number;
  copy: ImportDrawerProps["copy"];
  /** Shown once the job finished (held invites: the "send now" button). */
  extra?: ReactNode;
}) {
  const t = useT();
  const { job } = useJob(jobId);
  if (job?.status === "done")
    return (
      <div className="space-y-3" role="status">
        <p className="flex items-center gap-2 type-body font-semibold text-success">
          <CircleCheck aria-hidden className="size-5" />
          {copy.imported(job.done)}
        </p>
        {skipped ? <p className="type-small text-muted">{copy.skipped(skipped)}</p> : null}
        {extra}
      </div>
    );
  if (job?.status === "failed")
    return (
      <div className="space-y-2" role="alert">
        <p className="flex items-center gap-2 type-body font-semibold text-danger">
          <CircleExclamation aria-hidden className="size-5" />
          {t("console.import.queuedFailed")}
        </p>
        <p className="type-small text-muted">{job.error ?? t("console.import.queuedFailedHint")}</p>
        {extra}
      </div>
    );
  return (
    <div aria-live="polite" className="space-y-4" role="status">
      <p className="type-body font-medium">{t("console.import.queued")}</p>
      {job ? <JobProgress job={job} /> : null}
      <p className="type-small rounded-md bg-surface-secondary px-3 py-2 text-muted">
        {t("console.import.queuedNote")}
      </p>
    </div>
  );
}

function ValidateStep({
  report,
  checkError,
  onFix,
}: {
  report: ImportCheck | null;
  checkError: string | null;
  onFix(line: number, field: string, value: string): void;
}) {
  const t = useT();
  const rows = useMemo(
    () =>
      [...(report?.rows ?? [])].sort(
        (a, b) => (b.errors.length ? 1 : 0) - (a.errors.length ? 1 : 0) || a.line - b.line,
      ),
    [report],
  );
  if (checkError)
    return (
      <p className="type-small text-danger" role="alert">
        {checkError}
      </p>
    );
  if (!report)
    return (
      <p aria-busy="true" className="type-small text-muted" role="status">
        {t("console.import.checking")}
      </p>
    );
  return (
    <div className="space-y-4">
      {report.fileErrors.length ? (
        <p className="type-small text-danger" role="alert">
          {report.fileErrors.join(" ")}
        </p>
      ) : (
        <dl className="grid grid-cols-3 gap-3">
          {[
            [t("console.import.rows"), report.total],
            [t("console.import.ready"), report.valid],
            [t("console.import.withErrors"), report.invalid],
          ].map(([label, n]) => (
            <div key={label} className="rounded-md bg-surface-secondary p-3">
              <dt className="type-label text-muted">{label}</dt>
              <dd className="type-data type-body-lg">{n}</dd>
            </div>
          ))}
        </dl>
      )}
      {report.ignoredColumns.length ? (
        <Notice kind="info">
          {t("console.import.ignoredColumns", { columns: report.ignoredColumns.join(", ") })}
        </Notice>
      ) : null}
      {rows.length ? (
        <ul
          aria-label={t("console.import.resultsLabel")}
          className="divide-y divide-separator rounded-lg border border-separator"
        >
          {rows.map((row) => (
            <li key={row.line} className="space-y-1 px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">
                  {row.label || "—"}
                  <span className="type-small ms-2 font-normal text-muted">
                    {t("console.import.line", { n: row.line })}
                    {row.detail ? ` · ${row.detail}` : ""}
                  </span>
                </p>
                {row.errors.length ? null : (
                  <span className="type-small inline-flex items-center gap-1 text-success">
                    <CircleCheck aria-hidden className="size-3.5" />
                    {t("console.import.ready")}
                  </span>
                )}
              </div>
              {row.errors.length ? (
                <ul className="type-small space-y-0.5 text-danger">
                  {row.errors.map((e, i) => (
                    <li key={i} className="flex items-start gap-1">
                      <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        {e.field
                          ? t("console.import.errorField", {
                              field: e.field.replace(/_/g, " "),
                              message: e.message,
                            })
                          : t("console.import.error", { message: e.message })}
                        {e.fix ? (
                          <Button
                            className="ms-2"
                            size="sm"
                            variant="secondary"
                            onPress={() => onFix(row.line, e.fix!.field, e.fix!.value)}
                          >
                            {e.fix.label}
                          </Button>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {row.warnings.length ? (
                <ul className="type-small space-y-0.5 text-warning-text">
                  {row.warnings.map((w, i) => (
                    <li key={i} className="flex items-start gap-1">
                      <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      <span>{t("console.import.warning", { message: w })}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="type-small text-muted">{t("console.import.fixHint")}</p>
    </div>
  );
}

/** A route-bound import drawer (`lg`). Mount it as a child route of the list. */
export function ImportDrawer(props: ImportDrawerProps) {
  return (
    <RouteDrawer ariaLabel={props.title} size="lg">
      <Body {...props} />
    </RouteDrawer>
  );
}
