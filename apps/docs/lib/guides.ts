import type { BrandIllustrationName } from "@academorix/brand/illustrations";

/**
 * The help centre's visual list (ACA-2351): what picture and frame each section and guide shows,
 * which guides get a short video, and the editor's Popular and New lists. One data file, so a
 * writer or editor changes a list here and never in a component. Every value has a default: a
 * guide not named below takes its section's picture and frame, with no video.
 *
 * Until real captures exist every frame shows the brand illustration (apps/docs/src/internal/standards/ui.md,
 * "Illustrations"); a capture that replaces one comes from the sample academy only, at 16:9.
 * The help centre keeps no analytics, so "popular" is an editor's choice, never a count of
 * anyone's reading.
 */

/** How a guide's picture is framed: a plain picture, the console (a browser) or the app (a phone). */
export type FrameKind = "picture" | "console" | "phone";

export interface GuideVisual {
  picture: BrandIllustrationName;
  frame: FrameKind;
  /** The length of the guide's short video ("1:30"), when it gets one. */
  clip?: string;
}

/** The nine sections, in the menu's order (content/docs/meta.json). */
export const SECTION_SLUGS = [
  "getting-started",
  "academy-setup",
  "people-and-families",
  "schedule-and-attendance",
  "payments-and-invoices",
  "safety",
  "mobile-app",
  "privacy-and-data",
  "troubleshooting",
] as const;

export type SectionSlug = (typeof SECTION_SLUGS)[number];

export function isSection(value: string | undefined): value is SectionSlug {
  return (SECTION_SLUGS as readonly string[]).includes(value ?? "");
}

/** Each section's picture (its home card and its page) and the frame its guides take by default. */
export const SECTIONS: Record<SectionSlug, GuideVisual> = {
  "getting-started": { picture: "onboarding", frame: "console" },
  "academy-setup": { picture: "structure", frame: "console" },
  "people-and-families": { picture: "welcome-family", frame: "console" },
  "schedule-and-attendance": { picture: "attendance", frame: "console" },
  "payments-and-invoices": { picture: "payment", frame: "console" },
  safety: { picture: "welcome-safety", frame: "console" },
  "mobile-app": { picture: "notifications", frame: "phone" },
  "privacy-and-data": { picture: "security", frame: "picture" },
  troubleshooting: { picture: "error", frame: "console" },
};

/**
 * Per guide (its path without the language), what differs from its section. The coach, parent and
 * athlete journeys and the app guides are done on a phone; concept guides (roles, who can see what,
 * where data is stored) take a plain picture.
 */
