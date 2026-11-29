import { appMeta } from "encore.dev";
import { APIError, ErrCode } from "encore.dev/api";
import { ai } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";

/*
 * The Video Analytics allowance (AI-OWNER-DECISIONS item 7; ADR 0045).
 *
 * A match analysis job reserves its videos when it is accepted, settles them when its result is
 * loaded, and releases them when it fails, times out or is deleted. The ledger is platform/ai's
 * (`ai.reserveVideo` / `ai.settleVideo` / `ai.releaseVideo`, idempotent per `refId`, metered in
 * videos of up to 120 minutes, called as the person who started the job). `AiVideoAllowance`
 * below is that wiring, registered at module load. The match job's GPU seconds are no longer
 * turned into Sidekick credits (`ai.meterExternal`): the videos are what an academy pays with.
 *
 * FAIL CLOSED (safety review 2026-11-13): the GPU runner ("batch") spends real money per job, so it
 * is refused unless an allowance implementation is registered (`videoAllowanceRegistered`). The
 * local fake runner (no GPU, no cost) is never metered (`allowanceFor`), so turning
 * `ai.video.allowance` on never charges an academy for the fake's fixture result. While
 * `ai.video.allowance` is off the ledger answers `metered: false` and writes nothing.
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

/** The ledger's wiring (see the module comment). Once, at module load. */
export function registerVideoAllowance(h: VideoAllowanceHook): void {
  registered = h;
}

/** The allowance a runner's jobs use: the fake runner (no GPU, no cost) is never metered. */
export const allowanceFor = (
  runner: "fake" | "rfdetr" | "batch" | "cloudrun" | "cloudrun-gpu",
): VideoAllowanceHook => (runner === "fake" ? unmetered : videoAllowance());

/** Tests only: record or refuse reservations (null: back to nothing registered). */
export function setVideoAllowanceForTests(h: VideoAllowanceHook | null): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setVideoAllowanceForTests is for tests only");
  registered = h;
}

/** Minutes of footage for the allowance (unknown length counts as one full video, 120 min). */
export const allowanceMinutes = (durationS: number | null | undefined) =>
  durationS && durationS > 0 ? Math.ceil(durationS / 60) : 120;

/** A settle or release for a job that has no reservation (reserved while the switch was off). */
const noReservation = (e: unknown) => e instanceof APIError && e.code === ErrCode.NotFound;

/**
 * platform/ai's Video Analytics ledger, as the person who started the job (their AuthData, or the
 * server-built starter for the callback and the poll). A refused reservation surfaces as the
 * ledger's `resource_exhausted` (who can add videos); a job that never had a reservation settles
 * and releases as unmetered.
 */
export class AiVideoAllowance implements VideoAllowanceHook {
  async reserve(a: AuthData, refId: string, minutes: number): Promise<VideoAllowanceOutcome> {
    const r = await ai.reserveVideo({ refId, minutes }, { authData: a });
    return { metered: r.metered, refId };
  }
  async settle(a: AuthData, refId: string): Promise<VideoAllowanceOutcome> {
    try {
      const r = await ai.settleVideo({ refId }, { authData: a });
      return { metered: r.metered, refId };
    } catch (e) {
      if (noReservation(e)) return { metered: false, refId };
      throw e;
    }
  }
  async release(
    a: AuthData,
    refId: string,
    reason: VideoReleaseReason,
  ): Promise<VideoAllowanceOutcome> {
    try {
      const r = await ai.releaseVideo({ refId, reason }, { authData: a });
      return { metered: r.metered, refId };
    } catch (e) {
      if (noReservation(e)) return { metered: false, refId };
      throw e;
    }
  }
}

registerVideoAllowance(new AiVideoAllowance());
