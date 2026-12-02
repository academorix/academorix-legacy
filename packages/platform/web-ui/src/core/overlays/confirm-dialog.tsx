import { AlertDialog, Button, Spinner } from "@heroui/react";
import { useState, type ComponentType, type ReactElement, type ReactNode } from "react";

import { useT } from "../i18n";
import type { ConfirmSpec } from "./confirm-spec";
import { confirmLook, runConfirm } from "./confirm-dialog-model";
import { PHONE_PEEK } from "./phone-model";
import { PhoneSheet } from "./phone-sheet";

/**
 * The confirm key and its hint, as the app draws them. The console binds ⌘↵ / Ctrl+Enter (its shortcut
 * system lives in the console) and shows the key in a tooltip beside the label; an app with no shortcut system
 * passes nothing and the button is just the button.
 */
export interface ConfirmShortcut {
  /** `aria-keyshortcuts` of the confirm button (undefined when no key is live). */
  ariaKeyShortcuts: string | undefined;
  /**
   * Wraps the confirm button so its key shows in a tooltip beside the label (ui.md "Keyboard keys":
   * never on the button face). It renders its child as it is when no key is live.
   */
  Tip: ComponentType<{ label: ReactNode; children: ReactElement }>;
  /** Mounted only while the dialog is open: binds the key while `enabled`, draws nothing. */
  Bind: ComponentType<{ onTrigger: () => void; enabled: boolean }>;
}

export interface ConfirmDialogProps {
  spec: ConfirmSpec | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void | Promise<unknown>;
  /**
   * A phone's sheet instead of the centred dialog. The app decides: `useMediaQuery(PHONE_QUERY)` from
   * `@academorix/console-kit` (the console adds its own rule, a sheet only under the new frame). Absent,
   * the centred dialog.
   */
  asSheet?: boolean;
  shortcut?: ConfirmShortcut;
}

/**
 * Controlled confirmation (AlertDialog; rules in `confirm-dialog-model.ts`). Cancel is flat and takes the
 * focus first; `onConfirm` may be async: both buttons wait, and a throw keeps the dialog open.
 */
export function ConfirmDialog({
  spec,
  isOpen,
  onOpenChange,
  onConfirm,
  asSheet,
  shortcut,
}: ConfirmDialogProps) {
  const t = useT();
  const look = confirmLook(spec?.tone);
  const [busy, setBusy] = useState(false);
  const confirmButton = (
    <ConfirmButton
      busy={busy}
      label={spec?.confirmLabel}
      variant={look.confirmVariant}
      waiting={spec?.waiting ?? false}
      waitingLabel={spec?.waitingLabel}
      disabled={spec?.confirmDisabled ?? false}
      shortcut={shortcut}
      onBusy={setBusy}
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
    />
  );
  if (asSheet) {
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

/** The button as it is, when the app has no shortcut tip. */
function NoTip({ children }: { label: ReactNode; children: ReactElement }) {
  return children;
}

/** Mounted only while the dialog is open, so its ⌘↵ outranks the drawer or page beneath. */
function ConfirmButton({
  busy,
  label,
  variant,
  waiting,
  waitingLabel,
  disabled,
  shortcut,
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
  shortcut?: ConfirmShortcut;
  onBusy: (busy: boolean) => void;
  onConfirm: () => void | Promise<unknown>;
  onOpenChange: (open: boolean) => void;
}) {
  const confirm = () => {
    if (waiting || disabled || busy) return;
    void runConfirm(onConfirm, { onBusy, onDone: () => onOpenChange(false) });
  };
  const Tip = shortcut?.Tip ?? NoTip;
  return (
    <Tip label={label}>
      <Button
        aria-keyshortcuts={shortcut?.ariaKeyShortcuts}
        isDisabled={waiting || disabled}
        isPending={busy}
        variant={variant}
        onPress={confirm}
      >
        {shortcut ? (
          <shortcut.Bind enabled={!busy && !waiting && !disabled} onTrigger={confirm} />
        ) : null}
        {waiting ? (
          <>
            <Spinner aria-hidden size="sm" />
            {waitingLabel ?? label}
          </>
        ) : (
          label
        )}
      </Button>
    </Tip>
  );
}
