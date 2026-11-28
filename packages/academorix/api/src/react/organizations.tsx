import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Organization reads (R1-107): the switcher's list and one organization's home and members.
 * Who may read is the server's answer — `canManageMembers`, `canCreateAcademy` and
 * `canMoveAcademies` on `useMyOrganizations`, and `permission_denied` from the other two; the
 * console hides what it cannot do and never recomputes the permission. The keys are built here
 * from a factory (the endpoints are not in the generated registry yet).
 */

export const organizationKeys = {
  mine: ["organizations", "mine"] as const,
  realms: ["organizations", "realms"] as const,
  home: (id: string) => ["organizations", "home", id] as const,
  members: (id: string) => ["organizations", "members", id] as const,
};

/** `GET /me/organizations` — the caller's organizations, each with the server's `can*` flags. */
export const useMyOrganizations = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: organizationKeys.mine,
    queryFn: () => api.myOrganizations(),
    enabled,
  });
};

/** `GET /organizations/:id/home` — figures per academy in reach; null id waits. */
export const useOrganizationHome = (id: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: organizationKeys.home(id ?? ""),
    queryFn: () => api.organizationHome(id as string),
    enabled: Boolean(id),
  });
};

/** `GET /organizations/:id/members` — owners / admins; anyone else gets `permission_denied`. */
export const useOrganizationMembers = (id: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: organizationKeys.members(id ?? ""),
    queryFn: () => api.organizationMembers(id as string),
    enabled: Boolean(id),
    retry: false,
  });
};

/**
 * `GET /me/realms` — the signed-in person's own places (academies, organizations, authorities),
 * each opening on its own address (board AuthRealmStates E). Nothing of anyone else's.
 */
export const useMyRealms = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: organizationKeys.realms,
    queryFn: () => api.myRealms(),
    enabled,
    retry: false,
  });
};

/**
 * "Sign everyone out now" (owners / admins of the organization; the server refuses anyone else):
 * ends every member's sessions now, the caller's current one only when `includeMine`.
 */
export const useEndOrganizationSessions = () =>
  useIdempotentWrite("endOrganizationSessions", { roots: ["organizations"] });
