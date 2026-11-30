import { stableErrorCode } from "@academorix/api";
import { useConfirmSecondFactor } from "@academorix/api/react";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Modal, TextField } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";

import {
  cleanCode,
  codeProblem,
  confirmRefusal,
  problemKey,
  refusalKey,
} from "./confirm-its-you-model";

/*
 * "Confirm it's you" (R1-79): a step-up before a sensitive action. It shows WHY it is asked, takes
 * an authenticator-app code or a backup code, and proves it through the server's step-up
 * (`useConfirmSecondFactor`). The server decides what needs a fresh factor and whether the code
 * is good; this only asks and reports. The code lives in this component's state until it is sent
 * and is cleared on every close; it is never stored. Passkey confirmation is not offered because
 * the server's step-up takes a code only (owed).
 */
export function ConfirmItsYou({
  isOpen,
  onOpenChange,
  reason,
  onConfirmed,
  withCode = true,
  onSignInAgain,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Why the person is asked, in the action's own words ("Close the academy"). */
  reason: string;
  /** Called once the factor was proved; the caller then runs the action. */
  onConfirmed: () => void | Promise<unknown>;
  /**
   * Whether the person can prove a factor with a code (an authenticator app is on). Without one
   * (a passkey-only member) the dialog offers only signing in again (ACA-2437).
   */
  withCode?: boolean;
  /**
   * Sign in again with a factor (a passkey sign-in stamps the session), then come back. The
   * server's step-up takes a code only, so this is a passkey holder's way through.
   */
  onSignInAgain?: () => void;
}) {
  const t = useT();
  const stepUp = useConfirmSecondFactor();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setCode("");
    setError(null);
    onOpenChange(false);
  };

  async function submit() {
    if (!withCode) return onSignInAgain?.();
    const problem = codeProblem(code);
    if (problem) return setError(t(problemKey(problem)));
    setBusy(true);
    setError(null);
    try {
      await stepUp.mutateAsync({ code: cleanCode(code) });
    } catch (e) {
      stepUp.reset();
      setBusy(false);
      return setError(t(refusalKey(confirmRefusal(stableErrorCode(e)))));
    }
    // The code never outlives the answer: out of the mutation cache as well as the field.
    stepUp.reset();
    setBusy(false);
    setCode("");
    onOpenChange(false);
    await onConfirmed();
  }

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && close()}>
      <Modal.Container size="sm">
        <Modal.Dialog data-testid="confirm-its-you">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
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
              {withCode ? null : (
                <p className="type-small m-0">{t("console.security.confirm.signInAgainBody")}</p>
              )}
              {withCode ? (
                <TextField
                  autoFocus
                  className="w-full"
                  isInvalid={error !== null}
                  name="code"
                  value={code}
                  onChange={(v) => {
                    setCode(v);
                    setError(null);
                  }}
                >
                  <Label>{t("console.security.confirm.code")}</Label>
                  <Input
                    autoComplete="one-time-code"
                    className="min-h-11"
                    dir="ltr"
                    inputMode="text"
                    maxLength={64}
                  />
                  <Description>{t("console.security.confirm.codeHint")}</Description>
                </TextField>
              ) : null}
              {error ? (
                <p className="type-small text-danger" role="alert">
                  {error}
                </p>
              ) : null}
            </Modal.Body>
            <Modal.Footer className="gap-2">
              <Button className="min-h-11" type="button" variant="ghost" onPress={close}>
                {t("console.security.confirm.cancel")}
              </Button>
              {withCode && onSignInAgain ? (
                <Button
                  className="min-h-11"
                  type="button"
                  variant="secondary"
                  onPress={onSignInAgain}
                >
                  {t("console.security.confirm.signInAgainAction")}
                </Button>
              ) : null}
              <Button className="min-h-11" isPending={busy} type="submit" variant="primary">
                {t(
                  withCode
                    ? "console.security.confirm.action"
                    : "console.security.confirm.signInAgainAction",
                )}
              </Button>
            </Modal.Footer>
          </form>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
