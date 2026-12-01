import { Button } from "@heroui/react";
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import { ShortcutTip } from "./command-center/shortcut-tip";
import { ariaKeyShortcuts, SHORTCUTS } from "./command-center/shortcuts";
import { useShortcut } from "./command-center/use-shortcut";

/*
 * A confirmation that lives INSIDE the overlay that owns the question (UX backlog E19, ui.md
 * "Confirmations"). The drawer's content dims and goes inert behind a small panel; Escape or
 * Cancel puts the person back in the drawer, the confirm button carries ⌘↵ like every primary.
 * Render it as the last child of a `position: relative` overlay body. Irreversible actions on a
 * page (delete, refund, revoke) keep the centred `ConfirmDialog`.
 */
export function InlineConfirm({
  isOpen,
  title,
  body,
  confirmLabel,
  cancelLabel,
  tone = "danger",
  onConfirm,
  onCancel,
}: {
  isOpen: boolean;
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel?: ReactNode;
  tone?: "danger" | "default";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!isOpen) return null;
  return (
    <InlineConfirmPanel
      body={body}
      cancelLabel={cancelLabel}
      confirmLabel={confirmLabel}
      title={title}
      tone={tone}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

/** Mounted only while open, so focus, Escape and ⌘↵ belong to the prompt while it shows. */
function InlineConfirmPanel({
  title,
  body,
  confirmLabel,
  cancelLabel,
  tone,
  onConfirm,
  onCancel,
}: {
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel?: ReactNode;
  tone: "danger" | "default";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const bodyId = useId();
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  // Safe default first: focus lands on Cancel, and goes back to the opener when the panel leaves.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancel.current?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);

  useShortcut(SHORTCUTS.primary, onConfirm, true);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
      return;
    }
    if (e.key !== "Tab") return;
    // Keep Tab inside the two buttons.
    const buttons = root.current?.querySelectorAll<HTMLElement>("button");
    if (!buttons?.length) return;
    const first = buttons[0]!;
    const last = buttons[buttons.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-end justify-center bg-background/55 p-4 backdrop-blur-[6px] sm:items-center [@media(prefers-reduced-transparency:reduce)]:bg-background [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none"
      data-testid="inline-confirm"
      onKeyDown={onKeyDown}
    >
      <div
        ref={root}
        aria-describedby={body ? bodyId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className="flex w-full max-w-sm flex-col gap-3 rounded-surface border border-separator bg-overlay p-4 shadow-overlay"
        role="alertdialog"
      >
        <h2 className="type-h3" id={titleId}>
          {title}
        </h2>
        {body ? (
          <div className="type-small text-muted" id={bodyId}>
            {body}
          </div>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button ref={cancel} variant="tertiary" onPress={onCancel}>
            {cancelLabel ?? t("console.drawer.cancel")}
          </Button>
          <ShortcutTip label={confirmLabel} shortcut={SHORTCUTS.primary}>
            <Button
              aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.primary)}
              variant={tone === "danger" ? "danger" : "primary"}
              onPress={onConfirm}
            >
              {confirmLabel}
            </Button>
          </ShortcutTip>
        </div>
      </div>
    </div>
  );
}
