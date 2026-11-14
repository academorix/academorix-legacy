import { SKILL_CLIP_RETENTION_DAYS } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * video-analysis' settings for skills challenges (spec 049 Definitions File — data only; the
 * Settings Service's registry and `pnpm settings:gen` import it). Read at runtime through
 * `./skills-settings.ts`.
 *
 *   skills.leaderboard.showNames  other families see a child's first name on a team leaderboard
 *                                 (only children with a leaderboard_name consent); off = ranks
 *                                 stay anonymous. Default off.
 *   skills.clips.retentionDays    days a raw skills clip is kept after scoring (1–30, default 30);
 *                                 results are kept.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

export default defineSettings("video-analysis", {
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
});
