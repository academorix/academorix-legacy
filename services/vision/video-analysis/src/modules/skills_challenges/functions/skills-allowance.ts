import type { AuthData } from "../../../../../../lib/auth-data";

/*
 * VIDEO ANALYTICS ALLOWANCE HOOK (skills challenges, AI scope wave 2).
 *
 * Under the new pricing every skills attempt counts as one SHORT VIDEO against the academy's
 * Video Analytics allowance. The allowances pool is built by the allowances lane in parallel and
 * does not exist on this branch's base (backlog/ai-phase4-video), so this hook counts nothing yet:
 * it answers `{ counted: false, reason: "pool_missing" }` and the attempt is scored (its GPU
 * seconds are still metered into credits through `ai.meterExternal`).
 *
 * When the pool lands, replace the body with the pool's consume call as the caller, e.g.
 * `allowances.consume({ pool: "video_analytics", unit: "short_video", refId: attemptId })`
 * (idempotent on refId), and throw `resource_exhausted` with the pool's message when it is empty
 * — `requestSkillUpload` calls this before a clip is accepted, so an empty pool stops the upload,
 * not the scoring. `skills.test.ts` ("allowance hook") pins the call site.
 */

export const SHORT_VIDEO_UNIT = "short_video";

export type AllowanceOutcome = { counted: true } | { counted: false; reason: "pool_missing" };

export async function countShortVideo(
  _a: AuthData & { tenantID: string },
  _attemptId: string,
): Promise<AllowanceOutcome> {
  return Promise.resolve({ counted: false, reason: "pool_missing" });
}
