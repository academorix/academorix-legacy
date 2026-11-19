import { AlertDialog, Button, Spinner } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { confirmLook, runConfirm, type ConfirmTone } from "./confirm-dialog-model";

/*
 * ConfirmDialog (ui.md "Feedback", Confirmation): HeroUI `AlertDialog` with the rules in
 * `confirm-dialog-model.ts`. Cancel takes the focus first and is flat; the confirm button repeats the verb;
 * outside press and Escape do not close it; while `onConfirm` runs the button shows `waitingLabel` and
 * cannot be pressed again; if `onConfirm` throws the dialog stays open for the caller to show the error.
 * Every word is the caller's.
 */
export function ConfirmDialog({
  isOpen,
  onOpenChange,
  title,
  children,
  confirmLabel,
  waitingLabel,
  cancelLabel,
  tone = "danger",
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  children?: ReactNode;
  /** The verb and its object: "Revoke link", never "OK". */
  confirmLabel: ReactNode;
  /** What the button says while the work runs (default: the same label). */
  waitingLabel?: ReactNode;
  cancelLabel: ReactNode;
  tone?: ConfirmTone;
  onConfirm: () => void | Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const look = confirmLook(tone);
  const confirm = () => {
    if (busy) return;
    void runConfirm(onConfirm, { onBusy: setBusy, onDone: () => onOpenChange(false) });
  };
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[420px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={look.iconStatus} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          {children ? <AlertDialog.Body>{children}</AlertDialog.Body> : null}
          <AlertDialog.Footer>
            <Button autoFocus isDisabled={busy} slot="close" variant="tertiary">
              {cancelLabel}
            </Button>
            <Button isDisabled={busy} variant={look.confirmVariant} onPress={confirm}>
              {busy ? (
                <>
                  <Spinner aria-hidden size="sm" />
                  {waitingLabel ?? confirmLabel}
                </>
              ) : (
                confirmLabel
              )}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
