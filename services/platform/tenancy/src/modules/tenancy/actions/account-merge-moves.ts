import type { MoveSpec } from "../../../../../service-kit/account-merge";

/*
 * ACA-2777: what tenancy moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against tenancy's migrations). Pure.
 *
 *   MOVED   organization membership (`account_members`, global: where both belong to one
 *           organization, A's row first takes the higher role and the wider reach, then B's goes),
 *           a staff member's official photo and photo-reuse consents (the login link: the staff
 *           record itself is the academy's).
 *   KEPT    who signed an agreement or submitted a requirement (a signed act stays with its
 *           signer), who added a domain, made an invite or a transfer: history, naming B, whose
 *           closed account names A. An ownership transfer still open to or from B is left to lapse.
 */
export const TENANCY_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "staff_official_photos", column: "user_id" },
  { table: "staff_photo_reuse_consents", column: "user_id" },
];

export const TENANCY_GLOBAL_MOVES: readonly MoveSpec[] = [
  {
    table: "account_members",
    column: "user_id",
    holds: "public",
    unique: ["account_id"],
    global: true,
  },
];
