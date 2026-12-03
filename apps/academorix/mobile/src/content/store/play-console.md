# Play Console answers (Academorix, `app.academorix.mobile`)

Play Console → Academorix → **Monitor and improve → Policy and programs → App content**. These are
the answers for version **1.1.0**, taken from the code and the modules on in production (same source
as `APP-PRIVACY.md`, which is the App Store version — keep the two consistent). Revisit with the
"When to revisit" table in `APP-PRIVACY.md` when a module turns on.

Target audience: **13 and over** (owner and CTO, 25 Nov 2026, `.claude/launch-store` 1.1.0 decisions;
replaces the 2026-10-04 "include under-13" record). The build keeps it true: own logins start at 13
(`minor.ownLogin.minAge` minimum 13) and new profiles for children under 13 are refused in production
while the Legal v2.2 L03 gate is closed (`legal.gates.under13Accounts`, `apps/academorix/docs/src/internal/runbooks/legal-gates.md`).
The owner confirms the pick in Play Console once counsel's L03 determination (ACA-2566) is in; under-13
groups come back only with that gate opened and the Families policy (§5, §5a) met.

Updated 2026-11-30 (ACA-2563, Legal v2.2 T17): `marketing` is on in production (owner "all on",
28 Nov), so §6 adds the marketing purpose to the contact rows; Academorix AI is on, so §6 declares AI
questions and names where they are processed (§6a). `pnpm academorix mobile store-disclosures` fails when these answers
stop matching the build (facts table in `APP-PRIVACY.md`).

Updated 2026-10-18 (row 19.12): `messages` and `medicalRecords` are on (owner decision
054 OD-3), so §4 interaction is **Yes** and §6 declares messages and health data. Footbar wearables
are **off** in production (`wearables: pilot false` in `packages/academorix/api/src/core/flags.ts`), so §6
declares no fitness data until an operator turns the module on. §12 lists the declared Android
permissions.

## 1. Privacy policy

`https://academorix.com/legal/privacy`

## 2. Ads

**No, my app does not contain ads.**

## 3. App access (sign-in details)

**All or some functionality is restricted** → add one instruction set:

- Name: `Review academy login`
- Username: `review@academorix.com` (guardian in the dedicated review academy)
- Password: prod `DemoAccountPassword` (Infisical prod `/services/backend`) — **entered by the owner**.
- Other information: the review notes from `store.config.json` (`apple.review.notes`), shortened:
  no public sign-up; accounts are created by the academy; use the demo email and password (Apple and Google
  sign-in are offered but an uninvited account has no academy); the account is a
  guardian in a test academy with fictional children.
  From 1.1.0 add the community paragraph (report, block, who moderates, response time) from the
  same notes, unchanged.

## 4. Content rating (IARC questionnaire)

- Email: `hello@academorix.com`.
- Violence, fear, sexuality, language, controlled substances, crude humour, gambling: **No**.
- Category: **Reference, News, or Educational** (utility); not a game.
- **Users can interact or exchange content?** **Yes**: in-app messaging (`messages: pilot true` in
  `packages/academorix/api/src/core/flags.ts`) is on for pilot academies, the same answer as the App Store
  age rating (`src/content/store/app-privacy.md`, Messaging and chat). Threads are moderated by the academy
  (staff ↔ under-18 threads always copy a guardian; members can report a message).
- Shares user's current physical location with other users: **No**.
- Allows users to purchase digital goods: **No** (fees are for real-world coaching).
- Unrestricted internet / web browser: **No**.
- Expected result: Everyone / PEGI 3 / 4+, with the interactive element "Users Interact".

## 5. Target audience and content

- Age groups (Play: Policy and programs → App content → Target audience):
  **13–15, 16–17, 18 and over.** A child gets their own login from 13; guardians manage younger
  children from their own account. The Families policy does not apply. Owner step: confirm after
  counsel's L03 determination (ACA-2566), see the top of this file.
- Store listing unintentionally appeals to children: **No**.
- Under-13 age groups are not offered while the L03 gate is closed. If they ever are, the Families
  policy applies and these obligations must hold (they hold in the build today):
  - No ads SDK (none) and no AAID / Android ID collection from children. PostHog generates its own
    random id and is opted out until consent; Sentry is in the Android build (`@sentry/react-native`,
    ADR 0008, `src/functions/error-reporting.function.ts`): no user, no IP, no screenshots, no view hierarchy, tracing off,
    navigation breadcrumbs only.
  - `com.google.android.gms.permission.AD_ID` is blocked (`android.blockedPermissions` in `app.json`), so the
    manifest has no advertising-ID access and the Ads ID declaration is "No". No installed SDK
    (`posthog-react-native`, `expo-*`) is known to collect it; recheck the merged manifest when adding SDKs.
  - Privacy policy must describe children's data (it does).
  - Account creation is by the academy only; Apple and Google sign-in (ADR 0009, `src/functions/social-sign-in.function.ts`)
    exist as native sign-in options for already-linked accounts only (implicit sign-up disabled on the server;
    an unlinked Apple/Google account is refused, never created).
  - Teacher Approved: not applying.

