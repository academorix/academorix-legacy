import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * The authority's identity connection (SAML or OpenID Connect), its attribute and group mapping,
 * the typed sign-in test and the provisioning status. A change is also a line of the audit log, and
 * the sign-in settings page shows the saved connection, so it is asked again.
 */
const CHANGED = ["settings", "audit"] as const;

export const useDirectoryConnection = (enabled = true) =>
  useOversightRead("settings", "getDirectoryConnection", undefined, { enabled });
export const useSaveDirectoryConnection = () =>
  useOversightWrite("saveDirectoryConnection", CHANGED);

/** Provisioning's status. Pass `running` while a sync runs: it is asked again every second. */
export const useProvisioningStatus = (running = false, enabled = true) =>
  useOversightRead("settings", "getProvisioningStatus", undefined, {
    enabled,
    refetchInterval: running ? 1000 : undefined,
    staleTime: 0,
  });
export const useRunProvisioningSync = () => useOversightWrite("runProvisioningSync", CHANGED);

/** Adds, verifies or removes a domain the connection covers. */
export const useChangeDirectoryDomain = () => useOversightWrite("changeDirectoryDomain", CHANGED);
/** Switches SCIM on or off; its token is in the answer once (withheld from the mutation cache). */
export const useSetProvisioning = () => useOversightWrite("setProvisioning", CHANGED);
