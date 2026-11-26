# Academorix settings inventory

Source: `origin/integrate/launch` at `8f40e427f` (read 2026-11-13). Built by `src/build.py` from the settings registry dump (`src/defs2.json`, taken by importing `services/platform/settings/definitions.ts`), the flag catalogue (`src/flags.json`, from `packages/academorix/api/src/flags.ts`) and a hand list of everything that is a setting but not a registry key.

## Counts

| What | Count |
| --- | --- |
| Registry keys (spec 049 settings framework, 20 definition files) | 288 |
| Settings that are not registry keys (entity records, bags, consents, device state, Ops actions) | 83 |
| **Inventory rows in total** | **371** |
| Capability flags in `flags.ts` (part C; one inventory row, `o.flags.capabilities`) | 35 |
| Module flags in `flags.ts` (the same 50 as registry keys `modules.*`, counted once) | 50 |
| Plans with limits (part D) | 4 |
| Console settings registry items (`registry.ts`) | 35 |

Registry keys by the levels they can be written at:

| Levels | Keys |
| --- | --- |
| academy | 118 |
| academy > branch | 50 |
| operator > academy > user | 50 |
| user | 31 |
| operator | 20 |
| academy > user | 10 |
| operator > academy | 9 |

Keys a branch can override: 50. Keys an upper level can lock: 18. Keys with the mobile surface: 41. Stricter-only keys: 7. Secrets: 3. Operator-flagged keys: 92 (72 truly operator only, 20 written only through their module's own endpoint).

Registry keys by where they are shown today:

| Shown today | Keys |
| --- | --- |
| On a screen someone can edit | 208 |
| Nowhere (settable only through the API) | 46 |
| Read on a screen but no editor found | 10 |
| No row by design (state the app keeps for a person or a table) | 7 |
| Not a setting (the 17 `pages.*` storage bags behind coded pages) | 17 |

Home from now on (every row has exactly one):

| Place | Registry keys | Other rows | Total |
| --- | --- | --- | --- |
| Ops | 72 | 13 | 85 |
| Academy | 175 | 48 | 223 |
| You | 31 | 15 | 46 |
| Mobile | 10 | 7 | 17 |
| Total | 288 | 83 | 371 |

## Part A. Every row, by its home from now on

Scope words: operator (platform), organization (account), academy (tenant), branch (scope node), user, device. `a > b` means the value can be written at each level and the most specific one wins.

### Academy settings (223 rows)

#### Academy: Roles and permissions (10)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `security.password.minLength` | Minimum password length | Sign-in rules | operator > academy | operator sets the platform default; owner / admin (settings.tenant.edit) | Console: /settings/security | `8` | a lower level can only be stricter |
| `security.password.breachCheck` | Block breached passwords | Sign-in rules | operator > academy | operator sets the platform default; owner / admin (settings.tenant.edit) | Console: /settings/security | `true` | a lower level can only be stricter |
| `security.factor.requireFor` | Require two-step sign-in for | Sign-in rules | operator > academy | operator sets the platform default; owner / admin (settings.tenant.edit) | Console: /settings/security | `["owner", "admin", "finance", "front_desk"]` | a lower level can only be stricter |
| `security.factor.graceDays` | Days to set it up | Sign-in rules | operator > academy | operator sets the platform default; owner / admin (settings.tenant.edit) | Console: /settings/security | `14` | a lower level can only be stricter |
| `security.session.maxAgeHours` | Sign people out after | Sign-in rules | operator > academy | operator sets the platform default; owner / admin (settings.tenant.edit) | Console: /settings/security | `720` | a lower level can only be stricter |
| `security.staff.requireVerifiedIdentity` | Staff need a verified identity | Sign-in rules | operator > academy | operator sets the platform default; owner / admin (settings.tenant.edit) | Console: /settings/security | `false` | a lower level can only be stricter |
| `minor.ownLogin.minAge` | Own login from age | Sign-in rules | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `13` |  |
| `x.users.grants` | Staff grants (role at a scope, dates) | People and roles | academy > branch | users.manage | Console: /settings/users |  | stored in iam grants |
| `x.users.customRoles` | Custom roles | People and roles | academy | owner / admin | Console: /settings/users |  | stored in iam custom roles |
| `x.users.invites` | Staff invites | People and roles | academy | users.manage | Console: /settings/users/invite, People, Staff |  | stored in identity invites |

#### Academy: General (15)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `tables.sharedViews` | Shared table views | Shared views | academy | owner / admin (settings.tenant.edit) | No row (saved from a table's view menu) | `{"v": 1, "tables": {}}` |  |
| `units.system` | Measurement units | Academy basics | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `"metric"` |  |
| `support.chat.enabled` | Support chat | Help and support | operator > academy | operator sets the platform default; owner / admin (settings.tenant.edit) | NOWHERE (API only) | `false` |  |
| `avatars.seasonal.enabled` | Seasonal avatar themes | Academy basics | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `true` |  |
| `avatars.seasonal.themes` | Themes that apply | Academy basics | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `["new-year", "national-day", "season-kickoff"]` |  |
| `avatars.seasonal.anniversary` | Founding day | Academy basics | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `""` |  |
| `calendar.timeZone` | Academy time zone | Academy basics | academy | staff with events.manage | Console: Schedule, calendar settings | `"Asia/Dubai"` | hand-written editor: calendar |
| `x.account.name` | Account name | Organization | organization | organization owner / admin | Console: /settings/organization |  | stored in tenancy account |
| `x.account.academies` | Academies in this account (add an academy) | Organization | organization | organization owner | Console: /settings/organization |  | stored in tenancy |
| `x.profile.name` | Academy name | Academy basics | academy | owner / admin | Console: /settings/profile; also branding short name |  | stored in tenant record |
| `x.profile.businessType` | Business type | Academy basics | academy | owner / admin | Console: /settings/profile |  | stored in tenant record |
| `x.forms` | Registration and enrolment forms (versioned) | Forms | academy | owner / admin | Console: /settings/forms |  | stored in forms service |
| `x.general.contact` | Organization contact (email, phone) | Organization | organization | scope-settings edit | Console: /settings/general |  | stored in bag pages.general; a branch shows it read only |
| `x.languages` | Languages offered and default language (2 fields) | Academy basics | branch | scope-settings edit | Console: /settings/languages |  | stored in bag pages.languages; no reader found; the website has its own default locale |
| `x.memberDefaults.lock` | Lock a member setting (the enforced flag on a value) | Member defaults | academy | owner / admin | Console: /settings/member-defaults |  | stored in settings service; a property of 18 lockable keys |

#### Academy: Storage to retire (17)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `pages.billing` | Saved values: Billing | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/billing | `{}` | hand-written editor: settings-pages |
| `pages.calendar` | Saved values: Calendar | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/calendar | `{}` | hand-written editor: settings-pages |
| `pages.documents` | Saved values: Documents | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/documents | `{}` | hand-written editor: settings-pages |
| `pages.domains` | Saved values: Domains | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/domains | `{}` | hand-written editor: settings-pages |
| `pages.general` | Saved values: General | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/general | `{}` | hand-written editor: settings-pages |
| `pages.invoicing` | Saved values: Invoicing | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/invoicing | `{}` | hand-written editor: settings-pages |
| `pages.languages` | Saved values: Languages | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/languages | `{}` | hand-written editor: settings-pages |
| `pages.locations` | Saved values: Locations | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/locations | `{}` | hand-written editor: settings-pages |
| `pages.memberships` | Saved values: Memberships | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/memberships | `{}` | hand-written editor: settings-pages |
| `pages.notifications` | Saved values: Notifications | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/notifications | `{}` | hand-written editor: settings-pages |
| `pages.payments` | Saved values: Payments | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/payments | `{}` | hand-written editor: settings-pages |
| `pages.policies` | Saved values: Policies | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/policies | `{}` | hand-written editor: settings-pages |
| `pages.privacy` | Saved values: Privacy | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/privacy | `{}` | hand-written editor: settings-pages |
| `pages.profile` | Saved values: Academy profile | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/profile | `{}` | hand-written editor: settings-pages |
| `pages.seasons` | Saved values: Seasons | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/seasons | `{}` | hand-written editor: settings-pages |
| `pages.wallets` | Saved values: Wallets | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/wallets | `{}` | hand-written editor: settings-pages |
| `pages.website` | Saved values: Website | Saved page values | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Not a setting: the storage behind the coded page /settings/website | `{}` | hand-written editor: settings-pages |

#### Academy: Branding (14)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `branding.email.fromName` | Email sender name | Email | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding and /settings/branding/email | `""` |  |
| `branding.email.replyTo` | Email reply-to address | Email | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding and /settings/branding/email | `""` | pii |
| `branding.email.address` | Address in email footer | Email | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding and /settings/branding/email | `""` |  |
| `branding.email.phone` | Phone in email footer | Email | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding and /settings/branding/email | `""` |  |
| `branding.email.contactEmail` | Contact email in email footer | Email | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding and /settings/branding/email | `""` |  |
| `branding.email.website` | Website in email footer | Email | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding and /settings/branding/email | `""` |  |
| `branding.email.socials` | Social links in email footer | Email | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding and /settings/branding/email | `""` |  |
| `branding.shortName` | Short name | Name on messages | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding | `""` |  |
| `branding.push.academyName` | Academy name on notifications | Name on messages | academy | owner / admin (settings.tenant.edit) | Console: /settings/branding | `true` |  |
| `branding.theme` | Academy theme | Theme | academy | Operator only | Console: /settings/branding (editor) | `null` | hand-written editor: branding |
| `branding.themeDraft` | Staged brand for the website | Theme | academy | Operator only | Console: /settings/website (editor) | `null` | hand-written editor: website |
| `x.domains.slug` | Workspace address (slug) | Web address and domains | academy | owner | Console: /settings/domains |  | stored in tenancy slug |
| `x.domains.custom` | Custom domains (hostname, purpose, DNS check) | Web address and domains | academy | owner | Console: /settings/domains; link from Website |  | stored in tenancy custom domains |
| `x.website` | Website pages, menus, SEO, default locale | Website | academy | owner / admin | Console: /settings/website and the Website editor |  | stored in sites |

#### Academy: Plan and billing (7)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `billing.credits.ai.academyCap` | AI credits cap for this academy | Credit caps | academy | owner (settings.billing.manage) | NOWHERE (no screen found) | `0` |  |
| `billing.credits.sms.academyCap` | SMS cap for this academy | Credit caps | academy | owner (settings.billing.manage) | NOWHERE (no screen found) | `0` |  |
| `billing.credits.whatsapp.academyCap` | WhatsApp messages cap for this academy | Credit caps | academy | owner (settings.billing.manage) | NOWHERE (no screen found) | `0` |  |
| `x.plan.choice` | Academorix plan | Plan | academy | owner (settings.billing.manage); operator can set it | Console: /settings/plan; Ops: academy page |  | stored in tenancy plan |
| `x.plan.period` | Billed monthly or yearly | Plan | academy | owner | Console: /settings/plan |  | stored in billing subscription |
| `x.plan.paymentMethod` | Payment method for the subscription | Payment method and invoices | academy | owner | Console: /settings/plan (Stripe portal) |  | stored in Stripe |
| `x.plan.aiTopUp` | AI credit top-up packs | Credit caps | academy | owner | Console: /settings/plan |  | stored in billing credits |

#### Academy: Data and privacy (10)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `retention.financial.years` | Financial records retention (years) | Retention | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `5` |  |
| `retention.safeguarding.yearsAfterClose` | Safeguarding records retention (years after a case closes) | Retention | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `7` |  |
| `retention.audit.years` | Audit log retention (years) | Retention | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `7` |  |
| `retention.ai.usageMonths` | AI usage detail | Retention | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `13` |  |
| `studio.eventMaps.retentionMonths` | Keep shot and event maps for | Retention | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `24` |  |
| `x.profile.sandbox` | Sandbox (create, copy to live) | Sandbox and closing | academy | owner | Console: /settings/profile |  | stored in tenancy sandbox; an action, not a value |
| `x.privacy.export` | Athlete data export | Exports | academy | owner / admin | Console: /settings/privacy |  | stored in action; an action, not a value |
| `x.privacy.close` | Close the academy (erase) | Sandbox and closing | academy | owner, with second factor | Console: /settings/privacy |  | stored in action; an action, not a value |
| `x.documents.required` | Required documents under 12 / 12 and over, required consents (3 fields) | Documents and consents | branch | scope-settings edit | Console: /settings/documents |  | stored in bag pages.documents; no reader found for any of the 3 values |
| `x.policies` | Policy texts: terms, refund, privacy (draft, publish, versions) | Policies | academy | owner / admin | Console: /settings/policies |  | stored in policies service; refund text also exists as documents.policies.refund |

#### Academy: Messages (32)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `marketing.emailFromName` | Email from-name | Marketing | academy | owner / admin (settings.tenant.edit) | Console: Marketing, Settings | `""` |  |
| `marketing.emailReplyTo` | Reply-to address | Marketing | academy | owner / admin (settings.tenant.edit) | Console: Marketing, Settings | `""` |  |
| `marketing.consentText` | Consent text | Marketing | academy | Academy staff with marketing.settings, only through the module's own page (generic write is closed) | Console: Marketing, Settings | `{"en": "I agree to receive news, offers and event invitat...` |  |
| `marketing.consentTextVersion` | Consent text version | Marketing | academy | Academy staff with marketing.settings, only through the module's own page (generic write is closed) | Console: Marketing, Settings | `"2026-10-v1"` |  |
| `marketing.quietHours` | Quiet hours | Marketing | academy | Academy staff with marketing.settings, only through the module's own page (generic write is closed) | Console: Marketing, Settings | `{"start": "21:00", "end": "08:00"}` |  |
| `marketing.frequencyCap` | Messages per person per channel each week | Marketing | academy | Academy staff with marketing.settings, only through the module's own page (generic write is closed) | Console: Marketing, Settings | `3` |  |
| `marketing.approvalThreshold` | Approval needed above | Marketing | academy | Academy staff with marketing.settings, only through the module's own page (generic write is closed) | Console: Marketing, Settings | `200` |  |
| `marketing.timezone` | Sending time zone | Marketing | academy | Academy staff with marketing.settings, only through the module's own page (generic write is closed) | Console: Marketing, Settings | `"Asia/Dubai"` |  |
| `minor.messaging.peers` | Messages between children | Chat rules | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `false` |  |
| `messaging.editWindowMinutes` | Edit window for messages | Chat rules | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `15` |  |
| `messaging.pushPreviews` | Message previews in notifications | Chat rules | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `true` |  |
| `messaging.linkPreviews` | Link previews in messages | Chat rules | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `false` |  |
| `community.posting.guardians` | Guardians can post | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `false` |  |
| `community.posting.athletes` | Athletes can post | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `false` |  |
| `community.minors.holdForApproval` | Hold posts and comments by under-18s for approval | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `true` |  |
| `community.minors.comments` | Under-18s can comment | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `false` |  |
| `community.preModeration` | Approve every post before it shows | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `false` |  |
| `community.reportThreshold` | Reports before an item is taken down for review | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `3` |  |
| `community.blockedWords` | Blocked words | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `""` |  |
| `community.moderationContact` | Moderation contact | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `""` |  |
| `community.keepLeaverPosts` | Keep posts from members who leave | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `false` |  |
| `community.live.replayDays` | Days a live stream replay stays | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `7` |  |
| `community.externalPublishing` | Let owners and admins share posts to social channels | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `false` |  |
| `community.externalPublishing.buffer.token` | Buffer access token | Community | academy | owner / admin (settings.tenant.edit) | Console: /settings/privacy (only while Community is on) | `not set` | secret (write only) |
| `notifications.weeklyDigest.day` | Weekly digest day | Notification defaults | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `"sun"` |  |
| `notifications.weeklyDigest.at` | Weekly digest time | Notification defaults | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `"18:00"` |  |
| `notifications.weeklyDigest.assessEveryDays` | Assessments due after | Notification defaults | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `42` |  |
| `notifications.urgentAccountIgnoresQuietHours` | Urgent account notices ignore quiet hours | Notification defaults | academy | staff with notifications.settings.edit | Console: /settings/notifications | `true` |  |
| `notifications.familyInvites.sms` | Send family invites by SMS | Notification defaults | academy | staff with notifications.settings.edit | Console: /settings/notifications | `false` |  |
| `notifications.familyInvites.whatsapp` | Send family invites by WhatsApp | Notification defaults | academy | staff with notifications.settings.edit | Console: /settings/notifications | `false` |  |
| `x.notifications.fallback` | Fallback channel order after a failed send | Notification defaults | academy | notifications.settings.edit | Console: /settings/notifications |  | stored in notification defaults |
| `x.notifications.templates` | Notification templates | Notification defaults | academy | notifications.settings.edit | Console: Notifications, Templates |  | stored in templates |

#### Academy: Money (69)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `marketing.referralsEnabled` | Programme on | Referrals | academy | owner / admin (settings.tenant.edit) | Console: /settings/referrals | `false` |  |
| `marketing.referralRewardMonths` | Free months for each side | Referrals | academy | owner / admin (settings.tenant.edit) | Console: /settings/referrals | `1` |  |
| `marketing.referralQualify` | Reward is earned when | Referrals | academy | owner / admin (settings.tenant.edit) | Console: /settings/referrals | `"first_payment"` |  |
| `invoicing.numbering.invoicePrefix` | Invoice number prefix | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"INV"` | must differ per branch |
| `invoicing.numbering.creditNotePrefix` | Credit note number prefix | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"CN"` | must differ per branch |
| `invoicing.numbering.orderPrefix` | Order number prefix | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"ORD"` | must differ per branch |
| `invoicing.numbering.receiptPrefix` | Receipt number prefix | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"RCT"` | must differ per branch |
| `invoicing.numbering.sequence` | Number series | Invoices and numbering | academy | owner / admin (settings.tenant.edit) | Console: /settings/sales-billing | `"tenant"` |  |
| `invoicing.dueDays` | Invoice due in | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `7` |  |
| `invoicing.family.consolidate` | One invoice per family | Invoices and numbering | academy | owner / admin (settings.tenant.edit) | Console: /settings/sales-billing | `false` |  |
| `commerce.invoices.raiseWhilePaused` | Raise invoices while paused | Invoices and numbering | academy | owner / admin (settings.tenant.edit) | Console: /settings/sales-billing | `false` | a suspended academy never may; every change is in the settings history and audit |
| `invoicing.lateFee.mode` | Late fee | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"off"` |  |
| `invoicing.lateFee.amountMinor` | Late fee amount | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `0` |  |
| `invoicing.lateFee.percentBps` | Late fee percent | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `0` |  |
| `invoicing.lateFee.graceDays` | Late fee grace period | Invoices and numbering | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `7` |  |
| `tax.priceEntry` | Prices are entered | Tax and currency | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"net"` |  |
| `tax.display.prices` | Show prices to families | Tax and currency | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"inclusive"` |  |
| `tax.showTaxNumber` | Show tax number on invoices | Tax and currency | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `true` |  |
| `tax.rounding` | VAT rounding | Tax and currency | academy | owner / admin (settings.tenant.edit) | Console: /settings/sales-billing | `"line"` |  |
| `tax.vat.period` | VAT period | Tax and currency | academy | owner / admin (settings.tenant.edit) | Console: /settings/sales-billing | `"quarterly"` |  |
| `currency.default` | Currency | Tax and currency | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"AED"` |  |
| `payments.cash.roundingMinor` | Cash rounding | Tax and currency | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `0` |  |
| `payments.methods` | Ways to pay | Taking payments | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `["card", "applePay", "cash", "terminal", "payLink", "bank...` |  |
| `refunds.requestWindowDays` | Refund request window | Refunds, PDFs and finance email | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `0` |  |
| `memberships.cancel.noticeDays` | Membership cancellation notice | Refunds, PDFs and finance email | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `0` |  |
| `memberships.cancel.effective` | Cancellation takes effect | Refunds, PDFs and finance email | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"periodEnd"` |  |
| `memberships.upgrade.effective` | Upgrades take effect | Refunds, PDFs and finance email | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `"nextPeriod"` |  |
| `documents.pdf.footerText` | Invoice footer | Refunds, PDFs and finance email | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `{}` |  |
| `documents.policies.refund` | Refund policy | Refunds, PDFs and finance email | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `{}` |  |
| `booking.funding` | Pay for bookings from sessions | Booking and session credits | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `"off"` |  |
| `booking.cancelWindowHours` | Free cancellation window | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `24` |  |
| `booking.holdMinutes` | Booking hold | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `10` |  |
| `credits.expiryDays` | Credit validity | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `90` |  |
| `pricing.sibling.payg` | Sibling discount on pay-as-you-go sessions | Booking and session credits | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `false` |  |
| `credits.excusedMakeUp` | Make-up session for an excused absence | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `false` |  |
| `credits.lowBalanceAt` | Low sessions reminder | Booking and session credits | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `2` |  |
| `funding.parentOverride` | Let families choose what pays | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `false` |  |
| `extras.mode` | Sessions beyond the plan | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `"review"` |  |
| `payg.unpaid` | Unpaid pay-as-you-go bookings | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `"block"` |  |
| `payg.mode` | Pay-as-you-go payment | Booking and session credits | academy | owner / admin (settings.tenant.edit) | Console: /finance/booking-policies (edited as a term of a policy version) | `"invoice_after"` |  |
| `revenue.recognition` | Revenue recognition | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `"consumption"` |  |
| `payments.autopay.allowed` | Offer autopay | Taking payments | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `false` |  |
| `pricing.residents.enabled` | Resident pricing | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `false` |  |
| `pricing.residents.discounts` | Resident discount per plan | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `{}` |  |
| `pricing.residents.proof` | Accepted proof of residency | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `["emirates_id", "gcc_id", "national_id", "passport"]` |  |
| `refunds.approvalThresholdMinor` | Refund approval threshold | Taking payments | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `50000` | hand-written editor: commerce-settings |
| `pricing.sibling.rule` | Sibling discount | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `{"secondChildBps": 1000, "thirdPlusBps": 1500}` | hand-written editor: commerce-settings |
| `memberships.freeze.policy` | Membership freeze rules | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `{"minDays": 7, "maxDays": 60, "maxDaysPerYear": 90, "noti...` | hand-written editor: commerce-settings |
| `payments.dunning.policy` | Overdue payment reminders | Taking payments | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `{"reminderDays": [-3, 0, 3, 7], "retryDays": [1, 3, 7], "...` | hand-written editor: commerce-settings |
| `billing.prorateFirstPeriod` | Pro-rate the first period | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `true` | hand-written editor: commerce-settings |
| `payments.instalments.max` | Most instalments | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `6` | hand-written editor: commerce-settings |
| `credits.makeUp.expiryDays` | Make-up credit validity | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `90` | hand-written editor: commerce-settings |
| `recommendations.plans.enabled` | Suggest a cheaper plan | Memberships and pricing | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `false` | hand-written editor: commerce-settings |
| `reporting.currency` | Reporting currency | Tax and currency | academy | owner / admin (settings.tenant.edit) | Console: /finance/memberships/plans (Membership defaults) | `""` | hand-written editor: commerce-settings |
| `booking.waitlist.offerMinutes` | Waitlist offer time | Booking and session credits | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found by name) | `120` |  |
| `emails.finance.copyTo` | Send finance e-mail copies to | Refunds, PDFs and finance email | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/sales-billing | `[]` |  |
| `emails.finance.attachPdf` | Attach the PDF | Refunds, PDFs and finance email | academy | owner / admin (settings.tenant.edit) | Console: /settings/sales-billing | `true` |  |
| `finance.expenses.approvalThresholdMinor` | Approval threshold | Expenses and payroll | academy | Academy staff with finance settings, only through the module's own page (generic write is closed) | Console: Finance, Expenses | `500000` | hand-written editor: finance |
| `finance.expenses.receiptRequiredOverMinor` | Receipt required over | Expenses and payroll | academy | Academy staff with finance settings, only through the module's own page (generic write is closed) | Console: Finance, Expenses | `10000` | hand-written editor: finance |
| `finance.payroll.wpsEmployerId` | WPS employer MOL id | Expenses and payroll | academy | Academy staff with finance settings, only through the module's own page (generic write is closed) | NOWHERE (no screen found) | `""` | hand-written editor: finance |
| `finance.payroll.wpsEmployerRoutingCode` | WPS employer routing code | Expenses and payroll | academy | Academy staff with finance settings, only through the module's own page (generic write is closed) | NOWHERE (no screen found) | `""` | hand-written editor: finance |
| `x.account.entities` | Business entities (legal name, type, commercial registration, VAT number, address, bank account, legal document) | Tax and currency | organization | owner / admin | Console: /settings/organization and /settings/invoicing |  | stored in tenancy business entities; one record edited from two pages |
| `x.profile.reportingCurrency` | Reporting currency | Tax and currency | academy | owner / admin | Console: /settings/profile |  | stored in tenant record (tenant.reportingCurrency); second store of registry key reporting.currency |
| `x.pay.account` | Academorix Pay account (business check, payout account, card methods) | Taking payments | academy | finance roles | Console: /settings/payments and /settings/pay (hidden page) |  | stored in Stripe Connect |
| `x.wallets.rules` | Wallet rules: top-ups, minimum top-up, low-balance alert (3 fields) | Booking and session credits | branch | scope-settings edit | Console: /settings/wallets |  | stored in bag pages.wallets; no reader found for any of the 3 values |
| `x.invoicing.vat` | VAT status per entity (registered, tax number, from date) | Tax and currency | organization | settings.tenant.edit | Console: /settings/invoicing |  | stored in business entity |
| `x.invoicing.entity` | Invoicing entity per branch | Tax and currency | branch | settings.tenant.edit | Console: /settings/invoicing, shown on /settings/general |  | stored in entity assignment |
| `x.invoicing.zatca` | E-invoicing (ZATCA) | Tax and currency | organization | settings.tenant.edit | Console: /settings/invoicing |  | stored in commerce |
| `x.pricing` | Prices (plans, packs, pay as you go), versioned | Memberships and pricing | academy | finance roles | Console: /finance/pricing |  | stored in commerce price versions; listed in Settings, lives in Finance |
| `x.bookingPolicies` | Booking policy versions | Booking and session credits | academy | finance roles | Console: /finance/booking-policies |  | stored in commerce policy versions; listed in Settings, lives in Finance |

#### Academy: Sessions and front desk (28)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `frontDesk.kiosk.autoSignOutMinutes` | Kiosk sign-out after | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: Front desk settings (read); no editor found | `15` | lockable for lower levels |
| `frontDesk.till.varianceReviewMinor` | Till difference needing a second check | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: Front desk, till panel (read); no editor found | `1000` | lockable for lower levels |
| `frontDesk.pickup.lateAlertMinutes` | Late-pickup alert | Front desk | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `15` |  |
| `frontDesk.pickup.offlineFallback` | Pickup instruction when offline | Front desk | academy | owner / admin (settings.tenant.edit) | Mobile (read); no console editor found | `"Pickup can't be checked without a connection. Do not rel...` |  |
| `reception.checkin.requireCode` | Check-in needs a code | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | NOWHERE as this key (pickup code is on /health/pickup) | `false` | lockable for lower levels |
| `frontDesk.sharedDesk.devices` | Shared desk devices | Front desk | academy | owner / admin (settings.tenant.edit) | Mobile: shared desk (read); no console editor found | `[]` |  |
| `frontDesk.sharedDesk.idleRelockMinutes` | Lock when idle after | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Mobile: shared desk (read); no console editor found | `2` | lockable for lower levels |
| `frontDesk.sharedDesk.unlock` | Unlock with | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Mobile: shared desk (read); no console editor found | `"biometricOrPasscode"` | lockable for lower levels |
| `frontDesk.sharedDesk.privacyCover` | Privacy cover | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Mobile: shared desk (read); no console editor found | `true` | lockable for lower levels |
| `frontDesk.sharedDesk.shiftEndSignOut` | End-of-shift sign-out | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Mobile: shared desk (read); no console editor found | `""` | lockable for lower levels |
| `frontDesk.sharedDesk.allowedActions` | Desk actions allowed | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Mobile: shared desk (read); no console editor found | `["checkIn", "pickupRelease", "payments", "visitors", "inc...` | lockable for lower levels |
| `frontDesk.sharedDesk.guidedAccess` | Keep the app on screen | Front desk | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Mobile: shared desk (read); no console editor found | `false` | lockable for lower levels |
| `privateSessions.cancelHoursBefore` | Free cancellation until | Sessions and attendance | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `24` |  |
| `privateSessions.noShowFee` | No-show charge | Sessions and attendance | academy | owner / admin (settings.tenant.edit) | NOWHERE (no screen found) | `"full"` |  |
| `rsvp.smartReminder.hoursBefore` | Remind regular attendees | Sessions and attendance | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `24` |  |
| `attendance.absenceAlertAfter` | Absence alert after | Sessions and attendance | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `2` |  |
| `attendance.defaultStatus` | Register starts as | Sessions and attendance | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/general | `"rsvp"` | lockable for lower levels |
| `attendance.lateAfterMinutes` | Late after | Sessions and attendance | academy > branch | owner / admin (settings.tenant.edit); the same permission at a branch | Console: /settings/general | `10` | lockable for lower levels |
| `attendance.closeAfterHours` | Register closes after | Sessions and attendance | academy | owner / admin (settings.tenant.edit) | Console: /settings/general | `24` | lockable for lower levels |
| `facilities.publicBooking.enabled` | Take bookings in the app | Sessions and attendance | academy | staff with facilities.manage | Console: /academy/facilities | `false` | hand-written editor: facilities |
| `facilities.currency` | Hire currency | Sessions and attendance | academy | staff with facilities.manage | Console: /academy/facilities | `"AED"` | hand-written editor: facilities |
| `development.goalLimit` | Active goals per athlete | Sessions and attendance | academy | staff with goals.settings | Console: Development (goal settings panel) | `3` | hand-written editor: development |
| `development.hideNumbersUnderAge` | Hide card numbers under age | Sessions and attendance | academy | owner / admin (settings.tenant.edit) | Console: /settings/sports | `-1` | hand-written editor: development |
| `safety.ratioRules` | Coach-to-athlete ratios | Ratios and pickup | academy | Academy staff with safety.manage, only through the module's own page (generic write is closed) | Console: /health/pickup (Ratios and pickup) | `[{"id": "rto_u8", "label": "Under 8", "underAge": 8, "ath...` | hand-written editor: safety |
| `safety.pickupPolicy` | Pickup policy | Ratios and pickup | academy | Academy staff with safety.manage, only through the module's own page (generic write is closed) | Console: /health/pickup (Ratios and pickup) | `{"requireCodeForNonGuardians": true, "codeTtlMinutes": 24...` | hand-written editor: safety |
| `safety.autonomy` | Independent pickup by age | Ratios and pickup | academy | Academy staff with safety.manage, only through the module's own page (generic write is closed) | Console: /health/pickup (Ratios and pickup) | `[{"region": "default", "bands": [{"fromAge": 0, "level": ...` | hand-written editor: safety |
| `safety.region` | Autonomy region | Ratios and pickup | academy | Academy staff with safety.manage, only through the module's own page (generic write is closed) | Console: /health/pickup (Ratios and pickup) | `"default"` | hand-written editor: safety |
| `x.safeguarding.dsl` | Safeguarding lead rota | Ratios and pickup | academy | safety.manage | Console: /health/pickup |  | stored in safety |

#### Academy: Branches and seasons (10)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `calendar.season` | Current season | Season calendar | academy | staff with events.manage | Console: Schedule, calendar settings | `null` | hand-written editor: calendar |
| `calendar.breaks` | Breaks and holidays | Season calendar | academy | staff with events.manage | Console: Schedule, calendar settings | `[]` | hand-written editor: calendar |
| `x.structure.levels` | Scope levels (on / off, label) | Structure | academy | owner / admin | Console: /settings/structure |  | stored in tenancy scope levels |
| `x.structure.tree` | The tree (organizations, branches: add, move, archive) | Structure | academy | owner / admin | Console: /settings/structure, Academy, Organisations and branches |  | stored in tenancy scopes |
| `x.general.branch` | Branch name, address, city | Structure | branch | scope-settings edit | Console: /settings/general; Academy, Branches |  | stored in branch record; same record edited in two places |
| `x.general.region` | Region (currency, time zone, VAT) | Structure | branch | read only here | Console: /settings/general |  | stored in region record; set by the region, changed from the branch drawer |
| `x.sports.enabled` | Sports that run here | Sports and words | branch | scope-settings edit | Console: /settings/sports |  | stored in sports service |
| `x.sports.terms` | Sport wording (terminology overrides) | Sports and words | academy | scope-settings edit | Console: /settings/sports/:sportKey |  | stored in sports service |
| `x.sports.fields` | Custom fields per sport | Sports and words | academy | scope-settings edit | Console: /settings/sports/fields |  | stored in sports service |
| `x.seasons.defaults` | Season defaults: age cut-off date, waitlist (2 fields) | Season calendar | branch | scope-settings edit | Console: /settings/seasons |  | stored in bag pages.seasons; no reader found for either value |

#### Academy: Integrations (7)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `notifications.providers.sms.unifonic.credentials` | Unifonic credentials | SMS provider | academy | owner / admin (settings.tenant.edit) | Console: /settings/integrations/sms/settings | `not set` | secret (write only); hand-written editor: smsProvider |
| `notifications.providers.sms.twilio.credentials` | Twilio credentials | SMS provider | academy | owner / admin (settings.tenant.edit) | Console: /settings/integrations/sms/settings | `not set` | secret (write only); hand-written editor: smsProvider |
| `x.users.apiKeys` | API keys (name, access level, expiry) | API and webhooks | academy | owner | Console: /settings/users?tab=api-keys |  | stored in iam api keys; sits under Staff and access, named under Integrations and API |
| `x.integrations.connectors` | Connected services (9 in the catalogue: Stripe, Footbar, Google Calendar / Outlook, Unifonic, Twilio, WhatsApp, Resend, Zapier / Webhooks, Xero / QuickBooks) | Connected services | academy | owner / admin | Console: /settings/integrations |  | stored in per connector |
| `x.integrations.webhooks` | Webhook endpoints (address, events, on / off) | API and webhooks | academy | owner | Console: /settings/integrations/webhooks/settings |  | stored in webhooks |
| `x.integrations.sms` | SMS provider choice and sender name | SMS provider | academy | owner / admin | Console: /settings/integrations/sms/settings; link from Marketing |  | stored in notifications sms config; credentials are 2 registry secrets |
| `x.integrations.footbar` | Footbar settings | Connected services | academy | owner / admin | Console: /settings/integrations/footbar/settings |  | stored in wearables; football only |

#### Academy: Assistant (4)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ai.enabled` | Academorix AI | Engine | academy | owner / admin (settings.tenant.edit) | Console: /settings/ai | `false` | written by PUT /ai/settings; hand-written editor: ai |
| `ai.noticeAccepted` | Accepted AI notice | Engine | academy | owner / admin (settings.tenant.edit) | Console: /settings/ai | `""` | written by PUT /ai/settings; hand-written editor: ai |
| `ai.provider` | AI provider | Engine | academy | owner / admin (settings.tenant.edit) | Console: /settings/ai | `"bedrock"` | hand-written editor: ai |
| `ai.monthlyCap` | Monthly AI call cap | Engine | academy | owner / admin (settings.tenant.edit) | Console: /settings/ai | `-1` | hand-written editor: ai |

### Your settings (46 rows)

#### You: Appearance (15)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `appearance.digits` | Digits | Language and formats | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); /settings/appearance and /settings/member-defaults (academy default, lock); Mobile: Settings | `"latn"` | lockable for lower levels |
| `appearance.locale` | Language | Language and formats | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `"en"` |  |
| `appearance.density` | Density | Layout | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me) | `"comfortable"` |  |
| `appearance.sidebar` | Sidebar | Layout | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me) | `"auto"` |  |
| `console.autoClose` | Close finished steps automatically | Shortcuts and steps | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me) | `"10"` |  |
| `console.singleKeyShortcuts` | Single-key shortcuts | Shortcuts and steps | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me) | `"on"` |  |
| `appearance.mode` | Mode | Theme | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `"system"` | hand-written editor: appearance |
| `appearance.preset` | Colour preset | Theme | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `"academy"` | hand-written editor: appearance |
| `appearance.textSize` | Text size | Theme | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `"md"` | hand-written editor: appearance |
| `locale.dateFormat` | Date format | Language and formats | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `"locale"` |  |
| `locale.timeFormat` | Time format | Language and formats | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `"locale"` |  |
| `locale.timezone` | Time zone | Language and formats | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `"academy"` |  |
| `locale.calendar` | Calendar | Language and formats | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); /settings/appearance and /settings/member-defaults (academy default, lock); Mobile: Settings | `"gregory"` | lockable for lower levels |
| `locale.weekStart` | Week starts on | Language and formats | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); /settings/appearance and /settings/member-defaults (academy default, lock); Mobile: Settings | `"auto"` | lockable for lower levels |
| `tours.autoplay` | Show tours when I open a tab | Shortcuts and steps | user | the person, for themselves | Console: Preferences drawer and /settings/appearance (Me); Mobile: Settings | `true` |  |

