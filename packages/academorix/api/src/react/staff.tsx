/*
 * Team setup and staff invites (console), and staff official photos.
 *
 * Generated (F15): the invite list and six writes come from `generated/hooks/staff.ts` (`pnpm gen:hooks`);
 * the rest moved unchanged to `custom/staff.tsx`. This file keeps the names screens import. Every write adds
 * an idempotency key (reuse it when retrying) and refreshes the admin reads.
 *
 * `useSetStaffPhoto`: reviewers (`staff.photos.review`); `fileId: null` removes a staff member's official
 * photo; a `fileId` (the reviewer's own `staff_official_photo` upload, once checked) adds one on their behalf,
 * approved at once. Refreshes the admin reads and every staff photo link.
 * `useSubmitMyStaffPhoto`: send one's own photo for approval (`fileId`: a `staff_official_photo` upload by the
 * caller) or withdraw the waiting one (`null`). Refreshes the photo reads and the admin reads.
 * `useReviewStaffPhoto`: approve or reject (with a reason) a waiting photo; send the `pendingFileId` the
 * reviewer saw. `failed_precondition` codes: `tenancy_staff_photo_changed` (reload),
 * `tenancy_staff_photo_still_checking`.
 * `useImportStaffInvites`: staff CSV import (row 12.28): dry run + commit; refreshes the admin reads (invite
 * list) and the notification centre (row 20.14: the commit is a background job, shown under "Running").
 */

export {
  useImportStaffInvitesMutation as useImportStaffInvites,
  useReviewStaffPhotoMutation as useReviewStaffPhoto,
  useRevokeStaffInviteMutation as useRevokeStaffInvite,
  useSetStaffPhotoMutation as useSetStaffPhoto,
  useStaffInvites,
  useSubmitMyStaffPhotoMutation as useSubmitMyStaffPhoto,
  useUpdateStaffMutation as useUpdateStaff,
} from "../generated/hooks/staff";
export * from "./custom/staff";
