import { AlertDialog, Button } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { describeError } from "@/components/dashboard/refine/http-error";
import { useT } from "@/components/i18n/i18n";

/*
 * A yes / no confirmation for support access (revoke a grant, open special categories, enter a
 * session). `onConfirm` resolves to close; a throw keeps the dialog open with the error shown.
 */
export function SupportConfirmDialog({
  isOpen,
  onOpenChange,
  title,
  body,
  confirmLabel,
  tone = "danger",
  onConfirm,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "accent";
  onConfirm: () => Promise<unknown> | void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Closing forgets the last error, so the next opening starts clean.
  const changeOpen = (open: boolean) => {
    if (!open) setError(null);
    onOpenChange(open);
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      changeOpen(false);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={changeOpen}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[460px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={tone} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            {body ? <div className="type-small text-muted">{body}</div> : null}
            {error ? (
              <p className="type-small text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button className="min-h-11 sm:min-h-9" slot="close" variant="tertiary">
              {t("support.console.cancel")}
            </Button>
            <Button
              className="min-h-11 sm:min-h-9"
              isPending={busy}
              variant={tone === "danger" ? "danger" : "primary"}
              onPress={() => void confirm()}
            >
              {confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
