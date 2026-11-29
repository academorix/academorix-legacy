import { fromPublicId } from "@academorix/db";
import { FAMILY_CONSENT_KIND } from "@academorix/domain";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { Subscription } from "encore.dev/pubsub";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { requireVideoOn } from "../../match_analysis/services/access";
import {
  fixtureHighlights,
  requireHighlightsOn,
  runHighlightRetention,
  storyCandidates,
  withdrawForAthlete,
} from "../services/highlights";
import type {
  FixtureHighlightsWire,
  HighlightStoryCandidateWire,
} from "../../video_analysis/functions/highlight-wire";

/*
 * Highlight reel internals (video.highlights): the consent-withdrawal subscriber, the season-end
 * retention cron, and the two read contracts other services plug into — Match Day (the fixture's
 * reels for the caller's persona) and auto stories (approved reels as story candidates, ids only;
 * the community service applies its own photo / marketing consent).
 */

/**
 * `safety.consent-changed`: a `video` or `video_analysis` withdrawal deletes every reel the
 * athlete is featured in or left visible in, with its files. Idempotent: a redelivery finds none.
 */
export async function onHighlightConsentChanged(
  msg: ConsentChangedV1,
): Promise<{ deleted: number }> {
  if (msg.version !== 1 || msg.granted) return { deleted: 0 };
  // The first-use family consent (`data_processing`, 27 Nov 2026) withdrawn counts too.
  if (msg.kind !== "video_analysis" && msg.kind !== "video" && msg.kind !== FAMILY_CONSENT_KIND)
    return { deleted: 0 };
  return { deleted: await withdrawForAthlete(msg.tenantId, msg.athleteId) };
}

export const _highlightConsent = new Subscription(consentChanged, "video-highlights-consent", {
  handler: async (msg) => {
    await onHighlightConsentChanged(msg);
  },
});

export const highlightRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/video/highlights/retention/daily" },
  async (): Promise<{ deleted: number }> => runHighlightRetention(),
);

export const _highlightRetention = new CronJob("video-highlights-retention", {
  title: "Video highlights: delete reels after the season ends",
  schedule: "45 3 * * *",
  endpoint: highlightRetentionDaily,
});

/** Match Day: the fixture's approved reels the caller may watch (same rules as the app's read). */
export const matchDayHighlights = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/match-day-highlights" },
  async (req: { fixtureId: string }): Promise<FixtureHighlightsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireVideoOn(a);
      await requireHighlightsOn(a);
      fromPublicId("fixture", req.fixtureId);
      return fixtureHighlights(a, req.fixtureId);
    }),
);

/**
 * Auto stories (contract only; the community service's `stories.auto`): approved reels of a fixture
 * the caller coaches, with every athlete featured or visible in each, for the community service to
 * check against its own photo / marketing consent before a draft points at one.
 */
export const highlightStoryCandidates = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/highlight-story-candidates" },
  async (req: { fixtureId: string }): Promise<{ candidates: HighlightStoryCandidateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await requireVideoOn(a);
      await requireHighlightsOn(a);
      fromPublicId("fixture", req.fixtureId);
      return { candidates: await storyCandidates(a, req.fixtureId) };
    }),
);
