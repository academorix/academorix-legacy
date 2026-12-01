import { useMe, useMySecurity, useSupportSession } from "@academorix/api/react";
import { LockScreen, unlockFactorsOf, useUnlockActions } from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";

import { CodeField } from "@/components/code-field/code-field";
import { sessionLock } from "@/functions/backend.function";
import { useT } from "@/components/i18n/i18n";

/*
 * Ops's lock screen: the shared one (`@academorix/web-ui/lock`, ui.md "Lock screen (console and
 * Ops)"), with the operator's name, "Operator" and "Academorix Ops". Nothing of Ops is mounted
 * behind it. Unlocking is a step-up on this session (a passkey from a press, never by itself; an
 * authenticator code; a backup code, with a passkey too, ACA-2707), which lifts both the operator
 * lock and the session lock on the server; every tab then unlocks and the session is re-read. "Use
 * another way" names the emailed code only when the server's unlock answer allows it
 * (`emailCodeUnlock`), which it never does for an operator (ACA-2901 f3, CTO ruling 30 Nov;
 * services/id/identity/src/modules/step_up/actions/step-up.action.ts refuses it). With no authenticator and no backup codes the
 * choice says to ask another operator. "Sign out" is always there.
 */
export function OpsLockScreen({ onSignOut }: { onSignOut: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const support = useSupportSession();
  const me = useMe();
  const security = useMySecurity();
  // Ops reports no errors to Sentry: the value-free server report is the only trail (ACA-2765).
  const actions = useUnlockActions({ app: "ops" });
  // The server's unlock answer, never the role: for an operator it is always no (ACA-2901 f3).
  const factors = security.data ? unlockFactorsOf(security.data, undefined, "unlock") : null;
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
      noOtherWay={t("lock.noOtherWayOperator")}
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
