import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what community moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against community's migrations). Pure.
 *
 *   MOVED  the person's own posts and comments (so A can edit or remove them, and a later erasure
 *          of A reaches them; the author name stays as it was shown), reactions, follows and story
 *          views (A's win), blocks they made and blocks of them (A's win), the community rules they
 *          accepted (A's acceptance wins), an athlete's own-login link (`athlete_facts.self_user_id`).
 *   KEPT   reports they made and moderation acts, who removed, started or confirmed something,
 *          who asked for a clip upload: history, naming B, whose closed account names A.
 */
export const COMMUNITY_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "posts", column: "author_user_id" },
  { table: "comments", column: "author_user_id" },
  { table: "reactions", column: "user_id", unique: ["target_type", "target_id"] },
  { table: "follows", column: "user_id", unique: ["scope_path"] },
  { table: "story_views", column: "user_id", unique: ["post_id"] },
  { table: "blocks", column: "user_id", unique: ["blocked_user_id"] },
  { table: "blocks", column: "blocked_user_id", unique: ["user_id"] },
  { table: "rules_acceptances", column: "user_id", unique: [] },
  { table: "athlete_facts", column: "self_user_id" },
];
