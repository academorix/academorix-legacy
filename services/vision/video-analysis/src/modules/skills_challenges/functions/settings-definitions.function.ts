import { SKILL_CLIP_RETENTION_DAYS } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

import {
  CLOUDRUN_RATE_KEY,
  cloudRunRateError,
  FOOTAGE_PRICE_KEY,
  footagePriceError,
} from "../../video_analysis/functions/metering-rules.function";

/*
 * video-analysis' settings for skills challenges (spec 049 Definitions File — data only; the
 * Settings Service's registry and `pnpm academorix gen settings` import it). Read at runtime through
 * `./skills-settings.ts`.
 *
 *   skills.leaderboard.showNames  other families see a child's first name on a team leaderboard
 *                                 (only children with a leaderboard_name consent); off = ranks
 *                                 stay anonymous. Default off.
 *   skills.clips.retentionDays    days a raw skills clip is kept after scoring (1–30, default 30);
 *                                 results are kept.
 *
 * And two platform rates the operator's video runs view reads (ADR 0073 decision 14), both with NO
 * default value (null: nothing is priced):
 *
 *   video.metering.footageMinutePrice     the price of one footage minute, `{ currency, minor }`
 *                                         in integer minor units: the owner's decision (D5).
 *   video.metering.cloudRunMicrosPerHour  the Doha CPU job's cost per job-hour (8 vCPU, 32 GiB) in
 *                                         micro-US$, read from Google's me-central1 list price.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

/** Who besides a team's coaches may open the team's match video (the owner's ruling, 18 Nov). */
export const TEAM_ACCESS_KEY = "video.teamAccess.ownerAdminView";
export const TEAM_ACCESS_VALUES = ["owner_admin_logged", "coaches_and_families_only"] as const;

export default defineSettings("video-analysis", {
  /**
   * `video.teamAccess.ownerAdminView`: who may open a team's match video. The platform default is
   * "owner_admin_logged": the academy's owners and admins may, EACH VIEW LOGGED (audit
   * `record.viewed`) and shown in the family's access log like a medical read. An academy may
   * choose the stricter "coaches_and_families_only" (nobody but the team's coaches and the
   * families); Ops may set it for the whole platform and enforce it, and an academy can only move
   * towards the stricter value (never loosen a platform value that is enforced).
   */
  [TEAM_ACCESS_KEY]: {
    type: "enum",
    default: "owner_admin_logged",
    scopes: ["platform", "tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.video.teamAccess.ownerAdminView",
      description: "setting.video.teamAccess.ownerAdminView.description",
    },
    keywords: ["video", "owner", "admin", "access", "privacy", "team", "log"],
    page: "privacy",
    group: "video",
    order: 1,
    ui: {
      options: TEAM_ACCESS_VALUES.map((id) => ({
        id,
        i18n: `setting.option.videoTeamAccess.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  "skills.leaderboard.showNames": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.skills.leaderboard.showNames",
      description: "setting.skills.leaderboard.showNames.description",
    },
    keywords: ["skills", "challenge", "leaderboard", "names", "privacy"],
    page: "privacy",
    group: "skills",
    order: 1,
    surfaces: ["console"],
  },
  "skills.clips.retentionDays": {
    type: "integer",
    default: SKILL_CLIP_RETENTION_DAYS,
    scopes: ["tenant"],
    permission: EDIT,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= SKILL_CLIP_RETENTION_DAYS
        ? null
        : "Choose 1 to 30",
    sensitivity: "public",
    i18n: {
      label: "setting.skills.clips.retentionDays",
      description: "setting.skills.clips.retentionDays.description",
    },
    keywords: ["skills", "clip", "video", "retention", "delete"],
    page: "privacy",
    group: "skills",
    order: 2,
    ui: { min: 1, max: SKILL_CLIP_RETENTION_DAYS, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
  [FOOTAGE_PRICE_KEY]: {
    type: "json",
    default: null,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: footagePriceError,
    sensitivity: "public",
    i18n: {
      label: "setting.video.metering.footageMinutePrice",
      description: "setting.video.metering.footageMinutePrice.description",
    },
    keywords: ["video", "footage", "minute", "price", "metering", "billing"],
    page: "platform",
    group: "video",
    order: 10,
    surfaces: ["console"],
  },
  [CLOUDRUN_RATE_KEY]: {
    type: "json",
    default: null,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: cloudRunRateError,
    sensitivity: "public",
    i18n: {
      label: "setting.video.metering.cloudRunMicrosPerHour",
      description: "setting.video.metering.cloudRunMicrosPerHour.description",
    },
    keywords: ["video", "cpu", "cloud run", "cost", "rate", "metering"],
    page: "platform",
    group: "video",
    order: 11,
    surfaces: ["console"],
  },
});
