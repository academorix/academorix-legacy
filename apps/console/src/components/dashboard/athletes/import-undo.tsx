import { useImportBatches, useUndoImportMutation } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { formatDateTime } from "../format";
import { canUndo, latestUndoable, recentImports, undoOutcome } from "./import-undo-model";

/*
 * Undo an athletes import (ACA-688), on the import's last step. The import's own answer carries
 * no batch id (a queued import has none yet), so the server's list of recent imports names the
 * batch: the newest one not undone that still has active athletes. Undo archives them (never
 * deletes; the families stay as they are) after a danger confirmation, because it changes other
 * people's records. Below it, "Recent imports" lists the last few batches, each with its own Undo
 * while it still has active athletes. The server decides who may: a list it refuses shows nothing.
 */
export function UndoLatestImport({ className }: { className?: string }) {
  const t = useT();
  const batches = useImportBatches();
  const undo = useUndoImportMutation();
  const [target, setTarget] = useState<{ id: string; stillActive: number } | null>(null);
  const all = batches.data ?? [];
  const batch = latestUndoable(all);
  const recent = recentImports(all);
  if (recent.length === 0) return null;

  const run = async () => {
    if (!target) return;
    try {
      const r = await undo.mutateAsync({ id: target.id });
      const outcome = undoOutcome(r);
      if (outcome === "partly")
        notify.warning(
          t("console.athletes.importUndo.partly", {
            archived: r.archived,
            failed: r.failed.length,
          }),
        );
      else if (outcome === "done")
        notify.success(t("console.athletes.importUndo.done", { count: r.archived }));
      else notify.info(t("console.athletes.importUndo.nothing"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className={className} data-testid="import-undo">
      {batch ? (
        <Notice
          actions={
            <Button
              className="min-h-11 sm:min-h-8"
              isPending={undo.isPending && target?.id === batch.id}
              size="sm"
              variant="secondary"
              onPress={() => setTarget(batch)}
            >
              {t("console.athletes.importUndo.action")}
            </Button>
          }
          kind="info"
          title={t("console.athletes.importUndo.title")}
        >
          {t("console.athletes.importUndo.body", { count: batch.stillActive })}
        </Notice>
      ) : null}
      <section aria-labelledby="import-undo-recent" className="mt-4">
        <h3 className="type-label text-foreground" id="import-undo-recent">
          {t("console.athletes.importUndo.recentTitle")}
        </h3>
        <ul className="mt-2 divide-y divide-separator" data-testid="import-undo-recent">
          {recent.map((b) => {
            const date = formatDateTime(b.createdAt);
            return (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="type-small text-foreground">
                  {t("console.athletes.importUndo.recentRow", {
                    date,
                    count: b.athleteCount,
                    active: b.stillActive,
                  })}
                </span>
                {canUndo(b) ? (
                  <Button
                    aria-label={t("console.athletes.importUndo.recentUndoLabel", { date })}
                    className="min-h-11 sm:min-h-8"
                    isPending={undo.isPending && target?.id === b.id}
                    size="sm"
                    variant="tertiary"
                    onPress={() => setTarget(b)}
                  >
                    {t("console.athletes.importUndo.recentUndo")}
                  </Button>
                ) : (
                  <span className="type-small text-muted">
                    {b.undoneAt !== null
                      ? t("console.athletes.importUndo.recentUndone")
                      : t("console.athletes.importUndo.recentNoneActive")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <ConfirmDialog
        isOpen={target !== null}
        spec={{
          title: t("console.athletes.importUndo.confirmTitle"),
          body: t("console.athletes.importUndo.confirmBody", { count: target?.stillActive ?? 0 }),
          confirmLabel: t("console.athletes.importUndo.confirm", {
            count: target?.stillActive ?? 0,
          }),
        }}
        onConfirm={run}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      />
    </div>
  );
}