## 5a. Families policy SDK check

Row 15.3. Google's **Families Self-Certified Ads SDK Program** covers ads SDKs. The build ships **no ads,
attribution or device-identifier SDK**, so no SDK here needs that list. `pnpm --filter @academorix/mobile
lint` runs `scripts/check-families-sdks.mjs`, which fails the build when someone adds one (deny-list in
`scripts/families-sdks.mjs`) or drops one of the child-safe options below. The non-ads SDKs still have to
meet the Families data rules: no AAID and no hardware identifiers (IMEI, IMSI, MAC, SIM or build serial,
BSSID, SSID) from children. `TODO(verify)`: re-read the current policy text in Play Console when filling
in the form.

| SDK | Version | Before consent | After consent | Identifiers | Child handling | Ads SDK? | Verdict (code) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PostHog (`posthog-react-native`) | ^4.78.0 | Nothing. `defaultOptIn: false`; feature flags and surveys off (`preloadFeatureFlags: false`, `disableRemoteFeatureFlags: true`, `disableSurveys: true`), so no `/flags` call with the anonymous id before consent. Only the token-keyed remote-config fetch remains (no id). | Catalogued props only, after the consent screen | Random anonymous id per install; no hardware id | Children never identified (`identify` with persona `"athlete"` is a no-op; redaction in `sanitizeProps`) | No | OK |
| Sentry (`@sentry/react-native`) | ~7.11.0 | Crashes and handled errors send immediately (not consent-gated: needed for app functionality) | Same | Random installation id (a UUID Sentry generates, not a hardware id); no user, `sendDefaultPii: false` | No user data, no screenshots or view hierarchy, tracing off, navigation breadcrumbs only | No | OK, once the owner turns on "Prevent storing of IP addresses" in the Sentry project |
| Expo Insights (`expo-insights`) | ~57.0.21 | One GET per launch (Expo-hosted active-user count; not consent-gated, like `expo-updates`' update check) | Same | Random per-install UUID (`eas_client_id`, also sent by `expo-updates`); no AAID, no hardware id | Sends only app version, platform, OS version, project id; no user, no content | No | OK |
| Stripe (`@stripe/stripe-react-native`) | 0.64.0 | Nothing until a payer opens the Payment Sheet | Card details stay in the Stripe SDK; a token goes to the server | None before payment | Payer (guardian) only; no child data | No | OK |
| FCM (`expo-notifications`) | ~57.0.21 | Push token registered only when the user turns notifications on | Same | FCM token (app instance, not a hardware id), stored against the account | Guardian controls notification opt-in | No | OK |
| Google Sign-In (`@react-native-google-signin/google-signin`) | ^16.1.5 | Nothing; sign-in starts from a button press | ID token for an already-linked account only (implicit sign-up disabled) | Google ID token for auth only, not stored | Children never sign in (accounts are linked by the academy) | No | OK |

**Still open (owner or a native build, not code):**

1. Sentry project setting "Prevent storing of IP addresses" (Sentry still infers the IP from the request
   unless that is on, whatever `sendDefaultPii` says).
2. Build the merged Android manifest and confirm no unexpected permissions or identifiers
   (`scripts/check-android-permissions.mjs` already guards `app.json`):
   ```bash
   cd apps/academorix/mobile
   npx expo prebuild --platform android
   cd android
   ./gradlew :app:processReleaseManifest
   # Then compare it with app.json and section 12 (from the repository root):
   node packages/academorix/cli/src/core/scripts/deploy/store-disclosures.mjs \
     --manifest apps/academorix/mobile/android/app/build/intermediates/merged_manifests/release/AndroidManifest.xml
   ```
   It fails when the release manifest asks for a permission `app.json` blocks, or a sensitive one
   (location, contacts, SMS, storage, media, sensors and the like) that `app.json` does not declare.
3. Fill in the Play target-audience form (section 5) with these verdicts.

## 6. Data safety

- Collects or shares required user data: **Yes**. Encrypted in transit: **Yes**.
- Account creation: **username and password** (accounts created by the academy, not in-app); Apple and Google
  sign-in are for already-linked accounts only (implicit sign-up disabled).
- Delete account: **Yes** — in-app (Me → Settings → Delete account) and web URL
  `https://academorix.com/legal/delete-account` (**page must exist before submitting**).
- Analytics (PostHog) is **optional** and starts only after the in-app consent.
- Data is **not shared** with third parties (processors such as hosting, Stripe, PostHog, Amazon
  Bedrock and Anthropic act on our behalf and are not "sharing" under Google's definition; counsel
  question S1 in `cbc6fc6270:docs/history/reviews/ai-privacy-notice-2026-11-26/store-privacy-labels-ai.md`).

| Google data type | Collected | Optional? | Purposes |
| --- | --- | --- | --- |
| Personal info → Name | Yes | Required | App functionality, Account management, Advertising or marketing |
| Personal info → Email address | Yes | Required | App functionality, Account management, Advertising or marketing |
| Personal info → Phone number | Yes | Optional | App functionality, Advertising or marketing |
| Personal info → User IDs | Yes | Required | App functionality, Account management |
| Personal info → Other info (child DOB, gender in "Request a place") | Yes | Optional | App functionality |
| Health and fitness → Health info (medical card, medical profile, incident reports, clearances) | Yes | Optional | App functionality |
| Health and fitness → Fitness info (Footbar wearable sessions; module off in v1.0, declare it the day `wearables` is turned on) | No (v1.0) | — | — |
| Photos and videos → Photos (pickup-person photos, athlete photos) | Yes | Optional | App functionality |
| Messages → Other in-app messages (staff ↔ family threads) | Yes | Optional | App functionality |
| Audio → Voice or sound recordings (voice messages in a conversation, recorded only on request) | Yes | Optional | App functionality |
| Files and docs (uploaded documents, signatures) | Yes | Optional | App functionality |
| Financial info → Purchase history (invoices, payments; card data goes to Stripe, never to us) | Yes | Required | App functionality |
| App activity → App interactions (PostHog, after consent) | Yes | Optional | Analytics |
| App activity → Other user-generated content (support requests, incident text, consents, Academorix AI questions and saved conversations) | Yes | Optional | App functionality |
| Device or other IDs (FCM push token) | Yes | Optional | App functionality |
| App info and performance → Crash logs | Yes | Required | App functionality / Analytics |
| App info and performance → Diagnostics (Expo Insights launch count: app version, platform, OS version, random install id) | Yes | Required | Analytics |
| Location, Contacts, Music files / other audio files, SMS / call log, Calendar (written on the device only), Web browsing | No | — | — |

**Note (device or other IDs):** Expo Insights and Sentry each use a random installation id, never a hardware id. Sentry uses a random installation id (`Sentry.wrap`), not linked to a user
and not a hardware id (section 5a: OK once IP storage is off in the Sentry project).

**Note (marketing):** an academy's promotional email, SMS or push goes only to a guardian or adult
athlete who opted in (consent ledger and notifications layer), never to a minor (`marketing` on).

## 6a. Academorix AI (Data safety notes and the AI-generated content policy)

- What goes to a model: the typed question and the records the answer needs, from our server.
  Medical, safeguarding, injury and incident records never do; athletes under 18 get no AI; a child's
  records need the guardian's family consent. Dictation stays on the phone (no voice data).
- Where: **HELD until the AWS cutover** (ACA-3058; CTO ruling 3, 2 Dec 2026): submit this Data safety
  answer only after the operator clears the 26 Nov `ai.provider.default` = "bedrock" production
  override at the cutover; until then the answer submitted before stays. Academorix AI requests are processed in the United States or the European Union, and are not used to train models.
  Anthropic's Claude API in the United States (the platform default), or Amazon Bedrock in
  `eu-north-1`, Sweden (the fallback, or where an academy chooses it). A request without athlete data
  that fails on one provider may be tried once on the other. A request with athlete data always runs
  on Amazon Bedrock in Sweden, whatever the academy chose, and never goes to the Claude API. Both are
  service providers: "shared" stays **No**.
  Video AI is off in production (no footage leaves for Google Cloud in the Netherlands).
- Retention: saved conversations 90 days after the last message, deleted with the account.
- AI-generated content policy: answers carry a thumbs down and a "wrong" note (`ai_feedback`), and the
  support form is in the app. Whether that is the "report or flag" Google asks for is counsel
  question S4; a separate report action would be a UI build item.
- Legal v2.2.1 names Sweden for Amazon Bedrock, as the build does (ACA-3058). See `APP-PRIVACY.md`,
  "Academorix AI", open item 2.

## 7. Government apps

**No.**

## 8. Financial features

**My app doesn't provide any financial features.** (Academy invoices are for real-world services;
no payments, loans, banking or crypto.)

