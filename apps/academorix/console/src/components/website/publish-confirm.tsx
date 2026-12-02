import { Check, CircleCheck, CircleInfo, Xmark } from "@gravity-ui/icons";
import { Button, Modal, Spinner } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { ShortcutTip } from "@/components/platform/command-center/shortcut-tip";
import { ariaKeyShortcuts, SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { useT } from "@/components/i18n/i18n";

/*
 * The Website editor's confirmations (canvas EditorSettings "Take offline", EditorPublish,
 * EditorHistory "Replace your draft?"; ui.md "Confirming (one rule)" and "Overlays"): a centred
 * dialog over the scrim with the board's header (title, an optional mono line, Close), the body,
 * an optional note with an info mark, and the footer (an optional line at the start, the way out
 * in the board's words, then the one action). The action may be async: it shows its spinner and
 * ignores presses while it runs; Escape, Close and the scrim close the dialog except while it runs.
 * A destructive action is the solid danger button here (the outlined one stays on the page).
 */

export interface PublishConfirmSpec {
  title: string;
  /** A second line under the title (the site's address, in mono). */
  subtitle?: string;
  /** The second line is words, not an address (canvas EditorStepUp "Done"): not mono. */
  subtitlePlain?: boolean;
  /** Opens with a check mark and this line: the second factor has just been proved. */
  confirmedLine?: string;
  body: ReactNode;
  /** One line with an info mark under the body (what else happens). */
  note?: ReactNode;
  /** The footer's start (for example "Recorded in the audit log"). */
  footerNote?: string;
  cancelLabel: string;
  confirmLabel: string;
  tone: "danger" | "accent";
  /** Not yet: the action is disabled and says `waitingLabel` with a spinner. */
  waiting?: boolean;
  waitingLabel?: string;
}

export function PublishConfirm({
  spec,
  isOpen,
  onOpenChange,
  onConfirm,
  size = "sm",
}: {
  spec: PublishConfirmSpec | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolves when done (the dialog then closes); a rejection keeps it open. */
  onConfirm: () => void | Promise<unknown>;
  size?: "sm" | "md" | "lg";
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const close = (open: boolean) => {
    if (!open && busy) return;
    onOpenChange(open);
  };
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={close}>
      <Modal.Container size={size}>
        <Modal.Dialog aria-label={spec?.title} data-editor-modal="">
          <Modal.Header className="flex flex-row items-start gap-3">
            {spec?.confirmedLine ? <Check aria-hidden className="mt-1 size-5 shrink-0" /> : null}
            <span className="grid min-w-0 flex-1 gap-1">
              <Modal.Heading className="type-body-lg font-semibold!">{spec?.title}</Modal.Heading>
              {spec?.subtitle ? (
                spec.subtitlePlain ? (
                  <span className="type-small text-muted">{spec.subtitle}</span>
                ) : (
                  <span className="type-caption break-all font-mono! text-muted" dir="ltr">
                    {spec.subtitle}
                  </span>
                )
              ) : null}
            </span>
            <Button
              isIconOnly
              aria-label={t("console.website.publish.close")}
              isDisabled={busy}
              size="sm"
              variant="ghost"
              onPress={() => close(false)}
            >
              <Xmark aria-hidden />
            </Button>
          </Modal.Header>
          <Modal.Body className="grid gap-3">
            {spec?.confirmedLine ? (
              <p className="type-small flex items-center gap-2 text-success" role="status">
                <CircleCheck aria-hidden className="size-4 shrink-0" />
                {spec.confirmedLine}
              </p>
            ) : null}
            <div className="type-small">{spec?.body}</div>
            {spec?.note ? (
              <p className="type-small flex items-start gap-2 text-muted">
                <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{spec.note}</span>
              </p>
            ) : null}
          </Modal.Body>
          <Modal.Footer className="flex flex-wrap items-center gap-2">
            {spec?.footerNote ? (
              <span className="type-caption me-auto text-muted">{spec.footerNote}</span>
            ) : null}
            <Button isDisabled={busy} size="sm" variant="tertiary" onPress={() => close(false)}>
              {spec?.cancelLabel}
            </Button>
            {isOpen && spec ? (
              <ConfirmAction
                busy={busy}
                spec={spec}
                onConfirm={async () => {
                  setBusy(true);
                  try {
                    await onConfirm();
                    onOpenChange(false);
                  } catch {
                    // A rejection keeps the dialog open; whoever threw has already said why.
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            ) : null}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** Mounted only while open, so its ⌘↵ outranks the editor beneath. */
function ConfirmAction({
  spec,
  busy,
  onConfirm,
}: {
  spec: PublishConfirmSpec;
  busy: boolean;
  onConfirm: () => Promise<void>;
}) {
  const waiting = spec.waiting ?? false;
  useShortcut(SHORTCUTS.primary, () => void onConfirm(), !busy && !waiting);
  return (
    <ShortcutTip label={spec.confirmLabel} shortcut={SHORTCUTS.primary}>
      <Button
        aria-keyshortcuts={ariaKeyShortcuts(SHORTCUTS.primary)}
        isDisabled={waiting}
        isPending={busy}
        size="sm"
        variant={spec.tone === "danger" ? "danger" : "primary"}
        onPress={() => void onConfirm()}
      >
        {waiting ? (
          <>
            <Spinner aria-hidden size="sm" />
            {spec.waitingLabel ?? spec.confirmLabel}
          </>
        ) : (
          spec.confirmLabel
        )}
      </Button>
    </ShortcutTip>
  );
}
