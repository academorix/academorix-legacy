# Spec 057 — App icons, branding everywhere, persona settings, first-run audit (owner brief, 2026-10-11)

Status: **draft for owner review**. Target: **v1.1** (after the 1.0 release). Tasks: `cbc6fc6270:docs/history/REMAINING-TASKS.md` rows 15.19–15.21, 15.51, 15.52 (V.n ids)
(V.1 …). Library decision: `apps/academorix/help/src/internal/adr/0002-alternate-app-icons.md`.

The brief is based on the code on `main` as of 2026-10-11. It builds on spec 042 (Member
Config, `services/platform/config`), 043 (theming, `services/platform/identity/tenancy/src/modules/theme/actions/theme.action.ts`, `@academorix/theming`),
044 (auth frame), 045 (onboarding journeys, `services/academorix/academy/onboarding`), 049 (settings framework,
`services/platform/settings`), 053 (walkthrough stories), 054 (mobile staff mode) and 056 (UX standard).
Spec 056's rule holds here as well: reuse → configure → compose; one primitive per interaction;
no placeholder controls.

**Vocabulary.** Spec 049 scopes are `platform | plan | tenant | node | user`. This brief uses
**academy** for `tenant`, **member** for `user` and **branch** for `node`. "Lock" means a value
written with `enforced: true` on a `lockable` key, which blocks overrides at every lower scope.

---

## 1. Goals

1. A member can choose the app's home-screen icon from a few variants. The academy sets the
   default, and the iOS 18 dark and tinted appearances work.
2. Academy branding (logo, colours, name, sender name) reaches every surface the academy's
   members see: transactional email, push, PDFs, the in-app first run and the console sign-in.
   One source of truth feeds all of them, falls back to Academorix branding, and is
   plan-gated in one place.
3. Every persona gets a complete, well-organised settings set. Each setting is a spec 049 key
   with a scope, a default and a lock owner.
4. Every persona gets a complete first run. §6 lists the gaps.

## 2. Non-goals

- Downloadable or per-academy logo app icons (see ADR 0002; white-label apps are a separate
  product decision).
- Per-academy custom sending domains (named as **later** in §4.6).
- A new settings storage. Everything goes through spec 049, or through an owner service's
  custom page that still saves through it (`ui.customPage`).

---

## 3. App icon controls

### 3.1 What exists

- `apps/academorix/mobile/app.json`: one icon, `./assets/brand/icon.png`, used for both `icon` and
  `ios.icon` (a string, so there are no iOS 18 dark or tinted appearances). Android has
  `adaptiveIcon` with `foregroundImage`, `monochromeImage` (Android 13 themed icons) and
  `backgroundColor #B5FF56`.
- `app.config.ts` passes `app.json` through. It changes the config only for personal-team
  device builds. Any new config plugin goes in `app.json` `plugins`.
- Appearance lives in `components/appearance/appearance-editor.tsx`, on mobile Settings. Staff
  see `BrandingReadOnly`.
- No alternate-icon library is installed. SDK: `expo ~57.0.25`.

### 3.2 Variants (closed, coded set)

`APP_ICON_VARIANTS` in `@academorix/domain`. It is data: id, i18n label and preview asset.
The binary ships these icons:

| id | Look | iOS 18 appearances | Android |
| --- | --- | --- | --- |
| `default` | volt mark on night (today's icon) | light / dark / tinted | adaptive + monochrome |
| `paper` | night mark on paper | light / dark / tinted | adaptive + monochrome |
| `night` | volt mark on pure black (OLED) | light / dark / tinted | adaptive + monochrome |
| `mono` | graphite monochrome | light / dark / tinted | adaptive + monochrome |
| `academy-<colourway>` × 6 | Academorix mark on one of six fixed academy colourways (owner picks in V.1, from the brand kit sport colours) | light / dark / tinted | adaptive + monochrome |

Academy-branded variants are **colourways, not logos**. A logo in the binary needs one build
per academy and the logo owner's rights (App Review 5.2). It also cannot change without a
store release. An academy picks the colourway closest to its brand. The set stays at 10 icons
or fewer to keep the binary small and the picker scannable.

### 3.3 Primary icon (iOS 18)

`ios.icon` becomes `{ light, dark, tinted }` (Expo's appearance-variant form). The dark
appearance is a transparent-background mark. The tinted one is a greyscale mark the system
tints. The alternate icons use the same three appearances through the plugin's `ios: { light,
dark, tinted }` entries. The V.2 spike also checks an Icon Composer `.icon` file for iOS 26
Liquid Glass, and how the plugin handles it. Whatever V.2 finds is recorded in ADR 0002.

### 3.4 Behaviour

- **Setting:** `appearance.appIcon` (enum of variant ids). Scopes: academy and member.
  Default: `default`. Lockable at academy scope: a locked academy hides the picker and the
  app offers the academy's icon instead.
- **Effective value** comes from Member Config (`/me/config`, spec 042) the way the other
  appearance keys do. The applied icon is device state. The device stores the applied variant
  id locally (`academorix.appIcon.applied`) so the app can tell "academy changed its default"
  apart from "the member chose".
- **Member picks** (mobile Settings → Appearance → App icon): a grid of previews, with the
  current icon marked by a check plus text (colour is never the only signal). A tap writes the
  member-scope value and calls `setAlternateAppIcon`, then gives haptic feedback. Before the
  first change the picker says: "iOS will confirm the change with a short message." On Android
  the switch runs when the app next goes to the background, and the copy says so.
- **Academy default changes** while the member has no override: on the next foreground the app
  shows a form sheet: "<Academy> uses a new app icon. Use it? · Keep current". Nothing changes
  without a tap, so the iOS alert always follows a deliberate action. A dismissed offer is not
  shown again for that variant.
- **Several academies:** the icon is per device. The member's own choice wins. Without one, the
  active academy's default is offered on an academy switch, using the same sheet.
- **Unsupported** (`supportsAlternateIcons === false`, e.g. some Android launchers): hide the
  row and say nothing.
- **Console:** Settings → Branding gains an "App icon" card. It shows the variant picker with
  phone previews (light, dark, tinted) and a "Members can change it" switch, which is the lock.
  It saves through 049 with `settings.tenant.edit`.
- **Analytics:** `app_icon_changed { variant, source: "member" | "academy_offer" }`. Catalogued,
  no personal data.

### 3.5 Risks

The iOS alert cannot be suppressed (only private APIs can, and App Review rejects them). On
Android, alias switching can remove pinned shortcuts. A store build is needed to add a variant.
Library SDK 57 compatibility is unproven until V.2.

---

## 4. Branding everywhere

### 4.1 What exists

- **Source:** `services/platform/identity/tenancy/src/modules/theme/actions/theme.action.ts`, `GET/PATCH /tenancy/theme`. It stores the Tenant
  Theme Input: logo pair, primary, accent, radius, font, `defaultMode`, `allowUserMode`.
  `themeWire()` already serves "summaries for email". The comments carry two seams:
  `INTEGRATION(042)` (gate on the `branding` entitlement) and `INTEGRATION(049)` (becomes key
  `branding.theme`).
- **Entitlement:** `academyBranding` in `packages/academorix/api/src/core/flags.ts`. Every plan has it (owner
  decision 2026-10-04).
- **Email:** `@academorix/emails` has one frame (`components/layout.tsx`).
  - Academy mail (`academy: { name, logoUrl, palette }`) shows the academy crest and name in
    the band and ends "Powered by Academorix". `palette` comes from
    `packages/figentra/backend-kit/src/core/academy-email-palette.ts` and is contrast-safe.
  - Academorix mail (`academy: null`) covers verify-email, magic-link, reset-password,
    new-sign-in, account-exists, password-breached and trial-reminder.
  - Every template has EN + AR, and AR is RTL. The frame is light-only, and
    `dark-mode.ts` undoes Outlook's recolouring.
  - **From:** always `Academorix <notifications@academorix.com>` (`EMAIL_FROM`). The only
    exception is marketing, which uses `fromWithName(academy name | marketing.emailFromName)`.
    `marketing.emailReplyTo` exists for marketing only.
  - `apps/academorix/help/src/internal/standards/emails.md` "Open" lists DMARC, Resend webhooks, a per-academy reply-to and the Arabic
    review.
- **Console sign-in:** `apps/academorix/console/src/functions/auth-branding.function.ts` reads the workspace hint (from
  the subdomain or `?workspace=`). It shows the logo, name and colour from the bootstrap
  `academy` hint, or from the browser's own memory of academies until 042 lands. Then
  `sign-in.tsx` feeds the theme before the console opens.
- **Bootstrap:** `GET /config/bootstrap` (public) returns an `academy` hint with id, slug, name,
  logos, theme input and powered-by. The hint comes from an invite token or a workspace slug.
- **Push:** `core.ts` sends `n.title` as-is, with no academy context.
- **PDFs:** D4 (TASKLIST X.63, invoice PDF EN + AR). The renderer is not built yet.
- **Splash:** the native splash is in the binary (`expo-splash-screen`, symbol light/dark), so
  it cannot be academy-branded.

### 4.2 One branding read: `brandingFor(tenantId)`

There is one internal function in `services/platform/identity/tenancy`, exposed as an internal endpoint and used
through `~encore/clients`. It returns:

```ts
interface AcademyBranding {
  academy: { id: string; name: string; shortName: string | null };
  logo: { light: FileRef | null; dark: FileRef | null; mark: FileRef | null }; // absolute signed/public-asset URLs for email
  palette: EmailPalette;          // from toEmailPalette, contrast-checked
  theme: TenantThemeInputWire | null;
  email: { fromName: string; replyTo: string | null };
  source: "academy" | "fallback"; // fallback = Academorix branding
}
```

- **Plan gate in one place:** if the plan lacks `academyBranding`, the function returns
  `source: "fallback"`. This retires the `INTEGRATION(042)` seam: every surface calls this
  function and none checks the plan itself.
- **Fallback chain:** no logo → name only (as the band does today). No theme → Academorix
  night band and volt rule. A colour that fails contrast → Academorix band (`toEmailPalette`
  already guarantees this). Branding unreachable within a 2 s deadline → fallback, and the send
  still goes out.
- **Cache:** the `tenancy-runtime` keyspace, 5 min TTL, invalidated by `tenant-updated`.
- **Logos in email** must be absolute URLs that image proxies can fetch. They are served from
  the public brand-asset path, never a signed private URL that expires in an inbox.

### 4.3 Email

| Mail | Frame today | v1.1 rule |
| --- | --- | --- |
| staff-invite, announcement, session-change, payment-*, document-request, pickup-notice, incident-report, digest, report-digest, lead-message | academy | unchanged, now through `brandingFor` |
| **verify-email, magic-link, reset-password** | Academorix | **academy frame when exactly one academy context is known**: an invite token in the flow, a workspace hint on the request (subdomain / `?workspace=`), or exactly one active membership. Otherwise Academorix. The account is global (identity), so a guess is never made. |
| **new-sign-in, password-breached, account-exists** | Academorix | stay Academorix-framed (security mail must look the same everywhere; phishing training relies on that) |
| trial-reminder | Academorix | stays (it is Academorix billing the academy) |

- **From name:** the display name is `branding.email.fromName` (default: the academy name). The
  **address stays `notifications@academorix.com`**, the verified domain. SPF and DKIM stay
  aligned and DMARC passes, so only the display name changes. The sanitiser strips CR/LF,
  quotes, `<>`, `@` and URLs, caps the name at 64 characters, and refuses names that impersonate
  Academorix or a mailbox provider. Marketing keeps `marketing.emailFromName`, which falls back
  to `branding.email.fromName`.
- **Reply-To:** `branding.email.replyTo` (academy scope; validated; verified by a one-time
  code to that address before it is used). This closes EMAILS.md open item 5 for transactional
  mail.
- **Dark mode:** the frame stays light-only by default, which is predictable everywhere. v1.1
  adds `prefers-color-scheme: dark` styles for the clients that honour them (Apple Mail, iOS
  Mail, Outlook for Mac). Those styles use the academy palette's dark band, the dark logo from
  the logo pair (a transparent PNG), and sheet and text tokens from the brand kit's night
  surfaces. Gmail and Outlook keep the forced-inversion guards that exist today. Done means:
  screenshots in Apple Mail light/dark, Gmail app dark and Outlook dark, attached to the PR.
- **RTL Arabic:** the frame already sets `dir`/`lang`. v1.1 adds bidi isolation
  (`<bdi>` / `dir="auto"`) around the academy name, child names and amounts, so a Latin academy
  name in an Arabic mail (or the reverse) doesn't reorder the sentence. It also honours the
  recipient's `appearance.digits` (Arabic-Indic digits) in amounts and dates, and closes the
  native-speaker review (EMAILS.md open item 6).
- **Deliverability:**
  - DMARC record `p=none` → `p=quarantine` after two clean weeks of reports
    (EMAILS.md open item 2).
  - BIMI is **optional** and needs `p=quarantine` or `p=reject` plus a VMC or CMC certificate
    (owner cost). BIMI can only show the **Academorix** logo, because the From domain is
    Academorix's. Academy logos never appear as a BIMI avatar, and the docs say so to avoid a
    false promise.
  - One-click `List-Unsubscribe` applies to non-mandatory mail only.
  - Per-academy sending domains (Resend domains, DKIM per academy) are **later**: a paid-plan
    candidate.

### 4.4 Push

- iOS: the **academy short name** goes in the APNs `subtitle` (Expo push `subtitle`). Android:
  the title is prefixed `"<Short name> · "`. Both apply **only when the member belongs to two or
  more academies**. With one academy the title stays as written, because the app name already
  shows above it.
- Safeguarding, medical and incident pushes keep the existing rule: no child name, no detail.
- `branding.push.academyName` (academy scope, default `true`) lets an academy turn the prefix
  off.

### 4.5 PDFs (D4)

The D4 renderer (TASKLIST X.63; its ADR picks React PDF or HTML → PDF) takes `AcademyBranding`.
The letterhead has the logo (light), the academy name and a primary-colour rule. The footer
carries "Powered by Academorix" and the legal line. The PDF is RTL for Arabic, with the brand
kit's Arabic font (Tajawal) embedded. The fallback is the Academorix letterhead. Stored in
private files and served through signed URLs only (existing rule).

### 4.6 In-app and console

- **Mobile splash:** stays Academorix (it is native and in the binary). Right after it, when the
  app knows the academy (a cached `tenancy` theme, or a bootstrap hint from an invite or
  universal link), it shows the academy's logo on a 400 ms transition, or none under Reduce
  Motion. The existing theme runtime then paints the academy theme. That runtime already
  exists (`lib/theme-runtime.tsx`, spec 043).
- **Mobile welcome / invite landing** (new, §6.3): shows the academy's logo and name from the
  bootstrap `academy` hint, with "Powered by Academorix".
- **Onboarding celebration** (`app/onboarding.tsx` final step): the academy's logo and name.
- **Console sign-in on the academy subdomain:** switch `auth-branding.ts` from the local-memory
  fallback to the bootstrap `academy` hint once 042's bootstrap is live. Add the academy name to
  `<title>`. A per-academy favicon is **next**.
- **Fallback everywhere:** no hint, an unknown slug or a missing entitlement gives Academorix
  branding. Nothing about an unknown slug is disclosed (existing rule).

### 4.7 Settings keys (branding)

| Key | Scopes | Default | Lock | Write permission | Status |
| --- | --- | --- | --- | --- | --- |
| `branding.theme` | academy | baseline (null) | n/a | `settings.tenant.edit` | exists as `/tenancy/theme`; becomes a 049 key with `ui.customPage: "branding"` (043's seam) |
| `branding.email.fromName` | academy | academy name | n/a | `settings.tenant.edit` | new |
| `branding.email.replyTo` | academy | null | n/a | `settings.tenant.edit` | new (verified address) |
| `branding.push.academyName` | academy | `true` | n/a | `settings.tenant.edit` | new |
| `appearance.appIcon` | academy, member | `default` | academy | academy: `settings.tenant.edit`; member: own | new |
| `branding.fallback` | platform | Academorix | platform | operator | new (operator kill-switch: force fallback during an incident) |

All keys are plan-gated with `planGate: "academyBranding"` except `appearance.appIcon` at member
scope, which is always available.

---

## 5. Persona settings and recommendations

### 5.1 What exists

- **049 keys today:**
  - identity: `security.password.*`, `security.factor.*`, `security.session.maxAgeHours`,
    `appearance.digits` (academy, member; lockable), `appearance.locale`,
    `appearance.density`, `appearance.sidebar`, `locale.dateFormat`, `locale.timeFormat`,
    `locale.timezone`, `tours.autoplay`, `tours.seen`.
  - tenancy: `units.system`.
  - marketing: `marketing.*`.
  - config: `modules.*`, `platform.*`.
  - commerce has a definitions file too.
  - 043's `appearance.mode`, `appearance.preset` and `appearance.textSize` are named in a
    comment but **not declared**.
- **Owner-service settings (not 049 keys):**
  - Notification preferences (`services/platform/notifications`): per category × channel, instant or
    digest, quiet hours, `digestAt`, per-child for guardians. Screen:
    `app/notifications/preferences.tsx`.
  - Consents (`app/consent.tsx`, people consents).
  - Biometric unlock and pay confirmation: device-local, `lib/biometrics`.
  - Calendar subscription: `app/calendar-subscribe.tsx`, a one-way ICS link.
  - Footbar connection: `app/footbar/connect`.
  - Payment methods: `app/payment-methods`.
  - Per-athlete data export: `POST /people/athletes/:id/data-export`.
  - Account deletion: `app/account-deletion.tsx`.
- **Mobile Settings** (`app/settings.tsx`), in order:
  1. Personal setup row
  2. Appearance editor (+ read-only branding for staff)
  3. Notifications (preferences, inbox)
  4. Security (biometric unlock, pay confirmation, privacy choices)
  5. `UserSettings` (049 member keys for mobile: language, digits …)
  6. Help
  7. About
  8. Delete account
  The list is the same for every persona.
- **Finding:** two quiet-hours defaults disagree. `ONBOARDING_QUIET_HOURS` is 21:00–07:00;
  the notifications domain default is 22:00–07:00. V.23 settles on one value.

### 5.2 Organisation (mobile Settings IA, v1.1)

The structure is the same for every persona. A section appears only when the persona has at
least one key in it. Rows come from 049 definitions (`surfaces: ["mobile"]`) through
`UserSettings`, plus `ui.customPage` rows for owner services.

1. **Account:** profile, Academorix ID, sign-in and security, linked academies
2. **Appearance:** mode, academy theme preview, app icon, text size, reduce motion, haptics
3. **Language and region:** language, digits, calendar, date/time format, week start, timezone
4. **Notifications:** per type × channel, delivery (instant / digest), quiet hours, smart
   reminders, digests
5. **Persona section:** Family / My training / Coaching / Front desk / Academy
6. **Privacy and data:** visibility, consents, analytics consent, data export, access log
   (guardians)
7. **Connected:** calendar subscription, wearables, payment methods
8. **Help, About, Delete account**

Console keeps the Preferences drawer (056 §2) for member keys. The academy-scope defaults and
locks live in Settings → **Member defaults** (new framework page, V.29).

### 5.3 Settings by persona

Columns: **Scopes** (the scopes it may be written at) · **Default** · **Lock** (who can lock
it for lower scopes) · **Status** (exists / new / custom page).

#### Account (every persona)

| Setting | 049 key | Scopes | Default | Lock | Status |
| --- | --- | --- | --- | --- | --- |
| Appearance mode | `appearance.mode` | academy, member | academy's `branding.theme.defaultMode` (baseline `dark`, as `DEFAULT_APPEARANCE` today) | academy (= `allowUserMode: false`) | new (043 declares) |
| Theme preset | `appearance.preset` | member | academy theme | — | new (043) |
| Text size | `appearance.textSize` | member | `system` (Dynamic Type / font scale, capped at 200 %) | — | new (043) |
| Reduce motion | `appearance.reduceMotion` | member | `system` | — | new |
| Haptics | `appearance.haptics` | member | `true` | — | new |
| App icon | `appearance.appIcon` | academy, member | `default` | academy | new (§3) |
| Language | `appearance.locale` | member | device → `en` | — | exists |
| Digits | `appearance.digits` | academy, member | `latn` | academy | exists |
| Calendar system | `locale.calendar` | academy, member | `gregory` (`islamic-umalqura` shown alongside, display only) | academy | new |
| Week starts on | `locale.weekStart` | academy, member | by academy country (Sat / Sun / Mon) | academy | new |
| Date / time format, timezone | `locale.dateFormat`, `locale.timeFormat`, `locale.timezone` | member | `locale` / `locale` / `academy` | — | exists |
| Quiet hours | `notifications.quietHours` | academy, member | 22:00–07:00 on (V.23 confirms) | platform for mandatory kinds (they always bypass) | custom page (notifications) |
| Notification matrix | `notifications.preferences` | academy, member | catalogue defaults per category × channel | platform locks mandatory kinds; academy can lock a channel off (e.g. SMS) | custom page (notifications) |
| Delivery mode, digest time | `notifications.delivery`, `notifications.digestAt` | member | `instant`, `18:00` | — | custom page |
| Product analytics consent | `privacy.analytics` | member | `false` (opt-in) | — | exists as a consent → declare as key |
| Tours | `tours.autoplay` | member | `true` | — | exists |
| Biometric unlock / pay confirm | device-local | — | off | academy may *require* pay confirm via `security.payments.requireBiometric` | device + new academy key |
| Data export (account) | action, not a key | — | — | — | new: `POST /me/data-export`, emailed (branded) link |

#### Guardian / family

| Setting | 049 key | Scopes | Default | Lock | Status |
| --- | --- | --- | --- | --- | --- |
| Per-child notifications | `notifications.preferences` (per child) | member | inherit the guardian's | — | exists (custom page) |
| Autopay | `payments.autopay.enabled` | member (per academy, `perTenantUser`) | `false` | academy can disable via `payments.autopay.allowed` | new |
| Autopay allowed | `payments.autopay.allowed` | academy | `true` | academy | new |
| Receipt by email | `payments.receipts.email` | member | `true` | — | new |
| Pickup code required | `safety.pickup.codeRequired` | academy, branch | `true` | academy (members cannot turn it off) | new |
| Calendar subscription | action (`calendar-subscribe`) | — | — | — | exists |
| Shared family calendar (co-guardians) | `family.sharedCalendar` | member | `true` | — | new (**next**) |
| Child profile visibility | `privacy.child.visibility` | academy, member | `team` | academy (floor; a guardian can be stricter) | new, `stricterOnly` |
| Photo / media consent | consent record | — | none (opt-in) | — | exists (consents) |
| Access log | action | — | — | — | exists |

#### Athlete — adult (18+)

| Setting | 049 key | Scopes | Default | Lock | Status |
| --- | --- | --- | --- | --- | --- |
| Profile visibility | `privacy.profile.visibility` | academy, member | `team` (`team` / `academy` / `private`) | academy floor | new |
| Show on leaderboards | `privacy.leaderboards` | academy, member | `true` | academy | new |
| Wearable auto-sync | `wearables.autoSync` | member | `true` | — | new |
| Share wearable data with coaches | consent record (Footbar) | — | as consented | — | exists |
| Goal reminders | `goals.reminders` | member | `weekly` | — | new |
| Autopay / receipts | as guardian | | | | |

#### Athlete — minor (under 18)

The defaults are safe, and the guardian or academy holds the locks. A minor never sees a
control that would loosen safety.

| Setting | 049 key | Scopes | Default | Lock | Status |
| --- | --- | --- | --- | --- | --- |
| Profile visibility | `privacy.profile.visibility` | academy, member | `team` | **platform**: never `academy`-wide for a minor; the guardian may make it stricter | new |
| Leaderboards | `privacy.leaderboards` | academy, member | `false` | academy; guardian may turn on | new |
| Guardian copied on staff threads | `minor.messaging.guardianCopy` | platform | `true` | platform (safeguarding rule, not changeable) | new (codifies existing messaging rule) |
| Direct messages from other athletes | `minor.messaging.peers` | academy | `false` | academy | new |
| Own login allowed from age | `minor.ownLogin.minAge` | academy | per owner decision 4.7 (rec. 13) | academy | new |
| Wearables | needs guardian consent (exists) | | | | |
| Notification types | the guardian's choice, read-only for the minor | | | | exists |

#### Coach

| Setting | 049 key | Scopes | Default | Lock | Status |
| --- | --- | --- | --- | --- | --- |
| Weekly availability | `coach.availability` | member (`perTenantUser`) | none | — | new, custom page (scheduling) |
| Default session length | `coach.session.defaultMinutes` | academy, member | 90 | academy | new |
| Session reminder lead | `coach.session.reminderMinutes` | member | 60 | — | new |
| RSVP summary time | `coach.rsvpSummary.at` | member | 2 h before | — | new |
| Default attendance mark | `attendance.defaultStatus` | academy, branch, member | `unmarked` | academy | new |
| Late after (min) | `attendance.lateAfterMinutes` | academy, branch | 10 | academy | new |
| Attendance closes after (h) | `attendance.closeAfterHours` | academy | 24 | academy | new |
| Offline attendance | `attendance.offline` | member | `true` | — | new (pairs with TASKLIST 5.13) |
| Medical card access | policy, not a setting | | on-duty window only | platform | exists (stated so nobody adds a toggle) |

#### Staff / front desk

| Setting | 049 key | Scopes | Default | Lock | Status |
| --- | --- | --- | --- | --- | --- |
| Default branch | `frontDesk.defaultBranch` | member | the first granted branch | — | new |
| Scanner sound / haptic | `frontDesk.scanner.feedback` | member | `sound+haptic` | — | new |
| Kiosk auto sign-out (min) | `frontDesk.kiosk.autoSignOutMinutes` | academy, branch | 15 | academy | new (054 / 5.14) |
| Check-in needs code | `reception.checkin.requireCode` | academy, branch | `false` | academy | new |
| Cashier close reminder | `frontDesk.cashier.closeReminder` | member | 30 min before close | — | new (**next**, X.71) |

#### Admin / owner

| Setting | 049 key | Scopes | Default | Lock | Status |
| --- | --- | --- | --- | --- | --- |
| Branding, sender, reply-to, push prefix, app icon | §4.7 | academy | | | |
| Member defaults + locks | every member key above with academy scope | academy | per key | academy | new page (V.29) |
| Notification catalogue defaults | console Settings → Notifications | academy | catalogue | academy | exists |
| Security policy | `security.*` | platform, academy | platform floor | stricter-only | exists |
| Units | `units.system` | academy | `metric` | — | exists |
| Weekly owner digest | `academy.digest.weekly` | member | `true` (owner / admin) | — | new |
| Require biometric for payments | `security.payments.requireBiometric` | academy | `false` | academy | new |

### 5.4 Recommendations per persona

Status key: **MVP** = in v1.1 tasks · **next** = v1.2 · **later** = backlog.

**Guardian / family**

| # | Recommendation | When |
| --- | --- | --- |
| G1 | Smart RSVP reminder: nudge only when the child usually attends and hasn't answered 24 h before | MVP |
| G2 | Weekly family digest (Sunday 18:00): next week's sessions, payments due, documents to sign, coach notes, all in one branded email | MVP |
| G3 | Family shared calendar: co-guardians see the same events and who is on pickup | next |
| G4 | Pickup rota: assign which guardian collects each session; the on-duty coach sees it | next |
| G5 | Carpool board per team: opt-in families offer seats; no address shown until both accept | later |
| G6 | "Leave now" travel nudge from the session venue (on-device only, no location sent) | later |
| G7 | Payment-due smart timing: send on the family's usual payday (learned from past payments) | next |
| G8 | Autopay with a 3-day heads-up before each charge | MVP |
| G9 | Document expiry countdown (ID, medical) with a one-tap upload | MVP |
| G10 | Progress highlights: one card when the coach publishes an assessment, never a raw score | next |
| G11 | Sibling view: one schedule across all children, colour plus initial | MVP |
| G12 | Absence report in two taps ("Not coming", with a reason) that tells the coach | MVP |
| G13 | Kit / equipment checklist per session type | later |

**Athlete (adult and minor)**

| # | Recommendation | When |
| --- | --- | --- |
| A1 | Progress nudges: "3 sessions to your attendance goal" (positive framing only, no streak shaming) | MVP |
| A2 | Personal bests from wearables, celebrated once | next |
| A3 | Weekly training summary (load, sessions, distance) | next |
| A4 | Goal check-in prompt every 2 weeks, linked to the coach's goals | MVP |
| A5 | Pre-session readiness check (sleep, soreness: 3 taps), visible to the coach only | later |
| A6 | Match-day card: kick-off, venue, kit, meet time | MVP |
| A7 | Recovery reminders after high-load sessions (wearable-driven) | later |
| A8 | Minor-safe mode: no peer DMs, no public leaderboards, guardian sees what the athlete sees | MVP |
| A9 | Skill-video library per position (from the coach's plans) | later |
| A10 | Birthday and milestone moments (100th session) in the academy feed, opt-in | later |

**Coach**

| # | Recommendation | When |
| --- | --- | --- |
| C1 | Coach workload insights: sessions, hours and athletes per week vs the last 4 weeks; flag over 25 h | MVP |
| C2 | RSVP summary push 2 h before: going / not going / no answer, with one tap to chase | MVP |
| C3 | Attendance-at-risk list: athletes who missed 2 of the last 3 sessions | MVP |
| C4 | Session templates from past plans (one tap to reuse) | next |
| C5 | Availability exceptions (leave, tournaments) feeding scheduling conflicts | MVP |
| C6 | Offline attendance with later sync (TASKLIST 5.13) | MVP |
| C7 | Post-session quick notes by voice-to-text (on-device dictation) | next |
| C8 | Assessment reminders when a cycle is due | next |
| C9 | Squad balance hint (ages, positions) when picking a match squad | later |
| C10 | Weekly coach digest: attendance trend, assessments due, messages waiting | MVP |
| C11 | Cover request: ask another coach to take a session, with a head-coach approval | next |
| C12 | Weather alert for outdoor venues 3 h before | later |

**Staff / front desk**

| # | Recommendation | When |
| --- | --- | --- |
| S1 | Today's arrivals board (expected vs checked in), live | MVP |
| S2 | Late-pickup alert: child still on site 15 min after the session ends | MVP |
| S3 | Unpaid-balance badge at check-in (amount hidden; "see finance") | next |
| S4 | Quick walk-in registration with a family invite link | next |
| S5 | Cashier close-out summary with variance | next |
| S6 | Kiosk mode lock (TASKLIST 5.14) | MVP |
| S7 | Visitor log for non-members at the gate | later |
| S8 | Shift handover note | later |
| S9 | Lost-and-found board | later |
| S10 | Pickup-code scan sound and haptic tuning per device | MVP |

**Admin / owner**

| # | Recommendation | When |
| --- | --- | --- |
| O1 | Weekly owner digest: revenue, collections, attendance, new sign-ups, churn risk | MVP |
| O2 | Branding health check: logo contrast, missing dark logo, sender name, reply-to verified | MVP |
| O3 | Families-to-chase list (invites not accepted, documents missing; TASKLIST 4.6) | MVP |
| O4 | Coach workload overview across the academy (C1 aggregated) | next |
| O5 | Churn-risk flag: attendance drop plus a failed payment | next |
| O6 | Capacity heatmap per venue / time slot | next |
| O7 | Settings audit view: who changed which member default or lock, when | MVP (049 audit exists; surface it) |
| O8 | Fee reminder policy simulator (who gets what, when) | later |
| O9 | Season-close checklist | later |
| O10 | Benchmark against similar academies (aggregated, opt-in) | later |
| O11 | App-icon and branding preview on a real phone frame (light / dark / tinted) | MVP (V.12) |
| O12 | Member-defaults templates ("Football academy, GCC") applied at setup | next |

---

## 6. Mobile onboarding and first-run audit

### 6.1 What exists on `main`

| Screen / piece | File | Who sees it | Notes |
| --- | --- | --- | --- |
| Router gate | `app/index.tsx` | everyone | signed out → `/sign-in`; `summary.personal.autoOpen` → `/onboarding`; otherwise the persona root (`lib/persona.ts`: coach, family, athlete) |
| Sign-in | `app/sign-in.tsx` | everyone | Auth Frame (044): brand header, tip line, email + password, two-step code. No sign-up and no welcome before it |
| Forgot password | `app/forgot-password.tsx` | everyone | form sheet, request only |
| Personal Journey | `app/onboarding.tsx` | everyone whose run `shouldAutoOpen` (not started, or in progress and not deferred) | spec 045 steps: language → appearance → notifications (push primer inline, OS prompt only after "Turn on") → preferences → security (passkey, two-step, biometric) → celebration. **The same steps for every persona.** Answers are cached on the device (`lib/onboarding.ts`) and synced |
| Resume row | `PersonalSetupRow` in `app/settings.tsx` | anyone with an unfinished journey | plus the security reminder |
| Sample-data banner, Academy setup card | `components/shared/me-screen.tsx` | owner / admin on the Me tab | read-only progress, "Continue in the console" |
| Switch academy / profile / scope | `app/switch-academy.tsx`, `switch-profile.tsx`, `switch-scope.tsx` | multi-membership / multi-persona | reachable from Me, not part of the first run |
| Privacy choices | `app/consent.tsx` | everyone | from Settings |
| Front desk | `app/front-desk/index.tsx` | `reception.checkin` holders | no first run |

**Open PR #34** ("walkthrough stories, push primer, first-run flow"; spec 053; TASKLIST 5.3 / 5.5 /
5.8) adds:

- a story on the first focus of each persona tab (coach Today / Roster / Plans / Me; family
  Home / Schedule / Progress / Payments / Family; athlete Home / Schedule / Progress / Goals / Me)
- one `push-primer` component as the only caller of the OS prompt (onboarding, `/notifications/push`,
  and after the first tab story)
- a soft verify-email sheet (Skip snoozes it for 7 days) and a share-academy-link sheet
- a first-run checklist on the home tabs
- Settings → Tours

### 6.2 What each persona sees today (main + PR #34)

- **Guardian / family:** sign-in → Personal Journey → family home with the checklist and tab
  stories. **No** child setup, no profile completion, no pickup-people or medical-card prompt.
- **Athlete (adult):** sign-in → Personal Journey → athlete home and stories. No profile, goal
  or wearable prompt.
- **Athlete (minor):** the same as an adult, which is the gap. There is no guardian-managed
  path, no minor-safe defaults explanation, and own-login age is undecided (4.7).
- **Coach:** sign-in → Personal Journey → Today and stories. No roster intro, no availability,
  no first-attendance walk-through.
- **Staff / front desk:** sign-in → Personal Journey → the persona root. No camera primer for the
  scanner, no branch pick, no kiosk explanation.
- **Owner / admin:** Personal Journey, plus the read-only academy setup card. Setup itself is in
  the console (correct).

### 6.3 Target first run (per persona)

The core is shared: **welcome → sign-in / invite → academy pick → personal journey → permission
primers in context → profile completion → persona step → home checklist + stories.**

| Step | Today | Missing (task) |
| --- | --- | --- |
| Welcome (value slides, "Sign in", "I have an invite", "Find my academy") | none: sign-in is the first screen | V.32 (branded when a hint exists, §4.6) |
| Invite / claim (`/join/:token`) | not in the app (TASKLIST 4.3) | depends on 4.3; V.32 routes to it |
| Academy pick (≥2 memberships) | switch-academy exists, not in the first run | V.33 |
| Personal journey | exists | add the text size, reduce motion and haptics options to the appearance step (V.24) |
| Permission primers | push only (PR #34) | V.34: camera (scanner, pickup photos), calendar (add to calendar), biometrics, all through one generalised primer; asked at first use, never all at once |
| Profile completion | none | V.35: photo, phone, preferred name; guardian emergency contact |
| Guardian: child setup | none (4.4 designed) | V.36: per child, medical card, pickup people, consents, documents; links into the 4.4 checklist |
| Athlete: adult / minor | none | V.38: adult gets goals and wearable connect; minor gets the minor-safe explainer, guardian-managed items read-only, and own login only from `minor.ownLogin.minAge` |
| Coach: roster intro | stories only | V.37: my teams → my athletes (with medical-card access explained) → first attendance walk-through → set availability |
| Staff: front desk | none | V.39: branch pick, camera primer, scanner practice scan, kiosk explainer |
| Home checklist + stories | PR #34 | extend the checklist items per persona from the steps above |

---

## 7. Cross-cutting rules

- Screens use hooks from `@academorix/api/react` only. Tenant and scope come from the session.
- Every string lives in `packages/figentra/i18n/assets/lang/{en,ar,ru}.json` (AR reviewed by a native
  speaker).
- Every new pressable has an accessible label. Colour is never the only signal (the selected
  icon variant shows a check plus text).
- Analytics: catalogued events only, no personal data (`@academorix/analytics`).
- Settings keys: declare in the owning service's `settings.ts`, run `pnpm academorix gen settings`, add the
  EN / AR labels. An academy-scope key names its permission. A member key a minor must not
  loosen uses `stricterOnly` or a platform lock.
- No secrets anywhere. The From address and DNS records are public. A BIMI certificate or
  DNS change is a human (Y) task.

## 8. Open questions for the owner (V.1)

1. Icon set: the four base variants plus six academy colourways. Which six colours?
2. Account mail branding: do verify / magic-link / reset use the academy frame when a single
   academy context is known (§4.3)?
3. BIMI: buy a VMC or CMC for academorix.com (cost), or skip?
4. Minor own-login age (4.7 decision, rec. 13), and whether peer DMs stay off by default.
5. Weekly digest day and time for the GCC (rec. Sunday 18:00 local).
