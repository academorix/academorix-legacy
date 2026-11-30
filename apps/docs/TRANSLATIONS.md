# Help Centre translations

The Help Centre (`apps/docs`, help.academorix.com) is written in English first. Arabic (`/ar`, right to left) and
Russian (`/ru`) have every page from day one, but an article without its own translation shows the English
text with a notice ("not yet available in Arabic / Russian"), reads left to right inside the Arabic layout, is
kept out of the sitemap and search engines (`noindex`, canonical to English), and stays out of that language's
assistant help corpus. Nothing here is machine-translated.

No good long-form Arabic or Russian source exists for these articles in the repo (the closest are the legal
pages in `apps/web/lib/marketing/content/{ar,ru}`, which await legal review, and the short in-product help in
`packages/figentra/i18n/locales/{ar,ru}.json`, which the console already shows). So every article below needs a
**native translation**.

## How to add a translation

1. Copy `content/docs/<path>.mdx` to `content/docs/<path>.ar.mdx` (or `.ru.mdx`) and translate the frontmatter
   `title` and `description` and the body. Keep links, headings' meaning and component names (`<Callout>`, `<Cards>`).
   Arabic: Modern Standard Arabic, "Academorix" stays in Latin letters in running text, Latin digits.
2. Change the article's row below to `translated (<date>, <translator>)` for that language.
3. Run `pnpm --filter @academorix/backend help-corpus:gen` (the article joins that language's assistant corpus).
4. `pnpm --filter @academorix/docs test` checks this table against the files.

## Interface

The site's own words (`lib/copy.ts`: `COPY` and `UI_TRANSLATIONS`) and the product and section titles
(`content/docs/**/meta.ar.json`, `meta.ru.json`) are in Arabic and Russian already. The product and section titles
of the URL move (28 Nov 2026, ACA-2682, `scripts/move-to-product-urls.mjs`) take the console catalogue's words where
it has them; Pay, Shop, Studio, Desk, Care and Community stay in Latin letters as product names; "Choose your role",
"Settings and roles" and the product lines on the home were written for this site and need the native review too.
Where the product catalogs had the same phrase (Help Centre, Search, Page not found, Contact support, Light / Dark …)
their wording is reused; the rest was written for this site and **needs a native review** before launch. The theme switch's words (Appearance, Light, Dark, System) are the app's
Appearance settings (`mobile.settings.appearance.*`), except Russian System: «Системная» (the Fumadocs wording already
here) replaces «Как в системе» so three choices fit the sidebar; native review owed.

The Help canvas v3 parts (29 Nov 2026, ACA-2680: `lib/chrome-copy.ts` and the badge words in
`lib/status-words.ts`) take English from the boards and Arabic from the Arabic boards where they show the
word (the Applies-to strip's labels, "متاحة", "حُدّثت في"); the rest of the Arabic and all the Russian were
written for this site and **need a native review**. The iam permission labels in the strip stay English (the
catalogue is English only), marked `lang="en"`.

The Start here sections and role words of 30 Nov 2026 (ACA-2696) were written for this site: the section titles
Welcome («مرحبًا بك», «Добро пожаловать») and Your account («حسابك», «Ваш аккаунт»), and the role words Operator
(«المشغّل» and «Оператор», from the Ops catalogue) and Authority («الجهة», from the Oversight catalogue; «Ведомство»).
They **need a native review** with the rest.

The Developers tab (29 Nov 2026, ACA-2680 item 4) is generated: `scripts/developers-gen.mjs` writes its pages
in all three languages from the API catalogue and the words in `lib/developers-copy.ts` (field names, types,
headers and examples stay in Latin letters). Its Arabic and Russian were written for this site and **need a
native review**; change the words in `lib/developers-copy.ts` and run `pnpm --filter @academorix/docs
developers:gen`, never the generated pages.

The Arabic pilot set of 30 Nov 2026 (ACA-2699) is the Arabic of the Oryx pilot pages (ACA-2696, ACA-2697 and
ACA-2698). It was written first-hand in Modern Standard Arabic from the English of that day, not machine-translated:
bold interface labels are the Arabic catalogue's own words (`docs:lint` checks each one), and the role pages that had
an older Arabic draft were rewritten to match their new English. **One native Arabic reader signs the set off** before
it counts as reviewed; until then each row says so.

## Articles

| Section | File | Arabic | Russian |
| --- | --- | --- | --- |
| Home: Academorix Help Centre | `index.mdx` | needs native translation | needs native translation |
| Start here / Welcome: Academorix at a glance | `start/welcome/academorix-at-a-glance.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Welcome: What the badges mean | `start/welcome/what-the-badges-mean.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Choose your role: Getting started as an owner | `start/choose-your-role/owner.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Choose your role: Getting started as staff | `start/choose-your-role/staff.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Choose your role: Working as an admin | `start/choose-your-role/admin.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Choose your role: Working the front desk | `start/choose-your-role/front-desk.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed); the English gained its role path, first day, every day and who to ask on 2026-11-30 (ACA-2696), not yet in Russian (ACA-2704) |
| Start here / Choose your role: Working in finance | `start/choose-your-role/finance.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed); the English gained its role path, first day, every day and who to ask on 2026-11-30 (ACA-2696), not yet in Russian (ACA-2704) |
| Start here / Choose your role: Working as medical staff | `start/choose-your-role/medical.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed); the English gained its role path, first day, every day and who to ask on 2026-11-30 (ACA-2696), not yet in Russian (ACA-2704) |
| Start here / Choose your role: Working as a coach | `start/choose-your-role/coach.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed); the English gained its role path, first day, every day and who to ask on 2026-11-30 (ACA-2696), not yet in Russian (ACA-2704) |
| Start here / Choose your role: Using the app as a parent | `start/choose-your-role/parent.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed); the English gained its role path, first day, every day and who to ask on 2026-11-30 (ACA-2696), not yet in Russian (ACA-2704) |
| Start here / Choose your role: Using the app as an athlete | `start/choose-your-role/athlete.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | translated (2026-11-25, ui-sites-help, from the landing branch's earlier English draft; re-check against the English, native review owed); the English gained its role path, first day, every day and who to ask on 2026-11-30 (ACA-2696), not yet in Russian (ACA-2704) |
| Start here / Choose your role: Working as an Academorix operator | `start/choose-your-role/operator.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Choose your role: Working as an authority official | `start/choose-your-role/authority.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Academorix / Settings and roles: Roles and what each can do | `academorix/settings-and-roles/roles.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Academorix / Settings and roles: Give, change and remove access | `academorix/settings-and-roles/give-access.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Settings and roles: Check what someone can do | `academorix/settings-and-roles/explain-access.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Settings and roles: Create a custom role | `academorix/settings-and-roles/custom-roles.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Settings and roles: Read the audit log | `academorix/settings-and-roles/audit-log.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Start here / Sign in: Signing in and security | `start/sign-in/sign-in-and-security.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Your account: Switch academy or profile | `start/your-account/switch-academy-or-profile.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Your account: Your profile and settings | `start/your-account/your-profile-and-settings.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Your account: Change your language | `start/your-account/change-your-language.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Start here / Your account: Delete your account | `start/your-account/delete-your-account.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Academorix / Academy setup: Finish setting up and go live | `academorix/set-up/go-live.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Academy setup: Send what Academorix asks for | `academorix/set-up/requirements.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Academy setup: Branches and regions | `academorix/set-up/structure.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / Academy setup: Seasons, age groups and teams | `academorix/set-up/seasons-and-teams.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / Academy setup: Create a team | `academorix/set-up/create-a-team.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Academy setup: Sports and terminology | `academorix/set-up/sports-and-terminology.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / Settings and roles: Settings and branding | `academorix/settings-and-roles/settings.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / Academy setup: Facilities and hires | `academorix/set-up/facilities-and-hires.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Academorix / People: Athletes | `academorix/people/athletes.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / People: Register an athlete | `academorix/people/register-an-athlete.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / People: Import athletes from a spreadsheet | `academorix/people/import-athletes.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / People: Suspend, archive or reactivate an athlete | `academorix/people/change-athlete-status.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Enrolment: Registrations and trials | `academorix/enrolment/registrations.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / People: Families and guardians | `academorix/people/families.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / People: Link a guardian and chase invites | `academorix/people/link-a-guardian.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / People: Staff, invitations and credentials | `academorix/people/staff-and-credentials.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / People: Invite staff and coaches | `academorix/people/invite-staff.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Communication: Announcements and messages | `academorix/communication/announcements-and-messages.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Academorix / Development: Progress, goals and awards | `academorix/development/progress-goals-and-awards.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Academorix / Marketing: Leads and marketing | `academorix/marketing/leads-and-marketing.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Community / Feed: Community | `community/feed/community.mdx` | translated (2026-11-20, from the product's own help catalogue and the community spec, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / Schedule: Scheduling sessions | `academorix/schedule/sessions.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / Schedule: Create sessions | `academorix/schedule/create-sessions.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Schedule: Move or cancel a session | `academorix/schedule/move-or-cancel.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Schedule: Add sessions to your calendar | `academorix/schedule/calendar-sync.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Attendance: Taking attendance | `academorix/attendance/registers.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation |
| Academorix / Attendance: Take a register | `academorix/attendance/take-a-register.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Attendance: Confirm or send back a register | `academorix/attendance/confirm-a-register.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| Academorix / Attendance: Correct a mark | `academorix/attendance/correct-a-mark.mdx` | translated (2026-11-30, written first-hand in Modern Standard Arabic by the assistant from the English of 30 Nov, ACA-2699; a native Arabic reader signs it off) | needs native translation (ACA-2704) |
| App / Get the app: Finish your child's checklist | `app/get-the-app/family-checklist.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Pay an invoice in the app | `app/family/pay-an-invoice.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Save a card and turn on autopay | `app/family/payment-methods.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Ask for a refund | `app/family/ask-for-a-refund.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Choose who can collect your child | `app/family/pickup-people.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Follow your child's session | `app/family/live-tracker.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Keep your child's medical card up to date | `app/family/medical-card.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Give or withdraw a consent | `app/family/consents.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: See who viewed your child's data | `app/family/who-viewed.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Sign a form or upload a document | `app/family/documents.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Sign off an incident report | `app/family/sign-off-an-incident.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Family: Share your child's record with another academy | `app/family/academorix-id.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Athlete: Set a goal and track it | `app/athlete/set-a-goal.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Coach: Run a session safely from the app | `app/coach/session-safety.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Coach: Work the front desk from the app | `app/coach/desk-in-the-app.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Coach: Decide requests from the app | `app/coach/decide-in-the-app.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Coach: Claim back an expense | `app/coach/submit-an-expense.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Notifications: Set quiet hours, a daily digest or a pause | `app/notifications/quiet-hours-and-digest.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| App / Troubleshooting: My payment didn't go through | `app/troubleshooting/payment-problems.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Check athletes in at reception | `desk/reception/check-in-at-reception.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Release a child at pickup | `desk/reception/release-at-pickup.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Set up the check-in station | `desk/reception/check-in-station.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Log a visitor or sell a day pass | `desk/reception/visitors-and-day-passes.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Run the till and take payments at the desk | `desk/reception/desk-payments.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Decide approvals | `desk/reception/approvals.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Use the desktop app | `desk/reception/desktop-app.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Overview: Keep an athlete's medical profile | `care/overview/medical-profiles.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Overview: Track staff credentials | `care/overview/staff-credentials.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Overview: Verify family documents | `care/overview/verify-documents.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Overview: Collect e-signatures on forms | `care/overview/collect-signatures.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Incidents: Report an incident | `care/incidents/report-an-incident.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Incidents: Follow a return-to-play plan | `care/incidents/return-to-play.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Incidents: Record an injury and clear an athlete | `care/incidents/injuries-and-clearances.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Incidents: Send an emergency alert and run the roll-call | `care/incidents/emergency-alerts.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Safeguarding: Work a safeguarding case | `care/safeguarding/work-a-case.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Consents: Check which consents are missing | `care/consents/consent-report.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Care / Consents: Read the access log | `care/consents/read-the-access-log.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Invoices: Issue a one-off invoice | `pay/invoices/issue-an-invoice.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Invoices: Send a reminder or void an invoice | `pay/invoices/remind-or-void.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Invoices: Split an invoice into instalments | `pay/invoices/payment-plans.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Taking payments: Record a payment | `pay/taking-payments/record-a-payment.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Taking payments: Set up card payments and payouts | `pay/taking-payments/set-up-academorix-pay.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Refunds: Issue a refund | `pay/refunds/issue-a-refund.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Refunds: Approve a refund | `pay/refunds/approve-a-refund.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Pay / Memberships: Pause, freeze, change or cancel a membership | `pay/memberships/change-a-membership.mdx` | needs native translation (ACA-2699) | needs native translation (ACA-2704) |
| Desk / Reception: Check-in, pickup and ratios | `desk/reception/check-in-and-pickup.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Academorix / Schedule: Bookings and session credits | `academorix/schedule/bookings-and-credits.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Competitions / Fixtures: Competitions and matches | `competitions/fixtures/competitions-and-matches.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Academorix / Reports: Reports and exports | `academorix/reports/reports-and-exports.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Studio / Boards: Boards, drills and curricula | `studio/boards/boards-drills-and-curricula.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Pay / Invoices: Invoices and payment plans | `pay/invoices/invoices.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Pay / Taking payments: Taking payments | `pay/taking-payments/taking-payments.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Pay / Refunds: Refunds and wallet credit | `pay/refunds/refunds.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Pay / Memberships: Memberships and pricing | `pay/memberships/memberships-and-pricing.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Shop / Orders: Orders, discounts and returns | `shop/orders/orders-discounts-and-returns.mdx` | translated (2026-11-20, from the product's own help catalogue, Arabic reviewed there; Qossai reviews the wording) | needs native translation |
| Care / Overview: What staff can and can't see | `care/overview/who-can-see-what.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Care / Safeguarding: Raising a safeguarding concern | `care/safeguarding/raising-a-concern.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Care / Incidents: Incidents and emergencies | `care/incidents/incidents-and-emergencies.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Care / Consents: Consents and the access log | `care/consents/consents-and-access-log.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| App / Get the app: Getting the app | `app/get-the-app/getting-the-app.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| App / Family: The app for families | `app/family/families.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| App / Coach: The app for coaches and staff | `app/coach/coaches.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| App / Athlete: The app for athletes | `app/athlete/athletes.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| App / Notifications: Notifications and preferences | `app/notifications/notifications.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Privacy and data: Where your data is stored | `start/privacy/where-data-is-stored.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Privacy and data: AI features and your data | `start/privacy/ai.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Privacy and data: Exporting or deleting your data | `start/privacy/your-data.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Privacy and data: Cookies and analytics choices | `start/privacy/cookies-and-analytics.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Troubleshooting: Problems signing in | `start/troubleshooting/signing-in.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Troubleshooting: Messages not arriving | `start/troubleshooting/messages-not-arriving.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Troubleshooting: A page or record is missing | `start/troubleshooting/missing-pages-or-data.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| App / Troubleshooting: App updates and working offline | `app/troubleshooting/app-problems.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Contact support: Letting support see your account | `start/contact-support/support-access.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Start here / Contact support: Contacting support | `start/contact-support/contact-support.mdx` | translated (2026-11-20, drafted by the assistant; Qossai reviews the wording) | needs native translation |
| Developers / Get started: API reference | `developers/get-started/introduction.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / API keys: List API keys | `developers/api-keys/list-api-keys.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / API keys: Create an API key | `developers/api-keys/create-api-key.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / API keys: Revoke an API key | `developers/api-keys/revoke-api-key.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / API keys: Rotate an API key | `developers/api-keys/rotate-api-key.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / API keys: ApiKey | `developers/api-keys/api-key-object.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: List event types | `developers/webhooks/catalog.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: List deliveries | `developers/webhooks/list-deliveries.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: List endpoints | `developers/webhooks/list-endpoints.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: Create an endpoint | `developers/webhooks/create-endpoint.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: Replay a delivery | `developers/webhooks/replay-delivery.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: Rotate the signing secret | `developers/webhooks/rotate-secret.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: Send a test event | `developers/webhooks/send-test.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: Update an endpoint | `developers/webhooks/update-endpoint.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Webhooks: WebhookDelivery | `developers/webhooks/webhook-delivery-object.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Events: athlete.registered | `developers/events/athlete-registered.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Events: invoice.issued | `developers/events/invoice-issued.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Events: invoice.paid | `developers/events/invoice-paid.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Events: invoice.voided | `developers/events/invoice-voided.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Events: attendance.submitted | `developers/events/attendance-submitted.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Events: webhook.test | `developers/events/webhook-test.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / MCP and AI agents: MCP server | `developers/mcp/mcp-server.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
| Developers / Changelog: Changelog | `developers/changelog/api-changes.mdx` | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) | translated (2026-11-29, generated from lib/developers-copy.ts, written for this site; native review owed) |
