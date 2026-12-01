import {
  useAttendanceHistoryUndoPreview,
  useSessionHistoryUndoPreview,
  useUndoAttendanceHistory,
  useUndoSessionHistory,
} from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowUturnCcwLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import {
  changesSomething,
  historyConfirmLines,
  historyOutcome,
  type BodyLine,
  type HistoryLine,
} from "@/components/platform/import-undo-model";
import { useT } from "@/components/i18n/i18n";

/*
 * Undo a history import (ACA-688, MS-1e), on the import drawer's last step: the run's record id comes back with the import's
 * answer, so the offer stands while the step is open (the step waits instead of closing on its own). Undo first asks the server
 * what it would do (a preview that changes nothing); a danger confirmation then says how many sessions or marks go and how many
 * stay, because someone used or worked on them since. Removed rows are deleted for good. The server decides who may (owners and
 * admins over every row of the import) and what goes.
 */

export type HistoryUndoKind = "sessions" | "attendance";

interface Words {
  body: AcademorixMessageKey;
  confirmTitle: AcademorixMessageKey;
  limits: AcademorixMessageKey;
  confirm: AcademorixMessageKey;
  done: AcademorixMessageKey;
  lines: Record<HistoryLine, AcademorixMessageKey>;
}

const WORDS: Record<HistoryUndoKind, Words> = {
  sessions: {
    body: "console.importUndo.history.sessions.body",
    confirmTitle: "console.importUndo.history.sessions.confirmTitle",
    limits: "console.importUndo.history.sessions.limits",
    confirm: "console.importUndo.history.sessions.confirm",
    done: "console.importUndo.history.sessions.done",
    lines: {
      willRemove: "console.importUndo.history.sessions.willRemove",
      willKeep: "console.importUndo.history.sessions.willKeep",
    },
  },
  attendance: {
    body: "console.importUndo.history.attendance.body",
    confirmTitle: "console.importUndo.history.attendance.confirmTitle",
    limits: "console.importUndo.history.attendance.limits",
    confirm: "console.importUndo.history.attendance.confirm",
    done: "console.importUndo.history.attendance.done",
    lines: {
      willRemove: "console.importUndo.history.attendance.willRemove",
      willKeep: "console.importUndo.history.attendance.willKeep",
    },
  },
};

interface Asked {
  lines: BodyLine<HistoryLine>[];
  count: number;
}

export function HistoryImportUndo({
  kind,
  batchId,
  className,
}: {
  kind: HistoryUndoKind;
  batchId: string;
  className?: string;
}) {
  const t = useT();
  const words = WORDS[kind];
  const sessionPreview = useSessionHistoryUndoPreview();
  const attendancePreview = useAttendanceHistoryUndoPreview();
  const sessionUndo = useUndoSessionHistory();
  const attendanceUndo = useUndoAttendanceHistory();
  const preview = kind === "sessions" ? sessionPreview : attendancePreview;
  const undo = kind === "sessions" ? sessionUndo : attendanceUndo;
  const [asked, setAsked] = useState<Asked | null>(null);
  const [refusal, setRefusal] = useState<{ title: string; detail: string | null } | null>(null);
  const [undone, setUndone] = useState(false);

  const ask = async () => {
    setRefusal(null);
    try {
      const p = await preview.mutateAsync(batchId);
      const lines = historyConfirmLines(p);
      if (!p.undoable)
        setRefusal({ title: t("console.importUndo.history.notUndoable"), detail: p.reason });
      else if (!changesSomething(lines))
        setRefusal({ title: t("console.importUndo.history.nothingToRemove"), detail: null });
      else setAsked({ lines, count: p.willRemove });
    } catch (e) {
      notify.apiError(e);
    }
  };

  const run = async () => {
    try {
      const r = await undo.mutateAsync({ batchId, confirm: true });
      const outcome = historyOutcome(r);
      if (outcome === "done") notify.success(t(words.done, { count: r.removed }));
      else if (outcome === "partly")
        notify.warning(
          t("console.importUndo.history.partly", { removed: r.removed, kept: r.kept }),
        );
      else notify.info(t("console.importUndo.history.nothing"));
      setUndone(true);
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };

  if (undone)
    return (
      <Notice
        className={className}
        data-testid="history-undo-done"
        kind="success"
        title={t("console.importUndo.history.undoneNote")}
      />
    );

  return (
    <div className={className} data-testid="history-undo">
      <Notice
        actions={
          <Button
            className="min-h-11 sm:min-h-8"
            isPending={preview.isPending || undo.isPending}
            size="sm"
            variant="secondary"
            onPress={() => void ask()}
          >
            <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("console.importUndo.history.action")}
          </Button>
        }
        kind="info"
        title={t("console.importUndo.history.title")}
      >
        {t(words.body)}
      </Notice>
      {refusal ? (
        <Notice
          className="mt-3"
          data-testid="history-undo-refusal"
          kind="warning"
          title={refusal.title}
          onDismiss={() => setRefusal(null)}
        >
          {refusal.detail}
        </Notice>
      ) : null}
      <ConfirmDialog
        isOpen={asked !== null}
        spec={
          asked
            ? {
                title: t(words.confirmTitle),
                tone: "danger",
                body: (
                  <div className="space-y-2">
                    <ul className="list-disc space-y-1 ps-5">
                      {asked.lines.map((l) => (
                        <li key={l.key}>{t(words.lines[l.key], { count: l.count })}</li>
                      ))}
                    </ul>
                    <p>{t(words.limits)}</p>
                  </div>
                ),
                confirmLabel: t(words.confirm, { count: asked.count }),
              }
            : null
        }
        onConfirm={run}
        onOpenChange={(open) => {
          if (!open) setAsked(null);
        }}
      />
    </div>
  );
}
