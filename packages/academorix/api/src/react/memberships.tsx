/*
 * Memberships (Finance › Memberships).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/memberships.ts` (`pnpm academorix gen hooks`);
 * this file keeps the names screens import. Writes refresh memberships and commerce. The pause
 * is spec 058 E.37: a desk freeze / injury pause (period, bill date and session lots move out).
 */
import { endpointKeys } from "../generated/query-keys";

export {
  useAdminMemberships,
  useAdminPauseMembershipMutation as useAdminPauseMembership,
  useAdminUpdateMembershipMutation as useAdminUpdateMembership,
} from "../generated/hooks/memberships";

export const membershipKeys = { board: endpointKeys.memberships.adminMemberships() };
