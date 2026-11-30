/**
 * Option lists for string fields. Each mirrors a string-literal union in the landing's content
 * model (`apps/academorix/landing/src/constants/marketing/content/schema/*.ts`); a value outside the list is rejected by
 * Studio validation, exactly as the TS type would reject it.
 *
 * Icon keys and pictogram names are imported from their single source so the lists cannot drift.
 */
import { PICTOGRAMS } from "../../../../../../packages/academorix/brand/src/core/pictograms";
import { ICON_KEYS } from "../../../../landing/src/constants/marketing/content/schema/icons.constant";

export type ListOption = string | { title: string; value: string };

export const ICONS: readonly string[] = ICON_KEYS;
export const PICTOGRAM_NAMES: readonly string[] = Object.keys(PICTOGRAMS);

export const PATTERNS = [
  "pitch",
  "lanes",
  "tennisCourt",
  "basketballCourt",
  "mat",
  "track",
  "floor",
  "grid",
];
export const TONES = [
  { title: "Default", value: "default" },
  { title: "Muted", value: "muted" },
  { title: "Night (always dark)", value: "night" },
];
export const CTA_VARIANTS = [
  { title: "Primary (volt — at most one per view)", value: "primary" },
  { title: "Secondary", value: "secondary" },
  { title: "Tertiary", value: "tertiary" },
];
export const HERO_VISUALS = ["none", "phoneCoach", "phoneFamily", "phoneAthlete", "pictogram"];
export const PERSONAS = ["owner", "coach", "parent", "athlete"];
export const PERSONA_PHONES = ["coach", "family", "athlete", "owner"];
export const PERSONA_CONSOLES = ["overview", "schedule", "finance", "progress"];

export const SPORT_TINTS = [
  "team",
  "aquatic",
  "individual",
  "combat",
  "community",
  "youth",
  "academic",
  "elite",
];
export const SPORT_HERO_VARIANTS = [
  "pitchDiagonal",
  "laneRipple",
  "courtPerspective",
  "keyArc",
  "matGrid",
  "apparatus",
  "trackCurve",
];
export const SPORT_MOTIONS = [
  "ballArc",
  "ripple",
  "rally",
  "bounce",
  "beltStripe",
  "levelFill",
  "sprint",
];

export const CREDENTIAL_STATUSES = ["valid", "expiring", "expired"];
export const ROADMAP_STATUSES = [
  { title: "Planned", value: "planned" },
  { title: "In preparation", value: "inPreparation" },
];
export const INTEGRATION_STATUSES = ["live"];
export const CURRENCIES = ["AED", "SAR", "QAR", "KWD", "BHD", "OMR", "USD"];
/** Currencies every price table must carry; the Gulf ones (rows 5.10 / 5.16) fall back to USD. */
export const REQUIRED_CURRENCIES = ["AED", "SAR", "USD"];

export const SOLUTION_MOCKUPS = [
  "arrearsBoard",
  "branchCapacity",
  "staffAccess",
  "offlineRegister",
  "assessmentEntry",
  "sessionPlan",
  "familyWeek",
  "pickupCode",
  "familyWallet",
  "progressCard",
  "goals",
  "streaks",
  "multiBranch",
  "pathway",
  "trialsFunnel",
  "squadsFixtures",
  "clubMembership",
  "teamManagers",
  "termTimetable",
  "schoolInvoice",
  "coachCover",
  "laneSets",
  "pbTimes",
  "levelBadges",
  "sportProgrammes",
  "venueClash",
  "familyBundle",
  "classTimetable",
  "capacityWaitlist",
  "passes",
];

export const NAV_GROUP_LAYOUTS = [
  "feature",
  "tiles",
  "list",
  "numbered",
  "sportTiles",
  "helpTiles",
];
export const NAV_PREVIEW_KINDS = ["persona", "sport", "screen"];
/** `NavBanner.visual` — the drawing of a menu banner (2026-11 header). */
export const NAV_BANNER_VISUALS = ["assistant", "photo", "residency"];
/** `ProductShot.frame`. */
export const SHOT_FRAMES = ["browser", "window", "phone", "android", "tablet", "detail", "stage"];
/** `ShipStatus` — whether a part of the product is on sale today. */
export const SHIP_STATUSES = ["shipped", "beta", "coming"];
/** `RoleKey` — who a part of the platform is for. */
export const ROLE_KEYS = [
  "owner",
  "admin",
  "coach",
  "frontDesk",
  "finance",
  "medical",
  "family",
  "athlete",
  "marketing",
  "authority",
];
/** `ProductBandSection.badges[].kind`. */
export const BAND_BADGE_KINDS = ["beta", "coming", "invitation"];
/** `ProductScreen` — real screenshots in apps/academorix/landing/public/product (console demo academy + mobile app). */
export const PRODUCT_SCREENS = [
  { title: "Console: owner overview", value: "owner-overview" },
  { title: "Console: organisations & branches", value: "structure" },
  { title: "Console: fixtures", value: "fixtures" },
  { title: "Console: schedule (week)", value: "schedule" },
  { title: "Console: attendance registers", value: "registers" },
  { title: "Console: families & guardians", value: "families" },
  { title: "Console: facilities & resources", value: "facilities" },
  { title: "App: coach today", value: "coach-today" },
  { title: "App: family home", value: "family-home" },
  { title: "App: athlete progress card", value: "athlete-card" },
];

export const SPORT_STATUSES = [
  { title: "Registry (coded sport)", value: "registry" },
  { title: "Roadmap (universal profile)", value: "roadmap" },
];
export const SOLUTION_KINDS = [
  { title: "Role", value: "role" },
  { title: "Organisation", value: "organisation" },
];
export const RESOURCE_STATUSES = [{ title: "Live", value: "live" }];

/* ------------------------------------------------------------ resource library */

export const LIBRARY_COLLECTIONS = [
  { title: "Blog posts", value: "blog" },
  { title: "Guides", value: "guides" },
  { title: "Case studies (published only)", value: "caseStudies" },
  { title: "Templates", value: "templates" },
  { title: "Webinars", value: "webinars" },
  { title: "Help center", value: "help" },
  { title: "Changelog (timeline)", value: "changelog" },
];
export const POST_KINDS = [
  { title: "Blog post", value: "blog" },
  { title: "Guide", value: "guide" },
];
export const CASE_STUDY_STATUSES = [
  { title: "Draft (never shown)", value: "draft" },
  { title: "Published (academy's written permission on file)", value: "published" },
];
export const WEBINAR_STATUSES = [
  { title: "Upcoming", value: "upcoming" },
  { title: "Recorded", value: "recorded" },
];
export const CHANGE_TYPES = [
  { title: "New", value: "new" },
  { title: "Improved", value: "improved" },
  { title: "Fixed", value: "fixed" },
];
export const HELP_CATEGORIES = [
  { title: "Getting started", value: "gettingStarted" },
  { title: "Staff and roles", value: "staff" },
  { title: "Fees and payments", value: "payments" },
  { title: "The family app", value: "guardianApp" },
  { title: "Safe pickup", value: "safety" },
];

/** `SpotName` — brand illustrations the About page may show (packages/academorix/brand/src/core/illustrations.ts). */
export const SPOT_ILLUSTRATIONS = [
  { title: "Onboarding (stopwatch)", value: "onboarding" },
  { title: "Attendance", value: "attendance" },
  { title: "Payment", value: "payment" },
  { title: "Pennant win (flag with a tick)", value: "pennantWin" },
  { title: "Empty schedule", value: "emptySchedule" },
];
