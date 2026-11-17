/*
 * Identity hooks — account deletion (App Store guideline 5.1.1(v)), step-up (row 7.10), the
 * member's own profile (spec 057 V.35) and their data export (spec 057 V.30).
 *
 * Generated (row 14.4, F15j): every hook comes from `generated/hooks/identity.ts` (`pnpm gen:hooks`);
 * this file keeps the names screens import.
 *
 *   useRequestAccountDeletion   sets `deletion_requested_at = now()`, revokes all sessions and
 *                               publishes `account-deletion-requested`; sign-in is refused after
 *                               this and the account is erased 30 days later
 *   useConfirmSecondFactor      prove a second factor again before a destructive action
 *   useSaveMyProfile            the preferred name (null clears it); `me` is refetched
 *   useSaveMyAvatar             the character avatar (preset ids, or null for the default); `me` is refetched
 *   useDataExportStatus         the last data-export request and when the member may ask again
 *   useRequestDataExport        queue a copy of the member's data (emailed as an expiring link)
 */

export {
  useConfirmSecondFactorMutation as useConfirmSecondFactor,
  useDataExportStatus,
  useRequestAccountDeletionMutation as useRequestAccountDeletion,
  useRequestDataExportMutation as useRequestDataExport,
  useSaveMyAvatarMutation as useSaveMyAvatar,
  useSaveMyProfileMutation as useSaveMyProfile,
} from "../generated/hooks/identity";