## 9. Health

**My app doesn't have any health features.** ⚠ Borderline: incident reports and a medical status
exist, but they are record-keeping for the academy, not health or medical functionality. If Google
pushes back, tick "Health and fitness → Medical record management".

## 9a. Child safety standards

Google Play's Child Safety Standards policy asks apps in the Social and Dating categories for a
declaration; the app is in **Sports**, so Play Console may not show the form. If it does (App content
→ **Child safety standards**), answer (ACA-971):

- Published standards against child sexual abuse and exploitation (CSAE):
  `https://academorix.com/legal/child-safety` (public, names CSAE and CSAM, Academorix and
  Figentra Technologies FZ-LLC; approved by the owner on 27 November 2026, so it carries no draft
  notice).
- In-app reporting: **Yes**. Press and hold a message → "Report to the safeguarding lead" (and Report
  on a community post or comment where an academy has the community on).
- Addressing CSAM: **Yes** (removal, account suspension, reporting to the authorities; §5 of the page).
- Compliance with child safety laws: **Yes** (§7 of the page).
- Child safety point of contact: the address in §8 of the page (`legal@academorix.com` until the owner
  names a dedicated one: change `CHILD_SAFETY_EMAIL` in `apps/academorix/landing/src/constants/marketing/content/docs/legal.constant.ts`
  and the Arabic and Russian sentences that name it).

