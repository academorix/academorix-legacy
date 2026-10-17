import { AlertDialog, Button } from "@heroui/react";
import { useState, type ReactNode } from "react";

import {
  ariaKeyShortcuts,
  SHORTCUTS,
  ShortcutKbd,
  useShortcut,
} from "@/components/platform/shortcuts";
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
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[420px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>{spec?.title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <div className="text-sm text-muted">{spec?.body}</div>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            {/* Escape is the dialog's own; the registry only draws the hint. */}
            <Button
              aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.close.combo)}
              slot="close"
              variant="tertiary"
            >
              {t("console.drawer.cancel")}
              <ShortcutKbd className="ms-1" id="close" />
            </Button>
            <ConfirmButton
              danger={danger}
              label={spec?.confirmLabel}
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
  onConfirm,
  onOpenChange,
}: {
  danger: boolean;
  label: ReactNode;
  onConfirm: () => void | Promise<unknown>;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  useShortcut("primary", () => void confirm(), !busy);
  return (
    <Button
      aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.primary.combo)}
      isPending={busy}
      variant={danger ? "danger" : "secondary"}
      onPress={confirm}
    >
      {label}
      <ShortcutKbd className="ms-1" id="primary" />
    </Button>
  );
}
