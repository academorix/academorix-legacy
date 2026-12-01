import {
  AVATAR_SEASON_DEFAULTS,
  HIDEABLE_DOCUMENT_TYPES,
  AVATAR_SEASON_OPTIONS,
  checkAvatarAnniversary,
  checkAvatarSeasonThemes,
} from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

import { OWN_LOGIN_MIN_AGE_FLOOR } from "./self-access.function";

/*
 * Profile privacy and the minor own-login age (spec 057 V.26) as spec 049 keys: data only (the
 * Settings Service's registry and `pnpm academorix gen settings` import it).
 *
 * Seasonal avatar themes (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"): whether the academy's avatars wear a
 * theme in its date window, which themes apply, and the founding day for the anniversary theme.
 * The rule is `activeAvatarSeason` in @academorix/domain; a person switches themes off for
 * themself on their own avatar (`season-off`), not here.
 *
 * Visibility is stricter-only by rank: the academy sets the floor, a member (or a guardian for a
 * child) may only pick the same or a stricter option. Options are listed strictest first.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

export default defineSettings("people", {
  // HARDCODED-SCAN-PLAN move 9: the document types an academy does not want in its "add a document"
  // lists (for example a GCC ID in a country that has none). Only what is OFFERED for a new record
  // changes; documents already on file keep their type. "Other document" can never be hidden.
  // ACA-2708: Ops sets the platform default (every academy without its own value), an academy its
  // own. With the flag `care.safeguardingTypeMinimum` on, the medical form and the photo consent
  // can never be hidden either (a stored value naming them is ignored on every read: refusing it
  // here would make a value already saved invalid), and the server refuses a new record of a hidden
  // type (document-type-gate.ts).
  "documents.hiddenTypes": {
    type: "string[]",
    default: [],
    scopes: ["platform", "tenant"],
    permission: EDIT,
    sensitivity: "public",
    validate: (v) =>
      Array.isArray(v) && v.every((t) => (HIDEABLE_DOCUMENT_TYPES as readonly string[]).includes(t))
        ? null
        : "Choose from the document types listed",
    i18n: {
      label: "setting.documents.hiddenTypes",
      description: "setting.documents.hiddenTypes.description",
    },
    keywords: ["documents", "types", "hide", "passport", "id", "medical form"],
    page: "privacy",
    group: "documents",
    order: 1,
    ui: {
      options: HIDEABLE_DOCUMENT_TYPES.map((t) => ({
        id: t,
        i18n: `setting.option.documentType.${t}`,
      })),
    },
    surfaces: ["console", "mobile"],
  },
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
    // Never below 13 (owner, G-1: the store listing is 13+). A value stored when the floor was 8 reads as 13
    // (the settings resolver clamps it into this range) and people's own check holds the same floor.
    ui: { min: OWN_LOGIN_MIN_AGE_FLOOR, max: 18, unit: "setting.unit.years" },
    surfaces: ["console"],
  },
  "avatars.seasonal.enabled": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.avatars.seasonal.enabled",
      description: "setting.avatars.seasonal.enabled.description",
    },
    keywords: ["avatar", "seasonal", "theme", "holiday"],
    page: "general",
    group: "avatars",
    order: 1,
    surfaces: ["console"],
  },
  "avatars.seasonal.themes": {
    type: "string[]",
    default: [...AVATAR_SEASON_DEFAULTS],
    scopes: ["tenant"],
    permission: EDIT,
    validate: checkAvatarSeasonThemes,
    sensitivity: "public",
    i18n: {
      label: "setting.avatars.seasonal.themes",
      description: "setting.avatars.seasonal.themes.description",
    },
    keywords: ["avatar", "seasonal", "theme", "ramadan", "eid", "national day", "new year"],
    page: "general",
    group: "avatars",
    order: 2,
    ui: {
      options: AVATAR_SEASON_OPTIONS.map((id) => ({
        id,
        i18n: `setting.option.avatarSeason.${id}`,
      })),
    },
    surfaces: ["console"],
  },
  "avatars.seasonal.anniversary": {
    type: "string",
    default: "",
    scopes: ["tenant"],
    permission: EDIT,
    validate: checkAvatarAnniversary,
    sensitivity: "public",
    i18n: {
      label: "setting.avatars.seasonal.anniversary",
      description: "setting.avatars.seasonal.anniversary.description",
    },
    keywords: ["avatar", "anniversary", "founding day", "birthday"],
    page: "general",
    group: "avatars",
    order: 3,
    surfaces: ["console"],
  },
  // ACA-1481 (declared here beside the seasonal keys, so the `avatars` prefix has one product,
  // PL-8j): an athlete may wear the `club` kit colourway, drawn in the academy's theme primary
  // and accent. On by default; off draws every club kit as the home kit. The apps read it with the
  // theme they already load and never send it; the drawing also falls back below 3:1 contrast.
  "avatars.kitsInOurColours": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.avatars.kitsInOurColours",
      description: "setting.avatars.kitsInOurColours.description",
    },
    keywords: ["avatar", "kit", "colours", "club", "theme", "primary", "accent"],
    page: "general",
    group: "avatars",
    order: 4,
    surfaces: ["console", "mobile"],
  },
  // Owner rule 20 Nov: a policy choice is a setting. Platform scope, operators only: a longer
  // retention would loosen a privacy promise, so the validator refuses more than the 12 months the
  // website lead purge has always kept (ACA-1104; `crm/website-lead.ts`, read through
  // `platform/service-kit/platform-settings.ts`).
  "people.leads.retentionMonths": {
    type: "integer",
    default: 12,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 12
        ? null
        : "Choose a whole number of months from 1 to 12",
    sensitivity: "public",
    i18n: {
      label: "setting.people.leads.retentionMonths",
      description: "setting.people.leads.retentionMonths.description",
    },
    keywords: ["lead", "website lead", "retention", "privacy", "purge", "months"],
    page: "platform",
    group: "retention",
    order: 3,
    ui: { control: "number", min: 1, max: 12, unit: "setting.unit.months" },
    surfaces: ["console"],
  },
});
