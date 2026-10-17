# Play Console answers (Academorix, `app.academorix.mobile`)

Play Console → Academorix → **Monitor and improve → Policy and programs → App content**. These are
the answers for v1.0, taken from the code on `main` and the modules on in production (same source
as `APP-PRIVACY.md`, which is the App Store version — keep the two consistent). Revisit with the
"When to revisit" table in `APP-PRIVACY.md` when a module turns on.

Target audience decision (owner, 2026-10-04): **include under-13** → Google Play **Families policy**
applies. Consequences are listed under §5.

## 1. Privacy policy

`https://academorix.com/legal/privacy`

## 2. Ads

**No, my app does not contain ads.**

## 3. App access (sign-in details)

**All or some functionality is restricted** → add one instruction set:

- Name: `Demo guardian account`
- Username: `review@academorix.com`
- Password: prod `DemoAccountPassword` (Infisical prod `/services/backend`) — **entered by the owner**.
- Other information: the review notes from `store.config.json` (`apple.review.notes`), shortened:
  no public sign-up; accounts are created by the academy; email + password only; the account is a
  guardian in a test academy with fictional children.

## 4. Content rating (IARC questionnaire)

- Email: `hello@academorix.com`; category: **All other app types** (not a game).
- Violence, fear, sexuality, language, controlled substances, crude humour, gambling: **No**.
- **Users can interact or exchange content?** No in v1.0 (messaging `messages` is off in production).
  Change to Yes when messaging ships.
- Shares user's current physical location with other users: **No**.
- Allows users to purchase digital goods: **No** (fees are for real-world coaching).
- Unrestricted internet / web browser: **No**.
- Expected result: Everyone / PEGI 3 / 4+.

## 5. Target audience and content

- Age groups: **6–8, 9–12, 13–15, 16–17, 18 and over** (not "5 and under").
- Store listing unintentionally appeals to children: n/a (children are a target).
- Families policy obligations this creates:
  - No ads SDK (none) and no AAID / Android ID collection from children. PostHog generates its own
    random id and is opted out until consent; Sentry is in the Android build (`@sentry/react-native`,
    ADR 0008, `lib/error-reporting.ts`): no user, no IP, no screenshots, no view hierarchy, tracing off,
    navigation breadcrumbs only.
  - `com.google.android.gms.permission.AD_ID` is blocked (`android.blockedPermissions` in `app.json`), so the
    manifest has no advertising-ID access and the Ads ID declaration is "No". No installed SDK
    (`posthog-react-native`, `expo-*`) is known to collect it; recheck the merged manifest when adding SDKs.
  - Privacy policy must describe children's data (it does).
  - Account creation is by the academy only; Apple and Google sign-in (ADR 0009, `lib/social-sign-in.ts`)
    exist as native sign-in options for already-linked accounts only (implicit sign-up disabled on the server;
    an unlinked Apple/Google account is refused, never created).
  - Teacher Approved: not applying.

## 5a. Families policy SDK check

SDKs in the build, their data collection, and Families Self-Certified status. **Verdicts are pending**
until the manifest is checked and the Self-Certified list is consulted.

| SDK | Version | Before consent | After consent | Identifiers | Child handling | Self-Certified (PENDING) | Manifest check (PENDING) | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PostHog (`posthog-react-native`) | ^4.78.0 | Nothing (`defaultOptIn: false`, no autocapture, analytics adapter gated on consent) | Catalogued props only, after consent screen | Random anonymous id per install (`posthog.init`); no user id tied to account | Children never identified (`identify` with persona `"athlete"` is no-op; redaction in `sanitizeProps`) | PENDING | PENDING | PENDING |
| Sentry (`@sentry/react-native`) | ~7.11.0 | Crashes and handled errors send immediately (`init` is not consent-gated) | Same (no change) | Installation id (no user, no IP, `sendDefaultPii: false`, nav breadcrumbs only) | No user data, no personal id, no screenshots/view hierarchy | PENDING | PENDING | PENDING |
| Stripe (`@stripe/stripe-react-native`) | 0.64.0 | Payment Sheet only; no data collection until user initiates payment | Card details stay in Stripe SDK; token sent to server | No identifier sent before consent | Payment data is guardian/payer only (no child data) | PENDING | PENDING | PENDING |
| FCM (`expo-notifications`) | ~57.0.21 | Push token registered only when user enables notifications | Same | FCM token (device-level) stored against account | Guardian controls notification opt-in | PENDING | PENDING | PENDING |
| Google Sign-In (`@react-native-google-signin/google-signin`) | ^16.1.5 | No collection; sign-in is user-initiated button press | ID token for already-linked account only (implicit sign-up disabled) | Google ID token for auth only (not stored) | Children never sign in (accounts linked by academy only) | PENDING | PENDING | PENDING |

