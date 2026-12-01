# Help Centre translations

The Help Centre (`apps/academorix/docs`, help.academorix.com) is written in English first. Arabic (`/ar`, right to left) and
Russian (`/ru`) have every page from day one, but an article without its own translation shows the English
text with a notice ("not yet available in Arabic / Russian"), reads left to right inside the Arabic layout, is
kept out of the sitemap and search engines (`noindex`, canonical to English), and stays out of that language's
assistant help corpus. Nothing here is machine-translated.

No good long-form Arabic or Russian source exists for these articles in the repo (the closest are the legal
pages in `apps/academorix/landing/src/constants/marketing/content/{ar,ru}`, which await legal review, and the short in-product help in
`packages/figentra/i18n/assets/lang/{ar,ru}.json`, which the console already shows). So every article below needs a
**native translation**.

## How to add a translation

1. Copy `content/docs/<path>.mdx` to `content/docs/<path>.ar.mdx` (or `.ru.mdx`) and translate the frontmatter
   `title` and `description` and the body. Keep links, headings' meaning and component names (`<Callout>`, `<Cards>`).
   Arabic: Modern Standard Arabic, "Academorix" stays in Latin letters in running text, Latin digits.
2. Change the article's row below to `translated (<date>, <translator>)` for that language.
3. Run `pnpm --filter @academorix/backend help-corpus:gen` (the article joins that language's assistant corpus).
4. `pnpm --filter @academorix/docs test` checks this table against the files.

## Interface

The site's own words (`src/constants/copy.constant.ts`: `COPY` and `UI_TRANSLATIONS`) and the section titles (`content/docs/**/meta.ar.json`,
`meta.ru.json`) are in Arabic and Russian already. Where the product catalogs had the same phrase (Help Centre, Search,
Page not found, Contact support, Light / Dark …) their wording is reused; the rest was written for this site and
**needs a native review** before launch. The theme switch's words (Appearance, Light, Dark, System) are the app's
Appearance settings (`mobile.settings.appearance.*`), except Russian System: «Системная» (the Fumadocs wording already
here) replaces «Как в системе» so three choices fit the sidebar; native review owed. The Help Centre Assistant's words
(`COPY.*.assistant`, ACA-2732) were written for this site in Arabic and Russian and need the same native review; its
declined lines come from the backend (`services/academorix/assistant/src/modules/ai_consent/functions/docs-help-rule.ts`, marked "DRAFT for native read").

## Articles

