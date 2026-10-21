# Settings audit against a Magento 2 configuration tree (2026-10-18)

Status: proposal, read-only analysis. Baseline: `origin/main` @ `98e3cc9b`.
Owner rule (decisions 2026-10-18): every policy value is an academy setting. A decision only sets its default.

## 0. Summary

- **Registered keys today: 146** (`packages/academorix/api/src/generated/settings.ts`), from 13 Definitions Files (`services/platform/settings/definitions.ts`).
  - 48 of them are `modules.*` on/off switches.
  - Only **13 are commerce keys**. None covers invoicing, tax, numbering, late fees, refund windows, PDFs or finance emails.
- **Settings live in three stores, not one.** This is the main finding.
  1. **Settings Service** (spec 049): 146 typed keys, scopes `platform / tenant / node / user`, locks, stricter-only, history, audit, generated console form.
  2. **Per-service JSON or row stores** that bypass the Registry:
     - `commerce_settings`: currency, numbering prefixes, invoice due days, dunning, freeze, sibling discount, refund approval threshold, proration, instalments, make-up credit expiry, reporting currency, plan recommendations;
     - `finance_settings`;
     - `facility_settings` (its `currency` *and* the registered `facilities.currency`);
     - `rpt_settings` (`currency`, `time_zone`);
     - `calendar_settings.time_zone`;
     - `desk_settings`;
     - `safety_settings`.

     These values are tenant-only, have no branch override, and get no Registry history.
  3. **`tenancy.scope_settings`**: free-form per-page blobs that the console's coded "spec" pages write (`apps/console/src/components/dashboard/settings/specs.tsx`, Refine `scope-settings`). **No backend service reads them**; the only reader is the demo seed. Values a user can save there today but that change nothing:
     - `invoicing.showTaxNumber`, `invoicing.zatca`;
     - `payments.methods`;
     - `wallets.topUp / minTopUp / lowBalance`;
     - `memberships.siblingPct / proration`. These conflict with the real `commerce_settings.sibling` and `prorateFirstPeriod`.
     - `seasons.defaultCutoff / waitlist`;
     - `policies.terms / refund / privacy`.
- **Proposed keys: 71.** 24 are v1.0 pilot-critical, 40 are v1.1 and 7 are later. 19 of them take over values that live in `commerce_settings` today.
- **Re-org:**
  - Moving a key between console pages costs nothing, because `page` and `group` are metadata and stored values are keyed by `key`. So re-group freely and rename no registered key.
  - Retire shadow stores 2 and 3 into the Registry with a one-off backfill.
  - Add a Magento-style "Sales & billing" section to the console Settings navigation.

## 1. How settings work today

| Concern | Where | Notes |
| --- | --- | --- |
| Declaration | `services/<svc>/settings-definitions.ts` (or `settings.ts`) via `defineSettings(module, {...})` from `@academorix/settings` (`packages/figentra/settings`) | Data and pure validators only. Listed in `services/platform/settings/definitions.ts`. |
| Codegen | `pnpm settings:gen`, which runs `pnpm --filter @academorix/backend settings:gen`, which runs `services/scripts/settings-gen.ts`. It emits `packages/academorix/api/src/generated/settings.ts` (`SettingKey`, `SettingValues`, `SETTINGS_FORM`, `SETTINGS_PAGES`, i18n keys, fingerprint). `settings:gen:check` fails CI on drift. | — |
| Scopes | `platform`, `plan` (read-only layer), `tenant`, `node` (a scope-tree node: organization / region / branch), `user` | Resolution runs platform → plan → tenant → node chain → user. `perTenantUser` keeps user values per academy. |
| Locks | `lockable: true`. A value written with `enforced: true` locks every lower scope. | Used by front desk, `appearance.*` and `privacy.leaderboards`. |
| Stricter-only | `stricterOnly: { kind }`, where `kind` is one of `min`, `max`, `superset`, `true` or `rank`. A lower scope may only tighten the value (`packages/figentra/settings/src/stricter.ts`, `resolve.ts`). | Used by `security.*` and `privacy.profile.visibility`. |
| Write checks | Registry → scope → permission → plan gate → lock → stricter → type → validator | `services/platform/settings/write.ts` |
| Secrets | `sensitivity: "secret"`. Stored AES-GCM under the academy data key and readable only by the declaring module. | SMS provider credentials |
| Consumers | `services/lib/settings-client` caches per tenant and is invalidated on `settings-changed`. | commerce reads **only** `scope: "tenant"` today (`services/money/commerce/settings-read.ts`). Branch-scoped money keys need node resolution there. |
| Console | Mixed. See §5.1. | — |

## 2. Inventory of today's registered keys (146)

Columns:
- **Page / group** come from the Registry `page` and `group` fields.
- **Module** is the owning service.
- **Scopes** are the scopes a value may be written at.

**`modules.*` (48 keys):** page `modules / catalogue`, module `config`, scopes `platform/tenant/user`, default `true`. The keys are:
- `accessLog`, `announcements`, `athletes`, `attendance`, `attendanceAnalytics`, `awards`, `bookings`, `coaches`;
- `competition`, `consents`, `credentials`, `documents`, `emergency`, `enrollment`, `expenses`, `facilities`;
- `families`, `financeOps`, `frontDesk`, `globalIds`, `goals`, `incidents`, `invoices`, `marketing`;
- `medical`, `medicalRecords`, `memberships`, `messages`, `pathways`, `payments`, `payroll`, `performance`;
- `pickup`, `privateSessions`, `raiseConcern`, `regions`, `reports`, `rosters`, `safeguarding`, `schedule`;
- `seasons`, `sports`, `staff`, `structure`, `studio`, `teams`, `trials`, `wearables`.

