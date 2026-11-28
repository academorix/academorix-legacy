import { DropZone } from "@heroui-pro/react/drop-zone";
import { useJob } from "@academorix/api/react";
import { parseCsv } from "@academorix/domain";
import {
  ArrowDownToLine,
  CircleCheck,
  CircleExclamation,
  Copy,
  ListCheck,
  TriangleExclamation,
  Wrench,
} from "@gravity-ui/icons";
import {
  Button,
  Description,
  Label,
  ProgressBar,
  Skeleton,
  TextArea,
  TextField,
} from "@heroui/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { downloadCsv } from "@/components/dashboard/crud/csv";
import {
  ProgressTabs,
  ResourceDrawer,
  RouteDrawer,
  useDrawerStep,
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
  columnKeys,
  isAutoMapping,
  mappedLineRows,
  matchSummary,
  missingRequired,
  rowsToCsv,
  type ImportField,
  type ImportMapping,
} from "./import-csv";
import {
  errorFileCsv,
  errorFileRows,
  errorsToText,
  groupErrors,
  lineRanges,
} from "./import-errors";
import { applyFix, offeredFixes, type FixId, type OfferedFix } from "./import-fixes";
import { openJobs } from "./events";
import { errorSentence, notify } from "./notify";
import { Notice } from "./notice";
import { SuccessState } from "./success-state";
import { useLatest } from "@/lib/use-latest";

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
    confirmNote: string;
  };
  /** The server writes nothing while any row has errors: Next waits for a clean file. */
  allOrNothing?: boolean;
  /** An option of this import (a switch), shown under the summary on the Confirm step. */
  confirmExtra?: ReactNode;
  /** The last step's "what happens next" (one or two plain sentences). */
  next?: string;
  /** The last step's follow-up actions (for example "Send invites now"). */
  followUp?: ReactNode;
  /** The label of the created count when "Created" is the wrong word ("Invited", "Linked"). */
  createdLabel?: string;
  /** Keep the step in the address as `?step=` (a refresh lands on the same step; no file, no step). */
  stepInUrl?: boolean;
}

const STEPS = ["upload", "map", "validate", "confirm", "complete"] as const;
const NONE = "";

