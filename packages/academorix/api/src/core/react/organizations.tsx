import { useQuery } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Organization reads (R1-107): the switcher's list, one organization's home and members, and the
 * active academy's organization billing and map.
 * Who may read is the server's answer — `canManageMembers`, `canCreateAcademy` and
 * `canMoveAcademies` on `useMyOrganizations`, and `permission_denied` from the other two; the
 * console hides what it cannot do and never recomputes the permission.
 *
 * Generated (ACA-183): the three reads come from `generated/hooks/organizations.ts`
 * (`pnpm gen:hooks`; resource "organizations" in services/endpoints.json, the "organizations"
 * domain of hooks.config.json), keyed ["organizations", <name>, params]; `organizationKeys` is
 * built from them.
 *
 * Stays here, with its reason: `useMyRealms`, `useOrganizationBilling`, `useOrganizationMap` and
 * `useEndOrganizationSessions` have no registry rows yet (they came after ACA-183's organizations
 * move); they sit under the same "organizations" root.
 */

export const organizationKeys = {
  mine: endpointKeys.organizations.myOrganizations(),
  realms: ["organizations", "realms"],
  home: (id: string) => endpointKeys.organizations.organizationHome(id),
  members: (id: string) => endpointKeys.organizations.organizationMembers(id),
  billing: ["organizations", "billing"] as const,
  map: ["organizations", "map"] as const,
};

export {
  useMyOrganizations,
  useOrganizationHome,
  useOrganizationMembers,
} from "../generated/hooks/organizations";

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
 * `GET /account/billing` — the active academy's organization: usage against the plan, add-on
 * quotes and the next period's invoices. Owners / admins with `settings.billing.manage`; anyone
 * else gets `permission_denied`, which the screen shows as "for owners and admins" (no retry).
 */
export const useOrganizationBilling = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: organizationKeys.billing,
    queryFn: () => api.organizationBilling(),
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

/**
 * `GET /account/map` — the academies in the caller's organization reach, each branch with its
 * stored pin (null = listed, not drawn). Members only; anyone else gets `permission_denied`.
 */
export const useOrganizationMap = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: organizationKeys.map,
    queryFn: () => api.organizationMap(),
    enabled,
    retry: false,
  });
};