The other 98 keys:

| Page / group | Key | Module | Scopes | Default |
| --- | --- | --- | --- | --- |
| appearance / dashboards | `dashboard.layouts` | identity | tenant/user | `{"v":1,"dashboards":{}}` |
| appearance / formats | `locale.dateFormat` | identity | user | `"locale"` |
| appearance / formats | `locale.timeFormat` | identity | user | `"locale"` |
| appearance / formats | `locale.timezone` | identity | user | `"academy"` |
| appearance / icon | `appearance.appIcon` | identity | tenant/user, lockable | `"default"` |
| appearance / language | `appearance.digits` | identity | tenant/user, lockable | `"latn"` |
| appearance / language | `appearance.locale` | identity | user | `"en"` |
| appearance / layout | `appearance.density` | identity | user | `"comfortable"` |
| appearance / layout | `appearance.sidebar` | identity | user | `"auto"` |
| appearance / notices | `ui.dismissals` | identity | user | `{"v":1,"ids":[]}` |
| appearance / tables | `tables.layouts` | identity | user | `{"v":1,"tables":{}}` |
| appearance / tables | `tables.sharedViews` | identity | tenant | `{"v":1,"tables":{}}` |
| appearance / theme | `appearance.mode` | identity | user | `"system"` |
| appearance / theme | `appearance.preset` | identity | user | `"academy"` |
| appearance / theme | `appearance.textSize` | identity | user | `"md"` |
| appearance / tours | `tours.autoplay` | identity | user | `true` |
| appearance / tours | `tours.seen` | identity | user | `{"v":1,"seen":{}}` |
| billing / credits | `billing.credits.ai.academyCap` | tenancy | tenant | `0` |
| billing / credits | `billing.credits.sms.academyCap` | tenancy | tenant | `0` |
| billing / credits | `billing.credits.whatsapp.academyCap` | tenancy | tenant | `0` |
| branding / email | `branding.email.fromName` | tenancy | tenant | `""` |
| branding / email | `branding.email.replyTo` | tenancy | tenant | `""` |
| branding / platform | `branding.fallback` | tenancy | platform | `false` |
| branding / push | `branding.push.academyName` | tenancy | tenant | `true` |
| facilities / booking | `facilities.currency` | facilities | tenant | `"AED"` |
| facilities / booking | `facilities.publicBooking.enabled` | facilities | tenant | `false` |
| frontDesk / desk | `frontDesk.defaultBranch` | frontdesk | user | `""` |
| frontDesk / desk | `frontDesk.scanner.feedback` | frontdesk | user | `"soundHaptic"` |
| frontDesk / kiosk | `frontDesk.kiosk.autoSignOutMinutes` | frontdesk | tenant/node, lockable | `15` |
| frontDesk / kiosk | `reception.checkin.requireCode` | frontdesk | tenant/node, lockable | `false` |
| frontDesk / sharedDesk | `frontDesk.sharedDesk.allowedActions` | frontdesk | tenant/node, lockable | `["checkIn","pickupRelease","payments","visitors","…` |
| frontDesk / sharedDesk | `frontDesk.sharedDesk.devices` | frontdesk | tenant | `[]` |
| frontDesk / sharedDesk | `frontDesk.sharedDesk.guidedAccess` | frontdesk | tenant/node, lockable | `false` |
| frontDesk / sharedDesk | `frontDesk.sharedDesk.idleRelockMinutes` | frontdesk | tenant/node, lockable | `2` |
| frontDesk / sharedDesk | `frontDesk.sharedDesk.privacyCover` | frontdesk | tenant/node, lockable | `true` |
| frontDesk / sharedDesk | `frontDesk.sharedDesk.shiftEndSignOut` | frontdesk | tenant/node, lockable | `""` |
| frontDesk / sharedDesk | `frontDesk.sharedDesk.unlock` | frontdesk | tenant/node, lockable | `"biometricOrPasscode"` |
| frontDesk / till | `frontDesk.till.varianceReviewMinor` | frontdesk | tenant/node, lockable | `1000` |
| general / attendance | `attendance.absenceAlertAfter` | attendance | tenant | `2` |
| general / messaging | `messaging.editWindowMinutes` | messaging | tenant | `15` |
| general / units | `units.system` | tenancy | tenant | `"metric"` |
| marketing / consent | `marketing.consentText` | marketing | tenant | `{"en":"I agree to receive news, offers and event i…` |
| marketing / consent | `marketing.consentTextVersion` | marketing | tenant | `"2026-10-v1"` |
| marketing / delivery | `marketing.approvalThreshold` | marketing | tenant | `200` |
| marketing / delivery | `marketing.frequencyCap` | marketing | tenant | `3` |
| marketing / delivery | `marketing.quietHours` | marketing | tenant | `{"start":"21:00","end":"08:00"}` |
| marketing / delivery | `marketing.timezone` | marketing | tenant | `"Asia/Dubai"` |
| marketing / senders | `marketing.emailFromName` | marketing | tenant | `""` |
| marketing / senders | `marketing.emailReplyTo` | marketing | tenant | `""` |
| messaging / sms | `notifications.providers.sms.twilio.credentials` | notifications | tenant | `null` |
| messaging / sms | `notifications.providers.sms.unifonic.credentials` | notifications | tenant | `null` |
| notifications / channels | `notifications.preferences` | notifications | tenant/user | `{"schedule":{"in_app":true,"push":true,"email":tru…` |
| notifications / delivery | `notifications.delivery` | notifications | user | `"instant"` |
| notifications / delivery | `notifications.digestAt` | notifications | user | `"18:00"` |
| notifications / delivery | `notifications.quietHours` | notifications | tenant/user | `{"enabled":true,"start":"22:00","end":"07:00"}` |
| payments / autopay | `payments.autopay.allowed` | commerce | tenant | `true` |
| payments / autopay | `payments.autopay.enabled` | commerce | user | `false` |
| payments / booking | `booking.cancelWindowHours` | commerce | tenant | `24` |
| payments / booking | `booking.holdMinutes` | commerce | tenant | `10` |
| payments / booking | `extras.mode` | commerce | tenant | `"review"` |
| payments / booking | `payg.unpaid` | commerce | tenant | `"block"` |
| payments / credits | `credits.expiryDays` | commerce | tenant | `90` |
| payments / credits | `funding.parentOverride` | commerce | tenant | `false` |
| payments / receipts | `payments.receipts.email` | commerce | user | `true` |
| payments / residents | `pricing.residents.discounts` | commerce | tenant | `{}` |
| payments / residents | `pricing.residents.enabled` | commerce | tenant | `false` |
| payments / residents | `pricing.residents.proof` | commerce | tenant | `["national_id"]` |
| payments / revenue | `revenue.recognition` | commerce | tenant | `"consumption"` |
| platform / billing | `billing.dunning.readOnlyDays` | tenancy | platform/tenant | `14` |
| platform / billing | `billing.dunning.suspendDays` | tenancy | platform/tenant | `30` |
| platform / release | `platform.release.policy` | config | platform | `{"ios":{"minimumVersion":"0.0.0","forceUpdateBelow…` |
| platform / status | `platform.status` | config | platform | `"operational"` |
| platform / status | `platform.status.message` | config | platform | `""` |
| privacy / analytics | `privacy.analytics` | identity | user | `"unset"` |
| privacy / minors | `minor.messaging.guardianCopy` | messaging | platform | `true` |
| privacy / minors | `minor.messaging.peers` | messaging | tenant | `false` |
| privacy / minors | `minor.ownLogin.minAge` | people | tenant | `13` |
| privacy / profile | `privacy.leaderboards` | people | tenant/user, lockable | `true` |
| privacy / profile | `privacy.profile.visibility` | people | tenant/user, stricter-only (rank) | `"team"` |
| privateSessions / policy | `privateSessions.cancelHoursBefore` | scheduling | tenant | `24` |
| privateSessions / policy | `privateSessions.noShowFee` | scheduling | tenant | `"full"` |
| referrals / programme | `marketing.referralQualify` | marketing | tenant | `"first_payment"` |
| referrals / programme | `marketing.referralRewardMonths` | marketing | tenant | `1` |
| referrals / programme | `marketing.referralsEnabled` | marketing | tenant | `false` |
| security / factor | `security.factor.graceDays` | identity | platform/tenant, stricter-only (max) | `14` |
| security / factor | `security.factor.requireFor` | identity | platform/tenant, stricter-only (superset) | `[]` |
| security / password | `security.password.breachCheck` | identity | platform/tenant, stricter-only (true) | `true` |
| security / password | `security.password.minLength` | identity | platform/tenant, stricter-only (min) | `8` |
| security / session | `security.session.maxAgeHours` | identity | platform/tenant, stricter-only (max) | `720` |
| security / staffIdentity | `security.staff.requireVerifiedIdentity` | identity | platform/tenant, stricter-only (true) | `false` |
| support / chat | `support.chat.enabled` | support | platform/tenant | `false` |
| support / chat | `support.chat.mobile` | support | platform | `false` |
| support / chat | `support.intercom.appId` | support | platform | `""` |
| support / chat | `support.intercom.region` | support | platform | `"eu"` |
| support / help | `support.helpCentre.url` | support | platform | `"https://help.academorix.com"` |
| support / help | `support.mailbox` | support | platform | `"support@academorix.com"` |
| ui / dismissed | `ui.onboardingChecklist.dismissed` | identity | user | `false` |
| ui / dismissed | `ui.supportNotice.dismissed` | identity | user | `[]` |

