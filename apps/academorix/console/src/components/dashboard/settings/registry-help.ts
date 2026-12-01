/*
 * The settings domain of every registry item (spec 056): it picks the accent colour of the
 * page hero. One entry per id in registry.ts (scripts/__tests__/settings-registry.test.mjs checks).
 * Its pictogram is the hero's line illustration (#40); "Learn more" opens the page help drawer.
 */

import type { PictogramName } from "@academorix/brand/pictograms";

export type SettingsDomain = "account" | "people" | "money" | "communication" | "safety" | "data";

const BY_DOMAIN: Record<SettingsDomain, readonly string[]> = {
  account: [
    "organization",
    "organization-billing",
    "organization-map",
    "profile",
    "branding",
    "email-branding",
    "domains",
    "plan",
    "requirements",
  ],
  people: ["users", "member-defaults", "structure", "forms", "sports", "seasons", "documents"],
  money: [
    "sales-billing",
    "payments",
    "wallets",
    "referrals",
    "invoicing",
    "memberships",
    "pricing",
    "booking-policies",
  ],
  communication: [
    "notifications",
    "languages",
    "appearance",
    "website",
    "website-widgets",
    "policies",
    "integrations",
  ],
  safety: ["safeguarding", "security", "privacy", "audit"],
  data: ["general", "locations", "calendar", "ai", "modules", "layout"],
};

export const SETTINGS_DOMAIN: Readonly<Record<string, SettingsDomain>> = Object.fromEntries(
  (Object.keys(BY_DOMAIN) as SettingsDomain[]).flatMap((domain) =>
    BY_DOMAIN[domain].map((id) => [id, domain] as const),
  ),
);

/** The hero's line illustration per settings domain (launch feedback #40). */
export const DOMAIN_PICTOGRAM: Readonly<Record<SettingsDomain, PictogramName>> = {
  account: "venue",
  people: "athlete",
  money: "payment",
  communication: "message",
  safety: "guardian",
  data: "report",
};
