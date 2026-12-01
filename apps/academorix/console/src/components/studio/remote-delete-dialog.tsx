import { AlertDialog, Button } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

/*
 * Live Boards (row 12.11): another Coach deleted an element this Coach was editing. Remote
 * changes win by default (the element is gone from the board); the Coach chooses to put it back
 * (a "restore" batch, undoable like any edit) or to accept the deletion.
 */
export function RemoteDeleteDialog({
  caption,
  remaining,
  onRestore,
  onAccept,
}: {
  /** What was deleted ("Adam H.", "Zone"); null = no conflict, dialog closed. */
  caption: string | null;
  /** Further conflicts waiting after this one. */
  remaining: number;
  onRestore(): void;
  onAccept(): void;
}) {
  const t = useT();
  return (
    <AlertDialog.Backdrop
      isOpen={caption !== null}
      onOpenChange={(open) => {
        if (!open) onAccept();
      }}
    >
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[440px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="warning" />
            <AlertDialog.Heading>{t("console.studio.conflict.title")}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <p className="type-small text-muted">
              {t("console.studio.conflict.body", { what: caption ?? "" })}
            </p>
            {remaining > 0 ? (
              <p className="type-small mt-2 text-muted">
                {t("console.studio.conflict.more", { count: remaining })}
              </p>
            ) : null}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button variant="tertiary" onPress={onAccept}>
              {t("console.studio.conflict.accept")}
            </Button>
            <Button variant="primary" onPress={onRestore}>
              {t("console.studio.conflict.restore")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
