import { parseCsv } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import {
  ProgressTabs,
  ResourceDrawer,
  RouteDrawer,
  useDrawerStep,
  useOverlayLayer,
  useRouteOverlay,
  type ProgressStatus,
} from "@/components/dashboard/drawer";
import { useT } from "@/components/i18n/i18n";
import { useLatest } from "@/hooks/use-latest";

import { autoMap, normaliseDelimited, type ImportField, type ImportMapping } from "./import-csv";
import {
  canGoBack,
  canLeaveValidate,
  IMPORT_STEPS,
  primaryLabelKey,
  STEP_COMPLETE,
  STEP_CONFIRM,
  STEP_MAP,
  STEP_UPLOAD,
  STEP_VALIDATE,
  uploadProblem,
  type ImportCheck,
  type ImportCommitResult,
} from "./import-drawer-model";
import { openJobs } from "./events";
import { errorSentence, notify } from "./notify";
import { Notice } from "./notice";
import { MapStep } from "./sheet-editor/import/map-step";
import { QueuedImport } from "./sheet-editor/import/queued-step";
import { UploadStep } from "./sheet-editor/import/upload-step";
import { useImportData, useImportFixes } from "./sheet-editor/import/use-import-data";
import { ValidateStep } from "./sheet-editor/import/validate-step";
import { SuccessState } from "./success-state";

/*
 * ImportDrawer (spec 056 §11): the one import flow. A drawer stepper — Upload → Map →
 * Validate → Confirm → Complete — with back / step / close in the header and back / next /
 * finish in the footer. The caller supplies the importer's fields, a dry-run `check` and a
 * `commit`; the file never leaves the browser except to those two calls. The steps themselves
 * live in `sheet-editor/import/` because the import workbook runs the same ones per sheet.
 */

export type { ImportCheck, ImportCommitResult, ImportRowReport } from "./import-drawer-model";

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
  /** Under the first step (for example the recent imports, each with its own undo). */
  uploadExtra?: ReactNode;
  /** The last step waits for the person instead of closing on its own (it offers something to do, such as an undo). */
  holdComplete?: boolean;
  /** The label of the created count when "Created" is the wrong word ("Invited", "Linked"). */
  createdLabel?: string;
  /** Keep the step in the address as `?step=` (a refresh lands on the same step; no file, no step). */
  stepInUrl?: boolean;
}

