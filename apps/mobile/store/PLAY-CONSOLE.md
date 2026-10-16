# Play Console answers (Academorix, `app.academorix.mobile`)

Play Console → Academorix → **Monitor and improve → Policy and programs → App content**. These are
the answers for v1.0, taken from the code on `main` and the modules on in production (same source
as `APP-PRIVACY.md`, which is the App Store version — keep the two consistent). Revisit with the
"When to revisit" table in `APP-PRIVACY.md` when a module turns on.

Target audience decision (owner, 2026-10-16, replacing the 2026-10-04 "include under-13"): **13 and over**.
Academorix serves sports for all ages, but **children do not sign in themselves**: a minor's data is
handled only through a parent or guardian account (guardian-managed). The app is therefore not directed
at children and Google Play's **Families policy does not apply**. If children ever use the app directly
(own login, or a child-facing surface), the target audience, §5, §5a and the Data safety answers must be
redone under the Families policy first. Data safety must reflect the guardian-managed minors' data (§6).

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

- Age groups: **13–15, 16–17, 18 and over** only. Do **not** select 5 and under, 6–8 or 9–12.
- Store listing unintentionally appeals to children: **No**. Keep the listing, screenshots and
  graphics free of child-directed content (no cartoon characters or child-focused imagery).
- Families policy: **does not apply** while the audience is 13+ and children do not use the app. The
  list below is not required for 13+; it is kept as the precaution that already holds today, and as the
  checklist to meet in full if children ever use the app directly:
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

## 5a. Families policy SDK check (only if children ever use the app directly)

Not required for a 13+ audience (decision at the top of this file). Kept so the work is not lost if the audience
changes. SDKs in the build, their data collection, and Families Self-Certified status. **Verdicts are
pending** until the manifest is checked and the Self-Certified list is consulted.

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

**Minors' data via guardians (decision 2026-10-16).** The form must say that the app collects data about
minors, even though no minor signs in: guardians (and academies on their behalf) enter and manage a child's
name, date of birth, gender, medical card and incident text, pickup people and photos, documents and
signatures, attendance and progress. So:

- Every row below that holds a child's data (name, child DOB and gender, health info, photos, files and docs,
  user-generated content) is answered **collected = Yes**, with the purposes stated, even though the person
  who types it is the guardian. Do not answer "No" because the child is not the account holder.
- Purposes stay **App functionality** and **Account management** only. No advertising or marketing use of
  a child's data, no sale, no sharing (so "Data shared" stays **No**).
- **Parental consent:** the data of a child is collected only with a guardian's recorded consent (the
  consent record in the app, who and when); a minor cannot create an account. The privacy policy must say the
  same, and name how a guardian reviews and deletes a child's data (in-app delete account and the web
  URL below; academy-side erasure).
- Do not tick "app is designed for children" or "Families" anywhere in the form while the audience is 13+.
- The answers here, `APP-PRIVACY.md` (App Store) and `https://academorix.com/legal/privacy` must say the same
  thing. The review is REMAINING-TASKS 7.10 (COPPA / GDPR-K parental consent).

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
to a user. PENDING (the Families-policy angle only matters if children ever use the app directly).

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
