import { useT } from "@/lib/i18n";
import { AlertDialog, Button } from "@heroui/react";
import { useState } from "react";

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
  const [busy, setBusy] = useState(false);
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
            <Button slot="close" variant="tertiary">
              {t("console.onb.banner.cancel")}
            </Button>
            <Button
              isPending={busy}
              variant={danger ? "danger" : "secondary"}
              onPress={async () => {
                setBusy(true);
                try {
                  await onConfirm();
                  onOpenChange(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {spec?.confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