function Body(props: ImportDrawerProps) {
  const { fields, commit, copy } = props;
  const checkRef = useLatest(props.check);
  const t = useT();
  const layer = useOverlayLayer();
  const { handleSuccess } = useRouteOverlay();
  const key = useRef(crypto.randomUUID());

  const [localStep, setLocalStep] = useState(STEP_UPLOAD);
  const [urlStep, setUrlStep] = useDrawerStep(IMPORT_STEPS.length);
  const [csv, setCsv] = useState("");
  // In the address the step survives a refresh but the file does not: without a file, step one.
  const step = props.stepInUrl ? (csv.trim() === "" ? STEP_UPLOAD : urlStep) : localStep;
  const setStep = props.stepInUrl ? setUrlStep : setLocalStep;
  const [fileName, setFileName] = useState("");
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [report, setReport] = useState<ImportCheck | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [done, setDone] = useState<ImportCommitResult | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  const data = useImportData(csv, fields, mapping);
  const { fixes, runFix, fixCell } = useImportFixes(csv, data, mapping, report, (text) => {
    setCsv(text);
    setFileName("");
  });
  const { parsed, headers, rowCount, mapped, missing } = data;

  // Unsaved while there is a file in flight; a finished import has nothing to lose.
  useEffect(() => layer.setDirty(csv.trim() !== "" && step < STEP_COMPLETE), [layer, csv, step]);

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
  useEffect(() => (step === STEP_VALIDATE ? runCheck() : undefined), [step, runCheck]);

  const leaveValidate = canLeaveValidate(report, props.allOrNothing);
  const problem =
    showErrors && step === STEP_UPLOAD ? uploadProblem(csv, parsed, props.maxRows) : null;

  const next = async () => {
    setShowErrors(true);
    if (step === STEP_UPLOAD) {
      // A range pasted into a box that already had text is read as comma CSV now.
      const text = normaliseDelimited(csv);
      const rows = parseCsv(text).map((r) => r.cells);
      if (uploadProblem(text, rows, props.maxRows)) return;
      if (text !== csv) setCsv(text);
      setMapping(autoMap(rows[0] ?? [], fields));
    }
    if (step === STEP_MAP && missing.length) return;
    if (step === STEP_VALIDATE && !leaveValidate) return;
    if (step === STEP_CONFIRM) {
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
  const labels = IMPORT_STEPS.map((s) => t(`console.import.step.${s}`));

  return (
    <ResourceDrawer
      hideCancel={step === STEP_COMPLETE}
      subtitle={t("console.import.stepOf", {
        n: step + 1,
        total: IMPORT_STEPS.length,
        name: labels[step]!,
      })}
      title={props.title}
      toolbar={
        <ProgressTabs
          current={step}
          label={t("console.import.stepsLabel")}
          steps={IMPORT_STEPS.map((id, i) => ({ id, title: labels[i]!, status: statusOf(i) }))}
          onSelect={(i) => {
            if (i < step && step < STEP_COMPLETE) setStep(i);
          }}
        />
      }
      primary={{
        label: t(primaryLabelKey(step)),
        isPending: committing,
        isDisabled:
          (step === STEP_VALIDATE && !leaveValidate) || (step === STEP_MAP && missing.length > 0),
        onPress: step === STEP_COMPLETE ? () => handleSuccess() : () => void next(),
      }}
      onBack={canGoBack(step) ? () => setStep(step - 1) : undefined}
      footerStart={
        canGoBack(step) ? (
          <Button variant="ghost" onPress={() => setStep(step - 1)}>
            {t("console.import.back")}
          </Button>
        ) : null
      }
    >
      {step === STEP_UPLOAD ? (
        <UploadStep
          csv={csv}
          description={props.description}
          fields={fields}
          fileName={fileName}
          maxRows={props.maxRows}
          problem={problem}
          rowCount={rowCount}
          template={props.template}
          onReset={() => {
            setCsv("");
            setFileName("");
            setMapping({});
            setShowErrors(false);
          }}
          onText={(text, name) => {
            setCsv(text);
            setFileName(name);
          }}
        />
      ) : null}
      {step === STEP_UPLOAD ? props.uploadExtra : null}

      {step === STEP_MAP ? (
        <MapStep
          columnName={data.columnName}
          fields={fields}
          headers={headers}
          mapping={mapping}
          missing={missing}
          showErrors={showErrors}
          summary={data.summary}
          onMapping={setMapping}
        />
      ) : null}

      {step === STEP_VALIDATE ? (
        <ValidateStep
          checkError={checkError}
          columnOf={data.columnOf}
          fieldLabel={data.fieldLabel}
          fixes={fixes}
          report={report}
          rowCount={rowCount}
          valueAt={data.valueAt}
          onApplyFix={runFix}
          onFix={fixCell}
        />
      ) : null}

      {step === STEP_CONFIRM ? (
        <div className="space-y-3">
          <p className="type-body">
            {copy.willCreate(report?.valid ?? 0)}
            {report?.invalid ? `; ${copy.willSkip(report.invalid)}` : ""}.
          </p>
          <Notice kind="info">{copy.confirmNote}</Notice>
          {props.confirmExtra}
        </div>
      ) : null}

      {step === STEP_COMPLETE && done?.queued ? (
        <QueuedImport
          countLabel={props.createdLabel}
          followUp={props.followUp}
          imported={copy.imported}
          jobId={done.jobId ?? null}
          next={props.next}
          skipped={report?.invalid ?? 0}
        />
      ) : null}

      {step === STEP_COMPLETE && done && !done.queued ? (
        <SuccessState
          // An invite or a row that did not go through needs reading, and an offered undo needs time: no countdown then.
          autoDismissSeconds={done.incomplete?.length || props.holdComplete ? 0 : undefined}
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

/** A route-bound import drawer (`lg`). Mount it as a child route of the list. */
export function ImportDrawer(props: ImportDrawerProps) {
  return (
    <RouteDrawer ariaLabel={props.title} kind="import" size="lg">
      <Body {...props} />
    </RouteDrawer>
  );
}