function Body(props: ImportDrawerProps) {
  const { fields, commit, copy } = props;
  const checkRef = useLatest(props.check);
  const t = useT();
  const layer = useOverlayLayer();
  const { handleSuccess } = useRouteOverlay();
  const key = useRef(crypto.randomUUID());

  const [localStep, setLocalStep] = useState(0);
  const [urlStep, setUrlStep] = useDrawerStep(STEPS.length);
  const [csv, setCsv] = useState("");
  // In the address the step survives a refresh but the file does not: without a file, step one.
  const step = props.stepInUrl ? (csv.trim() === "" ? 0 : urlStep) : localStep;
  const setStep = props.stepInUrl ? setUrlStep : setLocalStep;
  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [report, setReport] = useState<ImportCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [done, setDone] = useState<ImportCommitResult | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  const parsed = useMemo(() => parseCsv(csv).map((r) => r.cells), [csv]);
  const headers = useMemo(() => parsed[0] ?? [], [parsed]);
  const mapped = useMemo(() => applyMapping(parsed, fields, mapping), [parsed, fields, mapping]);
  const missing = missingRequired(fields, mapping);
  const summary = useMemo(() => matchSummary(headers, fields, mapping), [headers, fields, mapping]);
  const columnName = (i: number) => headers[i] || t("console.import.columnN", { n: i + 1 });
  // The check reports lines of the mapped CSV; these lead back to the person's own rows.
  const lineRows = useMemo(
    () => mappedLineRows(parsed, fields, mapping),
    [parsed, fields, mapping],
  );
  const keys = useMemo(() => columnKeys(headers, fields, mapping), [headers, fields, mapping]);
  const fieldLabel = (field: string) =>
    fields.find((f) => f.key === field)?.label ?? field.replace(/[_.]/g, " ");
  const columnOf = (field: string) => {
    const at = mapping[field] ?? -1;
    return at >= 0 ? columnName(at) : undefined;
  };
  const valueAt = (line: number, field: string) => {
    const at = lineRows.get(line);
    const col = mapping[field] ?? -1;
    return at === undefined || col < 0 ? "" : (parsed[at]?.[col] ?? "");
  };
  // Fixes rewrite the parsed rows; the changed file is checked again straight away.
  const replaceRows = (rows: readonly (readonly string[])[]) => {
    setCsv(rowsToCsv(rows));
    setFileName("");
  };
  const fixes = useMemo<OfferedFix[]>(() => {
    if (!report?.invalid) return [];
    const errorFields = new Set(
      report.rows.flatMap((r) => r.errors.map((e) => e.field ?? "")).filter(Boolean),
    );
    return offeredFixes(parsed, keys, errorFields, true);
  }, [report, parsed, keys]);
  const runFix = (id: FixId) => {
    const before = csv;
    const { rows, changed } = applyFix(id, parsed, keys);
    replaceRows(rows);
    notify.success(t("console.import.fixed", { count: changed }), {
      undo: { label: t("console.import.undoA11y"), onUndo: () => setCsv(before) },
    });
  };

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
  }, [checkRef, mapped]);
  // oxlint-disable-next-line react/set-state-in-effect -- the dry run is server work: it starts when step 2 opens or the mapping changes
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
        // A queued import answers at once; the bell's "Running" group and the jobs centre
        // follow it from here.
        if (r.queued)
          notify.info(t("console.import.queuedToast"), {
            action: { label: t("console.jobs.openJobs"), onPress: () => openJobs(r.jobId) },
          });
        else notify.success(copy.imported(r.created));
      } catch (e) {
        // A file already importing (or another import holding the scope) offers its job (V3).
        notify.apiError(e);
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
          {/* The CSV is read here in the browser, never uploaded: the library DropZone, not
              FileDropzone (which stores files in the private bucket). */}
          <DropZone>
            <DropZone.Area
              aria-label={t("console.import.csvFile")}
              aria-busy={reading}
              onDrop={(e) => {
                const item = e.items.find((i) => i.kind === "file");
                if (item && item.kind === "file") void item.getFile().then(read);
              }}
            >
              <DropZone.Trigger>{t("console.import.chooseFile")}</DropZone.Trigger>
            </DropZone.Area>
            <DropZone.Input
              accept=".csv,text/csv"
              aria-label={t("console.import.csvFile")}
              onSelect={(list) => read(list[0])}
            />
          </DropZone>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              onPress={() => downloadCsv(props.template.filename, props.template.csv)}
            >
              <ArrowDownToLine aria-hidden className="size-4" />
              {t("console.import.downloadTemplate")}
            </Button>
            {fileName ? <span className="type-small text-muted">{fileName}</span> : null}
            {csv.trim() ? (
              <Button
                variant="ghost"
                onPress={() => {
                  setCsv("");
                  setFileName("");
                  setMapping({});
                  setShowErrors(false);
                }}
              >
                {t("console.import.startOver")}
              </Button>
            ) : null}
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
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="type-small text-muted">{t("console.import.mapHint")}</p>
            <Button
              isDisabled={isAutoMapping(headers, fields, mapping)}
              size="sm"
              variant="secondary"
              onPress={() => setMapping(autoMap(headers, fields))}
            >
              {t("console.import.resetMapping")}
            </Button>
          </div>
          <ul className="type-small space-y-1" aria-label={t("console.import.mapHint")}>
            {summary.auto.length ? (
              <li className="flex items-start gap-1 text-success">
                <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {t("console.import.autoMatched", {
                  fields: summary.auto.map((f) => f.label).join(", "),
                })}
              </li>
            ) : null}
            {summary.manual.length ? (
              <li className="text-muted">
                {t("console.import.changedByYou", {
                  fields: summary.manual.map((f) => f.label).join(", "),
                })}
              </li>
            ) : null}
            {summary.unmatched.length ? (
              <li className="flex items-start gap-1 text-warning-text">
                <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {t("console.import.notMatched", {
                  fields: summary.unmatched.map((f) => f.label).join(", "),
                })}
              </li>
            ) : null}
            {summary.unusedColumns.length ? (
              <li className="text-muted">
                {t("console.import.unusedColumns", {
                  columns: summary.unusedColumns.map(columnName).join(", "),
                })}
              </li>
            ) : null}
          </ul>
          <ul className="divide-y divide-separator rounded-surface border border-separator">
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
          columnOf={columnOf}
          fieldLabel={fieldLabel}
          fixes={fixes}
          report={report}
          rowCount={rowCount}
          valueAt={valueAt}
          onApplyFix={runFix}
          onFix={(line, field, value) => {
            const col = mapping[field] ?? -1;
            const at = lineRows.get(line);
            if (col < 0 || at === undefined) return;
            const rows = parsed.map((r) => [...r]);
            rows[at]![col] = value;
            replaceRows(rows);
          }}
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
          countLabel={props.createdLabel}
          followUp={props.followUp}
          jobId={done.jobId ?? null}
          next={props.next}
          skipped={report?.invalid ?? 0}
        />
      ) : null}

      {step === 4 && done && !done.queued ? (
        <SuccessState
          // An invite or a row that did not go through needs reading: no countdown then.
          autoDismissSeconds={done.incomplete?.length ? 0 : undefined}
          countLabels={props.createdLabel ? { created: props.createdLabel } : undefined}
          counts={{
            created: done.created,
            skipped: done.skipped || report?.invalid || 0,
            failed: done.failed?.length ?? 0,
          }}
          next={props.next}
          title={copy.imported(done.created)}
          onFinish={() => handleSuccess()}
        >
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
              <p className="type-small font-semibold text-warning-text">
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
          {props.followUp}
        </SuccessState>
      ) : null}
    </ResourceDrawer>
  );
}