export const GUIDES: Record<string, Partial<GuideVisual>> = {
  "/getting-started/owners": { picture: "academy", clip: "1:30" },
  "/getting-started/staff": { picture: "staff" },
  "/getting-started/front-desk": { picture: "welcome-register" },
  "/getting-started/finance": { picture: "fees" },
  "/getting-started/medical": { picture: "welcome-safety" },
  "/getting-started/coach": { picture: "welcome-progress", frame: "phone", clip: "1:00" },
  "/getting-started/parent": { picture: "welcome-family", frame: "phone" },
  "/getting-started/athlete": { picture: "goal", frame: "phone" },
  "/getting-started/roles": { picture: "staff", frame: "picture" },
  "/getting-started/sign-in-and-security": { picture: "security" },
  "/academy-setup/seasons-and-teams": { picture: "team-pennant" },
  "/academy-setup/sports-and-terminology": { picture: "sports" },
  "/academy-setup/settings": { picture: "preferences" },
  "/people-and-families/athletes": { picture: "welcome-progress" },
  "/people-and-families/registrations": { picture: "signed-document" },
  "/people-and-families/staff-and-credentials": { picture: "staff" },
  "/schedule-and-attendance/sessions": { picture: "empty-schedule" },
  "/schedule-and-attendance/registers": { picture: "welcome-register", clip: "1:00" },
  "/schedule-and-attendance/check-in-and-pickup": { picture: "primer-kiosk" },
  "/schedule-and-attendance/bookings-and-credits": { picture: "empty-week" },
  "/payments-and-invoices/invoices": { clip: "1:15" },
  "/payments-and-invoices/memberships-and-pricing": { picture: "plan" },
  "/payments-and-invoices/refunds": { picture: "fees" },
  "/safety/who-can-see-what": { picture: "access-log", frame: "picture" },
  "/safety/incidents-and-emergencies": { picture: "error" },
  "/safety/consents-and-access-log": { picture: "access-log" },
  "/mobile-app/getting-the-app": { picture: "primer-profile", clip: "0:45" },
  "/mobile-app/families": { picture: "welcome-family" },
  "/mobile-app/coaches": { picture: "welcome-register" },
  "/mobile-app/athletes": { picture: "goal" },
  "/privacy-and-data/ai": { picture: "ai-sidekick" },
  "/privacy-and-data/your-data": { picture: "access-log" },
  "/privacy-and-data/cookies-and-analytics": { picture: "preferences" },
  "/troubleshooting/signing-in": { picture: "security" },
  "/troubleshooting/messages-not-arriving": { picture: "empty-inbox" },
  "/troubleshooting/app-problems": { frame: "phone" },
  "/troubleshooting/support-access": { picture: "access-log" },
  "/troubleshooting/contact-support": { picture: "empty-inbox", frame: "picture" },
};

/** The editor's Popular list on the home page, in its order (six fill two rows of three). */
export const POPULAR: readonly string[] = [
  "/getting-started/owners",
  "/getting-started/staff",
  "/schedule-and-attendance/registers",
  "/payments-and-invoices/invoices",
  "/mobile-app/getting-the-app",
  "/troubleshooting/signing-in",
];

/** The editor's New list: a guide and the day it was published (ISO date). */
export const NEW: readonly { path: string; date: string }[] = [
  { path: "/getting-started/front-desk", date: "2026-11-25" },
  { path: "/getting-started/finance", date: "2026-11-25" },
  { path: "/getting-started/medical", date: "2026-11-25" },
  { path: "/getting-started/coach", date: "2026-11-25" },
  { path: "/getting-started/parent", date: "2026-11-25" },
  { path: "/getting-started/athlete", date: "2026-11-25" },
];

/** A guide counts as new for this many days after its date. */
export const NEW_FOR_DAYS = 60;

/** The home page's tour video (a placeholder until the owner says where real clips are hosted). */
export const TOUR: GuideVisual = { picture: "onboarding", frame: "console", clip: "2:00" };

/** The section a guide path belongs to (`/getting-started/owners` → `getting-started`). */
export function sectionOf(path: string): SectionSlug | undefined {
  const first = path.split("/").filter(Boolean)[0];
  return isSection(first) ? first : undefined;
}

/**
 * A help path without its language: `/en/getting-started/owners` and `/getting-started/owners`
 * both give `/getting-started/owners` (a hash or query is dropped).
 */
export function guidePath(url: string): string {
  const path = url.split(/[?#]/)[0] ?? "";
  return path.replace(/^\/(en|ar|ru)(?=\/|$)/, "") || "/";
}

/** The picture, frame and video of a guide or section path, with the defaults filled in. */
export function guideVisual(url: string): GuideVisual {
  const path = guidePath(url);
  const section = sectionOf(path);
  const base = section
    ? SECTIONS[section]
    : { picture: "onboarding" as const, frame: "picture" as const };
  return { ...base, ...GUIDES[path] };
}

/** The New list's guides still inside their window on `now`, newest first. */
export function newGuides(now: Date = new Date()): { path: string; date: string }[] {
  const window = NEW_FOR_DAYS * 24 * 60 * 60 * 1000;
  return NEW.filter(({ date }) => now.getTime() - Date.parse(`${date}T00:00:00Z`) <= window)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));
}