### 2.1 Unregistered policy values (shadow stores)

| Store | Field | Default | Read by | Console |
| --- | --- | --- | --- | --- |
| `commerce_settings` (tenant JSON) | `currency` | `AED` | commerce (desk, payment config, fallback invoice currency) | not editable |
| ″ | `numbering.{invoicePrefix, creditNotePrefix, orderPrefix}` | `INV`, `CN`, `ORD` | `nextNumber()`: one gapless counter per **tenant** and kind, padded to 5 | Settings → General → Document numbers |
| ″ | `invoiceDueDays` | 7 | invoice issue | Finance → Plans settings |
| ″ | `dunning.{reminderDays, retryDays, suspendAfterDays}` | domain `DEFAULT_DUNNING_POLICY` | dunning | ″ |
| ″ | `freeze.{minDays, maxDays, maxDaysPerYear, noticeDays}` | domain `DEFAULT_FREEZE_POLICY` | membership freeze | ″ |
| ″ | `sibling.{secondChildBps, thirdPlusBps}` | 1000 / 1500 | pricing | ″ |
| ″ | `refundApprovalThreshold` | 50 000 minor | refunds | ″ |
| ″ | `prorateFirstPeriod`, `maxInstalments` | `true`, 6 | billing | ″ |
| ″ | `makeUpCreditExpiryDays` | 90 | billing (**duplicates** registered `credits.expiryDays`) | ″ |
| ″ | `planRecommendations`, `reportingCurrency` | `false`, `null` | recommendations, FX | ″ |
| `facility_settings` | `currency`, `public_booking_enabled` | — | facilities | **duplicates** registered `facilities.*` |
| `rpt_settings` | `currency`, `time_zone` | — | reports | — |
| `calendar_settings` | `time_zone`, season, breaks | — | scheduling | calendar page |
| `finance_settings` | expense policy, WPS employer id + routing | — | finance | finance pages |
| `tenancy.scope_settings` | everything under `specs.tsx` | page `defaults()` | **nobody** (demo seed only) | spec pages |