| Section | File | Arabic | Russian |
| --- | --- | --- | --- |
| Home: Academorix Help Centre | `index.mdx` | needs native translation | needs native translation |
| Getting started: Getting started as an owner | `getting-started/owners.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Getting started: Getting started as staff | `getting-started/staff.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Getting started: Working as an admin | `getting-started/admin.mdx` | translated (2026-11-20, drafted by the assistant from the console's Arabic catalogue; Qossai reviews the wording) | needs native translation |
| Getting started: Working the front desk | `getting-started/front-desk.mdx` | translated (2026-11-20, drafted by the assistant from the console's Arabic catalogue; Qossai reviews the wording) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed) |
| Getting started: Working in finance | `getting-started/finance.mdx` | translated (2026-11-20, drafted by the assistant from the console's Arabic catalogue; Qossai reviews the wording) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed) |
| Getting started: Working as medical staff | `getting-started/medical.mdx` | translated (2026-11-20, drafted by the assistant from the console's Arabic catalogue; Qossai reviews the wording) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed) |
| Getting started: Working as a coach | `getting-started/coach.mdx` | translated (2026-11-20, drafted by the assistant from the console's Arabic catalogue; Qossai reviews the wording) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed) |
| Getting started: Using the app as a parent | `getting-started/parent.mdx` | translated (2026-11-20, drafted by the assistant from the console's Arabic catalogue; Qossai reviews the wording) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed) |
| Getting started: Using the app as an athlete | `getting-started/athlete.mdx` | translated (2026-11-20, drafted by the assistant from the console's Arabic catalogue; Qossai reviews the wording) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed) |
| Getting started: Roles and what each can do | `getting-started/roles.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Getting started: Signing in and security | `getting-started/sign-in-and-security.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academy setup: Branches and regions | `academy-setup/structure.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academy setup: Seasons, age groups and teams | `academy-setup/seasons-and-teams.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academy setup: Sports and terminology | `academy-setup/sports-and-terminology.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academy setup: Settings and branding | `academy-setup/settings.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academy setup: Facilities and hires | `academy-setup/facilities-and-hires.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| People and families: Athletes | `people-and-families/athletes.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| People and families: Registrations and trials | `people-and-families/registrations.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| People and families: Families and guardians | `people-and-families/families.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| People and families: Staff, invitations and credentials | `people-and-families/staff-and-credentials.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| People and families: Announcements and messages | `people-and-families/announcements-and-messages.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| People and families: Progress, goals and awards | `people-and-families/progress-goals-and-awards.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| People and families: Leads and marketing | `people-and-families/leads-and-marketing.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| People and families: Community | `people-and-families/community.mdx` | translated (2026-11-20, from the product's own help catalogue and the community spec, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Schedule and attendance: Scheduling sessions | `schedule-and-attendance/sessions.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Schedule and attendance: Taking attendance | `schedule-and-attendance/registers.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Schedule and attendance: Check-in, pickup and ratios | `schedule-and-attendance/check-in-and-pickup.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Schedule and attendance: Bookings and sessions | `schedule-and-attendance/bookings-and-credits.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Schedule and attendance: Competitions and matches | `schedule-and-attendance/competitions-and-matches.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Schedule and attendance: Reports and exports | `schedule-and-attendance/reports-and-exports.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Schedule and attendance: Boards, drills and curricula | `schedule-and-attendance/boards-drills-and-curricula.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Payments and invoices: Invoices and payment plans | `payments-and-invoices/invoices.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Payments and invoices: Taking payments | `payments-and-invoices/taking-payments.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Payments and invoices: Refunds and wallet credit | `payments-and-invoices/refunds.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Payments and invoices: Memberships and pricing | `payments-and-invoices/memberships-and-pricing.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Payments and invoices: Orders, discounts and returns | `payments-and-invoices/orders-discounts-and-returns.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Safeguarding and medical: What staff can and can't see | `safety/who-can-see-what.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Safeguarding and medical: Raising a safeguarding concern | `safety/raising-a-concern.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Safeguarding and medical: Incidents and emergencies | `safety/incidents-and-emergencies.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Safeguarding and medical: Consents and the access log | `safety/consents-and-access-log.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| The mobile app: Getting the app | `mobile-app/getting-the-app.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| The mobile app: The app for families | `mobile-app/families.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| The mobile app: The app for coaches and staff | `mobile-app/coaches.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| The mobile app: The app for athletes | `mobile-app/athletes.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| The mobile app: Notifications and preferences | `mobile-app/notifications.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Privacy and data: Where your data is stored | `privacy-and-data/where-data-is-stored.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Privacy and data: AI features and your data | `privacy-and-data/ai.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Privacy and data: Exporting or deleting your data | `privacy-and-data/your-data.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Privacy and data: Cookies and analytics choices | `privacy-and-data/cookies-and-analytics.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Troubleshooting: Problems signing in | `troubleshooting/signing-in.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Troubleshooting: Messages not arriving | `troubleshooting/messages-not-arriving.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Troubleshooting: A page or record is missing | `troubleshooting/missing-pages-or-data.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Troubleshooting: App updates and working offline | `troubleshooting/app-problems.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Troubleshooting: Letting support see your account | `troubleshooting/support-access.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Troubleshooting: Contacting support | `troubleshooting/contact-support.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
