# App Privacy answers (App Store Connect → App Privacy)

What to click in App Store Connect → the app → **App Privacy** for version **1.1.0**. `eas metadata:push`
does **not** set these answers; a person enters them by hand. Every answer comes from the code as of
this commit and from the modules that are **on in production** (`packages/academorix/api/src/core/flags.ts`,
`pilot: true`; mobile routes are mapped in `apps/academorix/mobile/src/functions/modules.function.ts`). If a module is switched on
later (live card payments, marketing, global ids), revisit this page
**before** that release. See "When to revisit" at the bottom. (2026-10-14: messaging and medical
profiles are on for pilot academies and are declared above. Footbar wearables are **off** in
production, so no fitness data is declared until `wearables` is turned on.)

Updated 2026-11-30 (ACA-2563, Legal v2.2 T17): `marketing` is on in production (owner "all on",
28 Nov, FIG-88), so the contact rows carry the marketing purpose; Academorix AI is on from day 1
(owner, 25 Nov), so AI questions are declared and the AI section below says where they go; Sensitive
Info is **Yes** (CTO, 25 Nov). `pnpm academorix mobile store-disclosures` (`packages/academorix/cli/src/core/scripts/deploy/store-disclosures.mjs`, in
`pnpm repo:check:test`) reads the build facts below from the code and fails when an answer here or in
`PLAY-CONSOLE.md` no longer matches them.

## Build facts these answers rest on

Generated from `app.json`, `store.config.json`, `flags.ts` (production defaults), `lib/stripe.ts`,
the settings catalogue and `legal-gates.ts`. Do not edit by hand: when a fact changes, run
`pnpm academorix mobile store-disclosures --write`, then re-read every answer that depends on it.

<!-- store-disclosures:facts:begin (generated: pnpm academorix mobile store-disclosures --write) -->
| Build fact | Value |
| --- | --- |
| Store version | 1.1.0 (`app.json` 1.1.0) |
| Android permissions | `CAMERA`, `RECORD_AUDIO`, `READ_CALENDAR`, `WRITE_CALENDAR`, `USE_BIOMETRIC`, `USE_FINGERPRINT`, `NFC` |
| Android blocked permissions | `AD_ID`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` |
| Apple advisory | kidsAgeBand null, medical INFREQUENT_OR_MILD, unrestricted web false, gambling false |
| Module `messages` in production | on |
| Module `community` in production | off |
| Module `marketing` in production | on |
| Module `wearables` in production | off |
| Module `medicalRecords` in production | on |
| Module `payments` in production | on |
| Amazon Bedrock in production | on |
| AI platform default provider | anthropic |
| Bedrock Region | eu-north-1 (Sweden) |
| Claude API inference geography | us (United States) |
| Saved AI conversations (`ai.threads`) | on |
| Video AI (`ai.video.summaries`, `ai.video.ask`) | off, off |
| Mobile refuses a live Stripe key | yes |
| Youngest own login (`minor.ownLogin.minAge` min) | 13 |
| Under-13 profiles gate closed in production by default | yes |
<!-- store-disclosures:facts:end -->

Privacy policy URL: `https://academorix.com/legal/privacy` (ar: `https://academorix.com/ar/legal/privacy`).

## Step 1: "Do you or your third-party partners collect data from this app?"

**Yes.**

## Step 2: Tracking

**"Do you or your third-party partners use data for tracking?" → No** for every data type.

- No advertising SDK, no IDFA, no `AppTrackingTransparency` prompt, no data broker.
- PostHog (product analytics) is first-party analytics for our own app only. It is created only
  when `EXPO_PUBLIC_POSTHOG_KEY` is set, starts **opted out** (`defaultOptIn: false`) and sends only
  after the person says yes on the consent screen (`apps/academorix/mobile/src/app/consent.tsx`,
  `apps/academorix/mobile/src/components/analytics/analytics.tsx`). Autocapture, lifecycle events and session replay are off.

## Step 3: Data types

"Linked" = linked to the user's identity (the account). Purposes use Apple's names. "App
Functionality" is the main purpose for nearly everything: the app exists to run the member's academy
life.

