import type { MoveSpec } from "../../../../../service-kit/account-merge";

/*
 * ACA-2777: what notifications moves from a merged account B to the kept account A
 * (account-merge.ts runs it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against the
 * migrations). Pure.
 *
 *   MOVED    the inbox (`notifications`: one per dedupe key, A's wins), preferences (A's win),
 *            the guardian-link read model, announcement reads, the number links of a contact
 *            (`contact_members`, A's wins for the same number and channel).
 *   DELETED  (account-merge.ts) B's push devices (they belong to B's ended sessions: the person
 *            signs in as A and registers again) and B's copy of marketing consents (a consent is
 *            given for an address and never carried to another account: A's own decisions stand,
 *            marketing's ledger keeps B's).
 *   KEPT     the delivery log, digest sends, announcements' resolved recipients, who started a job
 *            or saved a template: the academy's record of what was sent to whom, naming B.
 */
export const NOTIFICATIONS_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "notifications", column: "recipient_user_id", unique: ["dedupe_key"] },
  { table: "preferences", column: "user_id", unique: [] },
  { table: "guardian_links", column: "user_id", unique: ["athlete_id"] },
  { table: "announcement_reads", column: "user_id", unique: ["announcement_id"] },
  { table: "contact_members", column: "user_id", unique: ["channel", "to_hash"] },
];
