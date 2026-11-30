/**
 * Structure (blueprint §1, §4, §10.2–10.4): business-type defaults and the
 * rules for organizations, branches and regions.
 */
import type { Role } from "../people/people";
import { SPORTS, type SportKey } from "../sports/sports";
import type { Branch, BusinessType, Organization, Region } from "./tenancy";

// --- business types (§4) ---------------------------------------------------------

/** Structural labels a business type may rename; the underlying resource never changes. */
export interface StructureTerminology {
  organization: string;
  branch: string;
  branches: string;
  team: string;
  teams: string;
  athlete: string;
  athletes: string;
  coach: string;
  season: string;
}

/** Modules a tenant can have switched on (the `features[]` manifest). */
export type FeatureKey =
  | "scheduling"
  | "attendance"
  | "matches"
  | "competitions"
  | "memberships"
  | "billing"
  | "progress"
  | "medical"
  | "safeguarding"
  | "facilities"
  | "reception"
  | "messaging"
  | "reporting"
  | "ai";

export interface BusinessTypeConfig {
  key: BusinessType;
  label: string;
  terminology: StructureTerminology;
  /** Enabled by default for a new tenant of this type; the rest are opt-in flags. */
  features: readonly FeatureKey[];
  /** Roles seeded for a new tenant of this type. */
  defaultRoles: readonly Role[];
}

const ACADEMY_TERMS: StructureTerminology = {
  organization: "Organization",
  branch: "Branch",
  branches: "Branches",
  team: "Team",
  teams: "Teams",
  athlete: "Athlete",
  athletes: "Athletes",
  coach: "Coach",
  season: "Season",
};

const CORE: readonly FeatureKey[] = [
  "scheduling",
  "attendance",
  "memberships",
  "billing",
  "messaging",
  "reporting",
];

const STAFF_ROLES: readonly Role[] = [
  "owner",
  "admin",
  "branch_manager",
  "head_coach",
  "coach",
  "front_desk",
  "finance",
];

/**
 * Defaults per business type (the `business_types.default_config` rows).
 * Facility booking and AI default off everywhere (§4: opt-in flags).
 */
export const BUSINESS_TYPES: Readonly<Record<BusinessType, BusinessTypeConfig>> = {
  academy: {
    key: "academy",
    label: "Sports academy",
    terminology: ACADEMY_TERMS,
    features: [...CORE, "matches", "competitions", "progress", "medical", "safeguarding"],
    defaultRoles: [...STAFF_ROLES, "medical", "parent_guardian", "athlete"],
  },
  multi_sport: {
    key: "multi_sport",
    label: "Multi-sport academy",
    terminology: ACADEMY_TERMS,
    features: [
      ...CORE,
      "matches",
      "competitions",
      "progress",
      "medical",
      "safeguarding",
      "reception",
    ],
    defaultRoles: [...STAFF_ROLES, "medical", "parent_guardian", "athlete"],
  },
  club: {
    key: "club",
    label: "Club",
    terminology: {
      ...ACADEMY_TERMS,
      athlete: "Member",
      athletes: "Members",
      team: "Squad",
      teams: "Squads",
    },
    features: [...CORE, "matches", "competitions", "progress", "safeguarding"],
    defaultRoles: [...STAFF_ROLES, "parent_guardian", "athlete"],
  },
  sports_center: {
    key: "sports_center",
    label: "Sports centre",
    terminology: {
      ...ACADEMY_TERMS,
      branch: "Centre",
      branches: "Centres",
      team: "Class",
      teams: "Classes",
    },
    features: [...CORE, "reception", "progress"],
    defaultRoles: [...STAFF_ROLES, "parent_guardian", "athlete"],
  },
  gym: {
    key: "gym",
    label: "Gym",
    terminology: {
      ...ACADEMY_TERMS,
      branch: "Location",
      branches: "Locations",
      team: "Class",
      teams: "Classes",
      athlete: "Member",
      athletes: "Members",
      coach: "Trainer",
      season: "Term",
    },
    features: [...CORE, "reception"],
    defaultRoles: ["owner", "admin", "branch_manager", "coach", "front_desk", "finance", "athlete"],
  },
  activity_center: {
    key: "activity_center",
    label: "Activity centre",
    terminology: {
      ...ACADEMY_TERMS,
      branch: "Centre",
      branches: "Centres",
      team: "Group",
      teams: "Groups",
      athlete: "Participant",
      athletes: "Participants",
      coach: "Instructor",
      season: "Term",
    },
    features: [...CORE, "reception", "safeguarding"],
    defaultRoles: [...STAFF_ROLES, "parent_guardian", "athlete"],
  },
};

export function businessType(key: BusinessType): BusinessTypeConfig {
  return BUSINESS_TYPES[key];
}

/** A stored business type's defaults; an unknown key reads as an academy. */
export function businessTypeOf(key: string): BusinessTypeConfig {
  return BUSINESS_TYPES[key as BusinessType] ?? BUSINESS_TYPES.academy;
}

/** Roles at least one business type grants; a role outside this set (dsl, viewer, guardian) is never type-gated. */
const TYPED_ROLES: ReadonlySet<string> = new Set(
  Object.values(BUSINESS_TYPES).flatMap((t) => t.defaultRoles),
);

/**
 * Whether a tenant of this business type can be given `role` (decision D-1): a gym has no head
 * coach or medical role. Roles no business type lists stay open. Presentation uses this to
 * hide options; the server enforces it on invites and grants.
 */
