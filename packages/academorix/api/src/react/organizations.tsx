import { endpointKeys } from "../generated/query-keys";

/*
 * Organization reads (R1-107): the switcher's list and one organization's home and members.
 * Who may read is the server's answer — `canManageMembers`, `canCreateAcademy` and
 * `canMoveAcademies` on `useMyOrganizations`, and `permission_denied` from the other two; the
 * console hides what it cannot do and never recomputes the permission.
 *
 * Generated (ACA-183): the three reads come from `generated/hooks/organizations.ts`
 * (`pnpm gen:hooks`; resource "organizations" in services/endpoints.json, the "organizations"
 * domain of hooks.config.json), keyed ["organizations", <name>, params]; `organizationKeys` is
 * built from them. Nothing here is hand-written.
 */

export const organizationKeys = {
  mine: endpointKeys.organizations.myOrganizations(),
  home: (id: string) => endpointKeys.organizations.organizationHome(id),
  members: (id: string) => endpointKeys.organizations.organizationMembers(id),
};

export {
  useMyOrganizations,
  useOrganizationHome,
  useOrganizationMembers,
} from "../generated/hooks/organizations";
