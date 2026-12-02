// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { highlightRetentionDaily } from "../modules/highlights/actions/highlights-internal.action";
import { retentionDaily } from "../modules/match_analysis/actions/internal.action";
import { batchPoll } from "../modules/match_analysis/actions/worker-api.action";
import { skillsRetentionDaily } from "../modules/skills_challenges/actions/skills-internal.action";
import { trialRetentionDaily } from "../modules/trial_day/actions/trial-day-api.action";
import { trackingTickEndpoint } from "../modules/video_analysis/functions/platform-internal";
import { seasonReelRetentionDaily } from "../modules/video_analysis/functions/season-reel-internal";

export const _highlightRetention = new CronJob("video-highlights-retention", {
  title: "Video highlights: delete reels after the season ends",
  schedule: "45 3 * * *",
  endpoint: highlightRetentionDaily,
});

export const _videoRetention = new CronJob("video-raw-retention", {
  title: "Video analysis: purge raw match video 30 days after upload",
  schedule: "15 3 * * *",
  endpoint: retentionDaily,
});

export const _videoBatchPoll = new CronJob("video-batch-poll", {
  title: "Video analysis: reconcile remote jobs (timeouts, lost callbacks, leftover outputs)",
  every: "10m",
  endpoint: batchPoll,
});

export const _skillsRetention = new CronJob("skills-clip-retention", {
  title: "Skills challenges: purge raw clips after the academy's retention (30 days at most)",
  schedule: "25 3 * * *",
  endpoint: skillsRetentionDaily,
});

export const _trialRetention = new CronJob("video-trial-retention", {
  title: "Trial-day video: delete trialists' clips and stats after the trial closes",
  schedule: "55 3 * * *",
  endpoint: trialRetentionDaily,
});

export const _videoTrackingTick = new CronJob("video-tracking-tick", {
  title: "Video analysis: move tracking files on (rewrites owed, recomputes, retention)",
  every: "10m",
  endpoint: trackingTickEndpoint,
});

export const _seasonReelRetention = new CronJob("video-season-reel-retention", {
  title: "Season reels: delete 60 days after the season ends",
  schedule: "55 3 * * *",
  endpoint: seasonReelRetentionDaily,
});
