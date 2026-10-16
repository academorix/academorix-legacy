# Play Console answers (Academorix, `app.academorix.mobile`)

Play Console → Academorix → **Monitor and improve → Policy and programs → App content**. These are
the answers for v1.0, derived from `apps/mobile/app.json`, the code on `main`, the modules that are
**on** in production (`packages/academorix/api/src/flags.ts`, `pilot: true`) and the PII table in
`AGENTS.md`. They match `APP-PRIVACY.md` (the App Store version): keep the two consistent. Revisit
with the "When to revisit" table in `APP-PRIVACY.md` when a module turns on.

**Target audience (decision for 19.12): 13-15, 16-17, 18 and over, not under-13.** The code backs
this: below 13 an athlete account is guardian-managed with **no own login**
(`packages/academorix/domain/src/safety/autonomy.ts`, default policy: "No own login; guardians do
everything"), and a child from 13 may have an own login. This supersedes the 2026-10-04 note that
included under-13 (6-8, 9-12). If the owner overrules it and wants under-13 selected, follow
"5c. If under-13 is selected instead".

## 1. Privacy policy

`https://academorix.com/legal/privacy`

## 2. Ads

- **No, my app does not contain ads.**
- **Advertising ID (Ads ID declaration): No.** `com.google.android.gms.permission.AD_ID` is in
  `android.blockedPermissions` in `app.json`, so the merged manifest has no advertising-ID access.
  `pnpm --filter @academorix/mobile check:android-permissions` fails if it is removed.

## 3. App access (sign-in details)

**All or some functionality is restricted** → add one instruction set:

- Name: `Demo guardian account`
- Username: `review@academorix.com`
- Password: prod `DemoAccountPassword` (Infisical prod `/services/backend`): **typed by the owner in
  Play Console. It is never written to a file.**
- Other information: the review notes from `store.config.json` (`apple.review.notes`), shortened:
  no public sign-up; accounts are created by the academy; email + password only; the account is a
  guardian in a test academy with fictional children. Do not delete the account (the in-app
  *Delete account* screen is under Me → Settings).

## 4. Content rating (IARC questionnaire)

- Email: `hello@academorix.com`.
- Category: **Reference, News, or Educational / Utility** (not a game, not social, not a
  communication app: messaging is between an academy's staff and its families).
- Violence, fear, sexuality, language, controlled substances, crude humour, gambling: **No**.
- **Users can interact or exchange content: Yes.** In-app messaging (`messages: pilot true`) between
  academy staff and families; a guardian is copied on every staff ↔ under-18 thread; no public
  posting, no contact with strangers (threads exist only inside an academy), staff can't delete
  messages, members can report a message.
- Shares the user's current physical location with other users: **No** (no `expo-location`; the
  "location" on an incident report is free text typed by the coach).
- Allows users to purchase digital goods: **No** (academy fees pay for real-world coaching; no
  in-app purchases, 19.8).
- Unrestricted internet / web browser: **No**.
- Expected result: Everyone / PEGI 3 / 4+ carrying the **Users Interact** interactive-element
  label. Read the generated certificate before applying it; if it is higher, record why here.

## 5. Target audience and content

- Age groups: **13-15, 16-17, 18 and over.** Do **not** tick 5 and under, 6-8 or 9-12.
- Why: guardians run the account of a child below 13 (no own login); a child from 13 may have an own
  login (graduated autonomy, `autonomy.ts`). Under-13 athletes appear in the app only as records a
  guardian manages.
- Store listing unintentionally appeals to children: **No** (the listing speaks to guardians,
  coaches and academy owners).
- Because under-13 is not a target age group, the **Families policy and the Designed for Families
  programme do not apply**. The sign-in and data practices below are still written to that standard:
  - No ads SDK; no AAID / Android ID collection (AD_ID blocked, section 2).
  - PostHog generates its own random id, starts opted out and sends only after the member's
    consent (`privacy.analytics`); Sentry has no user, no IP, no screenshots, no view hierarchy,
    tracing off, navigation breadcrumbs only (ADR 0008, `lib/error-reporting.ts`).
  - Account creation is by the academy only; Apple and Google sign-in (ADR 0009,
    `lib/social-sign-in.ts`) are for already-linked accounts only (implicit sign-up disabled on the
    server; an unlinked account is refused, never created).
  - The privacy policy describes children's data.
  - Teacher Approved: not applying.

## 5a. SDK check

SDKs in the build and what they collect. **Self-Certified and manifest verdicts stay PENDING**: they
need the Google list (a human lookup) and a built manifest, and nobody has run them. They gate the
form only if the owner picks under-13 (5c); for the recommended 13+ answer they are good practice,
not a blocker.

| SDK | Version | Before consent | After consent | Identifiers | Child handling | Self-Certified (PENDING) | Manifest check (PENDING) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PostHog (`posthog-react-native`) | ^4.78.0 | Nothing (`defaultOptIn: false`, no autocapture, analytics adapter gated on consent) | Catalogued props only, after consent screen | Random anonymous id per install (`posthog.init`); no user id tied to account | Children never identified (`identify` with persona `"athlete"` is a no-op; redaction in `sanitizeProps`) | PENDING | PENDING | PENDING |
| Sentry (`@sentry/react-native`) | ~7.11.0 | Crashes and handled errors send immediately (`init` is not consent-gated) | Same (no change) | Installation id (no user, no IP, `sendDefaultPii: false`, nav breadcrumbs only) | No user data, no personal id, no screenshots / view hierarchy | PENDING | PENDING | PENDING |
| Stripe (`@stripe/stripe-react-native`) | 0.64.0 | Payment Sheet only; no data collection until the payer starts a payment | Card details stay in the Stripe SDK; a token goes to the server | No identifier sent before consent | Payer (guardian) data only, no child data | PENDING | PENDING | PENDING |
| FCM (`expo-notifications`) | ~57.0.21 | Push token registered only when the member turns on notifications | Same | FCM token (device-level) stored against the account | A guardian controls notification opt-in | PENDING | PENDING | PENDING |
| Google Sign-In (`@react-native-google-signin/google-signin`) | ^16.1.5 | No collection; sign-in is a button press | ID token for an already-linked account only | Google ID token for auth only (not stored) | Children never sign in this way (accounts are linked by the academy) | PENDING | PENDING | PENDING |

**Steps a human runs:**

1. Look each SDK up in Google's "Families Self-Certified SDK list".
2. Build the merged Android manifest and read it for permissions or identifiers beyond section 5b
   (`expo-image-picker`, `expo-notifications` and Stripe merge their own entries):
   ```bash
   cd apps/mobile
   npx expo prebuild --platform android
   cd android
   ./gradlew :app:processReleaseManifest
   # inspect app/build/intermediates/merged_manifests/release/AndroidManifest.xml
   ```
3. Confirm Sentry's installation-id handling is acceptable (no link to a user or a child).

## 5b. Permissions declared (`android.permissions` in `app.json`)

`scripts/check-android-permissions.mjs` allows exactly these five; adding one needs a review and an
update of both that list and this table.

| Permission | Why (user-facing text is in the `app.json` plugin block) | Data leaves the device? |
| --- | --- | --- |
| `android.permission.CAMERA` | Scan the pickup QR code at check-in; photograph a pickup person or a document (`expo-camera`, `expo-image-picker`). Microphone and audio recording are disabled. | Only a photo the member chooses to save (pickup person, document), uploaded to private storage. |
| `android.permission.READ_CALENDAR` | **Android only:** `lib/calendar.ts` lists the device's calendars to find a writable one. The app never reads events. | No. |
| `android.permission.WRITE_CALENDAR` | Add a session or match to the device calendar when the member taps *Add to calendar*. | No (written on the device only). |
| `android.permission.USE_BIOMETRIC` | Re-authenticate with fingerprint or face before paying or opening family details (`expo-local-authentication`). | No (the app never receives biometric data). |
| `android.permission.USE_FINGERPRINT` | Legacy alias of `USE_BIOMETRIC` for Android 8-9 devices, declared with it. | No. |

Blocked: `com.google.android.gms.permission.AD_ID`. Not declared: location, contacts, SMS,
microphone, storage.

## 5c. If under-13 is selected instead

Only if younger children get their own logins, which the product does not do. Then: tick 6-8 and
9-12 too; the **Families policy** applies; every SDK in 5a must be on Google's Self-Certified list
(PostHog and Sentry first: backlog 15.3, ADR 0008) and its manifest check done; Sentry would need to
be consent-gated first (it is not today); set the IARC and store listing answers for a children's
app; the Data safety form gets a "Families" review. Do not choose this without those done.

## 6. Data safety

- Collects or shares required user data: **Yes**. Encrypted in transit: **Yes** (HTTPS only).
- Account creation: **username and password** (accounts are created by the academy, not in-app);
  Apple and Google sign-in are for already-linked accounts only (implicit sign-up disabled).
- Delete account: **Yes**. In-app (Me → Settings → Delete account, `app/account-deletion.tsx`; type
  DELETE, sign-in stops at once, account data erased after 30 days) and the web URL
  `https://academorix.com/legal/delete-account` (page is in
  `apps/web/lib/marketing/content/docs/legal.ts`, routed by `app/[locale]/legal/[slug]`; **open the
  live URL before submitting**). Records an academy keeps (attendance, invoices, safeguarding) stay
  with the academy, as the page says; fill the "data you keep" question that way.
- Shared with third parties: **No.** Hosting, Stripe, PostHog and Sentry act for us as processors
  under Google's service-provider exemption and are not "sharing".
- Data collection that is optional for the user: analytics (after consent), messages, health,
  wearables, photos, files. Analytics is **optional**: nothing is sent without a "yes" on the
  consent screen.

| Google data type | Collected | Optional? | Purposes | Source in the app |
| --- | --- | --- | --- | --- |
| Personal info → Name | Yes | Required | App functionality, Account management | Profile; child's name in "Request a place"; pickup people |
| Personal info → Email address | Yes | Required | App functionality, Account management | Sign-in, account |
| Personal info → Phone number | Yes | Optional | App functionality | Guardian and pickup-person phones |
| Personal info → User IDs | Yes | Required | App functionality, Account management | Account id on every request |
| Personal info → Other info (child DOB, gender in "Request a place") | Yes | Optional | App functionality | `registration-request.ts` |
| Health and fitness → Health info (medical card, medical status, clearances, incident and injury reports) | Yes | Optional | App functionality | `medicalRecords`, `incidents` pilot on; special category in the PII table |
| Health and fitness → Fitness info (Footbar wearable session data) | Yes | Optional | App functionality | `wearables` pilot on; only after a recorded guardian consent |
| Photos and videos → Photos (pickup people, athlete photo) | Yes | Optional | App functionality | `expo-image-picker` / `expo-camera`; private object storage |
| Files and docs → Files and docs (documents, signatures) | Yes | Optional | App functionality | `app/documents/` |
| Messages → Other in-app messages | Yes | Optional | App functionality | `messages` pilot on |
| Financial info → Purchase history (invoices, payments, orders) | Yes | Required | App functionality | Card data stays in Stripe's SDK and is never stored by us |
| App activity → App interactions (PostHog, **only after consent**) | Yes | Optional | Analytics | `lib/analytics.tsx`, `privacy.analytics` |
| App activity → Other user-generated content (support requests, incident text, consents) | Yes | Optional | App functionality | `app/help/contact.tsx` and the care screens |
| App info and performance → Crash logs | Yes | Required | App functionality, Analytics | Sentry, no user, no IP |
| Device or other IDs (FCM push token) | Yes | Optional | App functionality | Registered when notifications are turned on |
| Location (approximate, precise) | **No** | n/a | n/a | No location library in the app |
| Contacts | **No** | n/a | n/a | The address book is never read |
| Audio (voice, music, other) | **No** | n/a | n/a | Microphone disabled in `app.json` |
| Web browsing history | **No** | n/a | n/a | n/a |
| Messages → SMS or MMS | **No** | n/a | n/a | Only in-app messages |
| Calendar | **No** | n/a | n/a | Events are written to the device calendar only; nothing is read or sent (see 5b) |

**Note (device or other IDs):** Sentry uses an installation id (`Sentry.wrap`). Confirm that it is
not linked to a user and is acceptable (5a step 3). PENDING.

## 7. Government apps

**No.**

## 8. Financial features

**My app doesn't provide any financial features.** (Academy invoices are for real-world services;
no payments, loans, banking or crypto.)

## 9. Health

**My app doesn't have any health features.** ⚠ Borderline: incident reports and a medical status
exist, but they are record-keeping for the academy, not health or medical functionality. If Google
pushes back, tick "Health and fitness → Medical record management".

## 10. Store settings

- App category: **Sports** (Apps). Tags: Sports, Education.
- Contact email `hello@academorix.com`, website `https://academorix.com`, phone: none.

## 11. Store listing

- Text: from `store.config.json` (`apple.info.en-US` / `ar-SA`): name `Academorix`, short
  description (≤ 80 chars), full description.
- Graphics (regenerate with `node apps/mobile/store/graphics/generate.mjs`; it checks size and
  no alpha):
  - App icon 512×512, opaque RGB: `apps/mobile/store/graphics/icon-512.png`
  - Feature graphic 1024×500, English listing: `apps/mobile/store/graphics/feature-graphic-en.png`
  - Feature graphic 1024×500, Arabic listing: `apps/mobile/store/graphics/feature-graphic-ar.png`
  - Tagline on each is that locale's `subtitle` from `store.config.json`.
  - Still to capture on a device: ≥ 2 phone screenshots (9:16, 1080×1920), 7" and 10" tablet
    screenshots.
