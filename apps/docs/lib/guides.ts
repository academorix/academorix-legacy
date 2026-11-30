import type { BrandIllustrationName } from "@academorix/brand/illustrations";

/**
 * The help centre's visual list (ACA-2351): what picture and frame each product and guide shows,
 * which guides get a short video, and the editor's Popular and New lists. One data file, so a
 * writer or editor changes a list here and never in a component. Every value has a default: a
 * guide not named below takes its section's or product's picture and frame, with no video.
 *
 * Until real captures exist every frame shows the brand illustration (docs/standards/ui.md,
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

/**
 * The products, in the menu's order (content/docs/meta.json). Each is a root folder of
 * `content/docs/<product>/<section>/<page>.mdx` and the first segment of every help URL after the
 * language (docs plan section 5, lib/url-map.mjs).
 */
export const PRODUCT_SLUGS = [
  "start",
  "academorix",
  "app",
  "pay",
  "shop",
  "sites",
  "studio",
  "desk",
  "care",
  "competitions",
  "community",
] as const;

export type ProductSlug = (typeof PRODUCT_SLUGS)[number];

export function isProduct(value: string | undefined): value is ProductSlug {
  return (PRODUCT_SLUGS as readonly string[]).includes(value ?? "");
}

/** Each product's picture and the frame its guides take by default. */
export const PRODUCTS: Record<ProductSlug, GuideVisual> = {
  start: { picture: "onboarding", frame: "console" },
  academorix: { picture: "structure", frame: "console" },
  app: { picture: "notifications", frame: "phone" },
  pay: { picture: "payment", frame: "console" },
  shop: { picture: "payment", frame: "console" },
  sites: { picture: "news-feed", frame: "console" },
  studio: { picture: "attendance", frame: "console" },
  desk: { picture: "attendance", frame: "console" },
  care: { picture: "welcome-safety", frame: "console" },
  competitions: { picture: "attendance", frame: "console" },
  community: { picture: "welcome-family", frame: "console" },
};

/**
 * A section (`<product>/<section>`) whose guides take another default than their product's. These
 * keep the pictures each guide had before the URL move (ACA-2682), until the help-canvas boards
 * set new ones.
 */
export const SECTION_VISUALS: Record<string, GuideVisual> = {
  "start/welcome": { picture: "onboarding", frame: "picture" },
  "start/your-account": { picture: "preferences", frame: "console" },
  "start/privacy": { picture: "security", frame: "picture" },
  "start/troubleshooting": { picture: "error", frame: "console" },
  "start/contact-support": { picture: "error", frame: "console" },
  "app/troubleshooting": { picture: "error", frame: "console" },
  "academorix/people": { picture: "welcome-family", frame: "console" },
  "academorix/enrolment": { picture: "welcome-family", frame: "console" },
  "academorix/communication": { picture: "welcome-family", frame: "console" },
  "academorix/marketing": { picture: "welcome-family", frame: "console" },
  "academorix/development": { picture: "welcome-family", frame: "console" },
  "academorix/schedule": { picture: "attendance", frame: "console" },
  "academorix/attendance": { picture: "attendance", frame: "console" },
  "academorix/reports": { picture: "attendance", frame: "console" },
};

/**
 * Per guide (its path without the language), what differs from its section. The coach, parent and
 * athlete journeys and the app guides are done on a phone; concept guides (roles, who can see what,
 * where data is stored) take a plain picture.
 */
