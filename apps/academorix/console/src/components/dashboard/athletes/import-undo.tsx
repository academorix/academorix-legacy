import {
  useAthleteImports,
  useAthleteImportUndoPreview,
  useUndoAthleteImportMutation,
} from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowUturnCcwLeft } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import {
  athleteConfirmLines,
  athleteOutcome,
  canOfferUndo,
  changesSomething,
  recentImports,
  rowState,
  type AthleteLine,
  type BodyLine,
} from "@/components/platform/import-undo-model";
import { useT } from "@/components/i18n/i18n";

import { formatDateTime } from "../format";

/*
 * Undo an athletes import (ACA-688, MS-1e): "Recent imports" on the import drawer's first and last steps, each import with its own
 * Undo while it still has athletes to archive. Undo first asks the server what it would do (a preview that changes nothing), then a
 * danger confirmation says how many athletes are archived, which team places end, and how many stay because someone worked on
 * them since the import. Archiving never deletes: history stays and an athlete can be restored from its page. The server decides
 * who may (owners and admins over every athlete of the import) and what goes; a list it refuses shows nothing.
 */

const LINE: Record<AthleteLine, AcademorixMessageKey> = {
  willArchive: "console.importUndo.athletes.willArchive",
  placementsEnding: "console.importUndo.athletes.placementsEnding",
  inUse: "console.importUndo.athletes.inUse",
  alreadyArchived: "console.importUndo.athletes.alreadyArchived",
};

interface Asked {
  batchId: string;
  lines: BodyLine<AthleteLine>[];
  count: number;
}

export function AthleteImportsUndo({ className }: { className?: string }) {
  const t = useT();
  const imports = useAthleteImports();
  const preview = useAthleteImportUndoPreview();
  const undo = useUndoAthleteImportMutation();
  const [pressed, setPressed] = useState<string | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [refusal, setRefusal] = useState<{ title: string; detail: string | null } | null>(null);
  const recent = recentImports(imports.data?.items ?? []);
  if (recent.length === 0) return null;

  const ask = async (batchId: string) => {
    setRefusal(null);
    setPressed(batchId);
    try {
      const p = await preview.mutateAsync(batchId);
      const lines = athleteConfirmLines(p);
      if (!p.undoable)
        setRefusal({ title: t("console.importUndo.athletes.notUndoable"), detail: p.reason });
      else if (!changesSomething(lines))
        setRefusal({ title: t("console.importUndo.athletes.nothingToArchive"), detail: null });
      else setAsked({ batchId, lines, count: p.willArchive });
    } catch (e) {
      notify.apiError(e);
    } finally {
      setPressed(null);
    }
  };

  const run = async () => {
    if (!asked) return;
    try {
      const r = await undo.mutateAsync({ batchId: asked.batchId, confirm: true });
      const outcome = athleteOutcome(r);
      if (outcome === "done")
        notify.success(t("console.importUndo.athletes.done", { count: r.archived }));
      else if (outcome === "partly")
        notify.warning(
          t("console.importUndo.athletes.partly", {
            archived: r.archived,
            stayed: r.kept + r.inUse,
          }),
        );
      else notify.info(t("console.importUndo.athletes.nothing"));
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };

  return (
    <section
      aria-labelledby="import-undo-recent"
      className={["mt-6", className ?? ""].join(" ")}
      data-testid="import-undo"
    >
      <h3 className="type-label text-foreground" id="import-undo-recent">
        {t("console.importUndo.athletes.title")}
      </h3>
      <ul className="mt-2 divide-y divide-separator" data-testid="import-undo-recent">
        {recent.map((b) => {
          const date = formatDateTime(b.createdAt);
          const state = rowState(b);
          return (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="type-small text-foreground tabular-nums">
                {t("console.importUndo.athletes.row", {
                  date,
                  count: b.count,
                  active: b.stillActive,
                })}
              </span>
              {canOfferUndo(b) ? (
                <Button
                  aria-label={t("console.importUndo.athletes.undoLabel", { date })}
                  className="min-h-11 sm:min-h-8"
                  isDisabled={pressed !== null && pressed !== b.id}
                  isPending={pressed === b.id || (undo.isPending && asked?.batchId === b.id)}
                  size="sm"
                  variant="tertiary"
                  onPress={() => void ask(b.id)}
                >
                  <ArrowUturnCcwLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  {t("console.importUndo.athletes.undo")}
                </Button>
              ) : (
                <span className="type-small text-muted">
                  {state === "undone"
                    ? t("console.importUndo.athletes.undone")
                    : t("console.importUndo.athletes.noneActive")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {refusal ? (
        <Notice
          className="mt-3"
          data-testid="import-undo-refusal"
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
                title: t("console.importUndo.athletes.confirmTitle"),
                tone: "danger",
                body: (
                  <div className="space-y-2">
                    <ul className="list-disc space-y-1 ps-5">
                      {asked.lines.map((l) => (
                        <li key={l.key}>{t(LINE[l.key], { count: l.count })}</li>
                      ))}
                    </ul>
                    <p>{t("console.importUndo.athletes.limits")}</p>
                  </div>
                ),
                confirmLabel: t("console.importUndo.athletes.confirm", { count: asked.count }),
              }
            : null
        }
        onConfirm={run}
        onOpenChange={(open) => {
          if (!open) setAsked(null);
        }}
      />
    </section>
  );
}
