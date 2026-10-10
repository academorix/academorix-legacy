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
    random id and is opted out until consent; Sentry is not yet in the Android build.
  - `com.google.android.gms.permission.AD_ID` is blocked (`android.blockedPermissions` in `app.json`), so the
    manifest has no advertising-ID access and the Ads ID declaration is "No". No installed SDK
    (`posthog-react-native`, `expo-*`) is known to collect it; recheck the merged manifest when adding SDKs.
  - Privacy policy must describe children's data (it does).
  - Account creation is by the academy only; no social login.
  - Teacher Approved: not applying.

## 6. Data safety

- Collects or shares required user data: **Yes**. Encrypted in transit: **Yes**.
- Account creation: **username and password** (accounts created by the academy, not in-app).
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
| Location, Contacts, Messages, Audio, Calendar (write-only), Web browsing, Crash logs | No | — | — |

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