/**
 * The Complete step of a queued import (row 20.14): the job's live progress (the same bar as the
 * bell's "Running" group), then its outcome as the one success state (docs/standards/ui.md). Closing
 * the drawer doesn't stop it; a finished job never closes the step by itself, since the person may
 * have looked away while it ran.
 */
function QueuedImport({
  jobId,
  skipped,
  copy,
  countLabel,
  next,
  followUp,
}: {
  jobId: string | null;
  skipped: number;
  copy: ImportDrawerProps["copy"];
  countLabel?: string;
  next?: string;
  /** Shown once the job finished (held invites: the "send now" card). */
  followUp?: ReactNode;
}) {
  const t = useT();
  const { job } = useJob(jobId);
  if (job?.status === "done")
    return (
      <SuccessState
        autoDismissSeconds={0}
        countLabels={countLabel ? { created: countLabel } : undefined}
        counts={{ created: job.done, skipped, failed: 0 }}
        next={next}
        title={copy.imported(job.done)}
      >
        {followUp}
      </SuccessState>
    );
  if (job?.status === "failed")
    return (
      <div className="space-y-2" role="alert">
        <p className="flex items-center gap-2 type-body font-semibold text-danger">
          <CircleExclamation aria-hidden className="size-5" />
          {t("console.import.queuedFailed")}
        </p>
        <p className="type-small text-muted">{job.error ?? t("console.import.queuedFailedHint")}</p>
        {job.retryable ? (
          <Button size="sm" variant="secondary" onPress={() => openJobs(job.id)}>
            <ListCheck aria-hidden className="size-4" />
            {t("console.jobs.follow")}
          </Button>
        ) : null}
        {followUp}
      </div>
    );
  return (
    <div aria-live="polite" className="space-y-4" role="status">
      <p className="type-body font-medium">{t("console.import.queued")}</p>
      {job ? <JobProgress job={job} /> : null}
      <Notice kind="info">{t("console.import.queuedNote")}</Notice>
      {jobId ? (
        <Button size="sm" variant="secondary" onPress={() => openJobs(jobId)}>
          <ListCheck aria-hidden className="size-4" />
          {t("console.jobs.follow")}
        </Button>
      ) : null}
    </div>
  );
}

