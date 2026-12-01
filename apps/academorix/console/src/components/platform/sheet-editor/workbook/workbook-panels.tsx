import { Button } from "@heroui/react";
import type { Dispatch, ReactNode } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { HeldInvitesCard } from "@/components/dashboard/setup/held-invites-card";
import { useT } from "@/components/i18n/i18n";

import { HoldInvitesOption } from "#components/platform/hold-invites";
import { Notice } from "#components/platform/notice";
import type { ImportCheck } from "#components/platform/import-drawer-model";
import { SuccessState } from "#components/platform/success-state";
import { SheetValidate } from "./workbook-stage";
import {
  completeTotals,
  doneSheets,
  failedSheets,
  readySheets,
  reached,
  roundSheets,
  sheetPhase,
  SHEET_IDS,
  waitingFor,
  type SheetId,
  type WorkbookAction,
  type WorkbookState,
} from "./workbook-model";
import { CompleteSummary, ResultLists, SheetsSummary, useSheetName } from "./workbook-summary";

/*
 * The workbook's last three steps: Validate (the round's sheets, one on show), Confirm (what goes
 * in now, and the hold-invites choice) and Complete (per sheet), plus the two dialogs that guard a
 * press: the import that reaches people, and leaving a sheet out.
 */

type Say = (key: string, params?: Record<string, unknown>) => string;

export function ValidatePanel({
  state,
  dispatch,
  active,
  switcher,
  check,
  onLeaveOut,
}: {
  state: WorkbookState;
  dispatch: Dispatch<WorkbookAction>;
  active: SheetId;
  switcher: ReactNode;
  check(id: SheetId, csv: string): Promise<ImportCheck>;
  onLeaveOut(id: SheetId): void;
}) {
  const t = useT() as Say;
  const name = useSheetName();
  const round = roundSheets(state);
  const waiting = SHEET_IDS.filter((id) => sheetPhase(state, id) === "waiting");
  const failed = failedSheets(state);
  const running = SHEET_IDS.some((id) => state[id].status === "running");
  const leaveOutButton = (id: SheetId) => (
    <Button
      aria-label={t("console.import.workbook.leaveOutNamed", { sheet: name(id) })}
      size="sm"
      variant="ghost"
      onPress={() => onLeaveOut(id)}
    >
      {t("console.import.workbook.leaveOut")}
    </Button>
  );
  return (
    <div className="space-y-4">
      <SheetsSummary
        caption={t("console.import.workbook.summary")}
        ids={SHEET_IDS.filter((id) => sheetPhase(state, id) !== "empty")}
        state={state}
      />
      {/* A sheet whose import did not finish is never a dead end: try it again or leave it out. */}
      {failed.map((id) => (
        <div key={id} className="space-y-2">
          <Notice kind="danger">
            {t("console.import.workbook.failedNote", { sheet: name(id) })}
          </Notice>
          <div className="flex flex-wrap gap-2">
            <Button
              aria-label={t("console.import.workbook.tryAgainNamed", { sheet: name(id) })}
              size="sm"
              variant="secondary"
              onPress={() => dispatch({ type: "retry", sheet: id })}
            >
              {t("console.import.workbook.tryAgain")}
            </Button>
            {leaveOutButton(id)}
          </div>
        </div>
      ))}
      {waiting.map((id) => (
        <div key={id} className="space-y-2">
          <Notice kind="info">
            {t("console.import.workbook.waitsNote", {
              sheet: name(id),
              needs: name(waitingFor(state, id)!),
            })}
          </Notice>
          {leaveOutButton(id)}
        </div>
      ))}
      {round.length > 1 ? switcher : null}
      {round.map((id) => (
        <SheetValidate
          key={id}
          active={id === active}
          check={check}
          dispatch={dispatch}
          id={id}
          sheet={state[id]}
        />
      ))}
      {round.length ? (
        <div className="flex flex-wrap gap-2">
          {state[active].checkError ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() =>
                dispatch({ type: "mapping", sheet: active, mapping: state[active].mapping })
              }
            >
              {t("console.import.workbook.checkAgain")}
            </Button>
          ) : null}
          {leaveOutButton(active)}
        </div>
      ) : running ? (
        <Notice kind="info">{t("console.import.queuedNote")}</Notice>
      ) : null}
    </div>
  );
}

