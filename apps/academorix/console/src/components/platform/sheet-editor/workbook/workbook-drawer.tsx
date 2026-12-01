import { parseCsv } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useCallback, useEffect, useReducer, useState } from "react";

import { FitSegment } from "@/components/dashboard/layout/fit-segment";
import {
  ProgressTabs,
  ResourceDrawer,
  RouteDrawer,
  useOverlayLayer,
  useRouteOverlay,
  type ProgressStatus,
} from "@/components/dashboard/drawer";
import { useT } from "@/components/i18n/i18n";
import { useLatest } from "@/hooks/use-latest";

import { normaliseDelimited } from "#components/platform/import-csv";
import {
  canGoBack,
  IMPORT_STEPS,
  primaryLabelKey,
  STEP_COMPLETE,
  STEP_CONFIRM,
  STEP_MAP,
  STEP_UPLOAD,
  STEP_VALIDATE,
  uploadProblem,
} from "#components/platform/import-drawer-model";
import { Notice } from "#components/platform/notice";
import { SheetMap, SheetUpload, autoMapSheet } from "./workbook-stage";
import { CompletePanel, ConfirmPanel, ValidatePanel, WorkbookDialogs } from "./workbook-panels";
import { SheetJobWatch } from "./workbook-job";
import {
  canFinish,
  canImportRound,
  filledSheets,
  initialWorkbook,
  openSheets,
  pickSheet,
  reached,
  reachesPeople,
  readySheets,
  roundSheets,
  SHEET_IDS,
  unmappedRequired,
  workbookReducer,
  type SheetId,
} from "./workbook-model";
import { SHEET_META, useSheetWriters } from "./workbook-sheets";
import { useSheetName } from "./workbook-summary";
import { useWorkbookCommit } from "./use-workbook-commit";

/*
 * The import workbook: the four CSV importers (teams, athletes, guardians, staff invites) in one
 * drawer — Upload → Map → Validate → Confirm → Complete — with a sheet switcher on the steps that
 * work per sheet. The sheets are checked and imported in dependency order, a round at a time
 * (`workbook-model.ts`); each goes in through its own importer's hook, under a key derived from the
 * workbook's one key. Everything the person loads stays in this component's memory: nothing is
 * stored, logged or sent beyond those two calls per sheet.
 */

type Say = (key: string, params?: Record<string, unknown>) => string;

