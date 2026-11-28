// The Help Centre's URL move (docs plan section 5, owner decision 10, ACA-2682): every article
// moved from `/<lang>/<section>/<article>` to `/<lang>/<product>/<section>/<page>`. This table is
// the one record of the move. scripts/move-to-product-urls.mjs moved the files by it,
// lib/redirects.mjs turns it into permanent redirects for en, ar, ru and links without a
// language, and scripts/redirects.test.mjs checks that every old address lands on its article.
//
// A slug never changes without a row here. Slugs are English in every language, lowercase,
// hyphenated, four words at most, with no sport word, academy name or id.

/** Old article path → new article path (both without the language). */
export const MOVED_ARTICLES = {
  "/getting-started/owners": "/start/choose-your-role/owner",
  "/getting-started/staff": "/start/choose-your-role/staff",
  "/getting-started/admin": "/start/choose-your-role/admin",
  "/getting-started/front-desk": "/start/choose-your-role/front-desk",
  "/getting-started/finance": "/start/choose-your-role/finance",
  "/getting-started/medical": "/start/choose-your-role/medical",
  "/getting-started/coach": "/start/choose-your-role/coach",
  "/getting-started/parent": "/start/choose-your-role/parent",
  "/getting-started/athlete": "/start/choose-your-role/athlete",
  "/getting-started/roles": "/academorix/settings-and-roles/roles",
  "/getting-started/sign-in-and-security": "/start/sign-in/sign-in-and-security",
  "/academy-setup/structure": "/academorix/set-up/structure",
  "/academy-setup/seasons-and-teams": "/academorix/set-up/seasons-and-teams",
  "/academy-setup/sports-and-terminology": "/academorix/set-up/sports-and-terminology",
  "/academy-setup/settings": "/academorix/settings-and-roles/settings",
  "/academy-setup/facilities-and-hires": "/academorix/set-up/facilities-and-hires",
  "/people-and-families/athletes": "/academorix/people/athletes",
  "/people-and-families/families": "/academorix/people/families",
  "/people-and-families/registrations": "/academorix/enrolment/registrations",
  "/people-and-families/community": "/community/feed/community",
  "/people-and-families/leads-and-marketing": "/academorix/marketing/leads-and-marketing",
  "/people-and-families/progress-goals-and-awards":
    "/academorix/development/progress-goals-and-awards",
  "/people-and-families/announcements-and-messages":
    "/academorix/communication/announcements-and-messages",
  "/people-and-families/staff-and-credentials": "/academorix/people/staff-and-credentials",
  "/schedule-and-attendance/sessions": "/academorix/schedule/sessions",
  "/schedule-and-attendance/boards-drills-and-curricula":
    "/studio/boards/boards-drills-and-curricula",
  "/schedule-and-attendance/reports-and-exports": "/academorix/reports/reports-and-exports",
  "/schedule-and-attendance/competitions-and-matches":
    "/competitions/fixtures/competitions-and-matches",
  "/schedule-and-attendance/registers": "/academorix/attendance/registers",
  "/schedule-and-attendance/check-in-and-pickup": "/desk/reception/check-in-and-pickup",
  "/schedule-and-attendance/bookings-and-credits": "/academorix/schedule/bookings-and-credits",
  "/payments-and-invoices/invoices": "/pay/invoices/invoices",
  "/payments-and-invoices/orders-discounts-and-returns":
    "/shop/orders/orders-discounts-and-returns",
  "/payments-and-invoices/taking-payments": "/pay/taking-payments/taking-payments",
  "/payments-and-invoices/refunds": "/pay/refunds/refunds",
  "/payments-and-invoices/memberships-and-pricing": "/pay/memberships/memberships-and-pricing",
  "/safety/who-can-see-what": "/care/overview/who-can-see-what",
  "/safety/raising-a-concern": "/care/safeguarding/raising-a-concern",
  "/safety/incidents-and-emergencies": "/care/incidents/incidents-and-emergencies",
  "/safety/consents-and-access-log": "/care/consents/consents-and-access-log",
  "/mobile-app/getting-the-app": "/app/get-the-app/getting-the-app",
  "/mobile-app/families": "/app/family/families",
  "/mobile-app/coaches": "/app/coach/coaches",
  "/mobile-app/athletes": "/app/athlete/athletes",
  "/mobile-app/notifications": "/app/notifications/notifications",
  "/privacy-and-data/where-data-is-stored": "/start/privacy/where-data-is-stored",
  "/privacy-and-data/your-data": "/start/privacy/your-data",
  "/privacy-and-data/ai": "/start/privacy/ai",
  "/privacy-and-data/cookies-and-analytics": "/start/privacy/cookies-and-analytics",
  "/troubleshooting/signing-in": "/start/troubleshooting/signing-in",
  "/troubleshooting/app-problems": "/app/troubleshooting/app-problems",
  "/troubleshooting/messages-not-arriving": "/start/troubleshooting/messages-not-arriving",
  "/troubleshooting/missing-pages-or-data": "/start/troubleshooting/missing-pages-or-data",
  "/troubleshooting/contact-support": "/start/contact-support/contact-support",
  "/troubleshooting/support-access": "/start/contact-support/support-access",
};

/**
 * Old section page → the folder page most of its articles moved to. Every section had its own
 * page (`/<lang>/getting-started`, a card per article, ACA-2351) and the home linked to it.
 */
export const MOVED_SECTIONS = {
  "/getting-started": "/start/choose-your-role",
  "/academy-setup": "/academorix/set-up",
  "/people-and-families": "/academorix/people",
  "/schedule-and-attendance": "/academorix/schedule",
  "/payments-and-invoices": "/pay",
  "/safety": "/care",
  "/mobile-app": "/app",
  "/privacy-and-data": "/start/privacy",
  "/troubleshooting": "/start/troubleshooting",
};

/** Every moved address, articles first: old path → new path. */
export const MOVED = { ...MOVED_ARTICLES, ...MOVED_SECTIONS };

/** The new address of an old one (a hash is kept), or the path itself when it did not move. */
export function movedPath(path) {
  const [p, hash] = path.split("#");
  const to = MOVED[p] ?? p;
  return hash ? `${to}#${hash}` : to;
}
