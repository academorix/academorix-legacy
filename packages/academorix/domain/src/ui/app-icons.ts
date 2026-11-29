/**
 * App icon variants (spec 057 §3.2, ADR 0002): the closed, coded set of home-screen icons the
 * binary ships. Data only — id + i18n label; the app resolves the preview asset by id.
 *
 * Academy colourways (`academy-<colourway>` × 6) join this list once the owner picks the six
 * colours (spec 057 V.1). The set stays at 10 or fewer.
 */
export const APP_ICON_VARIANTS = [
  { id: "default", i18n: "setting.option.appIcon.default" },
  { id: "paper", i18n: "setting.option.appIcon.paper" },
  { id: "night", i18n: "setting.option.appIcon.night" },
  { id: "mono", i18n: "setting.option.appIcon.mono" },
] as const;

export type AppIconVariant = (typeof APP_ICON_VARIANTS)[number]["id"];

export const DEFAULT_APP_ICON: AppIconVariant = "default";

export const isAppIconVariant = (value: unknown): value is AppIconVariant =>
  APP_ICON_VARIANTS.some((v) => v.id === value);
