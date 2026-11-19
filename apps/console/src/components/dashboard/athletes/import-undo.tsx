import { useImportBatches, useUndoImportMutation } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { latestUndoable, undoOutcome } from "./import-undo-model";

/*
 * Undo an athletes import (ACA-688), on the import's last step. The import's own answer carries
 * no batch id (a queued import has none yet), so the server's list of recent imports names the
 * batch: the newest one not undone that still has active athletes. Undo archives them (never
 * deletes; the families stay as they are) after a danger confirmation, because it changes other
 * people's records. The server decides who may: a list it refuses shows nothing here.
 */
export function UndoLatestImport({ className }: { className?: string }) {
  const t = useT();
  const batches = useImportBatches();
  const undo = useUndoImportMutation();
  const [confirming, setConfirming] = useState(false);
  const batch = latestUndoable(batches.data ?? []);
  if (!batch) return null;

  const run = async () => {
    try {
      const r = await undo.mutateAsync({ id: batch.id });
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
    <>
      <Notice
        actions={
          <Button
            className="min-h-11 sm:min-h-8"
            isPending={undo.isPending}
            size="sm"
            variant="secondary"
            onPress={() => setConfirming(true)}
          >
            {t("console.athletes.importUndo.action")}
          </Button>
        }
        className={className}
        data-testid="import-undo"
        kind="info"
        title={t("console.athletes.importUndo.title")}
      >
        {t("console.athletes.importUndo.body", { count: batch.stillActive })}
      </Notice>
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("console.athletes.importUndo.confirmTitle"),
          body: t("console.athletes.importUndo.confirmBody", { count: batch.stillActive }),
          confirmLabel: t("console.athletes.importUndo.confirm", { count: batch.stillActive }),
        }}
        onConfirm={run}
        onOpenChange={setConfirming}
      />
    </>
  );
}
