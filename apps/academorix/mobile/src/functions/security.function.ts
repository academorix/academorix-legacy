import { useRefreshMySecurity } from "@academorix/api/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { identity } from "./identity.function";

/*
 * The member's own factors on the app (spec 044, Requirement 6): passkeys and two-step
 * verification go through the identity client (Better Auth); the status both security screens and
 * the onboarding step show is `useMySecurity()`, refreshed after every change.
 */

const PASSKEYS = ["identity", "passkeys"] as const;
const SESSIONS = ["identity", "sessions"] as const;

export function usePasskeys() {
  return useQuery({ queryKey: PASSKEYS, queryFn: () => identity.listPasskeys() });
}

/** The member's signed-in devices (identity sessions: coarse device name, last active; never an IP). */
export function useSessions() {
  return useQuery({ queryKey: SESSIONS, queryFn: () => identity.listSessions() });
}

/** Call after a device is signed out: the session list. */
export function useSessionsChanged() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: SESSIONS });
}

/** Call after a factor changes: the passkey list and the factor status. */
export function useFactorsChanged() {
  const qc = useQueryClient();
  const refresh = useRefreshMySecurity();
  return () =>
    Promise.all([qc.invalidateQueries({ queryKey: PASSKEYS }), refresh()]).then(() => undefined);
}