#### You: Privacy (5)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `privacy.analytics` | Analytics in the app | Your choices | user | the person, for themselves | Mobile: Privacy choices; Console: account menu, Privacy choices | `"unset"` |  |
| `privacy.profile.visibility` | Profile visibility | Your choices | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | Console: /settings/member-defaults; Mobile: Settings, Privacy and data (athlete) | `"team"` | a lower level can only be stricter; kept per academy and person |
| `privacy.leaderboards` | Show on leaderboards | Your choices | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | Console: /settings/member-defaults; Mobile: Settings, Privacy and data (athlete) | `true` | lockable for lower levels; kept per academy and person |
| `x.me.marketingConsent` | Marketing consent per channel | Your choices | user | guardians and adult athletes | Mobile: Contact preferences |  | stored in marketing consent ledger |
| `x.me.aiConsent` | Academorix AI and my data | Your choices | user | the person or guardian | Mobile: Settings, Privacy and data |  | stored in consents |

#### You: Apps and devices (11)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `tours.seen` | Tours you have seen | Remembered for you | user | the person, for themselves | No row (state the app keeps for the person) | `{"v": 1, "seen": {}}` | hand-written editor: tours |
| `ui.dismissals` | Dismissed notices | Remembered for you | user | the person, for themselves | No row (state the app keeps for the person) | `{"v": 1, "ids": []}` | hand-written editor: notices |
| `tables.layouts` | Table layouts | Remembered for you | user | the person, for themselves | No row (state the app keeps for the person) | `{"v": 1, "tables": {}}` | hand-written editor: tables |
| `ui.onboardingChecklist.dismissed` | Onboarding checklist dismissed | Remembered for you | user | the person, for themselves | No row (state the app keeps for the person) | `false` | kept per academy and person |
| `ui.supportNotice.dismissed` | Support notice dismissed | Remembered for you | user | the person, for themselves | No row (state the app keeps for the person) | `[]` | kept per academy and person |
| `dashboard.layouts` | Dashboard layouts | Remembered for you | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | No row (state the app keeps for the person) | `{"v": 1, "dashboards": {}}` | hand-written editor: dashboards |
| `x.calendar.sync` | Calendar connections (Google, Outlook) and feeds | Calendar | user | the person; staff with access | Console: /settings/calendar; Mobile: Subscribe to calendar |  | stored in calendar-sync; a personal connection listed under academy settings |
| `d.web.push` | Browser push | This computer | device | the person | Console: account menu, Enable push |  | stored in browser permission |
| `d.desktop.printers` | Printers per paper kind (badge, invoice, receipt, pickup slip) | This computer | device | the person | Console (desktop app): Preferences |  | stored in webview storage; 4 choices |
| `d.desktop.stationPin` | Check-in station PIN and idle timeout | This computer | device | front desk lead | Desktop app: check-in station |  | stored in webview storage (salted hash) |
| `d.web.settingsScope` | Last level picked in the settings scope switcher | This computer | device | the person | Console: settings scope switcher |  | stored in localStorage; remembered choice |

