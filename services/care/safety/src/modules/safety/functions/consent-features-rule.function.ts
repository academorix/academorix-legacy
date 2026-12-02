import type { ConsentFeatureAnswers } from "@academorix/domain";

/*
 * The pure part of "which consent kinds the academy's families are asked about" (owner decision
 * D3, 21 Nov 2026; CTO ruling ACA-2588, 28 Nov 2026). No Encore, no I/O: consent-features.ts
 * hands in one reader per feature, each answering for the caller's academy.
 *
 * The "ai" kind follows the ACADEMY's own AI switch (Settings → AI: `ai.enabled` with the current
 * notice accepted), never the platform's `ai.engine`: the platform engine only picks the provider,
 * and a family must not be asked about AI their academy does not use. There is deliberately no
 * reader for any platform AI flag here.
 */

/** One reader per optional feature, for the caller's academy. */
export interface ConsentFeatureReads {
  /** Module `marketing`. */
  marketing: () => Promise<boolean>;
  /** Capability `video.analysis`. */
  videoAnalysis: () => Promise<boolean>;
  /** Capability `video.skillsChallenges`. */
  skillsChallenges: () => Promise<boolean>;
  /** The academy's `skills.leaderboard.showNames` setting. */
  showNames: () => Promise<boolean>;
  /** The academy's own AI switch: on, with the current AI notice accepted (platform/ai). */
  academyAi: () => Promise<boolean>;
  /**
   * ACA-3163: community video exists for the academy: module `community` AND the platform's
   * `community.video.available` (off everywhere until Cloudflare is confirmed).
   */
  communityVideo: () => Promise<boolean>;
}

/** Fails closed: only an explicit `true` is on; a read that throws counts as off. */
async function on(read: () => Promise<boolean>): Promise<boolean> {
  try {
    return (await read()) === true;
  } catch {
    return false;
  }
}

/** The answers per feature, read at once; the leaderboard name needs the skills feature too. */
export async function consentFeatureAnswersFrom(
  r: ConsentFeatureReads,
): Promise<ConsentFeatureAnswers> {
  const [marketing, videoAnalysis, skillsChallenges, names, ai, communityVideo] = await Promise.all(
    [
      on(r.marketing),
      on(r.videoAnalysis),
      on(r.skillsChallenges),
      on(r.showNames),
      on(r.academyAi),
      on(r.communityVideo),
    ],
  );
  return {
    marketing,
    videoAnalysis,
    skillsChallenges,
    leaderboardNames: skillsChallenges && names,
    ai,
    communityVideo,
  };
}
