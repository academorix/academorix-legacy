import { endpointKeys } from "../generated/query-keys";

/*
 * Family-invite hooks (the join screen). The preview needs no session and does not retry (an
 * expired or unknown token is an answer). Accept and decline are writes (an idempotency key per
 * tap, reused on retry); both change who the account can see, so every read is refreshed after.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/family-invites.ts`
 * (`pnpm academorix gen hooks`); this file keeps the names screens import.
 */

export {
  useAcceptFamilyInviteMutation as useAcceptFamilyInvite,
  useDeclineFamilyInviteMutation as useDeclineFamilyInvite,
  useFamilyInvitePreview,
} from "../generated/hooks/family-invites";

export const familyInviteKeys = {
  preview: (token: string) => endpointKeys.familyInvites.familyInvitePreview(token),
};
