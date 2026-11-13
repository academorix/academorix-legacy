import { appMeta } from "encore.dev";

import type { AuthData } from "../../lib/auth-data";

/*
 * The Video Analytics allowance seam (AI-OWNER-DECISIONS item 7; ADR 0045).
 *
 * A job reserves its videos when it is accepted, settles them when its result is loaded, and
 * releases them when it fails, times out or is cancelled. The ledger itself is the allowances lane's
 * (branch backlog/ai-w2-allowances: `ai.reserveVideo` / `ai.settleVideo` / `ai.releaseVideo`,
 * idempotent per `refId`, metered in videos of up to 120 minutes, called as the person who started
 * the job). That API is not on this branch's base, so the service talks to this interface and the
 * default implementation meters nothing (`metered: false`, exactly what those endpoints answer while
 * `ai.video.allowance` is off).
 *
 * WIRING WHEN THE ALLOWANCES LANE MERGES: replace `UnmeteredVideoAllowance` in `videoAllowance()`
 * with a class calling `ai.reserveVideo({ refId, minutes }, { authData })`,
 * `ai.settleVideo({ refId })` and `ai.releaseVideo({ refId, reason })`. Callers already pass the
 * job id as `refId` and the starter's AuthData (a server-built one for the callback and the poll).
 */

export type VideoReleaseReason = "failed" | "cancelled";

export interface VideoAllowanceOutcome {
  /** False while nothing was metered (the allowance switch off, or the seam not wired). */
  metered: boolean;
  refId: string;
}

export interface VideoAllowanceHook {
  /** Before the job runs; refuses (`resource_exhausted`) when the academy has no videos left. */
  reserve(a: AuthData, refId: string, minutes: number): Promise<VideoAllowanceOutcome>;
  /** The result was loaded: the videos stay spent. Idempotent. */
  settle(a: AuthData, refId: string): Promise<VideoAllowanceOutcome>;
  /** Failed, timed out or cancelled: the videos no longer count. Idempotent. */
  release(a: AuthData, refId: string, reason: VideoReleaseReason): Promise<VideoAllowanceOutcome>;
}

export class UnmeteredVideoAllowance implements VideoAllowanceHook {
  reserve(_a: AuthData, refId: string) {
    return Promise.resolve({ metered: false, refId });
  }
  settle(_a: AuthData, refId: string) {
    return Promise.resolve({ metered: false, refId });
  }
  release(_a: AuthData, refId: string) {
    return Promise.resolve({ metered: false, refId });
  }
}

let hook: VideoAllowanceHook = new UnmeteredVideoAllowance();

export const videoAllowance = (): VideoAllowanceHook => hook;

/** Tests only: record or refuse reservations. */
export function setVideoAllowanceForTests(h: VideoAllowanceHook | null): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setVideoAllowanceForTests is for tests only");
  hook = h ?? new UnmeteredVideoAllowance();
}

/** Minutes of footage for the allowance (unknown length counts as one full video, 120 min). */
export const allowanceMinutes = (durationS: number | null | undefined) =>
  durationS && durationS > 0 ? Math.ceil(durationS / 60) : 120;
