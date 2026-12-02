import { SecondFactorPanel, passkeysUsableHere, useUnlockActions } from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { CodeField } from "@/components/code-field/code-field";
import { useT } from "@/components/i18n/i18n";

/*
 * "Confirm it's you": the account already has a passkey and / or an authenticator app, so the
 * operator proves one in place. Every proof is a step-up on THIS session (CTO 27 Nov 2026): a code
 * goes to `POST /identity/me/step-up`, a passkey to `POST /identity/me/step-up/passkey/*` (one
 * WebAuthn assertion checked against this account's stored key). No new session is made and none
 * is revoked, so other tabs and requests in flight carry on. On success the queries are refetched.
 *
 * The second step is the shared one (`SecondFactorPanel` from `@academorix/web-ui/lock`, the lock
 * screen's, ACA-2901): nothing starts by itself (a passkey opens only from a press); "Use another
 * way" names every way the account has: Passkey, Authenticator app, Backup code. Code by email is
 * listed only when the server's factor answer says it may confirm (`emailCode` on
 * `GET /identity/me/security`), which it never does for an operator (ACA-2901 f3; the server
 * refuses the emailed code to operators, security review 16 Nov), so Ops falls back to the
 * authenticator or a backup code. With neither, the choice says to ask another operator instead
 * of showing an empty list. A passkey prompt the operator closed or let time out returns to that
 * choice with one neutral line (muted, `role="status"`, ui.md 5g.8, ACA-2521), never a dead end. A
 * passkey that fails for another reason says why in plain words and its error name goes to the
 * sign-in trail (ACA-2707). Backup codes are offered beside either factor (ACA-2707). `onCantUse`
 * adds "Can't use any of these?" under the choice (the sign-in gate: operator recovery, ACA-2707).
 * Nothing typed is stored or logged.
 */
export function ConfirmFactor({
  passkey,
  totp,
  backupCodes = false,
  emailCode = false,
  title,
  body,
  onConfirmed,
  onCantUse,
}: {
  passkey: boolean;
  totp: boolean;
  /** The account has unused backup codes (the server's answer: `gatePlan`'s `backup`). */
  backupCodes?: boolean;
  /**
   * The server's answer (`emailCode` on `GET /identity/me/security`): the emailed code may confirm
   * for this caller. Never true for an operator; absent reads as no.
   */
  emailCode?: boolean;
  /** The heading and line above the factors (default: the gate's "Confirm it's you"). */
  title?: string;
  body?: string;
  /** Called once the server accepted the factor (the step-up dialog answers its request here). */
  onConfirmed?: () => void;
  /** "Can't use any of these?" (the sign-in gate only: operator recovery, ACA-2707). */
  onCantUse?: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  // Ops reports no errors to Sentry: the value-free server report is the only trail (ACA-2765).
  const actions = useUnlockActions({ app: "ops" });
  const confirmed = useRef(onConfirmed);
  useEffect(() => {
    confirmed.current = onConfirmed;
  }, [onConfirmed]);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title ?? t("ops.confirm.title")}</h2>
        <p className="text-sm text-muted">{body ?? t("ops.confirm.body")}</p>
      </div>
      <SecondFactorPanel
        key={`${passkey}:${totp}:${backupCodes}:${emailCode}`}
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
        factors={{
          passkey,
          totp,
          // With a passkey too (ACA-2707); waysOf offers them only beside a factor they back.
          backupCodes,
          passkeyUsable: passkeysUsableHere(),
          emailCode,
        }}
        noOtherWay={t("lock.noOtherWayOperator")}
        submitLabel={t("ops.confirm.submit")}
        onCantUse={onCantUse}
        onDone={() => {
          confirmed.current?.();
          void qc.invalidateQueries();
        }}
      />
    </div>
  );
}
