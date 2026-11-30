import { useMySecurity } from "@academorix/api/react";
import { fullName } from "@academorix/domain";
import {
  LockScreen,
  passkeysUsableHere,
  useUnlockActions,
  type UnlockFactors,
} from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { CodeField } from "@/components/platform/code-field";
import { useConsoleSession } from "@/lib/console-session";
import { addPasskeyBreadcrumb } from "@/lib/error-reporting";
import { useI18n } from "@/lib/i18n";
import { consolePasskeyApp } from "@/lib/passkey-failure";
import { sessionLock } from "@/lib/session-lock";

/*
 * The console's lock screen: the shared one (`@academorix/web-ui/lock`, ui.md "Lock screen (console
 * and Ops)") with the member's name, console role and academy. The console gate renders it INSTEAD
 * of the shell and routes, so nothing of the page is behind it; it reads only `me` and the
 * member's factors (both open to a locked session). Unlocking is a step-up on this session: a
 * passkey, an authenticator or backup code, or, for a member with neither, the emailed code. The
 * check-in station's PIN lock is a different lock and stays as it is.
 */
export function ConsoleLockScreen() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const security = useMySecurity();
  const actions = useUnlockActions({ app: consolePasskeyApp(), breadcrumb: addPasskeyBreadcrumb });
  const factors: UnlockFactors | null = security.data
    ? {
        passkey: security.data.passkeys > 0,
        totp: security.data.totp === true,
        backup: (security.data.backupCodesRemaining ?? 0) > 0,
        passkeyUsable: passkeysUsableHere(),
        emailCode: security.data.passkeys === 0 && security.data.totp !== true,
      }
    : null;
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
