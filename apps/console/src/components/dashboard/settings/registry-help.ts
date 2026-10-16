/*
 * Help metadata for every settings registry item: its domain (the page hero's accent colour) and,
 * once a real article / video exists, `helpPath` (an absolute URL or a console route) and
 * `videoUrl`. The hero shows "Learn more" / "Watch video" only when one is set, so no link ever
 * points at a page that does not exist. One entry per id in registry.ts.
 */

export type SettingsDomain = "account" | "people" | "money" | "communication" | "safety" | "data";

export const SETTINGS_HELP: Record<
  string,
  { domain: SettingsDomain; helpPath?: string; videoUrl?: string }
> = {
  // account domain
  organization: {
    domain: "account",
  },
  profile: {
    domain: "account",
  },
  branding: {
    domain: "account",
  },
  domains: {
    domain: "account",
  },
  plan: {
    domain: "account",
  },
  billing: {
    domain: "account",
  },

  // people domain
  users: {
    domain: "people",
  },
  structure: {
    domain: "people",
  },
  sports: {
    domain: "people",
  },
  seasons: {
    domain: "people",
  },
  documents: {
    domain: "people",
  },

  // money domain
  payments: {
    domain: "money",
  },
  invoicing: {
    domain: "money",
  },
  memberships: {
    domain: "money",
  },

  // communication domain
  notifications: {
    domain: "communication",
  },
  languages: {
    domain: "communication",
  },
  appearance: {
    domain: "communication",
  },
  website: {
    domain: "communication",
  },
  policies: {
    domain: "communication",
  },
  integrations: {
    domain: "communication",
  },

  // safety domain
  safeguarding: {
    domain: "safety",
  },
  security: {
    domain: "safety",
  },
  privacy: {
    domain: "safety",
  },
  audit: {
    domain: "safety",
  },
  workflows: {
    domain: "data",
  },

  // data domain
  general: {
    domain: "data",
  },
  locations: {
    domain: "data",
  },
  calendar: {
    domain: "data",
  },
};
