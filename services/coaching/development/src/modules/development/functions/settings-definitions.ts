import { defineSettings } from "@academorix/settings";

/*
 * Development settings (row 2.8, store b) as spec 049 keys: data only (the Settings Service's
 * registry and `pnpm academorix gen settings` import it). They replace the `goal_limit` column of
 * `dev_settings` and the `card_settings` table. The academy's own norm tables stay in
 * `dev_settings.norm_tables`: they are structured rows, not a setting value.
 */

/** Active goals per athlete until an academy sets its own (`GOAL_LIMIT_DEFAULT` in the domain). */
export const GOAL_LIMIT_FALLBACK = 3;

/** The age band a card may hide numbers under (`HIDE_NUMBERS_AGE_MIN` / `_MAX` in the domain). */
export const HIDE_AGE_MIN = 5;
export const HIDE_AGE_MAX = 18;

/** The hide-numbers age as the API sees it: null = never hide (stored as -1). */
export const hideAgeFromSetting = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= HIDE_AGE_MIN && v <= HIDE_AGE_MAX ? v : null;
export const hideAgeToSetting = (age: number | null): number => (age === null ? -1 : age);

export default defineSettings("development", {
  "development.goalLimit": {
    type: "integer",
    default: GOAL_LIMIT_FALLBACK,
    scopes: ["tenant"],
    permission: { tenant: "goals.settings" },
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 10
        ? null
        : "Use a whole number 1 to 10",
    sensitivity: "public",
    i18n: {
      label: "setting.development.goalLimit",
      description: "setting.development.goalLimit.description",
    },
    keywords: ["goals", "limit", "active", "athlete"],
    page: "development",
    group: "goals",
    order: 1,
    ui: { customPage: "development", min: 1, max: 10 },
    surfaces: ["console"],
  },
  "development.hideNumbersUnderAge": {
    type: "integer",
    default: -1,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    validate: (v) =>
      v === -1 || (Number.isInteger(v) && Number(v) >= HIDE_AGE_MIN && Number(v) <= HIDE_AGE_MAX)
        ? null
        : `Use -1 (never hide) or an age ${HIDE_AGE_MIN} to ${HIDE_AGE_MAX}`,
    sensitivity: "public",
    i18n: {
      label: "setting.development.hideNumbersUnderAge",
      description: "setting.development.hideNumbersUnderAge.description",
    },
    keywords: ["card", "numbers", "junior", "privacy", "age"],
    page: "development",
    group: "playerCard",
    order: 2,
    ui: { customPage: "development", min: -1, max: HIDE_AGE_MAX },
    surfaces: ["console"],
  },
});