export function roleAllowedFor(key: string, role: string): boolean {
  return (
    !TYPED_ROLES.has(role) || (businessTypeOf(key).defaultRoles as readonly string[]).includes(role)
  );
}

/** A stored business type's wording; an unknown key reads as an academy. */
export function businessTypeTerms(key: string): StructureTerminology {
  return businessTypeOf(key).terminology;
}

type ScopeLabels = Record<string, { label?: string; pluralLabel?: string }>;

/**
 * Scope-level labels for a tenant: its business type's wording (a gym's branch is a
 * "Location") under the owner's own per-level labels, which win whole-entry. Organization is
 * left to the level default: the terminology has no plural for it.
 */
export function scopeLabelsFor(key: string, owner: ScopeLabels = {}): ScopeLabels {
  const t = businessTypeTerms(key);
  return {
    branch: { label: t.branch, pluralLabel: t.branches },
    team: { label: t.team, pluralLabel: t.teams },
    ...owner,
  };
}

// --- organizations, branches, regions ----------------------------------------------

/** The organization every tenant has; there is always exactly one. */
export function defaultOrganization<O extends Pick<Organization, "isDefault">>(
  orgs: readonly O[],
): O | null {
  return orgs.find((o) => o.isDefault) ?? null;
}

export type BranchDraft = Pick<
  Branch,
  | "organizationScopeId"
  | "regionId"
  | "name"
  | "address"
  | "city"
  | "sports"
  | "capacity"
  | "facilities"
>;

/**
 * Why a branch is invalid, or null. It must sit under a known organization,
 * bill under a known region, offer only registry sports, and not be renamed
 * onto a sibling's name.
 */
export function validateBranch(
  draft: BranchDraft & { scopeId?: string },
  ctx: {
    organizations: readonly Pick<Organization, "scopeId">[];
    regions: readonly Pick<Region, "id">[];
    branches: readonly Pick<Branch, "scopeId" | "name" | "organizationScopeId">[];
  },
): string | null {
  if (!draft.name.trim()) return "A branch needs a name";
  if (draft.name.trim().length > 60) return "Branch names are at most 60 characters";
  if (!draft.city.trim()) return "A branch needs a city";
  if (!ctx.organizations.some((o) => o.scopeId === draft.organizationScopeId))
    return "Unknown organization";
  if (!ctx.regions.some((r) => r.id === draft.regionId)) return "Unknown region";
  if (draft.sports.length === 0) return "A branch offers at least one sport";
  for (const s of draft.sports)
    if (!(s in SPORTS) || s === "generic") return `"${s}" is not a registry sport`;
  if (new Set<SportKey>(draft.sports).size !== draft.sports.length)
    return "Each sport is listed once";
  if (draft.capacity !== null && (!Number.isInteger(draft.capacity) || draft.capacity < 1))
    return "Capacity is a whole number of athletes (at least 1), or empty";
  if (draft.facilities.some((f) => !f.trim())) return "Facilities can't be blank";
  const clash = ctx.branches.find(
    (b) =>
      b.scopeId !== draft.scopeId &&
      b.organizationScopeId === draft.organizationScopeId &&
      b.name.trim().toLowerCase() === draft.name.trim().toLowerCase(),
  );
  if (clash) return `${clash.name} already exists in this organization`;
  return null;
}

export type BillingRegionDraft = Pick<
  Region,
  "name" | "currency" | "locale" | "timezone" | "taxBps" | "countries"
>;

const LOCALE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/**
 * Why a commercial (billing) region is invalid, or null: a name unique among the regions, an
 * ISO 4217 currency, a BCP 47 locale, a real IANA time zone, a tax rate of 0–100% in basis
 * points and at least one ISO 3166-1 alpha-2 country (each listed once).
 */
export function validateBillingRegion(
  draft: BillingRegionDraft,
  others: readonly Pick<Region, "id" | "name">[],
  ownId?: string,
): string | null {
  const name = draft.name.trim();
  if (!name) return "A billing region needs a name";
  if (name.length > 60) return "Billing region names are at most 60 characters";
  if (others.some((r) => r.id !== ownId && r.name.trim().toLowerCase() === name.toLowerCase()))
    return `${name} already exists`;
  if (!/^[A-Z]{3}$/.test(draft.currency)) return "Currency is an ISO 4217 code such as AED";
  const known = (
    Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  ).supportedValuesOf?.("currency");
  if (known && !known.includes(draft.currency)) return `${draft.currency} is not a known currency`;
  if (!LOCALE_TAG.test(draft.locale)) return "Locale is a language tag such as en-AE or ar-SA";
  try {
    Intl.getCanonicalLocales(draft.locale);
  } catch {
    return `${draft.locale} is not a valid locale`;
  }
  try {
    Intl.DateTimeFormat("en", { timeZone: draft.timezone }).resolvedOptions();
  } catch {
    return `${draft.timezone || "That time zone"} is not a known time zone`;
  }
  if (!Number.isInteger(draft.taxBps) || draft.taxBps < 0 || draft.taxBps > 10_000)
    return "Tax is 0–100% (whole basis points)";
  if (draft.countries.length === 0) return "Choose at least one country";
  for (const c of draft.countries)
    if (!/^[A-Z]{2}$/.test(c)) return `${c} is not an ISO country code`;
  if (new Set(draft.countries).size !== draft.countries.length)
    return "Each country is listed once";
  return null;
}

/** Turns a display name into an ltree label (`"Riyadh Aquatics"` → `riyadh_aquatics`). */
export function scopeLabel(name: string): string {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return s || "node";
}
