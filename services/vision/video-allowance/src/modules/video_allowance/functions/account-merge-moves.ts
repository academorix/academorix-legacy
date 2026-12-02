import type { MoveSpec } from "#lib/account-merge";

/*
 * ACA-2797: what video-allowance moves from a merged account B to the kept account A
 * (account-merge.ts runs it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts
 * checks it against this service's migrations). Pure.
 *
 *   MOVED  the Video Analytics jobs the person started (`video_usage`), as ai moves its copy.
 *   KEPT   who bought a pack (`video_top_ups.purchased_by`, a public id in text): history.
 */
export const VIDEO_ALLOWANCE_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "video_usage", column: "user_id" },
];