Tax is **data, not a setting**, and should stay that way:
- VAT/TRN, CR number, legal name and address live on the **business entity** (tenancy).
- Each scope node invoices through its own or an inherited entity (`services/money/commerce/issuer.ts`).
- The entity's country picks the regime: AE 5%, SA 15% + ZATCA, and so on (`packages/academorix/domain/src/commerce/tax.ts`).
- Prices are entered **net** and VAT is added per line with half-up rounding. All of this is hard-coded.

## 3. Magento 2 → academy reference map

| Magento section › group | Academy equivalent | Today |
| --- | --- | --- |
| **Stores › Store information** (name, phone, address, VAT number) | Business entity (legal name, TRN, CR, address) + branding | entity data (tenancy) + `branding.*` |
| **Stores › Website / Store / Store view** | Organization → region → branch (scope node); store view ≈ branch + locale | scope tree, `node` scope |
| **General › Locale options** (timezone, locale, weekday, units) | Academy timezone, default language, digits, units | `locale.*` (user), `appearance.digits`, `units.system`; academy timezone in 3 shadow stores + `marketing.timezone` |
| **Currency setup** (base, default display, allowed) | Billing currency per entity / branch, reporting currency, allowed checkout currencies | `commerce_settings.currency`, entity country → currency, `facilities.currency`, `reportingCurrency` |
| **Catalog › Price scope** (global / website) | Price book + regional plan prices | `region-price.ts`, price book (data) |
| **Catalog › Inventory / stock** | Class capacity, waitlist, seat hold | capacity is data. `booking.holdMinutes`. Waitlist toggle is dead (`scope_settings`). |
| **Catalog › Product fields auto-generation, recently viewed, layered navigation** | Plan / programme codes, family-app browse filters | not needed (later at most) |
| **Customers › Account options / password options** | Sign-up, minors' own login, password and 2FA policy | `security.*`, `minor.ownLogin.minAge` |
| **Customers › Customer groups** | Families / sibling group, residents, athlete categories | `pricing.residents.*` (registered), sibling (shadow) |
| **Customers › Address templates** | Address format on PDFs | hard-coded |
| **Sales › General** (hide totals, reorder) | Enrollment approval, auto-issue invoices | `extras.mode`, `payg.unpaid` |
| **Sales › Checkout** (guest checkout, T&C, cart lifetime) | Public booking, terms acceptance, seat-hold minutes | `facilities.publicBooking.enabled`, `booking.holdMinutes`; terms text dead |
| **Sales › Minimum order amount** | Minimum pay-link / top-up amount | wallet min top-up dead |
| **Sales › Order statuses / workflow** | Enrollment, booking and invoice states (`draft → issued → partially_paid → paid → overdue → void`) | fixed state machines, with no settings (correct). Only timings are policy. |
| **Sales › Pending payment order lifetime** | Seat hold, unpaid PAYG behaviour, unpaid-invoice auto-void | `booking.holdMinutes`, `payg.unpaid` |
| **Sales › Tax** (classes, calculation, display in catalogue / cart / invoice, FPT) | Tax regime by entity country; price entry net / gross; display inclusive / exclusive; rounding; show TRN | regime is data. Display, entry and rounding are hard-coded. `showTaxNumber` is dead. |
| **Sales › PDF print-outs** (logo, address, order number) | Invoice / receipt / credit note PDF: logo, footer, language, bank details | hard-coded (`commerce/pdf/invoice-document.tsx`, "Powered by Academorix" footer) |
| **Sales emails** (order, invoice, shipment, credit memo; copy to / method) | Invoice, receipt, refund, payment-due emails; finance copy-to; attach PDF | templates exist (notifications `copy.ts`, categories `invoice_issued`, `payment_*`, `refund_*`). No copy-to or attach-PDF switch. |
| **Credit memo** | Refund / credit note: approval threshold, request window, default method | threshold (shadow). No window, no method. |
| **Invoice / credit memo numbering** (prefix, sequence per store) | Prefix and sequence per entity / branch | prefixes (shadow, tenant), one tenant counter |
| **Payment methods** | Card (Stripe Connect), Apple Pay, desk cash, terminal ref, pay link / QR, wallet, card on file, autopay, instalments | `payments.autopay.*`, `maxInstalments` (shadow); `payments.methods` dead |
| **Reports** (year-to-date start, dashboard) | Fiscal-year start, reporting currency, revenue recognition | `revenue.recognition`, `reportingCurrency` (shadow) |
| **Notifications** | Notification channels, quiet hours, digest | `notifications.*` (registered) |
| (no Magento analogue) | Dunning, late fee, membership freeze / cancellation notice | dunning + freeze (shadow); no late fee; cancellation hard-coded |

