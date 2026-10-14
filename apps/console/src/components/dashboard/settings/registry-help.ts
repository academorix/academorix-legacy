/*
 * Help metadata for every settings registry item: domain (accent colour), help centre path,
 * and optional video URL. One entry per id in registry.ts.
 */

export type SettingsDomain = "account" | "people" | "money" | "communication" | "safety" | "data";

export const SETTINGS_HELP: Record<
  string,
  { domain: SettingsDomain; helpPath: string; videoUrl?: string }
> = {
  // account domain
  organization: {
    domain: "account",
    helpPath: "/help/settings/organization",
  },
  profile: {
    domain: "account",
    helpPath: "/help/settings/profile",
  },
  branding: {
    domain: "account",
    helpPath: "/help/settings/branding",
  },
  domains: {
    domain: "account",
    helpPath: "/help/settings/domains",
  },
  plan: {
    domain: "account",
    helpPath: "/help/settings/plan",
  },
  billing: {
    domain: "account",
    helpPath: "/help/settings/billing",
  },

  // people domain
  users: {
    domain: "people",
    helpPath: "/help/settings/users",
  },
  structure: {
    domain: "people",
    helpPath: "/help/settings/structure",
  },
  sports: {
    domain: "people",
    helpPath: "/help/settings/sports",
  },
  seasons: {
    domain: "people",
    helpPath: "/help/settings/seasons",
  },
  documents: {
    domain: "people",
    helpPath: "/help/settings/documents",
  },

  // money domain
  payments: {
    domain: "money",
    helpPath: "/help/settings/payments",
  },
  invoicing: {
    domain: "money",
    helpPath: "/help/settings/invoicing",
  },
  memberships: {
    domain: "money",
    helpPath: "/help/settings/memberships",
  },

  // communication domain
  notifications: {
    domain: "communication",
    helpPath: "/help/settings/notifications",
  },
  languages: {
    domain: "communication",
    helpPath: "/help/settings/languages",
  },
  appearance: {
    domain: "communication",
    helpPath: "/help/settings/appearance",
  },
  website: {
    domain: "communication",
    helpPath: "/help/settings/website",
  },
  policies: {
    domain: "communication",
    helpPath: "/help/settings/policies",
  },
  integrations: {
    domain: "communication",
    helpPath: "/help/settings/integrations",
  },

  // safety domain
  safeguarding: {
    domain: "safety",
    helpPath: "/help/settings/safeguarding",
  },
  security: {
    domain: "safety",
    helpPath: "/help/settings/security",
  },
  privacy: {
    domain: "safety",
    helpPath: "/help/settings/privacy",
  },
  audit: {
    domain: "safety",
    helpPath: "/help/settings/audit",
  },

  // data domain
  general: {
    domain: "data",
    helpPath: "/help/settings/general",
  },
  locations: {
    domain: "data",
    helpPath: "/help/settings/locations",
  },
  calendar: {
    domain: "data",
    helpPath: "/help/settings/calendar",
  },
};