Owner: confirm the contact, then enter the URL and the contact in Play Console.

## 10. Store settings

- App category: **Sports** (Apps). Tags: Sports, Education.
- Contact email `hello@academorix.com`, website `https://academorix.com`, phone: none.

## 11. Store listing

- Text: from `store.config.json` (`apple.info.en-US` / `ar-SA` / `ru`; Play locales `en-US`,
  `ar`, `ru-RU`): name `Academorix`, short description (≤ 80 chars), full description. Field
  limits are checked by `src/content/store/__tests__/listing.test.ts`.
  Play's short description (≤ 80 chars) has no Apple field, so it lives here:
  - en-US: `Schedules, attendance, safe pickup and invoices for your sports academy.`
  - ar: `الحصص والحضور والاستلام الآمن والفواتير لأكاديميتك الرياضية.`
- Graphics (regenerate with `node apps/academorix/mobile/src/content/store/graphics/generate.mjs`; it checks size and
  no alpha):
  - App icon 512×512, opaque RGB: `apps/academorix/mobile/src/content/store/graphics/icon-512.png`
  - Feature graphic 1024×500, English listing: `apps/academorix/mobile/src/content/store/graphics/feature-graphic-en.png`
  - Feature graphic 1024×500, Arabic listing: `apps/academorix/mobile/src/content/store/graphics/feature-graphic-ar.png`
  - Tagline on each is that locale's `subtitle` from `store.config.json`.
  - Russian listing: reuse the English feature graphic (Barlow Condensed has no Cyrillic).
  - Still to capture on a device: ≥ 2 phone screenshots (9:16, 1080×1920), 7" and 10" tablet
    screenshots.

## 12. Declared permissions

From `android.permissions` in `app.json` (guarded by `scripts/check-android-permissions.mjs`); Play asks
for a reason only on sensitive ones, these are the answers if it does:

| Permission | Why |
| --- | --- |
| `CAMERA` | Scan pickup and check-in QR codes; photograph pickup people and documents |
| `READ_CALENDAR`, `WRITE_CALENDAR` | Add a session or match to the device calendar when the user taps "Add to calendar"; nothing is read back to the server |
| `USE_BIOMETRIC` (and legacy `USE_FINGERPRINT`) | Re-authenticate to unlock the app and confirm payments |
| `RECORD_AUDIO` | Dictation (speech to text) and the opt-in voice message, only after the user taps record; nothing records in the background |
| `NFC` | Read a member's wristband or card at the gate check-in; optional (`android.hardware.nfc` is not required) |
| `com.google.android.gms.permission.AD_ID` | **Blocked** (`blockedPermissions`); Advertising ID declaration: **No** |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` | **Blocked** (`blockedPermissions`); the app has no foreground service (nothing plays or records in the background), so no foreground-service declaration is needed (ACA-2868, `apps/academorix/docs/src/internal/runbooks/mobile-release.md` section 4e) |