**Pending steps:**

1. Check each SDK in Google's "Families Self-Certified SDK list" (requires owner or Claude with
   Play Console access).
2. Build the merged Android manifest and verify no unexpected permissions or identifiers:
   ```bash
   cd apps/mobile
   npx expo prebuild --platform android
   cd android
   ./gradlew :app:processReleaseManifest
   # Then inspect app/build/intermediates/merged_manifests/release/AndroidManifest.xml
   ```
3. Review Sentry's installation-id handling and confirm it is acceptable under the Families policy
   (no linkage to user or child).

## 6. Data safety

- Collects or shares required user data: **Yes**. Encrypted in transit: **Yes**.
- Account creation: **username and password** (accounts created by the academy, not in-app); Apple and Google
  sign-in are for already-linked accounts only (implicit sign-up disabled).
- Delete account: **Yes** — in-app (Me → Settings → Delete account) and web URL
  `https://academorix.com/legal/delete-account` (**page must exist before submitting**).
- Data is **not shared** with third parties (processors such as hosting, Stripe, PostHog act on our
  behalf and are not "sharing" under Google's definition).

| Google data type | Collected | Optional? | Purposes |
| --- | --- | --- | --- |
| Personal info → Name | Yes | Required | App functionality, Account management |
| Personal info → Email address | Yes | Required | App functionality, Account management |
| Personal info → Phone number | Yes | Optional | App functionality |
| Personal info → User IDs | Yes | Required | App functionality, Account management |
| Personal info → Other info (child DOB, gender in "Request a place") | Yes | Optional | App functionality |
| Health and fitness → Health info (incident reports, medical status) | Yes | Optional | App functionality |
| Photos and videos → Photos (pickup-person photos) | Yes | Optional | App functionality |
| Files and docs (uploaded documents, signatures) | Yes | Optional | App functionality |
| Financial info → Purchase history (invoices, payments) | Yes | Required | App functionality |
| App activity → App interactions (PostHog, after consent) | Yes | Optional | Analytics |
| App activity → Other user-generated content (support requests, incident text, consents) | Yes | Optional | App functionality |
| Device or other IDs (FCM push token) | Yes | Optional | App functionality |
| App info and performance → Crash logs | Yes | Required | App functionality / Analytics |
| Location, Contacts, Messages, Audio, Calendar (write-only), Web browsing | No | — | — |

**Note (device or other IDs):** Sentry uses an installation id (`Sentry.wrap`). Confirm that it is not linked
to a user and is acceptable under the Families policy. PENDING.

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

- Text: from `store.config.json` (`apple.info.en-US` / `ar-SA`): name `Academorix`, full
  description = `description`. Play's short description (≤ 80 chars) has no Apple field, so it
  lives here:
  - en-US: `Schedules, attendance, safe pickup and invoices for your sports academy.`
  - ar: `الحصص والحضور والاستلام الآمن والفواتير لأكاديميتك الرياضية.`
- Graphics (regenerate with `node apps/mobile/store/graphics/generate.mjs`; it checks size and
  no alpha):
  - App icon 512×512, opaque RGB: `apps/mobile/store/graphics/icon-512.png`
  - Feature graphic 1024×500, English listing: `apps/mobile/store/graphics/feature-graphic-en.png`
  - Feature graphic 1024×500, Arabic listing: `apps/mobile/store/graphics/feature-graphic-ar.png`
  - Tagline on each is that locale's `subtitle` from `store.config.json`.
  - Still to capture on a device: ≥ 2 phone screenshots (9:16, 1080×1920), 7" and 10" tablet
    screenshots.