#### You: Profile (5)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `frontDesk.defaultBranch` | Default location | Work defaults | user | the person, for themselves | Console: Front desk settings; Mobile: front desk | `""` | kept per academy and person; hand-written editor: frontDesk |
| `coach.session.defaultMinutes` | Default session length | Work defaults | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | Console: /settings/general, /settings/member-defaults | `90` | lockable for lower levels; kept per academy and person |
| `calendar.overlay.enabled` | Busy blocks on the agenda | Work defaults | user | the person, for themselves | Console: /settings/appearance (Me); Mobile: says Edited in the console | `true` | kept per academy and person |
| `x.me.profile` | My profile (preferred name, photo, verified phone) | About you | user | the person | Console: /me; Mobile: arrival journey |  | stored in identity user |
| `x.me.academy` | Active academy and scope | About you | user | the person | Console: account menu, scope switcher; Mobile: Linked academies |  | stored in session state; session state, never a request value |

#### You: Notifications (5)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `notifications.quietHours` | Quiet hours | Quiet hours and summary | academy > user | The person for their own; academy default by notifications.settings.edit (module's own endpoint) | Console: /settings/notifications (academy default), /me/notifications; Mobile: Notification settings | `{"enabled": true, "start": "22:00", "end": "07:00"}` | kept per academy and person; hand-written editor: notifications |
| `notifications.preferences` | Notification channels | Channels | academy > user | The person for their own; academy default by notifications.settings.edit (module's own endpoint) | Console: /settings/notifications (academy default), /me/notifications; Mobile: Notification settings | `{"schedule": {"in_app": true, "push": true, "email": true...` | kept per academy and person; hand-written editor: notifications |
| `notifications.delivery` | Delivery | Quiet hours and summary | user | Operator only | Console: /me/notifications; Mobile: Notification settings | `"instant"` | kept per academy and person; hand-written editor: notifications |
| `notifications.digestAt` | Daily summary time | Quiet hours and summary | user | Operator only | Console: /me/notifications; Mobile: Notification settings | `"18:00"` | kept per academy and person; hand-written editor: notifications |
| `x.me.childNotifications` | Per-child notification choices | Channels | user | guardian | Mobile: Notification settings |  | stored in notification preferences; part of notifications.preferences |

#### You: Sign-in and security (5)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `x.me.password` | Password | Ways to sign in | user | the person | Console: /me/security |  | stored in identity |
| `x.me.passkeys` | Passkeys | Ways to sign in | user | the person | Console: /me/security; Mobile: Sign-in and security |  | stored in identity |
| `x.me.twoFactor` | Two-step sign-in | Ways to sign in | user | the person (academy can require it) | Console: /me/security; Mobile: Sign-in and security |  | stored in identity |
| `x.me.sessions` | Signed-in devices (sign out others) | Devices | user | the person | Console: /me/security |  | stored in identity sessions |
| `x.me.identityChecks` | Identity checks | Devices | user | the person | Console: /me/security; Mobile: Sign-in and security |  | stored in verification |

### On the device / mobile app (17 rows)

#### Mobile: Follows your account (12)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `appearance.reduceMotion` | Reduce motion | Look and feel | user | the person, for themselves | Mobile: Settings, Appearance | `"system"` |  |
| `appearance.haptics` | Haptics | Look and feel | user | the person, for themselves | Mobile: Settings, Appearance | `true` |  |
| `appearance.appIcon` | App icon | Look and feel | academy > user | owner / admin (settings.tenant.edit); the person, for themselves | Console: /settings/branding (academy default); Mobile: app icon picker | `"default"` | lockable for lower levels |
| `support.chat.consent` | Support chat consent | Help | user | the person, for themselves | Mobile: Settings, Privacy and data | `false` |  |
| `payments.autopay.enabled` | Autopay | Family payments | user | the person, for themselves | Mobile: Payment methods | `false` | kept per academy and person |
| `payments.receipts.email` | Email receipts | Family payments | user | the person, for themselves | Mobile: Settings, Family | `true` | kept per academy and person |
| `frontDesk.scanner.feedback` | Scanner feedback | Front desk | user | the person, for themselves | Mobile: Settings, Front desk | `"soundHaptic"` |  |
| `coach.session.reminderMinutes` | Session reminder | Coaching | user | the person, for themselves | Mobile: Settings, Coaching | `"60"` | kept per academy and person |
| `coach.rsvpSummary.at` | RSVP summary | Coaching | user | the person, for themselves | Mobile: Settings, Coaching | `"120"` | kept per academy and person |
| `attendance.offline` | Save attendance offline | Coaching | user | the person, for themselves | Mobile: Settings, Coaching | `true` | kept per academy and person |
| `x.me.paymentMethods` | Saved cards | Family payments | user | payer | Mobile: Payment methods |  | stored in Stripe customer |
| `x.me.availability` | My availability for private sessions | Coaching | user | coach | Mobile: Settings, Coaching |  | stored in private sessions |

#### Mobile: Only on this phone (5)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `d.mobile.unlock` | Unlock with Face ID or passcode | Locks | device | the person; always on in staff mode | Mobile: Settings, Account |  | stored in SecureStore |
| `d.mobile.payConfirm` | Confirm payments with Face ID | Locks | device | the person | Mobile: Settings, Account |  | stored in SecureStore |
| `d.mobile.sounds` | Community sounds | Sounds and alerts | device | the person | Mobile: Settings |  | stored in AsyncStorage per person |
| `d.mobile.push` | Push permission | Sounds and alerts | device | the person, in the phone's settings | Mobile: Notifications, push primer |  | stored in operating system |
| `d.mobile.deskDevice` | This phone is a shared desk device | Locks | device | front desk lead | Mobile: shared desk |  | stored in SecureStore device id + frontDesk.sharedDesk.devices |

### Ops: platform (85 rows)

#### Ops: Data and safety (6)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `privacy.dataExport.cooldownHours` | Data export: hours between requests | Data export | operator | Operator only | NOWHERE (no screen found) | `24` |  |
| `privacy.dataExport.linkHours` | Data export: link lifetime (hours) | Data export | operator | Operator only | NOWHERE (no screen found) | `72` |  |
| `retention.purge.enabled` | Purge erased academies' retained records | Purge switches | operator | Operator only | NOWHERE (API only) | `false` |  |
| `platform.legacySettings.delete.enabled` | Delete former settings rows after the move | Purge switches | operator | Operator only | NOWHERE (API only) | `false` |  |
| `minor.messaging.guardianCopy` | Copy guardians on messages with children | Child safety | operator | Operator only | NOWHERE (no screen found) | `true` |  |
| `studio.eventMaps.purge.enabled` | Delete old shot and event maps | Purge switches | operator | Operator only | NOWHERE (API only) | `false` |  |

#### Ops: Academy defaults (3)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `domains.connect.providers` | One-click DNS providers | Defaults for every academy | operator | Operator only | NOWHERE (API only) | `[]` |  |
| `policies.starterTemplates` | Offer starter policy texts | Defaults for every academy | operator | Operator only | NOWHERE (API only) | `false` |  |
| `branding.fallback` | Use Academorix branding everywhere | Defaults for every academy | operator | Operator only | Console: /settings/branding, read only for academies (operator scope) | `false` |  |

#### Ops: Plans and prices (4)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `billing.dunning.readOnlyDays` | Read-only after unpaid days | Unpaid academies | operator > academy | Operator only | NOWHERE (API only) | `14` |  |
| `billing.dunning.suspendDays` | Suspend after unpaid days | Unpaid academies | operator > academy | Operator only | NOWHERE (API only) | `30` |  |
| `o.prices` | Plan prices, trial days, markets, top-up packs | Price list | operator | nobody in a screen: authored in code | Ops: Prices (read only) |  | stored in academy-plans.ts; screen without a control |
| `o.planLimits` | Plan limits (athletes, branches, staff sign-ins) | Plan limits | operator | nobody in a screen: authored in code | Ops: Flags and limits (read only) |  | stored in academy-plans.ts; see part D |

#### Ops: Modules and flags (52)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `modules.structure` | Organisations & branches | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.regions` | Regions | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.seasons` | Seasons | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.sports` | Sports & terminology | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.facilities` | Facilities & resources | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.bookings` | Facility bookings | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.athletes` | Athletes | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.families` | Families & guardians | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.staff` | Staff | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.coaches` | Coaches | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.globalIds` | Global ID links | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.documents` | Documents & forms | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.identityDocuments` | Identity documents | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` | off for pilot academies |
| `modules.teams` | Teams | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.rosters` | Rosters | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.trials` | Trials | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.enrollment` | Enrolment & CRM | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.schedule` | Schedule & matches | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.privateSessions` | Private sessions | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.attendance` | Attendance registers | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.attendanceAnalytics` | Attendance analytics | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.goals` | Goals & assessments | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.performance` | Performance tests | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.pathways` | Pathways & scouting | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.awards` | Awards | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.wearables` | Wearables (Footbar) | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` | off for pilot academies |
| `modules.studio` | Coach Studio | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.competition` | Competition | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.medical` | Medical status | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.medicalRecords` | Medical profiles & clearances | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` | off for pilot academies |
| `modules.incidents` | Incidents & injuries | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.pickup` | Safe pickup | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.safeguarding` | Safeguarding cases | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` | off for pilot academies |
| `modules.raiseConcern` | Raise a concern | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` | off for pilot academies |
| `modules.credentials` | Staff credentials | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.consents` | Consents | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.accessLog` | Access log | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.emergency` | Emergency alerts & roll call | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.invoices` | Invoices | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.payments` | Orders, payments & refunds | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.memberships` | Memberships | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.expenses` | Expenses | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.payroll` | Payroll | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.financeOps` | Finance overview & commerce ops | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.announcements` | Announcements & delivery log | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.messages` | Messaging threads | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.community` | Academy community | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.marketing` | Marketing | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.reports` | Reports & exports | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `modules.frontDesk` | Front desk | Modules | operator > academy > user | Operator only (platform default, per academy, per person) | Ops: Flags and limits (platform); Ops: academy page (per academy) | `true` |  |
| `o.flags.capabilities` | Capability flags: platform override with a reason (35 flags) | Capability flags | operator | operator | Ops: Flags and limits |  | stored in config overrides; see part C |
| `o.academy.modules` | Per-academy module and flag overrides | Modules | operator > academy | operator | Ops: academy page |  | stored in config overrides; the tenant level of modules.* |

#### Ops: Status and releases (5)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `platform.status` | Platform status | Status banner | operator | Operator only | Ops: Announcements | `"operational"` |  |
| `platform.status.message` | Status message | Status banner | operator | Operator only | Ops: Announcements | `""` |  |
| `platform.release.policy` | Minimum app versions | Minimum app versions | operator | Operator only | Ops: Releases | `{"ios": {"minimumVersion": "0.0.0", "forceUpdateBelow": "...` | hand-written editor: release-policy |
| `o.releases.store` | Store address per platform | Minimum app versions | operator | operator with releases | Ops: Releases |  | stored in config; beside platform.release.policy |
| `o.announce.until` | Banner end time | Status banner | operator | operator | Ops: Announcements |  | stored in config; beside platform.status |

#### Ops: Support and help (8)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `support.chat.provider` | Support chat provider | Chat provider | operator | Operator only | NOWHERE (API only) | `"none"` |  |
| `support.chat.mobile` | Support chat in the mobile app | Chat provider | operator | Operator only | NOWHERE (API only) | `false` |  |
| `support.intercom.appId` | Intercom app ID | Chat provider | operator | Operator only | NOWHERE (API only) | `""` |  |
| `support.intercom.region` | Intercom data region | Chat provider | operator | Operator only | NOWHERE (API only) | `"eu"` |  |
| `support.chatwoot.baseUrl` | Chatwoot address | Chat provider | operator | Operator only | NOWHERE (API only) | `""` |  |
| `support.chatwoot.websiteToken` | Chatwoot website token | Chat provider | operator | Operator only | NOWHERE (API only) | `""` |  |
| `support.helpCentre.url` | Help centre address | Help | operator | Operator only | NOWHERE (API only) | `"https://help.academorix.com"` |  |
| `support.mailbox` | Support mailbox | Help | operator | Operator only | NOWHERE (API only) | `"support@academorix.com"` |  |

#### Ops: Academies (6)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `o.academy.trial` | Trial length | One academy | operator > academy | operator | Ops: academy page |  | stored in tenancy |
| `o.academy.plan` | Plan of an academy | One academy | operator > academy | operator | Ops: academy page |  | stored in tenancy; same value as x.plan.choice |
| `o.academy.credit` | Account credit | One academy | operator > academy | operator | Ops: academy page |  | stored in billing |
| `o.academy.ownerEmail` | Owner email | One academy | operator > academy | operator | Ops: academy page |  | stored in identity |
| `o.academy.live` | Mark live, suspend, reinstate | One academy | operator > academy | operator | Ops: academy page, Academies list |  | stored in tenancy |
| `o.invites` | Academy invites and founding offer places | Invites | operator | operator with support | Ops: Invites |  | stored in tenancy invites |

#### Ops: Operators (1)

| Key | Label shown today | Group | Scope | Who can change it | Where shown today | Default | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `o.operators` | Operator roster and capabilities (support, roster, verification_review, releases) | Roster | operator | operator with roster | Ops: Operators |  | stored in support roster; 4 capabilities |

## Part B. The 35 console settings items today

| # | Id | Label today | Level | Renders | State |
| --- | --- | --- | --- | --- | --- |
| 1 | `organization` | Account | tenant | organization-page.tsx: account name, business entities, academies | working |
| 2 | `profile` | Academy profile | tenant | specs.tsx profile: name, business type, reporting currency; link to branding; sandbox | working |
| 3 | `branding` | Console and app | tenant | branding editor (branding.theme) + registry groups appearance/icon, branding/email, branding/platform, branding/push | working; hidden while capability academyBranding is off |
| 4 | `email-branding` | Email | tenant | notifications EmailBrandingSettingsPage at /settings/branding/email | working; same email keys as the branding page |
| 5 | `users` | Staff & access (page title: Users & access) | tenant | users-access-page.tsx: grants, custom roles, invites, API keys tab, sign-ins | working |
| 6 | `structure` | Structure | tenant | structure-builder.tsx: levels and tree | working |
| 7 | `forms` | Forms | tenant | forms-page.tsx | working |
| 8 | `plan` | Plan & billing | tenant | plan-page.tsx + billing-cards.tsx | working; /settings/billing redirects here |
| 9 | `domains` | Web address & domains | tenant | specs.tsx domains: workspace address card, custom domains card | working |
| 10 | `security` | Security | tenant | registry page security (6 keys) + sign-in history cards | working; description promises SSO and passkeys, neither is on the page |
| 11 | `sales-billing` | Sales & invoicing | tenant | registry pages invoices, tax, currency, payments[methods], refunds, documents, financeEmails | working; registry says tenant level but the page follows the branch picked |
| 12 | `audit` | Audit log | tenant | audit log page | a log, not settings |
| 13 | `privacy` | Data & privacy | tenant | specs.tsx privacy: retention rows (text only), export, links, close academy; registry group privacy/community | mixed: retention rows are static text, the 4 retention keys are not rendered |
| 14 | `member-defaults` | Member defaults | tenant | every academy+user key that is not custom, secret or operator | working |
| 15 | `integrations` | Integrations & API | tenant | connectors-page.tsx (9 connectors), webhooks, SMS provider, Footbar | working; API keys are on the Staff & access page |
| 16 | `ai` | AI | tenant | ai-page.tsx through PUT /ai/settings (4 keys) | working |
| 17 | `appearance` | Appearance & language | scope | registry page appearance with a level switcher (academy / Me) | working; same keys as Preferences |
| 18 | `general` | General | scope | general-page.tsx: organization contact, branch details, region (read only), invoicing entity (read only), ID formats, registry page general | working |
| 19 | `sports` | Sports & terminology | scope | sports view, wording drawer, custom fields | working |
| 20 | `seasons` | Seasons & registration | scope | specs.tsx seasons: link to /academy/seasons + 2 fields in a bag | the 2 fields have no reader |
| 21 | `payments` | Payments | scope | specs.tsx payments: Academorix Pay entry, business check, Stripe, merchant wallet, payouts | working (status and links) |
| 22 | `wallets` | Payer wallets (page title: Wallets) | scope | specs.tsx wallets: 3 fields in a bag | the 3 fields have no reader |
| 23 | `referrals` | Referrals | scope | registry page referrals (3 keys) | working |
| 24 | `invoicing` | Invoicing & tax | scope | commerce settings-invoicing: VAT status, entities, e-invoicing | working |
| 25 | `memberships` | Membership defaults | scope | link out to /finance/memberships/plans | link only |
| 26 | `pricing` | Pricing | scope | link out to /finance/pricing | link only |
| 27 | `booking-policies` | Booking policies | scope | link out to /finance/booking-policies | link only |
| 28 | `notifications` | Notifications (catalogue: Notification defaults) | scope | notifications settings-page.tsx: category defaults, quiet hours, delivery, fallback, 2 registry groups | working; the specs.tsx notifications entry is dead code |
| 29 | `safeguarding` | Ratios & pickup | scope | link out to /health/pickup | link only |
| 30 | `documents` | Documents & consents | scope | specs.tsx documents: 3 multi-selects in a bag | the 3 fields have no reader |
| 31 | `locations` | Venues & facilities | scope | specs.tsx locations: links to branches and facilities | links only |
| 32 | `calendar` | Calendar sync | scope | schedule calendar-sync-page.tsx | working; the specs.tsx calendar entry (2 feed switches) is dead code |
| 33 | `languages` | Languages | scope | specs.tsx languages: 2 fields in a bag | the 2 fields have no reader |
| 34 | `website` | Website | scope | website editor | working |
| 35 | `policies` | Policies | scope | policies-page.tsx | working; grouped under Money |

Routes under /settings that are not registry items: `/settings/pay` (Academorix Pay), `/settings/workflows` (workflow runs), `/settings/billing` (redirect to plan), `/settings/integrations/*/settings` (3). The catalogue still carries a label for `billing` ("Billing").

Module gate: only keys starting `community.` are hidden while their module is off (`framework/module-gate.ts`), except `community.moderationContact`. Plan gate: only the `academyBranding` capability hides items (branding, email-branding). No registry key declares a `planGate`.

## Part C. Capability flags (`packages/academorix/api/src/flags.ts`)

35 capability flags (28 on / off, 7 text), set platform-wide in Ops, Flags and limits, with a reason. Per-academy overrides are on the Ops academy page. Production default shown.

| Flag | Label | Type | Production default | Plans |
| --- | --- | --- | --- | --- |
| `academyBranding` | Academy branding | boolean | `true` | starter, pro, business, enterprise |
| `branding.svgLogo` | SVG academy logos | boolean | `false` | all |
| `earlyAccess` | Early-access previews | boolean | `false` | all |
| `marketing.crm.twenty` | Website leads to the Twenty CRM | boolean | `false` | all |
| `collaboration.liveBoards` | Live Boards (co-editing) | boolean | `false` | all |
| `studio.props` | Coach Studio props | boolean | `false` | all |
| `frontDesk.mobilePayments` | Front desk: take payment in the app | boolean | `false` | all |
| `facilities.hireDeposits` | Facility hires: refundable deposits | boolean | `false` | all |
| `walkthroughs` | Walkthrough stories | boolean | `false` | all |
| `ai.engine` | Academorix AI (platform) | boolean | `false` | all |
| `ai.bedrock.model` | Academorix AI: Bedrock model id | string | `"eu.anthropic.claude-sonnet-5-5"` | all |
| `ai.anthropic.inferenceGeo` | Academorix AI: Claude API inference location (us \| global) | string | `"us"` | all |
| `ai.anthropic.globalAssessed` | Academorix AI: assessment revised for global inference | boolean | `false` | all |
| `ai.anthropic.model` | Academorix AI: Anthropic API model id | string | `"claude-sonnet-5-5"` | all |
| `ai.agent` | Academorix AI: assistant agent (tools, questions, answer blocks) | boolean | `false` | all |
| `ai.agent.turnTokenCap` | Academorix AI: tokens per assistant question | string | `"60000"` | all |
| `ai.agent.writeTools` | Academorix AI: assistant actions with approval | boolean | `false` | all |
| `ai.threads` | Academorix AI: saved conversations | boolean | `false` | all |
| `ai.helpDocs` | Academorix AI: answers from the help | boolean | `false` | all |
| `ai.workflows.coachBrief` | Academorix AI: coach morning brief | boolean | `false` | all |
| `ai.workflows.familyWeekly` | Academorix AI: family weekly summary | boolean | `false` | all |
| `ai.routing.smallModel` | Academorix AI: small model for short tasks | boolean | `false` | all |
| `ai.anthropic.smallModel` | Academorix AI: Anthropic API small model id | string | `"claude-haiku-5-5"` | all |
| `ai.bedrock.smallModel` | Academorix AI: Bedrock small model id | string | `""` | all |
| `ai.promptCaching` | Academorix AI: prompt caching | boolean | `false` | all |
| `ai.webSearch` | Academorix AI: web search (no academy records) | boolean | `false` | all |
| `ai.webSearch.allowedDomains` | Academorix AI: web search domains (comma list) | string | `""` | all |
| `ai.studio.agent` | Academorix AI: Coach Studio proposals from the assistant | boolean | `false` | all |
| `branding.import.contextDev` | Branding: import from the academy's website (context.dev) | boolean | `false` | all |
| `ai.provider.bedrock` | Academorix AI: Amazon Bedrock provider | boolean | `false` | all |
| `verification.provider.didit` | Identity verification: Didit | boolean | `false` | all |
| `pay.requireBusinessVerification` | Academorix Pay: require a verified business | boolean | `false` | all |
| `sites.builder` | Website editor | boolean | `false` | all |
| `sites.renderer` | Website: new design | boolean | `false` | all |
| `sites.coedit` | Website: edit together | boolean | `false` | all |

Module flags (50) are the registry keys `modules.*` in Ops: Modules and flags above. Off for pilot academies: identityDocuments, wearables, medicalRecords, safeguarding, raiseConcern.

## Part D. Plan limits (`packages/academorix/domain/src/academy-plans.ts`)

| Plan | Athletes | Branches | Staff sign-ins |
| --- | --- | --- | --- |
| starter | 50 | 1 | 3 |
| pro | 200 | 2 | 10 |
| business | 750 | 5 | unlimited |
| enterprise | unlimited | unlimited | unlimited |

Athlete limits are soft (`athletesHardCap: false`). Limits are authored in code; Ops shows them read only. The only setting a plan gates today is Branding (`academyBranding`, on for all four plans). The branch limit gates adding a branch in Structure. The three `billing.credits.*.academyCap` keys cap paid credits but have no screen.

## Part E. Registry keys with no editor today

Nowhere (46): `privacy.dataExport.cooldownHours`, `privacy.dataExport.linkHours`, `domains.connect.providers`, `billing.dunning.readOnlyDays`, `billing.dunning.suspendDays`, `policies.starterTemplates`, `billing.credits.ai.academyCap`, `billing.credits.sms.academyCap`, `billing.credits.whatsapp.academyCap`, `retention.purge.enabled`, `retention.financial.years`, `retention.safeguarding.yearsAfterClose`, `retention.audit.years`, `retention.ai.usageMonths`, `platform.legacySettings.delete.enabled`, `support.chat.provider`, `support.chat.enabled`, `support.chat.mobile`, `support.intercom.appId`, `support.intercom.region`, `support.chatwoot.baseUrl`, `support.chatwoot.websiteToken`, `support.helpCentre.url`, `support.mailbox`, `booking.funding`, `pricing.sibling.payg`, `credits.lowBalanceAt`, `revenue.recognition`, `payments.autopay.allowed`, `pricing.residents.enabled`, `pricing.residents.discounts`, `pricing.residents.proof`, `minor.ownLogin.minAge`, `minor.messaging.guardianCopy`, `minor.messaging.peers`, `frontDesk.pickup.lateAlertMinutes`, `reception.checkin.requireCode`, `booking.waitlist.offerMinutes`, `privateSessions.cancelHoursBefore`, `privateSessions.noShowFee`, `notifications.weeklyDigest.day`, `notifications.weeklyDigest.at`, `notifications.weeklyDigest.assessEveryDays`, `studio.eventMaps.purge.enabled`, `finance.payroll.wpsEmployerId`, `finance.payroll.wpsEmployerRoutingCode`

Read on a screen, no editor found (10): `frontDesk.kiosk.autoSignOutMinutes`, `frontDesk.till.varianceReviewMinor`, `frontDesk.pickup.offlineFallback`, `frontDesk.sharedDesk.devices`, `frontDesk.sharedDesk.idleRelockMinutes`, `frontDesk.sharedDesk.unlock`, `frontDesk.sharedDesk.privacyCover`, `frontDesk.sharedDesk.shiftEndSignOut`, `frontDesk.sharedDesk.allowedActions`, `frontDesk.sharedDesk.guidedAccess`

How this was checked: each key's page and group against the pages the console renders through the framework (`FrameworkCards`, `FrameworkSettingsPage`, `SALES_SECTIONS`, member defaults), then a name search for the key and its field name across `apps/console`, `apps/operator` and `apps/mobile`. A key edited through a module endpoint under a different field name could be missed; see findings.md, section Not verified.
