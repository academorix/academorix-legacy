import { AlertDialog, Button, Spinner } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import { ariaKeyShortcuts, SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";

import { PhoneSheet } from "@/components/platform/shell/phone-sheet";
import { useSheetOverlays } from "@/components/platform/responsive-menu";
import { PHONE_PEEK } from "@/components/dashboard/drawer/drawer-model";
import { useT } from "@/lib/i18n";
import type { ConfirmSpec } from "./types";

/** Controlled confirmation (AlertDialog). `onConfirm` may be async; the button waits. */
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
  const danger = spec?.tone !== "default";
  const sheet = useSheetOverlays();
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
            <Button variant="tertiary" onPress={() => onOpenChange(false)}>
              {t("console.drawer.cancel")}
            </Button>
            <ConfirmButton
              danger={danger}
              label={spec?.confirmLabel}
              waiting={spec?.waiting ?? false}
              waitingLabel={spec?.waitingLabel}
              onConfirm={onConfirm}
              onOpenChange={onOpenChange}
            />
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
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>{spec?.title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <div className="type-small text-muted">{spec?.body}</div>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("console.drawer.cancel")}
            </Button>
            <ConfirmButton
              danger={danger}
              label={spec?.confirmLabel}
              waiting={spec?.waiting ?? false}
              waitingLabel={spec?.waitingLabel}
              onConfirm={onConfirm}
              onOpenChange={onOpenChange}
            />
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/** Mounted only while the dialog is open, so its ⌘↵ outranks the drawer or page beneath. */
function ConfirmButton({
  danger,
  label,
  waiting,
  waitingLabel,
  onConfirm,
  onOpenChange,
}: {
  danger: boolean;
  label: ReactNode;
  waiting: boolean;
  waitingLabel?: string;
  onConfirm: () => void | Promise<unknown>;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (waiting) return;
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  useShortcut(SHORTCUTS.primary, () => void confirm(), !busy && !waiting);
  return (
    <Button
      aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.primary)}
      isDisabled={waiting}
      isPending={busy}
      variant={danger ? "danger" : "secondary"}
      onPress={confirm}
    >
      {waiting ? (
        <>
          <Spinner aria-hidden size="sm" />
          {waitingLabel ?? label}
        </>
      ) : (
        <>
          {label}
          <ShortcutKbd className="ms-1" shortcut={SHORTCUTS.primary} />
        </>
      )}
    </Button>
  );
}