export function ConfirmPanel({
  state,
  held,
  onHeld,
}: {
  state: WorkbookState;
  held: boolean;
  onHeld(on: boolean): void;
}) {
  const t = useT() as Say;
  const ready = readySheets(state);
  const rows = ready.reduce((n, id) => n + (state[id].report?.valid ?? 0), 0);
  return (
    <div className="space-y-3">
      <SheetsSummary caption={t("console.import.workbook.summary")} ids={ready} state={state} />
      <p className="type-body">{t("console.import.workbook.willImport", { count: rows })}</p>
      <Notice kind="info">{t("console.import.workbook.confirmNote")}</Notice>
      {ready.includes("athletes") || ready.includes("guardians") ? (
        <HoldInvitesOption held={held} onChange={onHeld} />
      ) : null}
    </div>
  );
}

export function CompletePanel({
  state,
  held,
  onFinish,
}: {
  state: WorkbookState;
  held: boolean;
  onFinish(): void;
}) {
  const t = useT() as Say;
  const totals = completeTotals(state);
  const ids = doneSheets(state);
  const running = SHEET_IDS.some((id) => state[id].status === "running");
  return (
    <SuccessState
      // A row that did not go through, or a job still running, needs reading: no countdown.
      autoDismissSeconds={totals.failed || totals.incomplete || running ? 0 : undefined}
      counts={{ created: totals.created, skipped: totals.skipped, failed: totals.failed }}
      next={t("console.import.workbook.next")}
      title={t("console.import.workbook.imported", { count: totals.created })}
      onFinish={onFinish}
    >
      <CompleteSummary caption={t("console.import.workbook.summary")} ids={ids} state={state} />
      <ResultLists ids={ids} state={state} />
      {held && (state.athletes.status === "imported" || state.guardians.status === "imported") ? (
        <HeldInvitesCard />
      ) : null}
    </SuccessState>
  );
}

/**
 * The dialogs. An import that reaches people (family invites, guardian links, staff invites) names
 * how many before it goes; leaving a sheet out says what that means for the sheets that name it.
 */
export function WorkbookDialogs({
  state,
  held,
  confirming,
  onConfirming,
  onImport,
  leaveOut,
  onLeaveOutChange,
  dispatch,
}: {
  state: WorkbookState;
  held: boolean;
  confirming: boolean;
  onConfirming(open: boolean): void;
  onImport(): Promise<void>;
  leaveOut: SheetId | null;
  onLeaveOutChange(id: SheetId | null): void;
  dispatch: Dispatch<WorkbookAction>;
}) {
  const t = useT() as Say;
  const name = useSheetName();
  const ready = readySheets(state);
  const people = reached(state, ready);
  const lines = [
    people.athletes ? t("console.import.workbook.reach.athletes", { count: people.athletes }) : "",
    people.guardians
      ? t("console.import.workbook.reach.guardians", { count: people.guardians })
      : "",
    people.staff ? t("console.import.workbook.reach.staff", { count: people.staff }) : "",
  ].filter(Boolean);
  const holdable = ready.includes("athletes") || ready.includes("guardians");
  return (
    <>
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("console.import.workbook.confirmTitle"),
          body: (
            <div className="space-y-2">
              <p>{t("console.import.workbook.confirmBody")}</p>
              <ul className="list-disc space-y-0.5 ps-5">
                {lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {held && holdable ? <p>{t("console.import.workbook.reach.held")}</p> : null}
            </div>
          ),
          confirmLabel: t("console.import.start"),
          tone: "default",
        }}
        onConfirm={onImport}
        onOpenChange={onConfirming}
      />
      <ConfirmDialog
        isOpen={leaveOut !== null}
        spec={{
          title: t("console.import.workbook.leaveOutTitle", {
            sheet: leaveOut ? name(leaveOut) : "",
          }),
          body: t("console.import.workbook.leaveOutBody"),
          confirmLabel: t("console.import.workbook.leaveOut"),
          tone: "default",
        }}
        onConfirm={() => {
          if (leaveOut) dispatch({ type: "skip", sheet: leaveOut });
        }}
        onOpenChange={(open) => {
          if (!open) onLeaveOutChange(null);
        }}
      />
    </>
  );
}
