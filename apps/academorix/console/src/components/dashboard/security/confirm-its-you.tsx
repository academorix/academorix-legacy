import { useMySecurity } from "@academorix/api/react";
import { passkeysUsableHere, SecondFactorPanel, useUnlockActions } from "@academorix/web-ui/lock";
import { ShieldCheck } from "@gravity-ui/icons";
import { Button, Modal, Spinner } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { CodeField } from "@/components/platform/code-field";
import { addPasskeyBreadcrumb } from "@/functions/error-reporting.function";
import { useT } from "@/components/i18n/i18n";
import { consolePasskeyApp } from "@/functions/passkey-failure";

import { confirmFactorsOf } from "./confirm-its-you-model";

/*
 * "Confirm it's you" (board IdeaConfirmYou; ACA-2769): the console's one step-up before a sensitive
 * action. It says WHY it is asked, then shows the shared second step (`SecondFactorPanel`,
 * `@academorix/web-ui/lock`, the one the lock screen and Ops use): the passkey first when this
 * browser can run one, proved on THIS session; "Use another way" with every other way the account
 * has (authenticator code, backup code, and a code emailed to their own address only when the
 * server's step-up answer says it may confirm: CTO ruling 30 Nov, ACA-2901 vs ACA-2765); and "Can't
 * use any of these?", which says how to get back in.
 * Every proof is the server's step-up (`POST /identity/me/step-up`, `/step-up/code`,
 * `/step-up/passkey/*`), which also replaces this session's token. The server decides what needs a
 * fresh factor and whether the proof is good; this only asks. Nothing typed is stored or logged.
 *
 * Two ways in: a screen opens it around one action (`useConfirmThenRetry`), and the API client
 * opens it for any request refused with `step_up_required` (`StepUpPrompt`, lib/step-up-prompt.ts).
 */
export function ConfirmItsYou({
  isOpen,
  onOpenChange,
  reason,
  onConfirmed,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Why the person is asked, in the action's own words ("Close the academy"); absent = generic. */
  reason?: string;
  /** Called once the factor was proved; the caller then runs the action. */
  onConfirmed: () => void | Promise<unknown>;
}) {
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && onOpenChange(false)}>
      <Modal.Container size="sm">
        <Modal.Dialog aria-labelledby="confirm-its-you-title" data-testid="confirm-its-you">
          {/* Its own component: every opening starts on the ways to confirm, never on the help. */}
          <ConfirmSteps
            reason={reason}
            onClose={() => onOpenChange(false)}
            onConfirmed={onConfirmed}
          />
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function ConfirmSteps({
  reason,
  onClose,
  onConfirmed,
}: {
  reason?: string;
  onClose: () => void;
  onConfirmed: () => void | Promise<unknown>;
}) {
  const t = useT();
  const qc = useQueryClient();
  const security = useMySecurity();
  // The same passkey report and breadcrumb as the console's lock screen (ACA-2765).
  const actions = useUnlockActions({ app: consolePasskeyApp(), breadcrumb: addPasskeyBreadcrumb });
  const [cantUse, setCantUse] = useState(false);
  const factors = confirmFactorsOf(security.data, passkeysUsableHere());

  return (
    <>
      <Modal.Header className="flex-col items-start gap-1">
        <span className="grid size-10 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground">
          <ShieldCheck aria-hidden className="size-5" />
        </span>
        <Modal.Heading className="type-title" id="confirm-its-you-title">
          {t(cantUse ? "console.security.confirm.recoveryTitle" : "console.security.confirm.title")}
        </Modal.Heading>
        {cantUse ? null : (
          <p className="type-small text-muted">
            {reason
              ? t("console.security.confirm.reason", { reason })
              : t("console.security.confirm.body")}
          </p>
        )}
      </Modal.Header>
      <Modal.Body className="flex flex-col gap-3">
        {cantUse ? (
          <p className="type-small m-0">{t("console.security.confirm.recoveryBody")}</p>
        ) : factors ? (
          <SecondFactorPanel
            key={`${factors.passkey}:${factors.totp}:${factors.backupCodes}:${factors.emailCode}`}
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
            onCantUse={() => setCantUse(true)}
            onDone={() => {
              onClose();
              void qc.invalidateQueries();
              void onConfirmed();
            }}
          />
        ) : security.isError ? (
          <div className="flex flex-col items-start gap-2">
            <p className="type-small m-0 text-danger" role="alert">
              {t("console.security.confirm.failed")}
            </p>
            <Button size="sm" variant="secondary" onPress={() => void security.refetch()}>
              {t("console.security.confirm.retry")}
            </Button>
          </div>
        ) : (
          <Spinner aria-label={t("console.security.confirm.loading")} size="sm" />
        )}
      </Modal.Body>
      <Modal.Footer className="gap-2">
        {cantUse ? (
          <Button className="min-h-11" variant="secondary" onPress={() => setCantUse(false)}>
            {t("console.security.confirm.back")}
          </Button>
        ) : null}
        <Button className="min-h-11" variant="ghost" onPress={onClose}>
          {t("console.security.confirm.cancel")}
        </Button>
      </Modal.Footer>
    </>
  );
}
