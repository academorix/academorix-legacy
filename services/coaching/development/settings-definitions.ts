import {
  GOAL_LIMIT_DEFAULT,
  GOAL_LIMIT_MAX,
  GOAL_LIMIT_MIN,
  HIDE_NUMBERS_AGE_MAX,
  HIDE_NUMBERS_AGE_MIN,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * Development's academy settings as `development.*` keys — spec 049's Definitions File (data
 * and pure validators only). The values live in the Settings Service; `./settings.ts` reads and
 * writes them.
 *
 * Both keys are `operatorOnly`: the editors are development's own endpoints
 * (`PUT /development/settings/goals` with `goals.settings`, `PUT /development/player-card/settings`
 * with `settings.tenant.edit`), each with its own validation and audit, writing through the
 * settings service's system move; the generic `PUT /settings/values` stays closed to academy
 * members.
 */

const OWNED = {
  scopes: ["tenant"],
  operatorOnly: true,
  permission: { tenant: "settings.tenant.edit" },
  sensitivity: "public",
  page: "development",
  surfaces: ["console"],
} as const;

export default defineSettings("development", {
  "development.goalLimit": {
    type: "integer",
    default: GOAL_LIMIT_DEFAULT,
    ...OWNED,
    i18n: { label: "setting.development.goalLimit" },
    group: "goals",
    order: 1,
    ui: { min: GOAL_LIMIT_MIN, max: GOAL_LIMIT_MAX },
  },
  "development.hideNumbersUnderAge": {
    type: "integer",
    default: 0, // 0 = show numbers for everyone (settings.ts answers null)
    ...OWNED,
    i18n: { label: "setting.development.hideNumbersUnderAge" },
    group: "playerCard",
    order: 1,
    validate: (v) =>
      v === 0 || ((v as number) >= HIDE_NUMBERS_AGE_MIN && (v as number) <= HIDE_NUMBERS_AGE_MAX)
        ? null
        : `must be 0 (off) or an age from ${HIDE_NUMBERS_AGE_MIN} to ${HIDE_NUMBERS_AGE_MAX}`,
  },
});
