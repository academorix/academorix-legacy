import { appMeta } from "encore.dev";

import type { AuthData } from "../../lib/auth-data";

/*
 * The Video Analytics allowance seam (AI-OWNER-DECISIONS item 7; ADR 0045).
 *
 * A job reserves its videos when it is accepted, settles them when its result is loaded, and
 * releases them when it fails, times out or is cancelled. The ledger itself is the allowances lane's
 * (branch backlog/ai-w2-allowances: `ai.reserveVideo` / `ai.settleVideo` / `ai.releaseVideo`,
 * idempotent per `refId`, metered in videos of up to 120 minutes, called as the person who started
 * the job). That API is not on this branch's base.
 *
 * FAIL CLOSED (safety review 2026-11-13): the GPU runner ("batch") spends real money per job, so it
 * is refused unless an allowance implementation has been REGISTERED (`registerVideoAllowance`).
 * Nothing registers one on this branch, so "batch" stays unavailable even with the GPU stack, the
 * callback secret and the flag in place. Only the local fake runner (no GPU, no cost) runs on the
 * unmetered default.
 *
 * WIRING WHEN THE ALLOWANCES LANE MERGES (one line, at the bottom of this file):
 *
 *   registerVideoAllowance(new AiVideoAllowance());
 *
 * where `AiVideoAllowance implements VideoAllowanceHook` calls
 * `ai.reserveVideo({ refId, minutes }, { authData: a })`, `ai.settleVideo({ refId }, { authData: a })`
 * and `ai.releaseVideo({ refId, reason }, { authData: a })` (from `~encore/clients`). Callers already
 * pass the job id as `refId` and the starter's AuthData (a server-built one for the callback and the
 * poll). While `ai.video.allowance` is off those endpoints answer `metered: false`; the registered
 * hook is still the one gate that must exist before "batch" can be chosen.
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

const unmetered = new UnmeteredVideoAllowance();
let registered: VideoAllowanceHook | null = null;

/** The allowance to use: the registered one, else the unmetered default (fake runner only). */
export const videoAllowance = (): VideoAllowanceHook => registered ?? unmetered;

/** Whether a real allowance is wired. The batch runner is refused until it is (fail closed). */
export const videoAllowanceRegistered = (): boolean => registered !== null;

export const VIDEO_ALLOWANCE_MISSING =
  "The batch video runner needs the Video Analytics allowance, which isn't wired in this build";

/** The allowances lane's wiring (see the module comment). Once, at module load. */
export function registerVideoAllowance(h: VideoAllowanceHook): void {
  registered = h;
}

/** Tests only: record or refuse reservations (null: back to nothing registered). */
export function setVideoAllowanceForTests(h: VideoAllowanceHook | null): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setVideoAllowanceForTests is for tests only");
  registered = h;
}

/** Minutes of footage for the allowance (unknown length counts as one full video, 120 min). */
export const allowanceMinutes = (durationS: number | null | undefined) =>
  durationS && durationS > 0 ? Math.ceil(durationS / 60) : 120;