function ValidateStep({
  report,
  checkError,
  fieldLabel,
  columnOf,
  valueAt,
  fixes,
  rowCount,
  onApplyFix,
  onFix,
}: {
  report: ImportCheck | null;
  /** Data rows in the file, for the progress line while the check runs. */
  rowCount: number;
  checkError: string | null;
  /** The importer's own name for a field ("Date of birth"). */
  fieldLabel(key: string): string;
  /** The person's column the field reads from, if any. */
  columnOf(key: string): string | undefined;
  /** The person's value the check saw at a file line, for the error file. */
  valueAt(line: number, key: string): string;
  fixes: readonly OfferedFix[];
  onApplyFix(id: FixId): void;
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
  const groups = useMemo(() => groupErrors(report?.rows ?? []), [report]);
  const what = (field: string | undefined, message: string) =>
    field ? t("console.import.inField", { field: fieldLabel(field), message }) : message;

  // The error list and file hold the person's own rows only: built here, never logged or sent.
  const copyErrors = async () => {
    const text = errorsToText(groups, (g, lines) =>
      t("console.import.copyLine", {
        rows: t("console.import.groupCount", { count: g.count }),
        what: what(g.field, g.message),
        lines,
      }),
    );
    try {
      await navigator.clipboard.writeText(text);
      notify.success(t("console.import.copied"));
    } catch {
      notify.danger(t("console.import.copyFailed"));
    }
  };
  const downloadErrors = () => {
    const fileRows = errorFileRows(report?.rows ?? [], valueAt).map((r) => ({
      ...r,
      column: r.column ? (columnOf(r.column) ?? fieldLabel(r.column)) : "",
    }));
    downloadCsv(
      "import-errors",
      errorFileCsv(fileRows, [
        t("console.import.errorFile.row"),
        t("console.import.errorFile.column"),
        t("console.import.errorFile.value"),
        t("console.import.errorFile.problem"),
      ]),
    );
  };

  if (checkError)
    return (
      <p className="type-small text-danger" role="alert">
        {checkError}
      </p>
    );
  // T2: the dry run can take a while on a long file — progress and the shape of what is coming.
  if (!report)
    return (
      <div aria-busy="true" className="space-y-4" role="status">
        <ProgressBar isIndeterminate aria-label={t("console.import.checking")}>
          <div className="type-small mb-1.5 text-muted">
            {t("console.import.checkingRows", { count: rowCount })}
          </div>
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
        <div aria-hidden className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
        <div aria-hidden className="space-y-3 rounded-surface border border-separator p-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          ))}
        </div>
      </div>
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
            <div key={label} className="rounded-surface border border-separator bg-surface p-3">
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
      {fixes.length ? (
        <Notice icon={Wrench} kind="tip" title={t("console.import.fixes.title")}>
          <p>{t("console.import.fixes.hint")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {fixes.map((f) => (
              <Button key={f.id} size="sm" variant="secondary" onPress={() => onApplyFix(f.id)}>
                {t(`console.import.fix.${f.id}`, { count: f.changed })}
              </Button>
            ))}
          </div>
        </Notice>
      ) : null}
      {groups.length ? (
        <section aria-labelledby="import-problems" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-label text-muted" id="import-problems">
              {t("console.import.problems")}
            </h3>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onPress={() => void copyErrors()}>
                <Copy aria-hidden className="size-4" />
                {t("console.import.copyErrors")}
              </Button>
              <Button size="sm" variant="ghost" onPress={downloadErrors}>
                <ArrowDownToLine aria-hidden className="size-4" />
                {t("console.import.downloadErrors")}
              </Button>
            </div>
          </div>
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {groups.map((g) => {
              const column = g.field ? columnOf(g.field) : undefined;
              return (
                <li key={`${g.field ?? ""}:${g.message}`} className="space-y-0.5 px-4 py-3">
                  <p className="flex items-start gap-1.5 font-medium">
                    <CircleExclamation aria-hidden className="mt-1 size-3.5 shrink-0 text-danger" />
                    <span>
                      <span className="text-danger">
                        {t("console.import.groupCount", { count: g.count })}
                      </span>
                      {" · "}
                      {what(g.field, g.message)}
                    </span>
                  </p>
                  <p className="type-small ps-5 text-muted">
                    {t("console.import.groupLines", { lines: lineRanges(g.lines) })}
                    {column ? ` · ${t("console.import.yourColumn", { column })}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {rows.length ? (
        <ul
          aria-label={t("console.import.resultsLabel")}
          className="divide-y divide-separator rounded-surface border border-separator"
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
                        <span className="sr-only">{t("console.import.errorPrefix")}</span>
                        {what(e.field, e.message)}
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
    <RouteDrawer ariaLabel={props.title} kind="import" size="lg">
      <Body {...props} />
    </RouteDrawer>
  );
}
