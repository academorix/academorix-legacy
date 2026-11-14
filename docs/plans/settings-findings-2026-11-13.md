# Settings findings

Source: `origin/integrate/launch` at `8f40e427f`, read 2026-11-13. The inventory is in `settings-inventory-2026-11-13.md` (371 rows: 288 registry keys and 83 settings that are not registry keys).

## Counts

| Kind | Findings |
| --- | --- |
| (a) Duplicates: one thing settable in two places, or two keys for one idea | 21 |
| (b) Confusing names: two labels for one thing, one label for two things, mixed words | 20 |
| (c) Orphans: keys with no screen, screens with no key (56 keys have no editor) | 10 |
| (d) Wrong level or wrong page | 9 |
| **Total** | **60** |

Each finding ends with one resolution: what to keep, the name from now on, and where it lives. "Home" names are the pages in `settings-inventory-2026-11-13.md` part A.

## (a) Duplicates (21)

| # | Today | Resolution |
| --- | --- | --- |
| D1 | **Reporting currency** is stored twice: the tenant record (`tenant.reportingCurrency`, edited on Academy profile and in onboarding) and the key `reporting.currency` (edited on Membership defaults through commerce settings). | Keep the key `reporting.currency`. One row, "Reporting currency", in Money: Tax and currency. Academy profile shows it read only with a link. Tenancy reads the key. |
| D2 | **Currency** has four names: `currency.default` (Sales), `facilities.currency` ("Hire currency"), the region's currency (General, read only) and reporting currency. | Keep `currency.default` as "Currency" (per branch). Retire `facilities.currency`: hires use the branch currency. Region shows "Suggested by the region". Reporting currency stays a separate, clearly named row (D1). |
| D3 | **Time zone** has four homes: `calendar.timeZone` ("Academy time zone", Schedule), `marketing.timezone` ("Sending time zone"), the region's time zone (General, read only), `locale.timezone` (the person; default "academy"). | Keep `calendar.timeZone` as "Academy time zone" in General: Academy basics. Retire `marketing.timezone` (marketing sends in the academy time zone). The person's row is "Your time zone" with the first choice "Same as the academy". |
| D4 | **Email sender** is set twice: `branding.email.fromName` / `branding.email.replyTo` (Branding) and `marketing.emailFromName` / `marketing.emailReplyTo` (Marketing settings). | Keep the branding pair in Branding: Email. Marketing shows "Uses the academy sender" and no fields. Retire the two marketing keys after copying any value that differs. |
| D5 | **Quiet hours** exist twice: `notifications.quietHours` (academy default and person) and `marketing.quietHours` (campaigns). | One row "Quiet hours" in Messages: Notification defaults. Campaigns obey it. Retire `marketing.quietHours`. |
| D6 | **Document number prefixes** are edited on two screens: the "ID formats" card on General and the Numbering group on Sales and invoicing (`invoicing.numbering.*`). | Keep one editor in Money: Invoices and numbering. Remove the card from General. |
| D7 | **Email branding** is edited on two pages: `/settings/branding` (email group) and `/settings/branding/email`. Same 7 keys. | One tab, Branding: Email. The other address redirects to it. |
| D8 | **Personal appearance** is edited in two places: the Preferences drawer and `/settings/appearance` with the level set to "Me". Same user keys. | Your settings: Appearance only. The academy window never shows a "Me" level. |
| D9 | **Academy defaults for member settings** are edited in two places: `/settings/appearance` at the academy level and `/settings/member-defaults`. | Keep one page, General: Member defaults, renamed "What members start with". Appearance and language leaves Academy settings. |
| D10 | **Booking rules** live in two stores: 8 registry keys (`booking.cancelWindowHours`, `booking.holdMinutes`, `credits.expiryDays`, `extras.mode`, `payg.unpaid`, `payg.mode`, `credits.excusedMakeUp`, `funding.parentOverride`) and the terms of each booking policy version. Private sessions add a third cancel rule (`privateSessions.cancelHoursBefore`). | One page, Money: Booking rules. The keys are the draft, a published version is the record. The private-session row offers "Same as bookings" or its own hours. |
| D11 | **Old Sales values**: 5 values saved by the old Invoicing, Payments and Memberships pages (`showTaxNumber`, `zatca`, `methods`, `siblingPct`, `proration`) still sit in the bags beside the registry keys that replaced them. | Keep the registry keys. Delete the 5 bag values once the owner dismisses the "Review your old saved values" notice, or 30 days after the pilot starts. |
| D12 | **Refund policy** is written twice: `documents.policies.refund` (text on PDFs, Sales) and the versioned Refund policy on the Policies page. | Keep the versioned policy. The PDF prints the published version. Retire `documents.policies.refund`. |
| D13 | **Notification defaults** exist as a dead coded page (5 fields: session push, session email, payment push, payment email, reminder hours; 5 template rows) and as the real page. | Delete the `notifications` entry in `specs.tsx` and the bag `pages.notifications`. |
| D14 | **Calendar** exists three ways: a dead coded page (2 feed switches), the Calendar sync page, and the "Google Calendar / Outlook" connector on Integrations. | Academy part: Integrations, one connector row. Personal connection and feeds: Your settings, Apps and devices. Delete the `calendar` entry in `specs.tsx`. |
| D15 | **Taking card payments** is reached three ways: `/settings/payments`, the hidden `/settings/pay`, and the Stripe connector on Integrations. | One page, Money: Taking payments. Integrations lists Stripe as a row that opens it. |
| D16 | **SMS provider** is reached from Integrations and from Marketing; its 2 credential keys are filed under a registry page called "messaging". | One place, Integrations: SMS provider. Marketing links to it. |
| D17 | **Business entities** are edited from Account (`/settings/organization`) and from Invoicing and tax. | One editor, Money: Tax and currency, group "Legal entities". The organization page lists them with a link. |
| D18 | **Branch name, address and city** are edited on General and in the branch drawer (Academy, Branches). | Keep the branch drawer. Settings shows the branch read only with "Edit branch". |
| D19 | **Low balance** is set twice: "Low-balance alert" on Payer wallets (a bag value nothing reads) and `credits.lowBalanceAt` ("Low sessions reminder", no screen). | Keep the key, shown once as "Remind when sessions left are" in Money: Booking rules. Drop the bag field. |
| D20 | **Default language** has three half-homes: the Languages page (bag, nothing reads it), the website's default locale, and `appearance.locale` (person only, so the academy cannot set a default). | Make `appearance.locale` writable at the academy level as the default for new members. "Languages offered" becomes one row in General. The website keeps "Site language". Drop the bag. |
| D21 | **Idle locks** are three timers with near-identical labels: `frontDesk.kiosk.autoSignOutMinutes` ("Kiosk sign-out after"), `frontDesk.sharedDesk.idleRelockMinutes` ("Lock when idle after") and the desktop check-in station timeout (device only). | One row "Lock the desk after" (per branch, lockable) for kiosk and shared desk. The desktop station reads it and stops keeping its own. |

