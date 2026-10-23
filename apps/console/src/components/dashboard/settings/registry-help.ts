/*
 * The settings domain of every registry item (spec 056): it picks the accent colour of the
 * page hero. One entry per id in registry.ts (scripts/settings-registry.test.mjs checks).
 * No "Learn more" link yet: there is no help centre route to point at.
 */

export type SettingsDomain = "account" | "people" | "money" | "communication" | "safety" | "data";

const BY_DOMAIN: Record<SettingsDomain, readonly string[]> = {
  account: ["organization", "profile", "branding", "domains", "plan", "billing"],
  people: ["users", "member-defaults", "structure", "forms", "sports", "seasons", "documents"],
  money: ["sales-billing", "payments", "wallets", "referrals", "invoicing", "memberships"],
  communication: [
    "notifications",
    "languages",
    "appearance",
    "website",
    "policies",
    "integrations",
  ],
  safety: ["safeguarding", "security", "privacy", "audit"],
  data: ["general", "locations", "calendar", "ai"],
};

export const SETTINGS_DOMAIN: Readonly<Record<string, SettingsDomain>> = Object.fromEntries(
  (Object.keys(BY_DOMAIN) as SettingsDomain[]).flatMap((domain) =>
    BY_DOMAIN[domain].map((id) => [id, domain] as const),
  ),
);