| Apple data type | Collected? | Linked? | Tracking? | Purposes | Where in the code / why |
| --- | --- | --- | --- | --- | --- |
| **Contact Info → Name** | Yes | Yes | No | App Functionality, Developer's Advertising or Marketing | Account profile; child's name in "Request a place" (`packages/figentra/forms/src/core/schemas/registration-request.schema.ts`); names of pickup people (`app/safety/pickup-person.tsx`). |
| **Contact Info → Email Address** | Yes | Yes | No | App Functionality, Developer's Advertising or Marketing | Sign-in (`app/sign-in.tsx`), account, academy emails; marketing email only after an opt-in (see Phone Number). |
| **Contact Info → Phone Number** | Yes | Yes | No | App Functionality, Developer's Advertising or Marketing | Guardian and pickup-person phone numbers. Marketing: an academy's promotional email, SMS or push to a guardian or adult athlete who opted in (module `marketing` on; never a minor; an opt-in is needed in both the consent ledger and the notifications layer). |
| **Contact Info → Physical Address** | No | — | — | — | Not asked in the app. |
| **Contact Info → Other User Contact Info** | No | — | — | — | — |
| **Health & Fitness → Health** | Yes | Yes | No | App Functionality | Incident and injury reports (`src/app/safety/report-incident.tsx`, module `incidents` on) and each athlete's medical **status** (available / injured / cleared; module `medical` on). Full medical profiles (allergies, conditions, medication, clearances) are **on** for pilot academies (`medicalRecords: pilot true`). |
| **Health & Fitness → Fitness** | No (v1.0) | — | — | — | The `wearables` (Footbar) module is **off** in production (`wearables: pilot false`, `PILOT_OFF_MODULES` in `packages/academorix/api/src/core/flags.ts`; the production Footbar app is registered but the module stays off), so the app collects no wearable session data and `/footbar` shows Coming soon. Change to **Yes / Linked / App Functionality** the day an operator turns `wearables` on for a pilot academy (see "When to revisit"). |
| **Financial Info → Payment Info** | No (v1.0) | — | — | — | Card payment uses Stripe PaymentSheet, but `apps/academorix/mobile/src/functions/stripe.function.ts` refuses any live key, so no card can be entered in a production build. Change to **Yes / Linked / App Functionality** the day live card payments ship (the card number stays inside Stripe's SDK, but Apple counts third-party SDK collection as yours). |
| **Financial Info → Credit Info / Other Financial Info** | No | — | — | — | — |
| **Location → Precise / Coarse** | No | — | — | — | No `expo-location`, no geofence on mobile. The "location" field on an incident report is free text typed by the coach. |
| **Sensitive Info** | Yes | Yes | No | App Functionality | CTO decision 2026-11-25: declared, because the app handles medical cards and profiles and free text (medical conditions, safeguarding concerns) that can carry Apple's sensitive categories. Face ID is handled by iOS (`expo-local-authentication`); the app never receives biometric data. |
| **Contacts** | No | — | — | — | The app never reads the address book. |
| **User Content → Emails or Text Messages** | Yes | Yes | No | App Functionality | In-app messaging threads (`messages: pilot true`). Age rating: answer **Yes** to messaging / chat. |
| **User Content → Photos or Videos** | Yes | Yes | No | App Functionality | Photos of pickup people (camera or photo library: `expo-image-picker`, `expo-camera`), stored in private object storage. |
| **User Content → Audio Data** | Yes | Yes | No | App Functionality | Voice messages in a conversation (`src/components/messages/voice.tsx`, `expo-audio`; row 2.70): recorded only while the member has the recorder open, up to 5 minutes, sent as a message attachment to private object storage. The camera and photo pickers keep the microphone off. |
| **User Content → Gameplay Content** | No | — | — | — | — |
| **User Content → Customer Support** | Yes | Yes | No | App Functionality | In-app support requests (`src/app/help/contact.tsx`): category, message, app version. |
| **User Content → Other User Content** | Yes | Yes | No | App Functionality | Uploaded documents, e-signatures (`app/documents/`), consent choices, incident report text, "Request a place" message, emergency-alert answers ("I'm safe" / "Need help"); **Academorix AI** questions (up to 2,000 characters) and saved conversations (kept 90 days after the last message), see "Academorix AI" below. |
| **Browsing History / Search History** | No | — | — | — | — An Academorix AI question is not a search of the app's content; it is kept as a conversation and declared under Other User Content (counsel question S2 in `cbc6fc6270:docs/history/reviews/ai-privacy-notice-2026-11-26/store-privacy-labels-ai.md`). |
| **Identifiers → User ID** | Yes | Yes | No | App Functionality | Account id, used by the server for every request. |
| **Identifiers → Device ID** | Yes | Yes | No | App Functionality | The APNs push token, registered against the account when the person turns on notifications (`apps/academorix/mobile/src/functions/push.function.ts`, `useRegisterPushDevice`). ⚠ See uncertainty 1. |
| **Purchases → Purchase History** | Yes | Yes | No | App Functionality | Invoices, orders, refunds and memberships (modules `invoices`, `payments`, `memberships` on). |
| **Usage Data → Product Interaction** | Yes, *only if `EXPO_PUBLIC_POSTHOG_KEY` is set in the production EAS environment* | **No** | No | Analytics | Screen views and catalogued events, after consent. The mobile app never calls `analytics.identify()`, so events are not tied to the account. If no PostHog key is set for production, answer **No** for this row. |
| **Usage Data → Advertising Data / Other Usage Data** | No | — | — | — | — |
| **Diagnostics → Crash Data** | Yes | No | No | App Functionality | Sentry (`@sentry/react-native`, ADR 0008, `apps/academorix/mobile/src/functions/error-reporting.function.ts`) sends crash and error reports with `sendDefaultPii: false`, no screenshots, no view hierarchy and no user id, to an EU-hosted Sentry org whose project has "Prevent Storing of IP Addresses" on (owner decision 2026-10-18). Apple's own crash reports (from users who share them with developers) are not counted. |
| **Diagnostics → Performance Data** | No | — | — | — | Sentry performance tracing is off (`tracesSampleRate: 0`). Expo Observe (startup/render metrics) is **not** installed, see `apps/academorix/docs/src/internal/adr/0028-expo-insights-no-observe.md`. |
| **Diagnostics → Other Diagnostic Data** | Yes | No | No | Analytics | `expo-insights`: one request per app launch to Expo (`i.expo.dev`) with a random per-install id (the same one `expo-updates` already sends), app version, platform and OS version. No account, device name, IDFA/IDFV or IP stored by us. |
| **Other Data → Other Data Types** | Yes | Yes | No | App Functionality | A child's date of birth and gender in "Request a place" (`registration-request.ts`). ⚠ See uncertainty 2. |

## Academorix AI: where data goes and whose permission is asked

App Review guideline 5.1.2(i) asks an app to say where personal data goes to a third-party AI and to
get permission first. Facts from the build (production defaults, see the table above):

- **Providers.** **HELD until the AWS cutover** (ACA-3058; CTO ruling 3, 2 Dec 2026): enter this
  answer in App Store Connect only after the operator clears the 26 Nov `ai.provider.default` =
  "bedrock" production override at the cutover, so the store facts match production; until then the
  answer entered before stays. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. Academorix AI uses two providers. The
  platform default (`ai.provider.default`) is the Claude API (Anthropic), with inference in the
  **United States** (`ai.anthropic.inferenceGeo` `us`). Amazon Bedrock, in Region `eu-north-1`,
  **Sweden**, is the fallback. An academy may choose either provider for requests without athlete
  data, and such a request that fails on one provider may be tried once on the other. A request that
  carries athlete data always runs on Amazon Bedrock in Sweden, whatever the academy chose (the
  operator gate `ai.provider.anthropicAthleteData` is off in production); it is never sent to the
  Claude API, and if Amazon Bedrock cannot take it, it is refused and nothing is sent. Both act for us
  as processors, so neither is "tracking" and no data type is added: the data is the same rows, used
  for App Functionality.
- **What is sent.** The question a person types, and the records the answer needs (first names,
  ages, teams, attendance, results, balances) from our server, not from the phone. Dictation turns
  speech into text on the device (`requiresOnDeviceRecognition`); no audio goes to a model.
- **What is never sent.** Medical, safeguarding, injury and incident records
  (`services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts`).
- **Children.** An athlete under 18 gets no AI: the server refuses (`minors-rule.ts`) and the app
  offers none. A child's records reach a model only after a guardian agrees on the family consent
  screen (`app/family-consent.tsx`), which names the places: AI in Sweden (Amazon Bedrock) and the
  United States (Anthropic), video analysis in the Netherlands (Google Cloud).
- **Permission.** The academy's owner or admin accepts the AI notice before AI runs for the academy;
  each person sets what the AI may do for them in AI permissions (`app/ai/permissions.tsx`,
  `ai.permissions`); the AI settings sheet shows the provider and Region in effect
  (`app/ai/settings.tsx`).
- **Video AI** (`ai.video.*`) is **off** in production, so no footage goes to a GPU provider from
  this build. When it is turned on, name Google Cloud in the Netherlands here and in the Play form.

**Open (not a build answer):**

1. **A member's own first question.** No one-time notice naming the provider is shown to a coach or
   guardian before their first AI question (`apps/academorix/mobile/src/components/ai/`). Whether 5.1.2(i) needs one
   beyond the academy notice, the guardian's per-child consent and AI permissions is counsel question
   S3; if it does, it is a UI build item that needs a board first (`apps/academorix/docs/src/internal/standards/ui.md`).
2. **Legal text vs build: resolved (ACA-3058, 2 Dec 2026).** Legal v2.2.1
   (`apps/academorix/landing/src/constants/marketing/content/docs/legal-v22.generated.ts`) names
   Sweden (`eu-north-1`) for Amazon Bedrock, as the build, the family consent screen and the
   in-force legal v1.0.3 do.

## Age rating (App Store Connect → Age Ratings)

The advisory in `store.config.json` (`apple.advisory`) is pushed by `eas metadata:push`; Apple's newer
questions are answered by hand (`apps/academorix/docs/src/internal/runbooks/mobile-release.md` section 3, "Age / content rating").

- Kids category: **No** (`kidsAgeBand: null`).
- Medical or Treatment Information: `INFREQUENT_OR_MILD` (medical cards and status).
- Messaging and Chat: **Yes** (module `messages` on).
- User-Generated Content: **Yes**. The community (posts, stories, comments) is off in production
  but an operator can switch it on for an academy without a new build, and the 1.1.0 notes describe it.
- Advertising **No**; Unrestricted Web Access **No**; Gambling **No**; Parental Controls **No**; Age
  Assurance **No** (accounts are created by the academy; own logins start at 13).
- Academorix AI adds no age-rating answer of its own: athletes under 18 get no AI.
- Record the rating App Store Connect computes in the release notes of the runbook.

## Things to decide or confirm (uncertainties)

1. **Push token as "Device ID".** Apple does not spell out whether an APNs token is a "Device ID".
   It is a device-level identifier stored against the account, so declaring it is the cautious
   answer. Dropping it is defensible too; pick one and keep it consistent with the Play Data
   safety form.
2. **Date of birth.** Apple has no DOB type. "Other Data Types" is the closest. Some apps declare it
   under Contact Info → Other User Contact Info; "Other Data" is more accurate.
3. **Children's data.** The app is not in the Kids category (`kidsAgeBand: null`), but it handles
   data about children on behalf of academies. Nothing in Apple's label covers that directly. Say it
   plainly in the privacy policy (it does) and in the review notes (they do).
4. **PostHog key in production.** `apps/academorix/docs/src/internal/runbooks/mobile-release.md` (2.3 and 3) marks `EXPO_PUBLIC_POSTHOG_KEY` as
   optional. Check `eas env:list --environment production` before answering the Product
   Interaction row. PostHog generates its own random anonymous id per install; with no
   `identify()` call it is not linked to the account. If you prefer the stricter reading, also add
   Identifiers → Device ID with purpose "Analytics", not linked.
5. **Marketing consent.** "Request a place" stores a marketing opt-in checkbox. The `marketing`
   module is on in production since 28 Nov 2026 (owner "all on"), so the purpose **Developer's
   Advertising or Marketing** is on Name, Email Address and Phone Number. Promotional sends go only
   to guardians and adult athletes who opted in, never to a minor.
6. **Data the academy enters in the web console** (staff notes, medical profiles and so on) is not
   collected *by this app* and does not belong on this label. It does belong in the privacy policy.

## When to revisit (module turns on → rows to change)

| Change | Rows |
| --- | --- |
| `messages` on | User Content → Emails or Text Messages: Yes, Linked, App Functionality. Also update the age rating (Messaging and chat). |
| Live Stripe key accepted by `src/functions/stripe.function.ts` | Financial Info → Payment Info: Yes, Linked, App Functionality. |
| `medicalRecords` on | Health: already Yes; add "allergies, conditions, medication" to the privacy policy if not already listed. |
| `wearables` (Footbar) on (off today: `pilot: false`) | Health & Fitness → Fitness: Yes, Linked, App Functionality. Also update the Play Console data safety form (Fitness info) and the privacy policy. |
| `marketing` on (done 2026-11-30) | The Developer's Advertising or Marketing purpose is on the contact rows. If marketing is turned off for good, it may stay (declaring more is allowed). |
| AI provider or Region changes (`ai.provider.*`, `ai.bedrock.region`, `ai.anthropic.inferenceGeo`) | The "Academorix AI" section, the family consent text and the privacy policy name the new place before the release. |
| Video AI on (`ai.video.*`) | Name Google Cloud in the Netherlands in the AI section and the Play AI note. |
| AI for athletes under 18 | Re-check the age rating and the Play target-audience answers. |
| `expo-observe` / `expo-app-metrics` added | Not allowed without a new Families review: sends device model, locale, battery and network type with the install id and no way to switch the id off. |
| Sentry performance tracing or session replay turned on | Diagnostics → Performance Data (and Other Diagnostic Data if replay is on): Yes, Not linked, App Functionality. |
| `analytics.identify()` called in mobile | Usage Data → Product Interaction becomes **Linked**. |