## (b) Confusing names (20)

| # | Today | From now |
| --- | --- | --- |
| N1 | "Integrations & API", "Integrations", "connectors", and a page called "Apps" that means "Get the apps". API keys are on the Staff page. | **Integrations** for services the academy connects (API keys and webhooks included). **Get the apps** for the phone and desktop apps. The word "Apps" alone goes. |
| N2 | "Notifications" (registry), "Notification defaults" (catalogue), "My notifications", "Notification settings" (mobile), and "Messages" used for chat. | Academy page **Messages** with four groups: Notification defaults, Chat rules, Marketing, Community. Personal page **Notifications**. |
| N3 | "Appearance & language" (academy and me), "Preferences", "Theme and colours", "Console and app" (branding), "Appearance" (mobile). | **Branding** is how the academy looks to everyone. **Appearance** is how it looks to you. "Preferences" and "Console and app" go. |
| N4 | "Security" names the academy's rules and the person's own sign-in; mobile says "Security & privacy" and "Sign-in and security". | Academy: **Sign-in rules** (a group in Roles and permissions). Person: **Sign-in and security**, on every surface. |
| N5 | The same page is "Staff & access" in the list and "Users & access" as its title. | **Roles and permissions**. |
| N6 | "Payer wallets", "Wallets", "Merchant wallet", the app's wallet screen, and "wallets" meaning Apple Pay and Google Pay. | **Family wallet** (a payer's balance), **Payout balance** (the academy's money waiting for payout), **Apple Pay and Google Pay** by name. |
| N7 | "Invoicing & tax", "Sales & invoicing" with a Tax group, "VAT status", "tax number". | One group **Tax and currency** in Money. Always "VAT number" for the number. |
| N8 | "Billing" means paying Academorix in "Plan & billing" and charging families in "Sales and billing"; `billing.*` keys mix both. | **Billing** only for what the academy pays Academorix. Charging families is **Invoices** and **Memberships**. |
| N9 | Two "dunning" settings: `payments.dunning.policy` (families who owe the academy) and `billing.dunning.*` (academies who owe Academorix). | **Overdue reminders** (academy, Money). **Unpaid academies** (Ops, Plans and prices). The word "dunning" never reaches a screen. |
| N10 | "Web address & domains", "workspace address", "slug", "custom domain", "Website". | Group **Web address** in Branding with two rows: **Academorix address** and **Your own domain**. |
| N11 | "Languages" (page), "Appearance & language", "Language and region" (mobile), "Digits". | Academy: **Languages offered**. Person: **Language and formats** (language, digits, dates, time, calendar, week start). |
| N12 | "Account" is the company page in Settings, the person's menu in the shell and a section in the mobile app. | **Organization** for the company. **Your settings** for the person. |
| N13 | The level picker says "Academy", "Me", "Platform"; pages say "scope", "level", "node", "Structure", "Organisations & branches". | Screens say only **Platform**, **Academy**, **Branch**, **You**, **This device**. |
| N14 | "Policies" (legal texts), "Booking policies", "Pickup policy", "consents policy", "Minimum app versions" (key: release policy). | **Legal texts**, **Booking rules**, **Pickup rules**. |
| N15 | "General" is the branch contact page and also a registry page of 38 unrelated keys (attendance, coaching, calendar, chat, avatars, units, 17 storage bags). | Split by content into Academy basics, Sessions and attendance, Chat rules. No registry page is called general. |
| N16 | Key prefixes that mislead: `reception.*` beside `frontDesk.*`; `marketing.referral*` on the Referrals page; `emails.finance.*` beside `branding.email.*`; `minor.*` under privacy; `console.*`, `ui.*`, `appearance.*`, `locale.*` for one person's choices. | Rename at the next settings migration with aliases: `frontDesk.checkin.requireCode`, `referrals.*`, `branding.email.finance.*`. Labels change now, keys later. |
| N17 | "Member defaults" and "Membership defaults" are different pages. | **What members start with** and **Membership rules**. |
| N18 | Nine phrases for where a value comes from: "Inherited from", "Overridden", "Locked by", "Held at", "Locked for lower levels", "Set on this scope", "Set by your academy", "always on", "Changed by Academorix support only". | Four: **Set by your academy**, **Set by Academorix**, **Applies to all N branches**, **Different here**. |
| N19 | "Daily summary time", "Weekly digest day", "RSVP summary", "Delivery: instant or digest". | **Daily summary** and **Weekly summary**. "Digest" goes. |
| N20 | Ops "Flags and limits" holds modules, capability flags and plan limits; "Announcements" sets the platform status. | **Modules and flags**, **Plans and prices**, **Status and releases**. |

## (c) Orphans (10)

| # | Today | Resolution |
| --- | --- | --- |
| O1 | **46 keys have no screen** (API only). 18 are operator keys with no Ops page: the 8 support keys (`support.chat.provider`, `support.chat.mobile`, Intercom and Chatwoot ids, help centre address, mailbox), 3 purge switches, 2 data-export limits, 2 unpaid-academy day counts, `domains.connect.providers`, `policies.starterTemplates`, `minor.messaging.guardianCopy`. 28 are academy keys: 3 credit caps, 4 retention periods, 3 resident pricing, 3 weekly digest, 2 private sessions, 2 payroll (WPS), 2 minors, `support.chat.enabled`, `booking.funding`, `booking.waitlist.offerMinutes`, `pricing.sibling.payg`, `credits.lowBalanceAt`, `revenue.recognition`, `payments.autopay.allowed`, `frontDesk.pickup.lateAlertMinutes`, `reception.checkin.requireCode`. | Give each the home in `settings-inventory-2026-11-13.md`. Ops gets three new pages (Support and help, Data and safety, Academy defaults). The academy keys appear through the framework once their group is routed. |
| O2 | **10 front desk keys are read but have no editor**: kiosk sign-out, till difference, offline pickup text, 7 shared-desk keys. | Academy: Sessions and front desk, group Front desk, per branch. |
| O3 | **4 pages save values nothing reads** (10 fields): Seasons defaults (2), Payer wallets (3), Documents and consents (3), Languages (2). | Wire or remove before the pilot. Recommended: remove Payer wallets and Languages now; keep Seasons and Documents only if registration reads them. |
| O4 | **5 dead entries in `specs.tsx`**: `notifications`, `calendar`, `billing`, `invoicing`, `memberships` (their routes go to other components or redirect). | Delete them. |
| O5 | **11 of the 17 `pages.*` storage keys hold nothing a page writes today** (billing, calendar, domains, invoicing, locations, memberships, notifications, payments, policies, privacy, website). They are listed in the registry as settings. | Retire all 17 once O3 is done; until then keep them out of search and out of the map. |
| O6 | **Retention rows on Data and privacy are text**, while the 4 retention keys are not shown. | Replace the text with the 4 keys (Data and privacy: Retention), with the legal minimum shown as the floor. |
| O7 | **Ops "Prices" and the plan limits have no control**: they are authored in code. | Keep read only, and say so on the page: "Changed by a release". |
| O8 | **A label with no page**: `settings.item.billing` ("Billing"). **Two pages with no list entry**: `/settings/pay`, `/settings/workflows`. | Drop the label. `/settings/pay` becomes Money: Taking payments; workflow runs move to Activity. |
| O9 | **Security promises "SSO, passkeys"**; the page has neither (6 policy keys and sign-in history). | New description: "Password, two-step sign-in and session rules for staff." |
| O10 | **7 keys are state, not settings** (`dashboard.layouts`, `tables.layouts`, `tours.seen`, `ui.dismissals`, 2 dismissed flags, `tables.sharedViews`) but carry labels and appear in the registry. | One row "Remembered for you" with "Reset" in Your settings: Apps and devices. Never shown as separate rows. |

## (d) Wrong level or wrong page (9)

| # | Today | Resolution |
| --- | --- | --- |
| W1 | **Sales and invoicing is filed at academy level but follows the branch picked** (22 of its 27 keys take a branch value). | Mark the page "Per branch" and show "Applies to all N branches" at the top. |
| W2 | **Calendar sync is a person's connection** listed under the academy's per-branch settings. | Your settings: Apps and devices. |
| W3 | **Languages, Documents and consents, Payer wallets and Seasons defaults are saved per branch** with no inheritance (a bag per scope). They read as academy rules. | Academy level with an optional branch value, through the framework. |
| W4 | **"Copy guardians on messages with children"** is an operator-only key but reads like an academy switch. | Show it to academies as a locked row: "Always on. Set by Academorix." |
| W5 | **Delivery (instant or daily) and the daily summary time are person-only keys**, yet the academy page offers defaults for them. | Add the academy level to both keys so the default is a real stored value. |
| W6 | **Language is person-only**; the academy cannot choose what new members start with (D20). | Add the academy level. |
| W7 | **Five things sit on the wrong page**: community moderation (12 keys) under Data and privacy; referrals under Money with `marketing.*` keys; legal texts under Money; API keys under Staff; shot-map retention under General. | Community: Messages. Referrals stay in Money, keys renamed. Legal texts: Data and privacy. API keys: Integrations. Shot-map retention: Data and privacy. |
| W8 | **Organization is not a settings level.** The registry has platform, plan, academy, branch and person. An organization holds members, legal entities and its academies only; inside an academy "organization" is also a branch level. | Say so on the levels board. Do not add a level before the pilot. After it, brand and sign-in rules are the first candidates. |
| W9 | **`support.chat.enabled` can be set by an academy but has no page**, while the provider behind it is operator-only with no page either. | Academy: General, Help and support, one switch. Ops: Support and help. |

## Not verified

- The "no screen" list (O1, O2) was built from the pages the console routes through the settings framework plus a name search across `apps/console`, `apps/operator` and `apps/mobile`. A key edited through a module endpoint under a different field name could be missed. `finance.expenses.*` and the booking-policy keys were found that way.
- D10: whether publishing a booking policy version writes the 8 registry keys or only reads them was not traced in the service.
- O3: "nothing reads" means no reference to the field names outside `specs.tsx` in `apps`, `services` and `packages` (one seed file mentions the season cut-off). Server code that reads the bag as a whole was not ruled out.
- W5: the academy page shows delivery and summary-time defaults; where it stores them (the keys are declared person-only) was not traced.
- The mobile screens were read from `apps/mobile/app/settings.tsx`, `lib/settings-ia.ts` and `components/settings`; the notification, consent and contact-preferences screens were not opened line by line.
- Whether the device's own language is used before sign-in was not checked. The device does keep a copy of language and theme for the first paint.
- Three parallel readers planned for the console, mobile and Ops could not run (usage limit), so this is one reader's pass.