## 4. Gap table: target settings

Conventions:
- Keys are `<area>.<subject>.<field>` in camelCase, like the existing keys.
- Money is integer minor units, rates are basis points, durations carry their unit in the name.
- **Scope** is where a value may be written. `node` means a branch, region or organization overriding the academy. All of these keys are `tenant` or `tenant/node`.
- **Exists?**
  - **partial (shadow)**: the value exists in a non-Registry store and moves.
  - **partial (dead)**: the console writes it but nothing reads it.
- Priority:
  - **v1.0**: a pilot academy cannot bill correctly without it.
  - **v1.1**: needed soon after the pilot.
  - **later**: no pilot need.

### 4.1 Invoices & numbering

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `invoicing.numbering.invoicePrefix` | tenant/node | `INV` | partial (shadow `commerce_settings.numbering.invoicePrefix`, tenant only) | commerce | **v1.0** |
| `invoicing.numbering.creditNotePrefix` | tenant/node | `CN` | partial (shadow) | commerce | **v1.0** |
| `invoicing.numbering.orderPrefix` | tenant/node | `ORD` | partial (shadow) | commerce | **v1.0** |
| `invoicing.numbering.receiptPrefix` | tenant/node | `RCT` | no (receipts carry no own number) | commerce | **v1.0** |
| `invoicing.numbering.sequence` (`tenant` \| `entity` \| `node`) | tenant | `tenant` (today's behaviour) | no. One counter per tenant and kind. | commerce | **v1.0** |
| `invoicing.numbering.padding` | tenant | 5 | no (hard-coded `padStart(5)`) | commerce | v1.1 |
| `invoicing.numbering.yearReset` | tenant | `false` | no | commerce | v1.1 |
| `invoicing.dueDays` | tenant/node | 7 | partial (shadow `invoiceDueDays`) | commerce | **v1.0** |
| `invoicing.lateFee.mode` (`off` \| `fixed` \| `percent`) | tenant/node | `off` | no | commerce | **v1.0** |
| `invoicing.lateFee.amountMinor` | tenant/node | 0 | no | commerce | **v1.0** |
| `invoicing.lateFee.percentBps` | tenant/node | 0 | no | commerce | **v1.0** |
| `invoicing.lateFee.graceDays` | tenant/node | 7 | no | commerce | **v1.0** |
| `invoicing.dunning.reminderDays` | tenant | domain default | partial (shadow) | commerce | v1.1 |
| `invoicing.dunning.retryDays` | tenant | domain default | partial (shadow) | commerce | v1.1 |
| `invoicing.dunning.suspendAfterDays` | tenant | domain default | partial (shadow) | commerce | v1.1 |
| `invoicing.autoIssue` (`draft` \| `issue`) | tenant | `issue` | no | commerce | v1.1 |
| `invoicing.unpaidVoidDays` | tenant | 0 (never) | no | commerce | later |

Validator for numbering:
- A `node` sequence needs a prefix that is distinct per node, so numbers stay unique across the academy.
- Changing `sequence` after the first issued invoice opens a new series and never renumbers. The console warns before saving.

### 4.2 Tax

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `tax.priceEntry` (`net` \| `gross`) | tenant/node | `net` (today) | no (hard-coded net) | commerce | **v1.0** |
| `tax.display.prices` (`inclusive` \| `exclusive`) | tenant/node | `inclusive` | no | commerce | **v1.0** |
| `tax.showTaxNumber` | tenant/node | `true` | partial (dead `scope_settings invoicing.showTaxNumber`) | commerce | **v1.0** |
| `tax.rounding` (`line` \| `document`) | tenant | `line` (today) | no (hard-coded line, half-up) | commerce | **v1.0** |
| `tax.defaultClass` (`standard` \| `zero` \| `exempt`) | tenant/node | `standard` | no (a per-product class is data) | commerce | v1.1 |

Notes:
- UAE and KSA consumer-price rules expect VAT-inclusive display. Confirm the `tax.display.prices` default with the pilot's accountant.
- The rate, regime, TRN and ZATCA profile stay **entity data**, not settings.

### 4.3 Currency & rounding

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `currency.default` | tenant/node | `AED` | partial: shadow `commerce_settings.currency`, registered `facilities.currency`, `facility_settings.currency` | commerce | **v1.0** |
| `payments.cash.roundingMinor` (0 = exact; 25 = AED 0.25) | tenant/node | 0 | no | commerce | **v1.0** |
| `currency.reporting` | tenant | `null` (= default) | partial (shadow `reportingCurrency`, `rpt_settings.currency`) | commerce | v1.1 |
| `currency.allowed` | tenant/node | `[]` (= default only) | no | commerce | v1.1 |

Precedence: the invoice currency stays the issuing entity's country currency. `currency.default` applies when a scope has no entity, and to desk and facilities prices.

### 4.4 Payments

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `payments.methods` (`card`, `applePay`, `cash`, `terminal`, `payLink`, `bankTransfer`, `wallet`) | tenant/node | all | partial (dead `scope_settings payments.methods`, different vocabulary) | commerce | **v1.0** |
| `payments.instalments.max` | tenant | 6 | partial (shadow `maxInstalments`) | commerce | v1.1 |
| `payments.payLink.expiryDays` | tenant | 7 | no | commerce | v1.1 |
| `payments.wallet.topUpEnabled` | tenant | `true` | partial (dead) | commerce | v1.1 |
| `payments.wallet.minTopUpMinor` | tenant | 1000 | partial (dead) | commerce | v1.1 |
| `payments.wallet.lowBalanceMinor` | tenant | 0 | partial (dead) | commerce | v1.1 |
| `payments.minimumAmountMinor` | tenant | 0 | no | commerce | later |

The existing `payments.autopay.allowed`, `payments.autopay.enabled` and `payments.receipts.email` stay as they are.

### 4.5 Refunds & cancellations

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `refunds.requestWindowDays` | tenant/node | 14 | no | commerce | **v1.0** |
| `memberships.cancel.noticeDays` | tenant/node | 0 | no | commerce | **v1.0** |
| `memberships.cancel.effective` (`periodEnd` \| `immediate`) | tenant/node | `periodEnd` (today) | no (hard-coded) | commerce | **v1.0** |
| `refunds.approvalThresholdMinor` | tenant | 50 000 | partial (shadow) | commerce | v1.1 |
| `refunds.defaultMethod` (`original` \| `wallet`) | tenant | `original` | no | commerce | v1.1 |
| `memberships.freeze.minDays` | tenant | domain default | partial (shadow) | commerce | v1.1 |
| `memberships.freeze.maxDays` | tenant | domain default | partial (shadow) | commerce | v1.1 |
| `memberships.freeze.maxDaysPerYear` | tenant | domain default | partial (shadow) | commerce | v1.1 |
| `memberships.freeze.noticeDays` | tenant | domain default | partial (shadow) | commerce | v1.1 |

The existing `booking.cancelWindowHours`, `booking.holdMinutes`, `privateSessions.cancelHoursBefore`, `privateSessions.noShowFee` and `payg.unpaid` stay. They move to this page.

### 4.6 Pricing, discounts & catalogue

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `memberships.proration` (`daily` \| `none` \| `nextPeriod`) | tenant | `daily` (= today's `prorateFirstPeriod: true`) | partial (shadow boolean + dead `scope_settings` enum) | commerce | v1.1 |
| `discounts.sibling.secondChildBps` | tenant/node | 1000 | partial (shadow; dead `siblingPct` conflicts) | commerce | v1.1 |
| `discounts.sibling.thirdPlusBps` | tenant/node | 1500 | partial (shadow) | commerce | v1.1 |
| `catalogue.recommendations` | tenant | `false` | partial (shadow `planRecommendations`) | commerce | v1.1 |
| `catalogue.waitlist.enabled` | tenant/node | `true` | partial (dead `seasons.waitlist`) | scheduling | v1.1 |
| `catalogue.waitlist.offerHoldHours` | tenant/node | 24 | no | scheduling | v1.1 |
| `enrollment.approval` (`auto` \| `review`) | tenant/node | `review` | no | people | v1.1 |
| `enrollment.seasonCutoff` (MM-DD) | tenant | `12-31` | partial (dead `seasons.defaultCutoff`) | people | v1.1 |
| `checkout.terms.required` | tenant | `true` | no | commerce | v1.1 |
| `checkout.guest.enabled` | tenant/node | `false` | partial (`facilities.publicBooking.enabled`, facilities only) | commerce | v1.1 |
| `catalogue.priceScope` (`tenant` \| `node`) | tenant | `node` | partial (region prices) | commerce | later |

`credits.expiryDays` stays. The shadow `makeUpCreditExpiryDays` is dropped in its favour.

### 4.7 Documents & PDFs

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `documents.pdf.footerText` (`{ en, ar }`) | tenant/node | `{}` (empty: legal line from the entity only) | no (hard-coded "Powered by Academorix") | commerce | **v1.0** |
| `documents.policies.refund` (`{ en, ar }`, printed on invoice and shown at checkout) | tenant/node | `{}` | partial (dead `policies.refund`) | commerce | **v1.0** |
| `documents.policies.terms` (`{ en, ar }`) | tenant | `{}` | partial (dead `policies.terms`) | commerce | v1.1 |
| `documents.pdf.logo` (`academy` \| `none`) | tenant/node | `academy` | no (wordmark only) | commerce | v1.1 |
| `documents.pdf.language` (`payer` \| `academy` \| `bilingual`) | tenant | `bilingual` | no | commerce | v1.1 |
| `documents.pdf.bankDetails` (show masked IBAN for transfers) | tenant/node | `false` | no | commerce | v1.1 |
| `documents.contact.email` | tenant/node | `""` | no | tenancy | v1.1 |
| `documents.contact.phone` | tenant/node | `""` | no | tenancy | v1.1 |
| `documents.pdf.paperSize` (`A4` \| `letter`) | tenant | `A4` | no | commerce | later |
| `documents.pdf.showOrderNumber` | tenant | `true` | no | commerce | later |
| `customers.address.format` | tenant | `gcc` | no | tenancy | later |

### 4.8 Finance emails

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `emails.finance.copyTo` (addresses; invoice, receipt, refund, credit note) | tenant/node | `[]` | no | notifications | **v1.0** |
| `emails.finance.attachPdf` | tenant | `true` | no | notifications | **v1.0** |
| `emails.finance.copyMethod` (`bcc` \| `separate`) | tenant | `bcc` | no | notifications | v1.1 |

Templates stay in the notifications copy editor (`services/platform/notifications/copy.ts`), not in settings. `branding.email.fromName` and `branding.email.replyTo` stay.

### 4.9 Locale & reports

| Key | Scope | Default | Exists? | Owner | Priority |
| --- | --- | --- | --- | --- | --- |
| `locale.academyTimezone` | tenant/node | `Asia/Dubai` | partial: `calendar_settings.time_zone`, `rpt_settings.time_zone`, `marketing.timezone` | tenancy | v1.1 |
| `locale.defaultLanguage` | tenant | `en` | partial (user-only `appearance.locale`) | identity | v1.1 |
| `reports.fiscalYearStart` (MM-DD) | tenant | `01-01` | no | reports | v1.1 |
| `reports.weekStart` | tenant | `monday` | no | reports | later |

### 4.10 Counts

- **v1.0: 24.**
  - Numbering: 5
  - Due days: 1
  - Late fee: 4
  - Tax: 4
  - Currency and rounding: 2
  - Payment methods: 1
  - Refund window and cancellation: 3
  - PDFs and policies: 2
  - Finance emails: 2
- **v1.1: 40.**
- **later: 7.**
- **Total: 71**, of which 19 replace shadow `commerce_settings` fields.

### 4.11 Top 10 pilot-critical gaps

1. **Invoice numbering per entity or branch.** There is one tenant-wide counter and tenant-only prefixes in a shadow store. A multi-entity academy can't get a gapless series per TRN.
2. **No late fee** of any kind.
3. **Tax price entry and display are hard-coded** (net entry, VAT added). Inclusive display can't be chosen.
4. **"Show tax number" toggle is dead.** It saves to `scope_settings` and nothing reads it. The same is true of the ZATCA toggle on the spec page.
5. **No refund request window.**
6. **Membership cancellation notice and effective date are hard-coded.**
7. **No finance email copy-to or attach-PDF.** Accounts teams can't get invoice and receipt copies.
8. **PDF legal footer is hard-coded** ("Powered by Academorix"). There is no academy footer and no refund-policy line.
9. **Currency has four sources**: commerce shadow, `facilities.currency` (registered) plus `facility_settings`, `rpt_settings`, and entity country. There is no single branch-overridable setting.
10. **No cash rounding at the desk, and `payments.methods` is dead.** A branch can't turn off cash or card.

Also fix in v1.0 (no new key): remove or rewire the dead `memberships.siblingPct` and `memberships.proration` fields. They contradict the real sibling and proration values.

## 5. Re-organisation proposal

### 5.1 How the console renders settings today

There are three renderers for three stores:

1. **Framework pages** (spec 049) are rendered from `SETTINGS_FORM` and `SETTINGS_PAGES`:
   - `apps/console/src/components/dashboard/settings/framework/*`;
   - routes `/settings/security`, `/settings/appearance` and `/settings/referrals`.

   Most registered pages have **no console route**: `payments`, `frontDesk`, `marketing`, `privacy`, `privateSessions`, `billing`, `facilities`, `general`. `/settings/:page` goes to the *spec* renderer, not the framework one. Some are reached through `customPage`, or only from mobile.
2. **Coded spec pages** (`specs.tsx`, route `/settings/:page`) are cards of fields saved to `tenancy.scope_settings` (the dead values in §2.1), plus embedded components (Stripe Connect, billing, domains, data export).
3. **Hand-built domain pages** read service APIs:
   - `/settings/invoicing` (entities, ZATCA);
   - `/settings/general/numbering` and Finance → Plans settings (`commerce_settings`);
   - `/settings/organization` (entities);
   - Marketing → Settings and others.

The navigation itself is a hand-written list (`settings/registry.ts`, 30 items in a `tenant` block and a `scope` block).

### 5.2 Recommendation

1. **One store.**
   - Every policy value becomes a Registry key.
   - `commerce_settings` policy fields, `facility_settings.currency`, `rpt_settings`, `calendar_settings.time_zone` and `marketing.timezone` move into the Settings Service.
   - The `scope_settings` page blobs are retired. `scope_settings` stays only for genuine UI-only values, if any remain, otherwise it is dropped.
   - Business entities, ZATCA profile, price books, plans and templates stay domain data.
2. **No renames of registered keys.**
   - `page`, `group` and `order` are metadata, and values are stored by `key`, so re-grouping needs no migration.
   - New keys use the target prefixes (`invoicing.*`, `tax.*`, `currency.*`, `refunds.*`, `documents.*`, `emails.*`).
   - Existing names that read oddly in the new tree (`booking.*`, `payg.unpaid`, `extras.mode`, `credits.expiryDays`, `pricing.residents.*`, `revenue.recognition`) keep their keys and only change `page` and `group`.
   - If a rename is ever needed, add `replaces?: string` to `SettingSpec`: the resolver reads the old key when the new one is unset, and a backfill copies it. Don't build that until the first rename.
3. **Backfill plan for shadow → Registry**, one migration per service:
   - Read each tenant's `commerce_settings` (or other) row.
   - Write only the fields that **differ from the new Registry default** as tenant-scope values through settings' internal write. The actor is `system:migration`, recorded in history.
   - Switch the consumer to `settings-read`, keeping the old row as a fallback for one release.
   - Then drop the column or row.
   - `scope_settings` values are **not** backfilled. Nothing honoured them, so importing them would silently change billing. List them in a one-time "please review" notice instead.
4. **Console navigation (Magento-style sections → groups → fields).** Render every page below with the framework renderer. Hand-built cards (Stripe Connect, entities, ZATCA, templates) attach through `customPage`.
   - **Academy:** Organization & entities (store information), Branding, Users, Structure, Plan & billing, Security, Privacy, Audit, Integrations, AI, Modules.
   - **Sales & billing** (new section):
     - **Invoices & numbering:** numbering, due days, late fee, dunning, auto-issue.
     - **Tax:** entry, display, rounding, show TRN, default class. Links to entities and ZATCA.
     - **Currency:** default, reporting, allowed, cash rounding.
     - **Payments:** methods, Stripe Connect, autopay, instalments, pay links, wallet.
     - **Refunds & cancellations:** refund window, approval, method; membership cancellation and freeze; booking / private-session cancellation, holds, PAYG unpaid, extras.
     - **Pricing & discounts:** sibling, residents, proration, credits, recommendations.
     - **Documents & PDFs:** footer, policies, logo, language, bank details, contact.
     - **Finance emails:** copy-to, attach PDF, method, and a link to notification copy.
     - **Accounting:** revenue recognition, fiscal year.
   - **Catalogue & enrollment:** plans (link), waitlist, enrollment approval, season cut-off, terms at checkout.
   - **Operations:** Front desk, Facilities, Attendance, Calendar.
   - **Communication:** Notifications, Messaging, Marketing, Referrals.
   - **Personal** (user scope): Appearance, Notifications, Privacy.
   - The section level lives only in the console `registry.ts` (a `section` field on `SettingsItem`), not in the Registry.
   - Inside each page, the Registry `group` is the Magento "group" and the key is the "field".
   - The branch picker in the settings shell sets the `node` scope. Inherited values show their source, as the framework already does.

## 6. Effort (agent-sized slices, at most about 2000 changed lines each)

### v1.0: 7 slices, about 6–7k lines

| # | Slice | Est. lines |
| --- | --- | --- |
| 1 | Declare the 24 v1.0 keys: commerce and notifications definitions, `node` scope, validators (prefix regex, distinct node prefixes), EN/AR/RU labels, `settings:gen` | ~700 |
| 2 | Numbering and due days on the Registry. `counters` keyed by (kind, sequence scope id). Node-aware `settings-read` for the issuing scope. Backfill numbering and `invoiceDueDays` from `commerce_settings`. Receipt numbers. Tests. | ~1500 |
| 3 | Late fee: domain function, daily job that issues a late-fee debit line once per invoice after grace, ledger posting, notification, tests | ~1200 |
| 4 | Tax entry, display and rounding, plus cash rounding: gross split on entry, document-level rounding option, inclusive display in family app and console price formatting, desk cash rounding line | ~1400 |
| 5 | Refund window, membership cancellation notice / effective, `payments.methods` enforcement at desk, checkout and pay link | ~1000 |
| 6 | PDFs and finance emails: footer and refund-policy text on the PDF, `copyTo` and `attachPdf` in the notifications email path | ~800 |
| 7 | Console "Sales & billing" section on the framework renderer. Remove dead spec-page fields (`invoicing.showTaxNumber`, `zatca`, `memberships.*`, `payments.methods`). Branch-override UI check. | ~900 |

### v1.1: 5 slices, about 6k lines

| # | Slice | Est. lines |
| --- | --- | --- |
| 8 | Move the remaining `commerce_settings` fields (dunning, freeze, sibling, instalments, refund threshold, reporting currency, recommendations, proration; drop `makeUpCreditExpiryDays`) with backfill. Retire the Finance → Plans settings form. | ~1600 |
| 9 | Consolidate currency and timezone shadow stores (`facility_settings.currency`, `facilities.currency` → `currency.default`; `rpt_settings`; `calendar_settings.time_zone`; `marketing.timezone`) | ~1200 |
| 10 | Wallet, pay-link expiry, `currency.allowed`, `refunds.defaultMethod`, `tax.defaultClass`, `invoicing.autoIssue`, numbering padding and year reset | ~1300 |
| 11 | Catalogue and enrollment: waitlist, enrollment approval, season cut-off, terms at checkout, guest checkout. Retire `scope_settings` page blobs. | ~1400 |
| 12 | PDF logo, language, bank details, contact; finance email copy method; `reports.fiscalYearStart`; `locale.defaultLanguage` | ~800 |

Order: slices 1 → 2 → (3, 4, 5, 6 in parallel) → 7. Slice 2 is the only one that touches a money migration, and it needs a reviewer on the counter change.

## 7. Risks and open questions

- **Behaviour changes hidden in defaults.** Every new key defaults to today's behaviour except `tax.display.prices = inclusive`. That one changes what families see, and the owner and the accountant must confirm it.
- **Numbering sequence change mid-year.** Switching `sequence` opens new series. Never renumber issued documents, and require distinct prefixes per node.
- **Node scope in commerce.** `settings-read.ts` resolves `tenant` only. Branch overrides need resolution at the *issuing scope* of each document, not the caller's view scope.
- **Dead values users already saved.** Values in `scope_settings` were never honoured. Don't import them silently; show a one-time review notice.
- Not verified here: the mobile settings surfaces, and whether every registered page without a console route is reachable through a `customPage` link.
