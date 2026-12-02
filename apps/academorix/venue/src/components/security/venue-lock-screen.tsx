import { useMySecurity } from "@academorix/api/react";
import { fullName } from "@academorix/domain";
import { CodeField } from "@academorix/web-ui/code-field";
import { LockScreen, unlockFactorsOf, useUnlockActions } from "@academorix/web-ui/lock";
import { useQueryClient } from "@tanstack/react-query";

import { useI18n } from "@/components/i18n/venue-i18n";
import { useVenueSession } from "@/components/session/venue-session";
import { sessionLock } from "@/functions/session-lock.function";

/*
 * Venue's lock screen: the shared one (`@academorix/web-ui/lock`, ui.md "Lock screen (console and Ops)") with the
 * member's name, console role and academy. The gate renders it INSTEAD of the shell and the routes, so nothing of the
 * page is behind it; it reads only `me` and the member's factors (both open to a locked session). Unlocking is a
 * step-up on this session: a passkey, an authenticator or backup code, or the emailed code when the server's unlock
 * answer allows it, never decided here. The lock is the console's too: the same store and channel, so unlocking in
 * either app opens both. "Sign out" is always there.
 */
export function VenueLockScreen() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { me, signOut } = useVenueSession();
  const security = useMySecurity();
  const actions = useUnlockActions({ app: "console" });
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
      onSignOut={() => void signOut()}
      onUnlocked={() => {
        sessionLock.markUnlocked();
        void qc.invalidateQueries();
      }}
    />
  );
}
