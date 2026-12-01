import { useMySecurity } from "@academorix/api/react";
import { Button, Modal, Spinner } from "@heroui/react";
import { useSyncExternalStore } from "react";

import { ConfirmFactor } from "@/components/confirm-factor/confirm-factor";
import { gatePlan } from "@/functions/confirm.function";
import { useT } from "@/components/i18n/i18n";
import { stepUp } from "@/functions/step-up.function";

/*
 * "Confirm it's you" for a sensitive change. The server refused a write because the session's
 * second factor is no longer fresh (`operator_step_up_required`); the transport is waiting on
 * `lib/step-up.ts`. Proving a factor here (a code or a passkey, each a step-up on this session; the
 * passkey prompt opens only from a press, never by itself, and "Use another way" names every way;
 * the emailed code only when the server's answer allows it, never for an operator: ui.md "Lock
 * screen", ACA-2901) answers yes, and the client sends the same request again with the same
 * Idempotency-Key, so the change the operator asked for happens once. Closing answers no and the
 * write's own error shows where it was started. Nothing is decided here: the server checks again.
 */
export function StepUpDialog() {
  const t = useT();
  const open = useSyncExternalStore(stepUp.subscribe, stepUp.pending, () => false);
  // Which factors the account has: only asked while the dialog is open.
  const security = useMySecurity(open);
  const plan = security.data ? gatePlan(security.data) : null;
  return (
    <Modal.Backdrop isOpen={open} onOpenChange={(o) => (o ? null : stepUp.settle(false))}>
      <Modal.Container size="sm">
        <Modal.Dialog aria-label={t("ops.stepUp.title")}>
          <Modal.CloseTrigger aria-label={t("ops.stepUp.cancel")} />
          <Modal.Body className="space-y-4">
            {security.isError ? (
              <div className="space-y-2" role="alert">
                <p className="type-small text-danger">{t("ops.confirm.loadError")}</p>
                <Button size="sm" variant="secondary" onPress={() => void security.refetch()}>
                  {t("ops.confirm.retry")}
                </Button>
              </div>
            ) : !plan ? (
              <p className="flex items-center gap-2 type-small text-muted" role="status">
                <Spinner size="sm" />
                {t("ops.confirm.loading")}
              </p>
            ) : plan.kind === "confirm" ? (
              <ConfirmFactor
                backupCodes={plan.backup}
                emailCode={security.data?.emailCode === true}
                body={t("ops.stepUp.body")}
                passkey={plan.passkey}
                title={t("ops.stepUp.title")}
                totp={plan.totp}
                onConfirmed={() => stepUp.settle(true)}
              />
            ) : (
              // An operator always has a factor (the gate needs one); this is the server's answer
              // changing under us. Nothing to confirm with: say so.
              <p className="type-small text-danger" role="alert">
                {t("ops.stepUp.noFactor")}
              </p>
            )}
          </Modal.Body>
          <Modal.Footer>
            <Button variant="tertiary" onPress={() => stepUp.settle(false)}>
              {t("ops.stepUp.cancel")}
            </Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
