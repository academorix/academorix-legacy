import { passkeysUsableHere, SecondFactorPanel, useUnlockActions } from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { CodeField } from "@/components/code-field";
import { useT } from "@/lib/i18n";

/*
 * "Confirm it's you": the account already has a passkey and / or an authenticator app (and maybe
 * unused backup codes), so the operator proves one in place. Every proof is a step-up on THIS
 * session (CTO 27 Nov 2026): a code goes to `POST /identity/me/step-up`, a passkey to
 * `POST /identity/me/step-up/passkey/*`. No new session is made and none is revoked, so other tabs
 * and requests in flight carry on. On success the queries are refetched.
 *
 * The second step is the shared one (`SecondFactorPanel`, `@academorix/web-ui/lock`, ACA-2707):
 * passkey first when this browser can run one, "Use another way" with every OTHER way the account
 * has (the server's answer, read after the email link), plain words for a failed passkey, and the
 * failure's error name reported to the sign-in trail. Nothing starts by itself (ui.md "Lock
 * screen": press to start). `onCantUse` adds "Can't use any of these?" (the sign-in gate: operator
 * recovery). Nothing typed is stored or logged.
 */
export function ConfirmFactor({
  passkey,
  totp,
  backup,
  title,
  body,
  onConfirmed,
  onCantUse,
}: {
  passkey: boolean;
  totp: boolean;
  /** The account has unused backup codes. */
  backup: boolean;
  /** The heading and line above the factors (default: the gate's "Confirm it's you"). */
  title?: string;
  body?: string;
  /** Called once the server accepted the factor (the step-up dialog answers its request here). */
  onConfirmed?: () => void;
  /** "Can't use any of these?" (the sign-in gate only: operator recovery). */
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
        key={`${passkey}:${totp}:${backup}`}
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
        factors={{ passkey, totp, backup, passkeyUsable: passkeysUsableHere(), emailCode: false }}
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
