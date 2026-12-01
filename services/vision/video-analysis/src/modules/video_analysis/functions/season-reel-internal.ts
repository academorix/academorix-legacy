import { FAMILY_CONSENT_KIND } from "@academorix/domain";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { Subscription } from "encore.dev/pubsub";

import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { deleteSeasonReelsFor, runSeasonReelRetention } from "./season-reel";

/*
 * Season reel internals (L-C1, ACA-1452): the family-consent subscriber and the retention cron.
 * A `video` / `video_analysis` withdrawal needs nothing here: a reel holds no video, and its
 * highlights are re-checked against consent on every read (and deleted by the highlights' own
 * subscriber). The academy's family consent (`data_processing`) withdrawn stops all processing of
 * the child's data, so every reel of the child is deleted.
 */

export async function onSeasonReelConsentChanged(
  msg: ConsentChangedV1,
): Promise<{ deleted: number }> {
  if (msg.version !== 1 || msg.granted || msg.kind !== FAMILY_CONSENT_KIND) return { deleted: 0 };
  return { deleted: await deleteSeasonReelsFor(msg.tenantId, msg.athleteId) };
}

export const _seasonReelConsent = new Subscription(consentChanged, "video-season-reel-consent", {
  handler: async (msg) => {
    await onSeasonReelConsentChanged(msg);
  },
});

export const seasonReelRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/video/season-reel/retention/daily" },
  async (): Promise<{ deleted: number }> => runSeasonReelRetention(),
);

export const _seasonReelRetention = new CronJob("video-season-reel-retention", {
  title: "Season reels: delete 60 days after the season ends",
  schedule: "55 3 * * *",
  endpoint: seasonReelRetentionDaily,
});
