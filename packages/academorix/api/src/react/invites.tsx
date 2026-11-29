/*
 * Family invites, staff side: "Families to chase" and its row actions.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/invites.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. `useFamiliesToChase(enabled)` stays idle while the caller
 * may not see the list; confirming on paper also refreshes the athlete reads.
 */
import { endpointKeys } from "../generated/query-keys";

export {
  useConfirmFamilyInviteOnPaperMutation as useConfirmFamilyInviteOnPaper,
  useFamiliesToChase,
  useResendFamilyInviteMutation as useResendFamilyInvite,
  useRevokeFamilyInviteMutation as useRevokeFamilyInvite,
} from "../generated/hooks/invites";

export const inviteKeys = { toChase: endpointKeys.invites.familiesToChase() };
