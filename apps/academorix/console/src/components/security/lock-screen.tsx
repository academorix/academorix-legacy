import { useMySecurity } from "@academorix/api/react";
import { fullName } from "@academorix/domain";
import { LockScreen, unlockFactorsOf, useUnlockActions } from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { CodeField } from "@/components/platform/code-field";
import { useConsoleSession } from "@/components/console-session/console-session";
import { addPasskeyBreadcrumb } from "@/functions/error-reporting.function";
import { useI18n } from "@/components/i18n/i18n";
import { consolePasskeyApp } from "@/functions/passkey-failure";
import { sessionLock } from "@/functions/session-lock.function";

/*
 * The console's lock screen: the shared one (`@academorix/web-ui/lock`, ui.md "Lock screen (console
 * and Ops)") with the member's name, console role and academy. The console gate renders it INSTEAD
 * of the shell and routes, so nothing of the page is behind it; it reads only `me` and the
 * member's factors (both open to a locked session). Unlocking is a step-up on this session: a
 * passkey (only from a press, never by itself), an authenticator or backup code, or the emailed
 * code when the server's unlock answer allows it (`emailCodeUnlock`: always for a passkey-only
 * member, the lock screen's escape; CTO ruling 30 Nov, ACA-2901 vs ACA-2765). "Sign out" is
 * always there.
 * The check-in station's PIN lock is a different lock and stays as it is.
 */
export function ConsoleLockScreen() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const security = useMySecurity();
  const actions = useUnlockActions({ app: consolePasskeyApp(), breadcrumb: addPasskeyBreadcrumb });
  // The server's UNLOCK answer (CTO ruling 30 Nov): a passkey-only member always has the emailed
  // code here; a member with an app or an operator only as the server says. Never decided here.
  const factors = security.data ? unlockFactorsOf(security.data, undefined, "unlock") : null;
  const academy = me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name ?? "";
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
        name: me ? fullName(me.user) : "",
        publicId: me?.user.id ?? "",
        role: me?.consoleRole
          ? t.dynamic(`console.shell.role.${me.consoleRole}`, me.consoleRole)
          : null,
        place: academy,
      }}
      onRetryFactors={() => void security.refetch()}
      onSignOut={() => void signOut().then(() => navigate("/signed-out", { replace: true }))}
      onUnlocked={() => {
        sessionLock.markUnlocked();
        void qc.invalidateQueries();
      }}
    />
  );
}
