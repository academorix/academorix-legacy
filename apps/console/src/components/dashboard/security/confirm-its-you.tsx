import { useMySecurity } from "@academorix/api/react";
import { SecondFactorPanel, unlockFactorsOf, useUnlockActions } from "@academorix/web-ui/lock";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button, Modal, Spinner } from "@heroui/react";
import { useEffect, useRef } from "react";

import { CodeField } from "@/components/platform/code-field";
import { useT } from "@/lib/i18n";

/*
 * "Confirm it's you" (R1-79): a step-up before a sensitive action. It shows WHY it is asked and
 * proves a factor on THIS session through the shared second step (`SecondFactorPanel` from
 * `@academorix/web-ui/lock`, the lock screen's, ACA-2901): a passkey (`/identity/me/step-up/
 * passkey/*`, only from a press, never by itself), an authenticator or backup code, or a code by
 * email (`/identity/me/step-up`). "Use another way" always names the ways, the emailed code among
 * them, and a passkey that ends without one returns to that choice. The server decides what needs
 * a fresh factor, which way may confirm and whether the code is good; this only asks and reports.
 * A code lives in the panel until it is sent and is gone when the dialog closes; it is never
 * stored.
 */
export function ConfirmItsYou({
  isOpen,
  onOpenChange,
  reason,
  onConfirmed,
  onSignInAgain,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Why the person is asked, in the action's own words ("Close the academy"). */
  reason: string;
  /** Called once the factor was proved; the caller then runs the action. */
  onConfirmed: () => void | Promise<unknown>;
  /** Sign in again with a factor instead (ACA-2437), then come back. */
  onSignInAgain?: () => void;
}) {
  const t = useT();
  // Which factors the account has: only asked while the dialog is open.
  const security = useMySecurity(isOpen);
  const actions = useUnlockActions();
  const confirmed = useRef(onConfirmed);
  useEffect(() => {
    confirmed.current = onConfirmed;
  }, [onConfirmed]);
  const factors = security.data ? unlockFactorsOf(security.data) : null;

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && onOpenChange(false)}>
      <Modal.Container size="sm">
        <Modal.Dialog data-testid="confirm-its-you">
          <Modal.Header className="flex-col items-start gap-1">
            <span className="grid size-10 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
              <ShieldCheck aria-hidden className="size-5" />
            </span>
            <Modal.Heading className="type-title">
              {t("console.security.confirm.title")}
            </Modal.Heading>
            <p className="type-small text-muted">
              {t("console.security.confirm.reason", { reason })}
            </p>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            {security.isError ? (
              <div className="space-y-2" role="alert">
                <p className="type-small text-danger">{t("lock.loadError")}</p>
                <Button size="sm" variant="secondary" onPress={() => void security.refetch()}>
                  {t("lock.retry")}
                </Button>
              </div>
            ) : factors ? (
              // Mounted afresh with each opening (the dialog's body unmounts on close), so a code
              // never outlives the dialog and an open passkey prompt ends with it.
              <SecondFactorPanel
                key={`${factors.passkey}:${factors.totp}:${factors.backupCodes}:${factors.passkeyUsable}`}
                actions={actions}
                codeField={(p) => (
                  <CodeField
                    autoFocus={p.autoFocus}
                    errorMessage={p.errorMessage}
                    label={p.label}
                    status={p.status}
                    value={p.value}
                    onChange={p.onChange}
                    onComplete={p.onComplete}
                  />
                )}
                factors={factors}
                submitLabel={t("console.security.confirm.action")}
                onDone={() => {
                  onOpenChange(false);
                  void confirmed.current();
                }}
              />
            ) : (
              <p className="type-small flex items-center gap-2 text-muted" role="status">
                <Spinner size="sm" />
                {t("lock.loading")}
              </p>
            )}
          </Modal.Body>
          <Modal.Footer className="gap-2">
            <Button
              className="min-h-11"
              type="button"
              variant="ghost"
              onPress={() => onOpenChange(false)}
            >
              {t("console.security.confirm.cancel")}
            </Button>
            {onSignInAgain ? (
              <Button
                className="min-h-11"
                type="button"
                variant="secondary"
                onPress={onSignInAgain}
              >
                {t("console.security.confirm.signInAgainAction")}
              </Button>
            ) : null}
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
