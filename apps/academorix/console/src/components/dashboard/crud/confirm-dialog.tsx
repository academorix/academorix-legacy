import { AlertDialog, Button, Spinner } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { ShortcutTip } from "@/components/platform/command-center/shortcut-tip";
import { ariaKeyShortcuts, SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";

import { PhoneSheet } from "@/components/platform/shell/phone-sheet";
import { useSheetOverlays } from "@/components/platform/responsive-menu";
import { PHONE_PEEK } from "@/components/dashboard/drawer/drawer-model";
import { useT } from "@/components/i18n/i18n";
import { confirmLook, runConfirm } from "./confirm-dialog-model";
import type { ConfirmSpec } from "./types";

/**
 * Controlled confirmation (AlertDialog; rules in `confirm-dialog-model.ts`). Cancel is flat and takes the
 * focus first; `onConfirm` may be async: both buttons wait, and a throw keeps the dialog open.
 */
export function ConfirmDialog({
  spec,
  isOpen,
  onOpenChange,
  onConfirm,
}: {
  spec: ConfirmSpec | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void | Promise<unknown>;
}) {
  const t = useT();
  const look = confirmLook(spec?.tone);
  const [busy, setBusy] = useState(false);
  const sheet = useSheetOverlays();
  const confirmButton = (
    <ConfirmButton
      busy={busy}
      label={spec?.confirmLabel}
      variant={look.confirmVariant}
      waiting={spec?.waiting ?? false}
      waitingLabel={spec?.waitingLabel}
      disabled={spec?.confirmDisabled ?? false}
      onBusy={setBusy}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  );
  if (sheet) {
    // A phone: a sheet at the height that fits (peek); the buttons stack, 44 px tall.
    return (
      <PhoneSheet
        ariaLabel={typeof spec?.title === "string" ? spec.title : t("console.drawer.cancel")}
        initial={PHONE_PEEK}
        isOpen={isOpen}
        testId="confirm-sheet"
        onOpenChange={onOpenChange}
      >
        <div className="flex flex-col gap-4 px-4 pt-2">
          <h2 className="type-h4">{spec?.title}</h2>
          <div className="type-small text-muted">{spec?.body}</div>
          <div className="flex flex-col-reverse gap-2 [&>button]:min-h-11">
            <Button
              autoFocus
              isDisabled={busy}
              variant="tertiary"
              onPress={() => onOpenChange(false)}
            >
              {t("console.drawer.cancel")}
            </Button>
            {confirmButton}
          </div>
        </div>
      </PhoneSheet>
    );
  }
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[420px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={look.iconStatus} />
            <AlertDialog.Heading>{spec?.title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <div className="type-small text-muted">{spec?.body}</div>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button autoFocus isDisabled={busy} slot="close" variant="tertiary">
              {t("console.drawer.cancel")}
            </Button>
            {confirmButton}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/** Mounted only while the dialog is open, so its ⌘↵ outranks the drawer or page beneath. */
function ConfirmButton({
  busy,
  label,
  variant,
  waiting,
  waitingLabel,
  disabled,
  onBusy,
  onConfirm,
  onOpenChange,
}: {
  busy: boolean;
  label: ReactNode;
  variant: "danger" | "secondary";
  waiting: boolean;
  waitingLabel?: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onConfirm: () => void | Promise<unknown>;
  onOpenChange: (open: boolean) => void;
}) {
  const confirm = () => {
    if (waiting || disabled || busy) return;
    void runConfirm(onConfirm, { onBusy, onDone: () => onOpenChange(false) });
  };
  useShortcut(SHORTCUTS.primary, confirm, !busy && !waiting && !disabled);
  return (
    <ShortcutTip label={label} shortcut={SHORTCUTS.primary}>
      <Button
        aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.primary)}
        isDisabled={waiting || disabled}
        isPending={busy}
        variant={variant}
        onPress={confirm}
      >
        {waiting ? (
          <>
            <Spinner aria-hidden size="sm" />
            {waitingLabel ?? label}
          </>
        ) : (
          label
        )}
      </Button>
    </ShortcutTip>
  );
}