export const GUIDES: Record<string, Partial<GuideVisual>> = {
  "/start/choose-your-role/owner": { picture: "academy", clip: "1:30" },
  "/start/choose-your-role/staff": { picture: "staff" },
  "/start/choose-your-role/front-desk": { picture: "welcome-register" },
  "/start/choose-your-role/finance": { picture: "fees" },
  "/start/choose-your-role/medical": { picture: "welcome-safety" },
  "/start/choose-your-role/coach": { picture: "welcome-progress", frame: "phone", clip: "1:00" },
  "/start/choose-your-role/parent": { picture: "welcome-family", frame: "phone" },
  "/start/choose-your-role/athlete": { picture: "goal", frame: "phone" },
  "/start/choose-your-role/operator": { picture: "staff" },
  "/start/choose-your-role/authority": { picture: "security", frame: "picture" },
  "/start/your-account/switch-academy-or-profile": { frame: "phone" },
  "/start/your-account/delete-your-account": { picture: "security", frame: "phone" },
  "/academorix/settings-and-roles/roles": { picture: "staff", frame: "picture" },
  "/start/sign-in/sign-in-and-security": { picture: "security" },
  "/academorix/set-up/seasons-and-teams": { picture: "team-pennant" },
  "/academorix/set-up/sports-and-terminology": { picture: "sports" },
  "/academorix/settings-and-roles/settings": { picture: "preferences" },
  "/academorix/people/athletes": { picture: "welcome-progress" },
  "/academorix/enrolment/registrations": { picture: "signed-document" },
  "/academorix/people/staff-and-credentials": { picture: "staff" },
  "/academorix/schedule/sessions": { picture: "empty-schedule" },
  "/academorix/attendance/registers": { picture: "welcome-register", clip: "1:00" },
  "/desk/reception/check-in-and-pickup": { picture: "primer-kiosk" },
  "/academorix/schedule/bookings-and-credits": { picture: "empty-week" },
  "/pay/invoices/invoices": { clip: "1:15" },
  "/pay/memberships/memberships-and-pricing": { picture: "plan" },
  "/pay/refunds/refunds": { picture: "fees" },
  "/care/overview/who-can-see-what": { picture: "access-log", frame: "picture" },
  "/care/incidents/incidents-and-emergencies": { picture: "error" },
  "/care/consents/consents-and-access-log": { picture: "access-log" },
  "/app/get-the-app/getting-the-app": { picture: "primer-profile", clip: "0:45" },
  "/app/family/families": { picture: "welcome-family" },
  "/app/coach/coaches": { picture: "welcome-register" },
  "/app/athlete/athletes": { picture: "goal" },
  "/start/privacy/ai": { picture: "ai-sidekick" },
  "/start/privacy/your-data": { picture: "access-log" },
  "/start/privacy/cookies-and-analytics": { picture: "preferences" },
  "/start/troubleshooting/signing-in": { picture: "security" },
  "/start/troubleshooting/messages-not-arriving": { picture: "empty-inbox" },
  "/app/troubleshooting/app-problems": { frame: "phone" },
  "/start/contact-support/support-access": { picture: "access-log" },
  "/start/contact-support/contact-support": { picture: "empty-inbox", frame: "picture" },
};

/** The editor's Popular list on the home page, in its order (six fill two rows of three). */
export const POPULAR: readonly string[] = [
  "/start/choose-your-role/owner",
  "/start/choose-your-role/staff",
  "/academorix/attendance/registers",
  "/pay/invoices/invoices",
  "/app/get-the-app/getting-the-app",
  "/start/troubleshooting/signing-in",
];

/** The editor's New list: a guide and the day it was published (ISO date). */
export const NEW: readonly { path: string; date: string }[] = [
  { path: "/start/choose-your-role/front-desk", date: "2026-11-25" },
  { path: "/start/choose-your-role/finance", date: "2026-11-25" },
  { path: "/start/choose-your-role/medical", date: "2026-11-25" },
  { path: "/start/choose-your-role/coach", date: "2026-11-25" },
  { path: "/start/choose-your-role/parent", date: "2026-11-25" },
  { path: "/start/choose-your-role/athlete", date: "2026-11-25" },
];

/** A guide counts as new for this many days after its date. */
export const NEW_FOR_DAYS = 60;

/** The home page's tour video (a placeholder until the owner says where real clips are hosted). */
export const TOUR: GuideVisual = { picture: "onboarding", frame: "console", clip: "2:00" };

/** The product a guide path belongs to (`/start/choose-your-role/owner` → `start`). */
export function productOf(path: string): ProductSlug | undefined {
  const first = path.split("/").filter(Boolean)[0];
  return isProduct(first) ? first : undefined;
}

/**
 * A help path without its language: `/en/start/sign-in/sign-in-and-security` and
 * `/start/sign-in/sign-in-and-security` both give the latter (a hash or query is dropped).
 */
export function guidePath(url: string): string {
  const path = url.split(/[?#]/)[0] ?? "";
  return path.replace(/^\/(en|ar|ru)(?=\/|$)/, "") || "/";
}

/**
 * The picture, frame and video of a guide, section or product path, with the defaults filled in:
 * the guide's own entry, then its section's, then its product's.
 */
export function guideVisual(url: string): GuideVisual {
  const path = guidePath(url);
  const product = productOf(path);
  const section = path.split("/").filter(Boolean).slice(0, 2).join("/");
  const base =
    SECTION_VISUALS[section] ??
    (product ? PRODUCTS[product] : { picture: "onboarding" as const, frame: "picture" as const });
  return { ...base, ...GUIDES[path] };
}

/** The New list's guides still inside their window on `now`, newest first. */
export function newGuides(now: Date = new Date()): { path: string; date: string }[] {
  const window = NEW_FOR_DAYS * 24 * 60 * 60 * 1000;
  return NEW.filter(({ date }) => now.getTime() - Date.parse(`${date}T00:00:00Z`) <= window)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));
}
