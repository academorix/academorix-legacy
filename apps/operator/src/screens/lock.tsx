import { useMe, useMySecurity, useSupportSession } from "@academorix/api/react";
import {
  LockScreen,
  passkeysUsableHere,
  useUnlockActions,
  type UnlockFactors,
} from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";

import { CodeField } from "@/components/code-field";
import { sessionLock } from "@/lib/backend";
import { useT } from "@/lib/i18n";

/*
 * Ops's lock screen: the shared one (`@academorix/web-ui/lock`, ui.md "Lock screen (console and
 * Ops)"), with the operator's name, "Operator" and "Academorix Ops". Nothing of Ops is mounted
 * behind it. Unlocking is a step-up on this session (an authenticator code, a backup code or a
 * passkey, with "Use another way" for each one the account has; an operator never gets the emailed
 * code), which lifts both the operator lock and the
 * session lock on the server; every tab then unlocks and the session is re-read.
 */
export function OpsLockScreen({ onSignOut }: { onSignOut: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const support = useSupportSession();
  const me = useMe();
  const security = useMySecurity();
  // Ops reports no errors to Sentry: the value-free server report is the only trail (ACA-2765).
  const actions = useUnlockActions({ app: "ops" });
  const factors: UnlockFactors | null = security.data
    ? {
        passkey: security.data.passkeys > 0,
        totp: security.data.totp === true,
        backup: (security.data.backupCodesRemaining ?? 0) > 0,
        passkeyUsable: passkeysUsableHere(),
        emailCode: false,
      }
    : null;
  return (
    <LockScreen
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
      factorsError={security.isError}
      person={{
        name: support.data?.self?.name ?? t("lock.operatorRole"),
        publicId: me.data?.user.id ?? "",
        role: t("lock.operatorRole"),
        place: t("lock.opsProduct"),
      }}
      onRetryFactors={() => void security.refetch()}
      onSignOut={onSignOut}
      onUnlocked={() => {
        sessionLock.markUnlocked();
        void qc.invalidateQueries();
      }}
    />
  );
}
