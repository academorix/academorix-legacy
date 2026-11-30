# App Privacy answers (App Store Connect → App Privacy)

What to click in App Store Connect → the app → **App Privacy** for version 1.0. `eas metadata:push`
does **not** set these answers; a person enters them by hand. Every answer comes from the code as of
this commit and from the modules that are **on in production** (`packages/academorix/api/src/core/flags.ts`,
`pilot: true`; mobile routes are mapped in `apps/academorix/mobile/src/functions/modules.function.ts`). If a module is switched on
later (live card payments, marketing, global ids), revisit this page
**before** that release. See "When to revisit" at the bottom. (2026-10-14: messaging and medical
profiles are on for pilot academies and are declared above. Footbar wearables are **off** in
production, so no fitness data is declared until `wearables` is turned on.)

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
| **Contact Info → Name** | Yes | Yes | No | App Functionality | Account profile; child's name in "Request a place" (`packages/figentra/forms/src/core/schemas/registration-request.schema.ts`); names of pickup people (`src/app/safety/pickup-person.tsx`). |
| **Contact Info → Email Address** | Yes | Yes | No | App Functionality | Sign-in (`src/app/sign-in.tsx`), account, academy emails. |
| **Contact Info → Phone Number** | Yes | Yes | No | App Functionality | Guardian and pickup-person phone numbers. |
| **Contact Info → Physical Address** | No | — | — | — | Not asked in the app. |
| **Contact Info → Other User Contact Info** | No | — | — | — | — |
| **Health & Fitness → Health** | Yes | Yes | No | App Functionality | Incident and injury reports (`src/app/safety/report-incident.tsx`, module `incidents` on) and each athlete's medical **status** (available / injured / cleared; module `medical` on). Full medical profiles (allergies, conditions, medication, clearances) are **on** for pilot academies (`medicalRecords: pilot true`). |
| **Health & Fitness → Fitness** | No (v1.0) | — | — | — | The `wearables` (Footbar) module is **off** in production (`wearables: pilot false`, `PILOT_OFF_MODULES` in `packages/academorix/api/src/core/flags.ts`; the production Footbar app is registered but the module stays off), so the app collects no wearable session data and `/footbar` shows Coming soon. Change to **Yes / Linked / App Functionality** the day an operator turns `wearables` on for a pilot academy (see "When to revisit"). |
| **Financial Info → Payment Info** | No (v1.0) | — | — | — | Card payment uses Stripe PaymentSheet, but `apps/academorix/mobile/src/functions/stripe.function.ts` refuses any live key, so no card can be entered in a production build. Change to **Yes / Linked / App Functionality** the day live card payments ship (the card number stays inside Stripe's SDK, but Apple counts third-party SDK collection as yours). |
| **Financial Info → Credit Info / Other Financial Info** | No | — | — | — | — |
| **Location → Precise / Coarse** | No | — | — | — | No `expo-location`, no geofence on mobile. The "location" field on an incident report is free text typed by the coach. |
| **Sensitive Info** | No | — | — | — | Apple's category is racial/ethnic data, sexual orientation, pregnancy, disability, religion, union membership, political opinion, genetic or biometric data. Face ID is handled by iOS (`expo-local-authentication`); the app never receives biometric data. ⚠ See uncertainty 3. |
| **Contacts** | No | — | — | — | The app never reads the address book. |
| **User Content → Emails or Text Messages** | Yes | Yes | No | App Functionality | In-app messaging threads (`messages: pilot true`). Age rating: answer **Yes** to messaging / chat. |
| **User Content → Photos or Videos** | Yes | Yes | No | App Functionality | Photos of pickup people (camera or photo library: `expo-image-picker`, `expo-camera`), stored in private object storage. |
| **User Content → Audio Data** | Yes | Yes | No | App Functionality | Voice messages in a conversation (`src/components/messages/voice.tsx`, `expo-audio`; row 2.70): recorded only while the member has the recorder open, up to 5 minutes, sent as a message attachment to private object storage. The camera and photo pickers keep the microphone off. |
| **User Content → Gameplay Content** | No | — | — | — | — |
| **User Content → Customer Support** | Yes | Yes | No | App Functionality | In-app support requests (`src/app/help/contact.tsx`): category, message, app version. |
| **User Content → Other User Content** | Yes | Yes | No | App Functionality | Uploaded documents, e-signatures (`app/documents/`), consent choices, incident report text, "Request a place" message, emergency-alert answers ("I'm safe" / "Need help"). |
| **Browsing History / Search History** | No | — | — | — | — |
| **Identifiers → User ID** | Yes | Yes | No | App Functionality | Account id, used by the server for every request. |
| **Identifiers → Device ID** | Yes | Yes | No | App Functionality | The APNs push token, registered against the account when the person turns on notifications (`apps/academorix/mobile/src/functions/push.function.ts`, `useRegisterPushDevice`). ⚠ See uncertainty 1. |
| **Purchases → Purchase History** | Yes | Yes | No | App Functionality | Invoices, orders, refunds and memberships (modules `invoices`, `payments`, `memberships` on). |
| **Usage Data → Product Interaction** | Yes, *only if `EXPO_PUBLIC_POSTHOG_KEY` is set in the production EAS environment* | **No** | No | Analytics | Screen views and catalogued events, after consent. The mobile app never calls `analytics.identify()`, so events are not tied to the account. If no PostHog key is set for production, answer **No** for this row. |
| **Usage Data → Advertising Data / Other Usage Data** | No | — | — | — | — |
| **Diagnostics → Crash Data** | Yes | No | No | App Functionality | Sentry (`@sentry/react-native`, ADR 0008, `apps/academorix/mobile/src/functions/error-reporting.function.ts`) sends crash and error reports with `sendDefaultPii: false`, no screenshots, no view hierarchy and no user id, to an EU-hosted Sentry org whose project has "Prevent Storing of IP Addresses" on (owner decision 2026-10-18). Apple's own crash reports (from users who share them with developers) are not counted. |
| **Diagnostics → Performance Data** | No | — | — | — | Sentry performance tracing is off (`tracesSampleRate: 0`). Expo Observe (startup/render metrics) is **not** installed, see `apps/academorix/docs/src/internal/adr/0028-expo-insights-no-observe.md`. |
| **Diagnostics → Other Diagnostic Data** | Yes | No | No | Analytics | `expo-insights`: one request per app launch to Expo (`i.expo.dev`) with a random per-install id (the same one `expo-updates` already sends), app version, platform and OS version. No account, device name, IDFA/IDFV or IP stored by us. |
| **Other Data → Other Data Types** | Yes | Yes | No | App Functionality | A child's date of birth and gender in "Request a place" (`registration-request.ts`). ⚠ See uncertainty 2. |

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
   module is off in production, so nothing is sent. When it ships, add the purpose **Developer's
   Advertising or Marketing** to Name, Email Address and Phone Number.
6. **Data the academy enters in the web console** (staff notes, medical profiles and so on) is not
   collected *by this app* and does not belong on this label. It does belong in the privacy policy.

## When to revisit (module turns on → rows to change)

| Change | Rows |
| --- | --- |
| `messages` on | User Content → Emails or Text Messages: Yes, Linked, App Functionality. Also update the age rating (Messaging and chat). |
| Live Stripe key accepted by `src/functions/stripe.function.ts` | Financial Info → Payment Info: Yes, Linked, App Functionality. |
| `medicalRecords` on | Health: already Yes; add "allergies, conditions, medication" to the privacy policy if not already listed. |
| `wearables` (Footbar) on (off today: `pilot: false`) | Health & Fitness → Fitness: Yes, Linked, App Functionality. Also update the Play Console data safety form (Fitness info) and the privacy policy. |
| `marketing` on | Add the Developer's Advertising or Marketing purpose to the contact rows. |
| `expo-observe` / `expo-app-metrics` added | Not allowed without a new Families review: sends device model, locale, battery and network type with the install id and no way to switch the id off. |
| Sentry performance tracing or session replay turned on | Diagnostics → Performance Data (and Other Diagnostic Data if replay is on): Yes, Not linked, App Functionality. |
| `analytics.identify()` called in mobile | Usage Data → Product Interaction becomes **Linked**. |