function Body() {
  const t = useT() as Say;
  const layer = useOverlayLayer();
  const { handleSuccess } = useRouteOverlay();
  const name = useSheetName();
  const [workbookKey] = useState(() => crypto.randomUUID());

  const [state, dispatch] = useReducer(workbookReducer, undefined, initialWorkbook);
  const [step, setStep] = useState(STEP_UPLOAD);
  const [sheet, setSheet] = useState<SheetId>("teams");
  const [showErrors, setShowErrors] = useState(false);
  const [held, setHeld] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [leaveOut, setLeaveOut] = useState<SheetId | null>(null);
  const [committing, setCommitting] = useState(false);

  const writers = useSheetWriters(held);
  const writersRef = useLatest(writers);
  const check = useCallback(
    (id: SheetId, csv: string) => writersRef.current[id].check(csv),
    [writersRef],
  );
  const commit = useWorkbookCommit(writers, workbookKey, dispatch);

  const filled = filledSheets(state);
  const round = roundSheets(state);
  const ready = readySheets(state);
  const blockedMap = filled.filter(
    (id) => unmappedRequired(SHEET_META[id].required, state[id].mapping).length > 0,
  );
  const allowed =
    step === STEP_UPLOAD
      ? SHEET_IDS.filter((id) => state[id].status === "open")
      : step === STEP_MAP
        ? filled
        : round;
  const active = pickSheet(allowed, sheet);
  const people = reached(state, ready);

  // Unsaved while any sheet holds text; a finished import has nothing to lose.
  useEffect(
    () => layer.setDirty(filled.length > 0 && step < STEP_COMPLETE),
    [layer, filled.length, step],
  );

  const runImport = async () => {
    setCommitting(true);
    try {
      const { ok, state: after } = await commit(state, ready);
      if (!ok) return;
      setShowErrors(false);
      setStep(openSheets(after).length ? STEP_VALIDATE : STEP_COMPLETE);
    } finally {
      setCommitting(false);
    }
  };

  const next = () => {
    setShowErrors(true);
    if (step === STEP_UPLOAD) {
      const prepared = filled.map((id) => {
        const csv = normaliseDelimited(state[id].csv);
        return { id, csv, rows: parseCsv(csv).map((r) => r.cells) };
      });
      if (!prepared.length) return;
      const bad = prepared.find((p) => uploadProblem(p.csv, p.rows, SHEET_META[p.id].maxRows));
      if (bad) {
        setSheet(bad.id);
        return;
      }
      for (const p of prepared)
        dispatch({
          type: "prepare",
          sheet: p.id,
          csv: p.csv,
          mapping: autoMapSheet(p.id, p.rows[0] ?? [], t),
        });
    }
    if (step === STEP_MAP && blockedMap.length) {
      setSheet(blockedMap[0]!);
      return;
    }
    // Nothing left that can run (a sheet failed, what waits behind it was left out): show what went in.
    if (step === STEP_VALIDATE && !canImportRound(state)) {
      if (canFinish(state)) {
        setShowErrors(false);
        setStep(STEP_COMPLETE);
      }
      return;
    }
    if (step === STEP_CONFIRM) {
      if (reachesPeople(people)) setConfirming(true);
      else void runImport();
      return;
    }
    setShowErrors(false);
    setStep(step + 1);
  };

  const statusOf = (i: number): ProgressStatus =>
    i < step ? "completed" : i === step ? "in-progress" : "not-started";
  const labels = IMPORT_STEPS.map((s) => t(`console.import.step.${s}`));
  const switcher = (
    <FitSegment
      ariaLabel={t("console.import.workbook.sheetsLabel")}
      options={SHEET_IDS.map((id) => ({
        id,
        label: name(id),
        isDisabled: !allowed.includes(id),
      }))}
      value={active}
      onChange={setSheet}
    />
  );

  return (
    <ResourceDrawer
      hideCancel={step === STEP_COMPLETE}
      subtitle={t("console.import.stepOf", {
        n: step + 1,
        total: IMPORT_STEPS.length,
        name: labels[step]!,
      })}
      title={t("console.import.workbook.title")}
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
          (step === STEP_MAP && blockedMap.length > 0) ||
          (step === STEP_VALIDATE && !canImportRound(state) && !canFinish(state)),
        onPress: step === STEP_COMPLETE ? () => handleSuccess() : next,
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
      {SHEET_IDS.map((id) => {
        const jobId = state[id].result?.jobId;
        return state[id].status === "running" && jobId ? (
          <SheetJobWatch
            key={id}
            dispatch={dispatch}
            id={id}
            jobId={jobId}
            name={name(id)}
            showProgress={step === STEP_VALIDATE || step === STEP_COMPLETE}
          />
        ) : null;
      })}

      {step === STEP_UPLOAD ? (
        <div className="space-y-4">
          <Notice kind="info">{t("console.import.workbook.intro")}</Notice>
          {switcher}
          <SheetUpload
            key={active}
            dispatch={dispatch}
            id={active}
            sheet={state[active]}
            showErrors={showErrors}
          />
          {showErrors && filled.length === 0 ? (
            <p className="type-small text-danger" role="alert">
              {t("console.import.workbook.needOne")}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === STEP_MAP ? (
        <div className="space-y-4">
          {filled.length > 1 ? switcher : null}
          {filled.length ? (
            <SheetMap
              key={active}
              dispatch={dispatch}
              id={active}
              sheet={state[active]}
              showErrors={showErrors}
            />
          ) : null}
        </div>
      ) : null}

      {step === STEP_VALIDATE ? (
        <ValidatePanel
          active={active}
          check={check}
          dispatch={dispatch}
          state={state}
          switcher={switcher}
          onLeaveOut={setLeaveOut}
        />
      ) : null}

      {step === STEP_CONFIRM ? <ConfirmPanel held={held} state={state} onHeld={setHeld} /> : null}

      {step === STEP_COMPLETE ? (
        <CompletePanel held={held} state={state} onFinish={() => handleSuccess()} />
      ) : null}

      <WorkbookDialogs
        confirming={confirming}
        dispatch={dispatch}
        held={held}
        leaveOut={leaveOut}
        state={state}
        onConfirming={setConfirming}
        onImport={runImport}
        onLeaveOutChange={setLeaveOut}
      />
    </ResourceDrawer>
  );
}

/**
 * The import workbook as a route-bound drawer (`xl`): teams, athletes, guardians and staff invites
 * in one flow. Mount it as a child route of the page that offers it (the setup journey's people step).
 */
export function ImportWorkbookRoute() {
  const t = useT();
  return (
    <RouteDrawer ariaLabel={t("console.import.workbook.title")} kind="import" size="xl">
      <Body />
    </RouteDrawer>
  );
}
