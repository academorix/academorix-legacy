import { defineSettings } from "@academorix/settings";

/*
 * Profile privacy and the minor own-login age (spec 057 V.26) as spec 049 keys: data only (the
 * Settings Service's registry and `pnpm settings:gen` import it).
 *
 * Visibility is stricter-only by rank: the academy sets the floor, a member (or a guardian for a
 * child) may only pick the same or a stricter option. Options are listed strictest first.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

export default defineSettings("people", {
  "privacy.profile.visibility": {
    type: "enum",
    default: "team",
    scopes: ["tenant", "user"],
    permission: EDIT,
    perTenantUser: true,
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.privacy.profile.visibility",
      description: "setting.privacy.profile.visibility.description",
    },
    keywords: ["profile", "privacy", "visible"],
    page: "privacy",
    group: "profile",
    order: 1,
    ui: {
      options: [
        { id: "private", i18n: "setting.option.visibility.private" },
        { id: "team", i18n: "setting.option.visibility.team" },
        { id: "academy", i18n: "setting.option.visibility.academy" },
      ],
    },
    surfaces: ["console", "mobile"],
  },
  "privacy.leaderboards": {
    type: "boolean",
    default: true,
    scopes: ["tenant", "user"],
    permission: EDIT,
    perTenantUser: true,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.privacy.leaderboards",
      description: "setting.privacy.leaderboards.description",
    },
    keywords: ["leaderboard", "ranking", "privacy"],
    page: "privacy",
    group: "profile",
    order: 2,
    surfaces: ["console", "mobile"],
  },
  "minor.ownLogin.minAge": {
    type: "integer",
    default: 13,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.minor.ownLogin.minAge",
      description: "setting.minor.ownLogin.minAge.description",
    },
    keywords: ["child", "login", "age", "minor"],
    page: "privacy",
    group: "minors",
    order: 1,
    ui: { min: 8, max: 18, unit: "setting.unit.years" },
    surfaces: ["console"],
  },
});
