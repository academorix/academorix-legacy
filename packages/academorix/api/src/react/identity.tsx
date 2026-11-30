import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Identity hooks — account deletion (App Store guideline 5.1.1(v)), step-up (row 7.10), the
 * member's own profile (spec 057 V.35) and their data export (spec 057 V.30).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/identity.ts` (`pnpm gen:hooks`); this
 * file keeps the names screens import.
 *
 *   useRequestAccountDeletion   sets `deletion_requested_at = now()`, revokes all sessions and
 *                               publishes `account-deletion-requested`; sign-in is refused after
 *                               this and the account is erased within 30 days
 *   useConfirmSecondFactor      prove a second factor again before a destructive action
 *   useRequestSecondFactorCode  email a 6-digit code to the member's own address (the other way to
 *                               confirm: passkey, authenticator, or this code)
 *   useMe                       the signed-in member (`GET /identity/me`): the session read the apps
 *                               write into the cache at sign-in (`queryKeys.me` is its key)
 *   useSaveMyProfile            the preferred name (null clears it); `me` is refetched
 *   useDataExportStatus         the last data-export request and when the member may ask again
 *   useRequestDataExport        queue a copy of the member's data (emailed as an expiring link)
 */

export {
  useConfirmSecondFactorMutation as useConfirmSecondFactor,
  useDataExportStatus,
  useMe,
  useRequestAccountDeletionMutation as useRequestAccountDeletion,
  useRequestDataExportMutation as useRequestDataExport,
  useSaveMyProfileMutation as useSaveMyProfile,
} from "../generated/hooks/identity";

const saveMyAvatar: EndpointSpec = {
  resource: "me",
  op: "update",
  method: "PATCH",
  invalidates: ["me"],
};

/**
 * Save the caller's character avatar: preset ids (`AvatarConfig`), or null for their default. `me` is refetched so every screen that draws the member shows it.
 */
export const useSaveMyAvatar = () =>
  useEndpointMutation(saveMyAvatar, (api, input: Parameters<typeof api.saveMyAvatar>[0]) =>
    api.saveMyAvatar(input),
  );

const requestSecondFactorCode: EndpointSpec = {
  resource: "me",
  op: "create",
  method: "POST",
  invalidates: [],
};

/**
 * Email a 6-digit code to the member's own address (10 minutes, single use); the answer says where
 * it went with the address's middle hidden. Pass the code to `useConfirmSecondFactor`.
 */
export const useRequestSecondFactorCode = () =>
  useEndpointMutation(
    requestSecondFactorCode,
    (api, input: Parameters<typeof api.requestSecondFactorCode>[0]) =>
      api.requestSecondFactorCode(input),
  );
