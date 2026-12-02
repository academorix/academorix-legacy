# Mobile release record: App Store Connect, TestFlight, Google Play

The complete record of how the Academorix app (`apps/academorix/mobile`, Expo SDK 57 + EAS) reaches App Store
Connect / TestFlight and Google Play Console, written so each manual step can be automated later.
Compiled 2026-10-14 from `apps/academorix/docs/src/internal/runbooks/mobile-release.md`, `apps/academorix/mobile/{eas.json,app.json,app.config.ts,
store.config.json,store/**,.eas/workflows/**}`, `.github/workflows/release.yml`, ADR 0008, REMAINING-TASKS
section 4, `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 18, git history and earlier session transcripts.

Conventions: `TODO(verify)` marks a fact that could not be confirmed from the repo or history. No
secret value appears here, only names and where each one lives. Run every `eas` command from
`apps/academorix/mobile`. This file is the runbook (the full record plus the automation plan);
`apps/academorix/docs/src/internal/runbooks/mobile-release.md` is now only a pointer here.

## 1. Overview and current state

Identifiers (none secret):

| Item | Value |
| --- | --- |
| EAS project | `@academorix/academorix`, id `87186970-dd0a-46c3-9e24-eefae491db46` (owner `academorix`; the `figentra` EAS user is an Owner member) |
| Bundle id / Android package | `app.academorix.mobile` |
| Apple Team | `X9L33G82W3` (a **temporary third-party team**, REMAINING-TASKS 4.9: transfer to Figentra pending) |
| App Store Connect app | Apple ID (`ascAppId`) `6818081943`, in `eas.json` `submit.production.ios` |
| Marketing version | `1.1.0` on `feat/community` (`apps/academorix/mobile/app.json` `version`, `store.config.json` `apple.version`); see §4a |
| Build numbers | remote counter (`cli.appVersionSource: "remote"`, `autoIncrement` on `staging` and `production`) |
| OTA | `expo-updates`, `runtimeVersion.policy: "appVersion"`, channels `development` / `preview` / `staging` / `production` |
| Firebase project | `academorix` (526761810384), iOS and Android apps registered for `app.academorix.mobile` |

Build history (iOS, TestFlight, all 1.0.0):

| Build | What | How it got there |
| --- | --- | --- |
| 12 | first TestFlight build | local `eas build --local` + `eas submit` (EAS build credits were exhausted) |
| 13 | crashed on launch / after login (`useI18n must be used inside <I18nProvider>`, fixed in `6f3373a2`) | same route |
| 14 | the fix; confirmed working on a physical iPhone | local build; EAS upload stalled at about 46%, so the `.ipa` was delivered with **Transporter** |
| 15–26 | release candidates; EAS production builds 25 (`e9ce11ce`) and 26 (`fbdd030a`) finished | `eas build:list` (verified 2026-10-25) |
| 28 | in TestFlight; has the mobile render bug fixed in `8eac7fbc`, so it must be rebuilt from main before review | owner build |

Android: the Play app record exists and the first `.aab` (versionCode 10) was uploaded by hand to
Internal testing (owner, recorded 2026-10-21 on ACA-71). EAS production builds 13–17 finished (latest
17, `64301afa`, 2026-10-24; verified with `eas build:list` 2026-10-25). The internal build predates the
render fix in `8eac7fbc`, so it must be rebuilt from main. Still open: the service account for `eas submit`.

Pending, in rough order (details in section 6): build 15 for both platforms; Play first manual
upload; Play service account for `eas submit`; ASC key rotation; FCM V1 key in EAS; in-app account
deletion; demo account on production; screenshots; privacy label and Data safety submission;
`ANDROID_CERT_SHA256` for `assetlinks.json`; Apple team transfer.

Known doc drift to fix while automating (do not trust these without checking):

- `apps/academorix/docs/src/internal/runbooks/mobile-release.md` says `runtimeVersion` uses the `fingerprint` policy. `app.json` has
  `appVersion` (commit `6f3373a2` pinned it so local EAS builds match). Under `appVersion`, an OTA
  update reaches every build with the same `version`, even if the native layer differs, so a native
  change needs a version bump. `staging.yml` now decides build versus update by `runtime_version` (not
  `fingerprint`), and `apps/academorix/mobile/scripts/check-store-version.mjs` (mobile `lint`) fails when a workflow
  matches builds by fingerprint under `appVersion`. Verified 2026-10-25: `app.json` has `appVersion` and the lint check enforces it; change both together if the policy ever changes.
- `apps/academorix/docs/src/internal/runbooks/mobile-release.md` says `preview.yml` / `staging.yml` run on PR / push. Commit `bcf4f8e6`
  made them manual (`workflow_dispatch` only) to save EAS credits. Verified 2026-10-25:
  `apps/academorix/mobile/.eas/workflows/preview.yml` is `workflow_dispatch` only.
- The old store checklist said there is no third-party login (section 19 of `cbc6fc6270:docs/history/REMAINING-TASKS.md` replaces it). Apple and Google sign-in shipped (commit
  `778359f9`, `usesAppleSignIn: true`, ADR 0009). Update the review notes in `store.config.json`
  ("email and password only") and the 4.8 line.
- Resolved: `store/APP-PRIVACY.md` (Diagnostics → Crash Data) and `store/PLAY-CONSOLE.md` (Families SDK
  table, crash logs) declare Sentry (`@sentry/react-native`, ADR 0008). Both stay true only while the
  Sentry project keeps "Prevent Storing of IP Addresses" on (owner decision 2026-10-18).
- `apps/academorix/docs/src/internal/runbooks/mobile-release.md` setup step 3 (ASC key in EAS) and the old store checklist section 0 (blank review
  contact) are partly stale: `ascAppId` is set; the review contact name is filled (`e5afd795`) but
  `phone` is still blank in `store.config.json` (`demoUsername` is now `review@academorix.com`).

## 2. One-time setup, per store

### 2.1 Apple (App Store Connect, TestFlight)

1. **Developer Program account, agreements, tax, banking.** Done on team `X9L33G82W3`, which is a
   temporary team. `TODO(verify)`: Paid Applications agreement, tax forms and banking status (needed
   only for paid apps / IAP; the app is free, so only the Free Apps agreement is strictly required).
   Use this team for TestFlight and development; a public release should wait for the transfer to
   Figentra's own team (REMAINING-TASKS 4.9; transfer needs both teams in good standing).
2. **App ID.** `app.academorix.mobile` registered in Certificates, Identifiers & Profiles.
   Capabilities on the app id: Push Notifications, Associated Domains, Sign in with Apple. Also a
   Services ID for web Sign in with Apple: `app.academorix.signin` (used by the backend, not the app).
3. **App record.** App Store Connect, Apps, +, New App, iOS, bundle id above, SKU `TODO(verify)`.
   Apple ID `6818081943` copied into `eas.json` `submit.production.ios.ascAppId` (commit `fdbcf827`).
   `submit.staging` extends `production`. Primary language English (U.S.); Arabic added as a localization.
4. **Signing (managed by EAS).** Distribution certificate, App Store provisioning profile and push
   key are held by EAS. Interactive command (once, then whenever the profile is invalid):
   `EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli credentials -p ios`. A broken profile was fixed by deleting
   it and choosing "All: set up all the required credentials" (new profile id recorded in session
   notes, not needed here). Ad hoc profile for PR previews: `eas device:create` per tester iPhone,
   then `eas credentials:configure-build -p ios -e preview`.
5. **Capability sync is off** (`EXPO_NO_CAPABILITY_SYNC=1` in the `base` build profile). EAS tried to
   switch Sign in with Apple off and Apple refused ("Failed to patch capabilities: APPLE_ID_AUTH
   OFF"). `ios.usesAppleSignIn: true` was added (`ed6990a8`) but the env var stays; local runs of
   `eas credentials` need the same prefix. Manage app-id capabilities in the Apple Developer portal by hand.
6. **API access for automation.** App Store Connect API key (role **App Manager**, created by the
   Account Holder or an Admin) uploaded to EAS: `eas credentials -p ios`, production, App Store
   Connect API Key. Stored in **EAS credentials** only; the `.p8` is kept in the owner's password
   manager. The original key (id `5N7FA2XD53`) was exposed and is **due for rotation** (REMAINING-TASKS 18.6): check what it is enabled for, create a new key with the same capabilities,
   set it in EAS, regenerate `AppleClientSecret`, only then revoke the old key. Without an API key,
   `eas submit` falls back to an interactive Apple ID + app-specific password, and Transporter works as a manual path.
7. **Push (APNs).** An APNs key is assigned (REMAINING-TASKS 4.4 marks it done). The team is at Apple's
   limit of APNs keys, so the **Sign in with Apple key** and push cannot be two separate new keys:
   one key can carry both capabilities. `TODO(verify)` which key id currently serves push and that a test push reaches a
   TestFlight build (`apps/academorix/mobile/src/functions/push.function.ts`, `expo-notifications`). `.p8` and key ids live in
   EAS credentials / Infisical, never in the repo.
8. **TestFlight internal group.** Group named exactly `Academorix Internal`, automatic distribution
   off (the workflows add builds explicitly), testers are App Store Connect users. `TODO(verify)`
   that it exists and has testers (REMAINING-TASKS 0.10 asks to confirm). External testing and Beta App
   Review: not set up.
9. **Export compliance.** `ios.config.usesNonExemptEncryption: false` in `app.json`. If App Store
   Connect still shows "Missing Compliance", answer "None of the algorithms mentioned above" (HTTPS only).
10. **Universal links / passkeys.** `associatedDomains: applinks:academorix.com`,
    `webcredentials:academorix.com`. The AASA file is served by `apps/academorix/landing/src/app/.well-known/
    apple-app-site-association/route.ts` with appID `X9L33G82W3.app.academorix.mobile`, paths
    `/s/*`, `/ar/s/*`, `/auth/magic*`, `/join/*`, `/pay/inv_*`, `/documents/sign/*` (verified in the route and live, 2026-10-25). Must be HTTPS, JSON, no
    redirect. Apple caches via CDN for up to a day. Identity's `passkeyRpId` must be `academorix.com`.
    Checked 2026-10-25: `apple-app-site-association` answers 200 JSON on `academorix.com`;
    `assetlinks.json` answers 404 until `ANDROID_CERT_SHA256` is set on the web deploy.

### 2.2 Google (Play Console)

1. **Developer account, payments profile, identity verification.** `TODO(verify)` all (REMAINING-TASKS 4.8
   is owner-owned). Personal accounts created after Nov 2023 need a closed test (12 testers, 14 days)
   before production access; confirm whether the account is organisation or personal.
2. **App record.** Create app in Play Console, package `app.academorix.mobile`, free, app category
   Sports. Created (owner, recorded 2026-10-21).
3. **Upload keystore.** Generated and kept by EAS: `eas credentials:configure-build -p android -e production`.
   Accept **Google-generated Play App Signing key**; the EAS keystore is then only the upload key.
   Never replace it after the first upload.
4. **First upload is manual** (Google requirement for a new app). Build the bundle: either
   `production.yml` or locally
   `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 ANDROID_HOME=$HOME/Library/Android/sdk eas build -p android --profile production --local --output ./dist/academorix.aab`
   (run after the iOS build, not alongside it). Upload at Testing, Internal testing, Create release.
5. **API access for automation.** Service account created in Google Cloud, invited in Play Console
   (Users and permissions) with release permissions, JSON key uploaded with
   `eas credentials -p android` (Google Service Account, for submissions). Stored in **EAS
   credentials** only. **Not done yet** (REMAINING-TASKS 4.8). A second, separate key is the FCM V1 service
   account (below).
6. **Push (FCM V1).** Firebase project `academorix`; the client config files reach builds through
   EAS **file** env vars `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST` (production env has
   both; gitignored local copies exist next to `app.config.ts`). **Pending:** upload the FCM V1
   service-account JSON via `eas credentials -p android` (Google Service Account Key for Push
   Notifications) after the owner regains Firebase access (the logged-in CLI account sees no
   projects, REMAINING-TASKS 18.6-18.7).
7. **App Links.** `intent-filter` with `autoVerify` for `academorix.com` `/s/`, `/ar/s/`,
   `/auth/magic`. `assetlinks.json` is served by `apps/academorix/landing/src/app/.well-known/assetlinks.json/route.ts`
   from env `ANDROID_CERT_SHA256` (comma-separated SHA-256: the **Play App Signing** key and the
   **EAS upload** key; both public). **Pending:** set it once Play shows the app-signing fingerprint
   (Play Console, Test and release, App integrity) and read the upload fingerprint from
   `eas credentials -p android`. Until then the route returns no fingerprints.
8. `com.google.android.gms.permission.AD_ID` (Families policy), `android.permission.FOREGROUND_SERVICE`
   and `android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK` (Play rejects a bundle that declares a
   media-playback foreground service nothing uses, ACA-2868, section 4e) are blocked in
   `android.blockedPermissions`. `scripts/check-android-permissions.mjs` (`pnpm --filter
   @academorix/mobile check:android-permissions`) guards `app.json`; section 4e checks the merged
   manifest of the built `.aab`.

### 2.3 EAS, Sentry, OTA

1. **Licence tokens** (EAS secrets, all three environments): `HEROUI_AUTH_TOKEN`,
   `UNIWIND_AUTH_TOKEN`. Source: Infisical `/ci`. Without them `pnpm install` fails on EAS.
   Copy them with `pnpm academorix secrets sync <dev|staging|prod> --target eas` (dry run, then
   `--apply`; it runs `sync-to-eas.sh`: Infisical → EAS, Secret) and check with
   `pnpm academorix secrets doctor <env>` ([secrets-sync.md](secrets-sync.md)). HeroUI's key must be the dashboard's **CI/CD token** (it covers React Native Pro),
   not the personal token.
2. **Environment variables.** `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_API_URL`,
   `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (test key; production deliberately unset, `lib/stripe.ts`
   refuses live keys), `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_POSTHOG_KEY` (optional), file vars
   above, `GOOGLE_IOS_URL_SCHEME` (public; without it the iOS Google button is hidden). Table in
   `apps/academorix/docs/src/internal/runbooks/mobile-release.md`. Check names: `eas env:list --environment production`.
3. **Sentry (ADR 0008).** DSN is config, not a secret. For source-map upload add `SENTRY_AUTH_TOKEN`
   (EAS secret, sensitive), `SENTRY_ORG`, `SENTRY_PROJECT` to the EAS environments; `app.config.ts`
   adds the plugin only when the token exists. `TODO(verify)` whether these three are set.
4. **GitHub link.** expo.dev, project, GitHub, Expo GitHub app, repo `academorix/academorix-legacy` (canonical
   since 2026-10-10), base directory
   `apps/academorix/mobile`. `TODO(verify)` linked. Workflows run by hand regardless.
5. **EAS Update.** `updates.url` and channels are configured. Build pins its channel at build time.
   A production OTA is a production deploy (deploy split w3, `apps/academorix/docs/src/internal/standards/deploy-cases.md`): only through box 1,
   `academorix-mobile-build <sha> <android|ios> production --update`, which runs the API gate against production and
   needs the owner's approval marker `<sha>.eas-update` (runbook `box-frontends-deploy.md`). Never by hand.

## 3. Store listing

Source of truth: `apps/academorix/mobile/src/content/store.config.json` (EAS Metadata), plus `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 19,
`store/APP-PRIVACY.md`, `store/PLAY-CONSOLE.md`.

- **Metadata (iOS).** `eas metadata:lint`, then `eas metadata:push` (prompts for Apple ID + 2FA;
  needs Admin or App Manager). Covers en-US and ar-SA: title, subtitle, promo text, description,
  keywords, release notes, URLs (`academorix.com`, `/contact`, `/legal/privacy`, `/ar/...`), copyright
  `2026 Figentra Technologies FZ-LLC`, categories SPORTS + EDUCATION, `automaticRelease: false`,
  age-rating advisory (all NONE except Medical/Treatment: Infrequent/Mild), review info.
  `metadata:pull` writes unformatted JSON: run oxfmt after pulling and delete any `demoPassword`.
  `TODO(verify)`: `metadata:push` has never been recorded as run.
- **Play listing text** reuses `apple.info` (name, short description <= 80 chars, full description);
  entered by hand in Play Console (`eas metadata` is Apple-only).
- **Screenshots.** Not uploaded by EAS. Capture with `apps/academorix/mobile/scripts/store-screenshots.sh` (Maestro,
  dedicated simulator/emulator, Release build, never the shared dev simulator). Layout and sizes in
  `store/screenshots/README.md`: iPhone 6.9" 1320x2868, 6.5" 1284x2778, iPad 13" 2064x2752 (required:
  `supportsTablet: true`); Android phone 1080x1920, tablets 7"/10" 9:16. Six shots per locale (en-US, ar-SA RTL), in store order:
  family home, safe pickup code, coach register, schedule, invoices, documents / sign. No AI, Studio, Footbar,
  messaging or medical screens. No captured set is in the repo yet.
- **Play graphics.** `node apps/academorix/mobile/src/content/store/graphics/generate.mjs` (needs `rsvg-convert` and
  ImageMagick) writes `icon-512.png` (opaque RGB) and `feature-graphic-{en,ar}.png` (1024x500) from brand assets.
- **App Privacy (iOS).** Manual in App Store Connect, answers in `store/APP-PRIVACY.md`: tracking No;
  collected, linked, App Functionality: name, email, phone, health (incident reports and status),
  photos (pickup people), customer support, other user content, user id, device id (push token),
  purchase history, other data (child DOB, gender); Product Interaction (not linked) only if a PostHog key
  is set in production. Open items there: push token as Device ID, DOB category, Sentry rows (stale), PostHog key.
- **Data safety (Play).** Manual, answers in `store/PLAY-CONSOLE.md` section 6; encrypted in
  transit; deletion URL `https://academorix.com/legal/delete-account` (the page was added on the
  landing per session notes; `TODO(verify)` live). Target audience: **13 and over** (owner and CTO,
  25 Nov 2026; own logins from 13, under-13 profiles refused while the L03 gate is closed); the owner
  confirms it in Play Console after counsel's L03 determination (ACA-2566).
- **Disclosures match the build.** Before entering either form, run `pnpm academorix mobile store-disclosures` (ACA-2563,
  Legal v2.2 T17). It reads the version, permissions, age-rating advisory, production modules, AI
  providers and Regions, the Stripe live-key guard and the under-13 rules from the code and fails when
  `store/APP-PRIVACY.md` or `store/PLAY-CONSOLE.md` no longer matches. With the release `.aab`'s merged
  manifest, `--manifest <AndroidManifest.xml>` compares the release build itself (`PLAY-CONSOLE.md`
  section 5a, item 2).
- **Age / content rating.** iOS: advisory in config; newer Apple questions answered by hand.
  Facts to answer them with (owner confirms the exact Apple wording in App Store Connect):
  in-app messaging / chat **Yes** (messaging threads are on; `store/APP-PRIVACY.md` "User Content
  → Emails or Text Messages"); user-generated content **Yes** from 1.1.0, when the community feature
  ships (posts, comments, stories, live streams, with report / block and staff moderation; 1.0.0
  has no community); Ads **No**; parental controls **No**; age assurance **No**. Re-check the
  expected rating after these answers (messaging and UGC can raise it above 4+). Play: IARC questionnaire
  (Reference, News, or Educational; users interact **Yes**, messaging is on), expected Everyone / PEGI 3.
- **Review notes and demo account.** Notes are in `apple.review.notes`. Demo guardian account on
  **production** in a dedicated review academy (seeded; also `review-coach@academorix.com` for the
  coach tabs). Username `review@academorix.com` (in `PLAY-CONSOLE.md` and
  `apple.review.demoUsername`; there is no `demoPassword` key, so `metadata:push` never sends one). Password: secret **`DemoAccountPassword`**, Infisical prod `/services/backend`,
  mirrored as an Encore secret; typed by the owner into App Store Connect and Play App access,
  never in `store.config.json`. Earlier failure: production was empty, so the demo password did not
  work until the review academy was seeded. `apple.review.phone` is blank (`metadata:push` refuses
  until filled).
  **Demo account for store review (row 19.3), who does what.**
  - *What it is:* the one fictional production academy, **Academorix Demo Academy** (slug `review`, flagged
    `tenants.is_demo`), made by `POST /ops/seed-demo` with `{ "mode": "review" }` (steps and guards:
    `apps/academorix/docs/src/internal/runbooks/staging.md` "App Store review academy (production)"; accounts and contents: `apps/academorix/docs/src/internal/standards/demo-accounts.md`).
    The guardian is `review@academorix.com` (Sara Al Mansoori: two children, sessions this week, paid and open
    invoices, a form to sign, two pickup people); the coach is `review-coach@academorix.com`. Billing crons,
    campaigns and the trial sweep skip it and no mail goes to its other people.
  - *Who creates it:* the owner (or the build lane at the owner's word) runs the seed once production is up,
    reading production's `SeedKey` from Infisical on stdin. Re-run it the day before submitting: a refresh
    replaces the academy, so check the guardian still signs in and sees upcoming sessions (they are dated from
    the seed day).
  - *The password:* never written in this repo, a file, a message or a log. It is the production
    `DemoAccountPassword` in Infisical (`/services/backend`, `prod`). The owner types it into App Store Connect
    (the version, App Review Information, Sign-In Information) after `metadata:push`, and into Play Console
    (App content, App access). `metadata:pull` may write a `demoPassword` into `store.config.json`: delete it
    before any commit.
  - *What the app does for review:* nothing special. There is no review-mode switch and none is wanted: the
    demo account runs the normal guardian experience with the pilot modules, no card payment is offered
    (fees are real-world coaching paid outside the app, so no in-app purchase), Sign in with Apple and Google
    stay next to email and password and show an empty first-run screen for an uninvited account (the review
    notes say so). Analytics are off until the reviewer agrees on the consent screen.
  - *Owner checklist before submit:* seed ran on production; both accounts sign in on a Release build; the
    password is entered in both stores; `apple.review.phone` is filled; the account-deletion line is in the
    review notes (it is: "Delete account", type `DELETE`) and the notes ask the reviewer not to delete the
    demo account until finished.
- **Export compliance.** `usesNonExemptEncryption: false`; no questionnaire needed.
- **Pricing and availability.** Free, no IAP; start with UAE, then SA, QA, KW, BH, OM; no pre-orders.
- **Account deletion (guideline 5.1.1(v), rows 19.1 and 4.5): built; verified before submit by the
  staging run in §4c (ACA-278), which replaces the device test with a throwaway account.**
  Me tab, Settings, bottom row "Delete account" opens the sheet `app/account-deletion.tsx`. It shows the
  approved words word for word in English, Arabic and Russian (`accountDeletion.explanation` "...Your data is
  erased within 30 days." and `accountDeletion.retention`; `components/security/account-deletion-wording.test.ts`
  pins them), asks for the typed word `DELETE` (the same word in every language), then calls
  `POST /identity/me/deletion` (`useRequestAccountDeletion`), which sets `deletion_requested_at`, ends every
  session on the server and mails the member once; the app then signs out and returns to sign-in. States in
  the sheet: offline (the button is off and says "This needs a connection"), in progress (spinner, fields off),
  failure (toast: approved failure line plus the server's message; an `aborted` answer says it changed
  meanwhile) and the academy-owner refusal (`failed_precondition`, "transfer ownership first": a notice with a
  link to the console's users settings; nothing is deleted). Check (1) below is the automated staging run
  of §4c; (2) to (4) are part of the non-blocking acceptance pass on a Release build:
  (1) a guardian account with no owner role deletes, lands on sign-in, and can no longer sign in; (2) the
  owner account on staging (for example the owner of the Elite academy: the review academy has no owner
  sign-in) shows the owner notice; (3) aeroplane mode shows the offline notice and no request is
  sent; (4) the sheet reads right to left in Arabic and a long Russian line does not clip; (5) run it on a
  throw-away account, never on `review@academorix.com`. The public page `https://academorix.com/legal/delete-account`
  (Play Data safety) must be live before Play submission (`TODO(verify)` live).

## 4. Per-release procedure

Two routes exist. **EAS cloud** (workflows) is the designed path but EAS build credits ran out on
2026-10-04, so **releases to date used local builds**.

1. **Version.** New App Store version: bump `version` in `app.json` and `apple.version` in
   `store.config.json` together. A new binary of the same version only needs a build number, which
   EAS increments remotely. `TODO(verify)` the remote counter advances for `--local` builds (builds 12 to 14 suggest yes).
2. **Gate.** Clean, up-to-date `main`; `pnpm verify`; `pnpm --filter @academorix/mobile doctor`;
   backend and the API the build points at must already be deployed (production: `api.academorix.com`).
   **Spec 050 release gate:** a green Mobile E2E run on **this commit** (every journey, `en` then
   `ar`, iPhone 17 Pro and iPad Pro 13"), and a green `mobile-e2e` run with suite `device-qa` on the
   same commit (§4d, ACA-75), which replaces the signed device checklist as the gate. The hand pass
   of [`apps/academorix/docs/src/internal/standards/device-checklist.md`](../standards/device-checklist.md) is acceptance QA: it
   is recorded in `docs/releases/` when it was done, and does not block a release.
   - Cloud: `eas workflow:run .eas/workflows/e2e.yml` (in `apps/academorix/mobile`); `production.yml`'s
     `require_e2e` job refuses to build unless that run on the same commit is `SUCCESS`.
   - Local build (EAS credits out): nothing stops the build, so the person releasing checks it: a
     green EAS `e2e.yml` run on the commit, or a green `mobile-e2e` GitHub run with suite `full` on
     the same commit (Actions, `macos-15`; values from Infisical `/ci`). Note the run links (the
     journeys and `device-qa`) in the release record.
   - Values the runs need, set by a human only: EAS `preview` environment secrets
     `MAESTRO_DEMO_PASSWORD`, `MAESTRO_EMAIL_SARA` / `_LINA` / `_ZAIN` / `_HESSA`; Infisical `/ci`
     (staging) `DEMO_PASSWORD`, `EMAIL_SARA` / `_LINA` / `_ZAIN` / `_HESSA`, `HEROUI_AUTH_TOKEN`,
     `UNIWIND_AUTH_TOKEN`, and for the account-deletion run `E2E_INBOX_DOMAIN`, `E2E_INBOX_API_KEY`.
   - Before an App Store submit: a green `mobile-e2e` run with suite `account-deletion` on the same
     commit (§4c, ACA-278).
   - Every release: a green `mobile-e2e` run with suite `device-qa` on the same commit (§4d, ACA-75).
3. **Build.**
   - Cloud: `eas workflow:run .eas/workflows/production.yml` (builds iOS and Android, TestFlight job, Android submit job).
   - Local iOS (used for builds 12 to 14): `export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 && eas build -p ios --profile production --local --output ./dist/academorix.ipa` (needs Xcode 26, CocoaPods, fastlane 2.241; answer the Apple login prompts, regenerate the profile, reuse the certificate).
   - Local Android: command in section 2.2 item 4.
4. **Submit.**
   - iOS: `eas submit -p ios --profile production --path ./dist/academorix.ipa` (uses the ASC key in
     EAS). If it stalls, deliver the `.ipa` with Transporter.
   - Android: first pass the emulator launch smoke (section 4b) on the exact `.aab`, then
     `eas submit -p android --profile production --path ./dist/academorix.aab` (internal track, draft; needs the Play service account).
5. **TestFlight.** Wait 10 to 30 min for processing, resolve "Missing Compliance" if shown, add the build
   to `Academorix Internal`, install from the TestFlight app, smoke test (sign in, Face ID unlock,
   push, pickup code). Check crash reports with `testflight_crashes` / the Organizer if needed.
6. **Play tracks.** Internal testing (draft release, add testers, opt-in link) then Closed testing then
   Production. Keep `releaseStatus: draft` until the Play app has left draft state, then `completed`.
   Production uses a **staged rollout** (start at 10 to 20 percent, halt on crash spikes in Play
   vitals / Sentry). `TODO(verify)` whether a closed test with 12 testers for 14 days is required for this account.
7. **App Store.** Listing pushed (`metadata:push`), screenshots and privacy label done, pick the build
   in the version, **Add for Review, Submit for Review**. Release is manual (`automaticRelease: false`); phased release is a human choice in App Store Connect.
8. **Binary or OTA.** OTA (EAS Update, `staging` channel automatic via `staging.yml`, `production`
   by hand) for JS, styling and assets only. New native module, config plugin, permission, `app.json`
   native change or SDK upgrade needs a binary. Note the runtime policy drift (section 1) when judging "same fingerprint".
   A JS-only production fix: `academorix-mobile-build <sha> <android|ios> production --update` on box 1, once per
   platform (the API gate first, then the owner's approval marker `<sha>.eas-update`, one `/approve` per publish).
   Roll back with `eas update:republish`, which is a production deploy too (approval). Testers see it after up to two
   cold launches.

### 4a. Version 1.1.0: the first build with the community's native modules (2026-11-11)

The academy community (spec 055, PR 874) added two native modules, `expo-video` and `expo-audio`.
A binary built without them crashes if it loads the community's video code. Two guards keep that
from happening:

1. **Runtime version.** `app.json` `version` and `store.config.json` `apple.version` are **1.1.0**.
   Under the `appVersion` policy every update published from this code carries runtime `1.1.0`, so
   no 1.0.0 binary (TestFlight, internal testing or store) ever receives it.
2. **Native check.** `apps/academorix/mobile/src/functions/community-native.function.ts` checks for the `ExpoVideo` native
   module before `expo-video` is loaded. Without it the Home community strip is hidden and any
   community video screen shows "Update the app to watch video" instead of loading.

What the QA / release session does for the next store build:

1. Build from the launch branch after `feat/community` is merged into it: version **1.1.0**, on the
   usual production profile. The build picks up `expo-video` and `expo-audio` from
   `apps/academorix/mobile/package.json`. Both are also config plugins in `apps/academorix/mobile/app.json` `plugins`:
   `expo-video` with no options (playback only, no permission prompt), and `expo-audio` with a
   microphone permission text and `recordAudioAndroid: true`. That microphone entry is for voice
   messages in a conversation (row 2.70), not the community: the community only plays sounds and
   never records.
2. Before it ships, check on the TestFlight / internal build that a community sound plays with the
   ringer on (the community module must be switched on for the test academy). **A community clip
   can't be checked on this build**: a production build talks to the production backend, where
   video is `off` (`CloudflareStream` = `off`, owner decision 2026-11-12), so the app hides clip
   upload and Go live. Check that a clip plays on a development build instead, after the
   real-account smoke test in `apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md` (section 6) has passed.
3. **`react-native-webrtc` is not part of 1.1.0.** There is no in-app phone broadcasting for
   launch (decisions.md CD-21): a broadcaster uses a separate streaming app over RTMPS. 1.1.0 asks
   for no camera or microphone permission for the community.
4. **Never publish an over-the-air update to runtime `1.0.0`** from code that contains the
   community. If a 1.0.0 fix is needed, publish it from a branch without the community (the
   commit before the merge), or ship it in 1.1.0.
5. After 1.1.0 is live in both stores, publish updates to runtime `1.1.0` as usual.
6. `apps/academorix/mobile/scripts/check-store-version.mjs` (mobile `lint`) fails if `app.json` and
   `store.config.json` disagree, so bump both together for any later native change.

### 4b. Android emulator launch smoke (every Android build, before submit)

Android 1.1.0 (36) passed every check and still died on open (ACA-2387: `Stack.Toolbar on Android
requires '@expo/ui'`). Typecheck, tests and a green build do not prove the app opens, so every
Android `.aab` is installed on an emulator and launched before it goes to Play. On the Mac this
needs no Gradle build: bundletool turns the `.aab` into one universal APK signed with the local
debug key.

```bash
# 1. A fresh folder with the .aab (from the build box: /work/state/builds/academorix-android-<UTC>.aab).
export ANDROID_HOME="$HOME/Library/Android/sdk" PATH="$HOME/Library/Android/sdk/platform-tools:$PATH"
mkdir -p ~/tmp/android-smoke-vcNN && cd ~/tmp/android-smoke-vcNN
scp -o UserKnownHostsFile=~/.config/academorix-build-box/known_hosts_tailnet \
  build@academorix-box1:/work/state/builds/academorix-android-<UTC>.aab app.aab

# 2. Universal APK with bundletool (the jar and its dependencies come from the Gradle cache).
G="$HOME/.gradle/caches/modules-2/files-2.1"
# Pin guava and protobuf: the newest jars in the Gradle cache do not run bundletool 1.18.3.
CP="$(ls "$G"/com.android.tools.build/bundletool/1.18.3/*/bundletool-1.18.3.jar):$(ls "$G"/com.google.guava/guava/33.4.0-jre/*/guava-33.4.0-jre.jar):$(ls "$G"/com.google.protobuf/protobuf-java/3.25.5/*/protobuf-java-3.25.5.jar)"
for g in com.google.guava/failureaccess com.google.protobuf/protobuf-java-util com.android.tools.build/aapt2-proto com.google.dagger/dagger \
  javax.inject/javax.inject jakarta.inject/jakarta.inject-api org.bitbucket.b_c/jose4j com.google.code.gson/gson \
  com.google.auto.value/auto-value-annotations com.android.tools.build/apksig com.android.tools.build/apkzlib \
  com.google.errorprone/error_prone_annotations org.slf4j/slf4j-api; do
  j=$(ls -t "$G"/$g/*/*/*.jar 2>/dev/null | grep -v sources | head -1); [ -n "$j" ] && CP="$CP:$j"
done
# Run this block in bash (zsh splits nothing and fails with "command too long" if CP is put in a variable command).
java -cp "$CP" com.android.tools.build.bundletool.BundleToolMain build-apks --bundle=app.aab \
  --output=app.apks --mode=universal --ks="$HOME/.android/debug.keystore" --ks-pass=pass:android \
  --ks-key-alias=androiddebugkey --key-pass=pass:android --aapt2="$ANDROID_HOME/build-tools/36.0.0/aapt2"
unzip -o -q app.apks -d apk   # apk/universal.apk
java -cp "$CP" com.android.tools.build.bundletool.BundleToolMain dump manifest --bundle=app.aab \
  --xpath=/manifest/@android:versionCode   # must be the build number you meant to ship

# 3. Boot the Pixel 8 AVD clean, install, launch, capture 30 s of logcat.
"$ANDROID_HOME/emulator/emulator" -avd Pixel_8 -no-snapshot -no-audio -no-boot-anim > emulator.log 2>&1 &
adb wait-for-device && until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 2; done
adb uninstall app.academorix.mobile >/dev/null 2>&1 || true   # a Play install has another signature
adb install -r apk/universal.apk
adb logcat -c
# monkey can return without starting the app; start the launcher activity and wait for it.
adb shell am start -W -n "$(adb shell cmd package resolve-activity --brief -c android.intent.category.LAUNCHER app.academorix.mobile | tail -1 | tr -d "\r")"
adb shell pidof app.academorix.mobile   # after the 30 s below this must still print a pid
sleep 30
adb logcat -d -v threadtime > logcat.txt

# 4. Gate: both greps print nothing, and the screenshot shows the sign-in screen.
grep -n "FATAL EXCEPTION\|AndroidRuntime: FATAL\|Process: app.academorix.mobile" logcat.txt
grep -n " E ReactNativeJS\|ReactNativeJS.*Error" logcat.txt
adb exec-out screencap -p > launch.png && open launch.png

# 5. Shut the emulator down.
adb emu kill
```

**Pass** = no `FATAL` and no `ReactNativeJS` error in `logcat.txt`, the app still has a pid after 30 s, and `launch.png` shows the
welcome or sign-in screen (vc37, 25 Nov: welcome "Take the register in seconds"). Any hit is a blocker: do not submit, attach `logcat.txt` to the Linear issue.

**Then the owner signs in per persona** on the emulator (agents never type or look up a password):
coach, family (guardian) and athlete, plus staff where the build ships it. Each persona's tab
layout opens its header toolbar (assistant mark and avatar), so a toolbar or header crash shows
up here and not at the sign-in screen. Open the profile switcher from the avatar once per persona.

### 4c. Account deletion on staging, with a throwaway account (ACA-278, before every App Store submit)

CTO decision 26 Nov: an iOS simulator run against **staging** replaces the device test of account
deletion (guideline 5.1.1(v)). The flow is `apps/academorix/mobile/__tests__/maestro/release/account-deletion-staging.yaml`;
it is not part of the journeys (it needs the e2e inbox) and runs as the `account-deletion` suite of
`.github/workflows/mobile-e2e.yml`.

What it does, on a Release simulator build for staging (iPhone 17, English):

1. Signs up a throwaway family account the way an academy does it (there is no open sign-up in the
   app): the front desk (`EMAIL_HESSA`, `guardians.manage`) adds a new guardian with a fresh address
   on the e2e inbox domain to one athlete (`scripts/throwaway-provision.js`), and the first emailed
   link and the family invite are accepted (`scripts/throwaway-accept.js`).
2. Signs that account in on the app with an emailed link, as a person would.
3. Deletes it: Settings → Delete account → type `DELETE` → confirm → back on sign-in.
4. Checks the server ended every session (`scripts/throwaway-sessions-ended.js`), asks for a new link
   and asserts the sign-in is refused (`magicLink.error`, the app stays signed out).

On completion the front desk's link is removed again (`scripts/throwaway-cleanup.js`); the account
stays marked for deletion and is erased within 30 days. Every address is new and on the catch-all e2e
domain, so no real person is touched; the demo review account is never used.

**Run it:** Actions → `mobile-e2e` → suite `account-deletion`, on the commit you submit. Green means
the four steps passed; the report and the four `account-delete-staging-*` screenshots are in the
run's artefact. Note the run link in the release record. A red run is a blocker: do not submit.

**Values (names only; a human sets them in Infisical `/ci`, env `staging`):** `EMAIL_HESSA`,
`DEMO_PASSWORD` (the front desk on staging, with no second factor), `E2E_INBOX_DOMAIN` (the catch-all
receiving domain) and `E2E_INBOX_API_KEY` (the key the run reads that inbox with, Resend Receiving).
Repository secrets of the same names fill only a name the vault left empty. None is written in a
file; the run masks them.

**By hand** (a Release simulator build for staging; values from your shell or Infisical `/ci`):

```bash
maestro --device <udid> test -e API_URL=https://staging.api.academorix.com \
  -e STAFF_EMAIL="$EMAIL_HESSA" -e DEMO_PASSWORD="$DEMO_PASSWORD" \
  -e E2E_INBOX_DOMAIN="$E2E_INBOX_DOMAIN" -e E2E_INBOX_API_KEY="$E2E_INBOX_API_KEY" \
  apps/academorix/mobile/__tests__/maestro/release/account-deletion-staging.yaml
```

The review notes keep the sentence about the demo account (`store.config.json`,
`apple.review.notes`, "WHAT TO TRY": the Delete account path and "please do not run this on the demo
account unless you have finished reviewing"). The metadata push rides with ACA-966 / ACA-288.

### 4d. Device QA on simulators and emulators (ACA-75, every release)

CTO decision 26 Nov: an automated simulator and emulator pass replaces the device-QA gate (row 4.12:
all personas, VoiceOver, dynamic type, Arabic/RTL, biometric re-auth). Qossai's hand pass of
[`apps/academorix/docs/src/internal/standards/device-checklist.md`](../standards/device-checklist.md) stays as acceptance QA and
does not block. The pass is the `device-qa` suite of `.github/workflows/mobile-e2e.yml`, two jobs on
the same commit:

| Check | iOS (iPhone 17 simulator, `macos-15`) | Android (API 34 emulator, `ubuntu-latest`) |
| --- | --- | --- |
| Persona flows | the Maestro journeys, English (`--exclude-tags android,dev-only`) | the personas signed in by Maestro |
| Accessibility | every tab of every persona (family, coach, athlete, front desk) through XCUITest `performAccessibilityAudit` (contrast, element detection, hit regions, descriptions, Dynamic Type, clipped text, traits) | every bottom tab of every persona through Google's Accessibility Test Framework, the `LATEST` preset (touch targets, labels, contrast, …) |
| Text size | the audit again at the largest accessibility size, and the tab screenshots diffed against the `default` and `largest` baselines | the checks again at font scale 2.0 |
| Arabic | `locale-ar-restart.yaml`: switch to Arabic, the in-app restart, two cold starts still Arabic, screenshots diffed against the `ar` baselines (broken glyphs in large titles) | the same flow |
| Biometric re-auth | simulated Face ID: unlock turned on, no lock after 5 s away, the lock after 35 s away, a simulated match unlocks | (Face ID is iOS) |

Files: `apps/academorix/mobile/__tests__/maestro/device-qa/` (Maestro), `apps/academorix/mobile/scripts/device-qa/ios/` (XcodeGen spec and
the UI tests, generated in CI, XcodeGen pinned in the workflow), `apps/academorix/mobile/scripts/device-qa/android/`
(the ATF test, added to the prebuild only with `ACADEMORIX_DEVICE_QA=1`, never to a store build),
`apps/academorix/mobile/scripts/device-qa-ios.sh` and `device-qa-android.sh` (the orchestration).

**Run it:** Actions → `mobile-e2e` → suite `device-qa`, on the commit you release. Green on both jobs
is the gate; note both run links in the release record. The artefacts hold every screenshot, the
findings (`audit/ios-<persona>-<size>.json`, `android/<persona>-<size>-audit.json`), the diffs and
the xcresult bundles.

**A finding.** Fix it in the app. When a finding is reviewed and must wait, park it in
`apps/academorix/mobile/scripts/device-qa/allow.json` (`platform`, `check`, `element`, a Linear `issue` and a `reason`;
`scripts/functions/device-qa-allow.mjs` refuses an entry without them) in a pull request a reviewer reads.

**Baselines.** A screenshot without a baseline fails the diff, so the first run is red by design. A
person downloads the run's artefact, looks at every shot (English at both text sizes, Arabic for
joined, mirrored headings), then from `apps/academorix/mobile`:

```bash
node scripts/compare-screenshots.mjs --device phone-s --locale en --theme light --text-size default \
  --shots <artefact>/device-qa-ios/shots/en-default --update
node scripts/compare-screenshots.mjs --device phone-s --locale en --theme light --text-size largest \
  --shots <artefact>/device-qa-ios/shots/en-largest --update
node scripts/compare-screenshots.mjs --device phone-s --locale ar --theme light \
  --shots <artefact>/device-qa-ios/shots/ar --update
```

and commits `.maestro/baselines/` in a pull request. Staging data changes move pixels: mask the
changing rectangle in `.maestro/baselines/masks.json` rather than raising the 1 % limit.

**Values (names only):** `DEMO_PASSWORD`, `EMAIL_SARA`, `EMAIL_LINA`, `EMAIL_ZAIN`, `EMAIL_HESSA`,
`EMAIL_REEM` (the owner of the staff Inbox journey) in Infisical `/ci` (staging), repository secrets of the same names as the fallback, and the repository
variable `CI_MAESTRO_VERSION`. None is written in a file; the runs mask them.

**By hand** (a Release simulator build for staging installed on a booted simulator that is not the
shared dev one; values from your shell):

```bash
(cd apps/academorix/mobile/scripts/device-qa/ios && xcodegen generate --spec project.yml)
xcodebuild build-for-testing -project apps/academorix/mobile/scripts/device-qa/ios/DeviceQA.xcodeproj -scheme DeviceQA \
  -destination "id=<udid>" -derivedDataPath /tmp/device-qa-dd
apps/academorix/mobile/scripts/device-qa-ios.sh --device <udid> --out /tmp/device-qa --derived-data /tmp/device-qa-dd
```

### 4e. Android 1.1.0 for Play: no foreground-service permissions (ACA-2868, 2026-11-29)

Play blocked the Android production release because both 1.1.0 bundles (versionCode 39 and 41)
declared `android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK`. Nothing in the app plays or records
in the background (`lib/community-sound.ts` and `lib/scanner-sound.ts` set `shouldPlayInBackground:
false`; the video players set `allowsPictureInPicture={false}`).

**Cause.** The `expo-audio` config plugin defaults `enableBackgroundPlayback` to `true`. That adds
`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, the `AudioControlsService` service
(`foregroundServiceType="mediaPlayback"`) and the iOS `audio` background mode. `expo-video` does the
same only when `supportsBackgroundPlayback` is `true` (it was unset).

**Fix (`apps/academorix/mobile/app.json`).**

1. `android.blockedPermissions` holds `AD_ID`, `FOREGROUND_SERVICE` and
   `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, so the merge removes them even when a library adds them.
2. `expo-audio`: `enableBackgroundPlayback: false`, `enableBackgroundRecording: false`.
   `expo-video`: `supportsBackgroundPlayback: false`, `supportsPictureInPicture: false`.
   `expo-av` is not installed.
3. Guarded by `scripts/check-android-permissions.mjs` (mobile `check:android-permissions`) and
   `scripts/android-permissions.test.ts` (vitest, over `app.json` and the resolved `app.config.ts`).

Result of the config plugins (`expo config --type introspect`, offline, 29 Nov): the `uses-permission` list
loses the two foreground-service entries, the `AudioControlsService` service is gone, and iOS
`UIBackgroundModes` is empty instead of `["audio"]` (the next iOS build only; nothing plays in the
background there either).

**Version.** The app version stays **1.1.0** (`app.json`, `store.config.json`). `eas.json` has
`cli.appVersionSource: "remote"` and `build.production.autoIncrement: true`, and `app.json` sets no
`android.versionCode`, so EAS's remote counter picks the code: the previous production `.aab` is
versionCode 41, the next is 42 or higher (check: `eas build:version:get -p android -e production`).
Do not add a local `versionCode` unless the remote source is changed on purpose. The runtime version
stays `1.1.0` (policy `appVersion`): an OTA update still reaches the 39 and 41 binaries, and nothing
in JS depends on the foreground service.

**Build the `.aab` (one command, from `apps/academorix/mobile`).** Production profile: `distribution: store`,
`autoIncrement`, `channel: production`, the default EAS resource class (the account has no paid plan, so
no profile may ask for `large`: `scripts/check-eas-resource-class.mjs` runs in `lint`), arm-only
architectures (`armeabi-v7a,arm64-v8a`).

```bash
cd apps/academorix/mobile && eas build -p android --profile production --non-interactive   # EAS cloud, needs EXPO_TOKEN
```

On a machine with the Android SDK (the Mac, section 2.2 item 4) the same profile builds locally:

```bash
cd apps/academorix/mobile && LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 ANDROID_HOME=$HOME/Library/Android/sdk \
  eas build -p android --profile production --local --output ./dist/academorix.aab
```

Build box 1 has no Android SDK (`ANDROID_HOME` unset, no `sdkmanager`) and no default `eas` version,
so it only stores finished bundles in `/work/state/builds/`. `.eas/workflows/production.yml` builds
iOS and Android and sends both to the stores, but it needs a green Mobile E2E run on the commit
first and starts an iOS build too; use the command above for the Android fix alone.

**Check the built `.aab` before upload (the merged manifest, section 4b has the `CP` setup):**

```bash
java -cp "$CP" com.android.tools.build.bundletool.BundleToolMain dump manifest --bundle=app.aab \
  | grep -E "FOREGROUND_SERVICE|AD_ID|foregroundServiceType"      # must print nothing
java -cp "$CP" com.android.tools.build.bundletool.BundleToolMain dump manifest --bundle=app.aab \
  --xpath=/manifest/@android:versionCode                          # must be above 41
```

**Upload.** `eas.json` `submit.production.android` has no `serviceAccountKeyPath` and the Play service
account is not set up (section 2.2 item 5), so uploading the `.aab` to Play (Test and release,
Production or Internal testing) is the owner's step. With the service account in EAS credentials:
`eas submit -p android --profile production --path ./dist/academorix.aab` (internal track, draft).

### 4f. Store builds on box 1: `academorix-mobile-build` (ACA-2868, 2026-11-29)

Store builds run on box 1, never from the owner's Mac (CTO, 29 Nov). `packages/academorix/cli/src/core/scripts/box/academorix-mobile-build`
takes a hub commit, a platform and an `eas.json` profile:

```bash
sudo -u academorix-deploy /usr/local/bin/academorix-mobile-build <sha> android production \
  --expect-version-name 1.1.0 --min-version-code 44
```

It checks the arguments against the hub (before any network call), exports the commit with
`git archive` into `/work/tmp/mobile-build/`, installs it frozen and offline from the shared pnpm store
(scripts off, hard links, `--config.minimum-release-age=0`: pnpm's supply-chain check needs registry metadata that
is not there offline; the commit must be on `development` or `main`, CI ran online installs on those branches' merge
commits, an intermediate commit may not have had its own run, and the lockfile hash pins still hold, see T15 in the
tool's header), reads `EXPO_TOKEN` from Infisical through the box identity (as `encore-login` reads the Encore
login), runs `eas build --no-wait`, polls `eas build:view` until the build finishes, errors, is cancelled or times
out (90 minutes by default, `--timeout-min`), downloads the artifact to
`/work/state/idris-box/artifacts/<sha>-<platform>-<profile>-<buildId>.<aab|apk|ipa>` and, for an
`.aab`, writes a bundletool manifest proof next to it (`.proof.json`, `.proof.txt`: package, version,
every `uses-permission`, yes/no for each `FOREGROUND_SERVICE*` and for `AD_ID`, any `mediaPlayback`
service, the sha256). Exit 4 means the build is there but the proof failed: do not upload it. Its log
is `/work/state/idris-box/logs/mobile-build/mobile-build.log`. The threat model is in the tool's
header; `packages/academorix/cli/__tests__/box/academorix-mobile-build.test.mjs` proves it with fakes (never real EAS or
Infisical). It builds only commits on the hub's `development` or `main`: EAS evaluates the commit's
`app.config.ts` on the box, inside the process that holds the token. `--check` proves readiness without
building: the arguments, that core dumps cannot reach a crash handler (no piped `core_pattern`), every
tool and folder, that the installed eas-cli is exactly 27.11.0 and matches the lockfile committed at
`packages/academorix/cli/src/core/scripts/box/eas-cli/` (whose sha256 the tool pins), then it runs the build's own export and frozen offline
install, with the same flags, in its run folder (removed at the end): if the install fails, `--check` fails and no
token is read. Last, it reads `EXPO_TOKEN` from Infisical into memory to prove it is present and non-empty, drops it at
once and prints only its name (never the value, its length or any part of it); a missing, empty or malformed token
fails `--check`, as it stops a build before `eas`.

**npm audit of eas-cli 27.11.0 (accepted, CTO 29 Nov).** An online `npm audit` of the committed lockfile reports
0 critical, 0 high, 14 moderate and 1 low, all transitive under eas-cli: glob 9.0.0-14.0.1 (GHSA-3g3m-2fjr-6pw4),
minimatch 7.0.0-11.0.0 (GHSA-g3hv-75wg-m249), ts-deepmerge <8.0.0 (GHSA-87mf-gv2c-c62c), uuid <11.1.1
(GHSA-w5hq-g745-h8pq), diff 6.0.0-8.0.2 (low, GHSA-73rr-hh4g-fpgx), plus range-only flags on @expo/bunyan,
@expo/config, @expo/config-plugins, @expo/prebuild-config, @expo/rudder-sdk-node, @oclif/core,
@oclif/plugin-autocomplete, sucrase and xcode. The only fix npm offers is a major downgrade to eas-cli 13.4.2, which
is not taken. They are accepted because eas-cli here is an owner-installed CLI that only reads the hub commit the
tool exports and its own arguments (trusted input), with scripts off. Re-audit on the next eas-cli bump.

**Owner steps (once).**

1. In expo.dev, account `academorix`: create a robot user named `box1-eas` with the Developer role,
   then create its token. (Done 29 Nov.)
2. In Infisical, project `academorix-box-deploy`, environment `prod`, folder `/box/deploy`: add the
   secret `EXPO_TOKEN` with that token. (Done 29 Nov, about 19:35Z.)
3. On box 1, as `build`: the install below. It is **short commands, pasted one at a time**, each followed by its own
   CHECK line with the output to expect. **If any CHECK fails (different output, or nothing), stop and send that
   step's output to the CTO; do not paste the next command.** Every command starts with `cd` into a literal folder,
   can be pasted again safely (it skips or repeats harmlessly), and nothing in it deletes anything: the
   tool, eas-cli and bundletool go into **new, versioned** folders and a symlink is switched with `ln -sfn`; old
   versions stay where they are (removing one later is a separate step with a literal path, not part of this
   install). The scratch files in `/work/tmp` (`eas-cli-27.11.0-install`, `eas-cli-27.11.0-cache`,
   `bundletool-all-1.18.3.jar`, `academorix-mobile-build.sudoers`) also stay.
   Needs: root disk about 300 MB free for the eas-cli tree; network once (npm registry and GitHub). Two things
   differ from a plain install:

   - eas-cli is **not** installed with pnpm and never found on PATH. The tool runs only
     `/usr/local/lib/academorix-deploy/eas-cli/node_modules/.bin/eas`, made by `npm ci --ignore-scripts` from the lockfile
     committed at `packages/academorix/cli/src/core/scripts/box/eas-cli/` (eas-cli 27.11.0 pinned exactly). `--check` (and every build) refuses unless the
     installed `package.json` and `package-lock.json` are byte-identical (sha256) to the ones on the hub's
     `development` or `main`, the lockfile's sha256 is the one pinned in the tool (`EAS_LOCK_SHA256`), the lockfile pins
     27.11.0 with an integrity hash for every package, and the installed tree matches it. A new lock therefore needs a
     new tool and these steps again.
   - **apport must be off.** Step 10 turns it off and checks it.

   The tool, the lockfile and `package.json` are taken from their **git blobs** in the hub, named by their full blob id
   below: the owner pastes no commit id and no placeholder, and a file that is not exactly the reviewed one cannot be
   installed. Step 0 proves the three blobs are what `development` holds.

   **Updating the tool (r5, 30 Nov).** The tool changed (r4: the offline install passes pnpm's supply-chain check, and
   `--check` runs that install; r5: `--check` again proves `EXPO_TOKEN` is present, after the install). Paste steps 0, 1
   and 2 again: they put the new version into its own new file beside the old one and switch the symlink. Steps 3 to
   10 that already passed need nothing new (pasting them again is harmless). Then step 11.

   **Updating the tool (w2 deploy split, 30 Nov, ACA-2928).** The tool now runs the API-compatibility release gate
   before a `production` or `staging` build (exit 5 when the API it talks to lacks or changed a call the app makes).
   It reads the gate installed at `/usr/local/lib/academorix-deploy/api-compat-gate.mjs` (install line in
   `apps/academorix/docs/src/internal/runbooks/box-frontends-deploy.md`, "Deploy split install"); without it the preflight names it as an owner
   step. Paste steps 0, 1 and 2 again, then step 11.

   **Updating the tool (AWS only, 2 Dec, ACA-3083).** The tool records each release's call list for the
   `staging-aws` or `production-aws` backend (`client-calls/<staging|production>-aws/`); Google Cloud is retired
   (owner, 1 Dec: no GCP rolls). Paste steps 0, 1 and 2 again, then step 11.

**Step 0. The reviewed files are on `development`**

Nothing is installed yet. If a line prints nothing, Lukas has not landed the branch on `development`: stop here.

CHECK, expect three lines `ok ... is on development`:

```bash
cd /work/git/academorix.git && test "$(git rev-parse development:packages/academorix/cli/src/core/scripts/box/academorix-mobile-build)" = 27ca11bf8dbd5ecf96b72704d7ca8058e15dd7f9 && echo ok tool is on development
```

```bash
cd /work/git/academorix.git && test "$(git rev-parse development:packages/academorix/cli/src/core/scripts/box/eas-cli/package-lock.json)" = 9c1f8aed689ffb552d8ce99a146258965b231a5b && echo ok lockfile is on development
```

```bash
cd /work/git/academorix.git && test "$(git rev-parse development:packages/academorix/cli/src/core/scripts/box/eas-cli/package.json)" = 1bae42a6135371e3234cefda671fd42622691cfb && echo ok package.json is on development
```

**Step 1. The tool, root-owned, in its own versioned file**

The file name carries the first 12 characters of the tool's git blob id (`27ca11bf8dbd`), so a changed tool is a new file and the old one stays.

Paste:

```bash
cd /work/git/academorix.git && test ! -e /usr/local/lib/academorix-deploy/academorix-mobile-build-27ca11bf8dbd && git cat-file blob 27ca11bf8dbd5ecf96b72704d7ca8058e15dd7f9 | sudo tee /usr/local/lib/academorix-deploy/academorix-mobile-build-27ca11bf8dbd >/dev/null
```

```bash
cd /usr/local/lib/academorix-deploy && sudo chmod 0755 /usr/local/lib/academorix-deploy/academorix-mobile-build-27ca11bf8dbd
```

CHECK, expect `ok root:root 755`:

```bash
cd /work/git/academorix.git && git cat-file blob 27ca11bf8dbd5ecf96b72704d7ca8058e15dd7f9 | cmp - /usr/local/lib/academorix-deploy/academorix-mobile-build-27ca11bf8dbd && stat -c "ok %U:%G %a" /usr/local/lib/academorix-deploy/academorix-mobile-build-27ca11bf8dbd
```

**Step 2. Switch the symlinks to that version**

Paste:

```bash
cd /usr/local/lib/academorix-deploy && sudo ln -sfn /usr/local/lib/academorix-deploy/academorix-mobile-build-27ca11bf8dbd /usr/local/lib/academorix-deploy/academorix-mobile-build
```

```bash
cd /usr/local/bin && sudo ln -sfn /usr/local/lib/academorix-deploy/academorix-mobile-build /usr/local/bin/academorix-mobile-build
```

CHECK, expect `/usr/local/lib/academorix-deploy/academorix-mobile-build-27ca11bf8dbd`:

```bash
cd /usr/local/bin && readlink -f /usr/local/bin/academorix-mobile-build
```

**Step 3. The sudoers line: `build` may run the tool as `academorix-deploy`, nothing else**

`visudo -c -f` checks the file before `install` copies it; an invalid file is never installed.

Paste:

```bash
cd /work/tmp && printf '%s\n' 'build ALL=(academorix-deploy) NOPASSWD: /usr/local/bin/academorix-mobile-build *' > /work/tmp/academorix-mobile-build.sudoers
```

```bash
cd /work/tmp && sudo visudo -c -f /work/tmp/academorix-mobile-build.sudoers && sudo install -o root -g root -m 0440 /work/tmp/academorix-mobile-build.sudoers /etc/sudoers.d/academorix-mobile-build
```

CHECK, expect `/etc/sudoers.d/academorix-mobile-build: parsed OK`, then `ok root:root 440`:

```bash
cd /tmp && sudo visudo -c -f /etc/sudoers.d/academorix-mobile-build && sudo stat -c 'ok %U:%G %a' /etc/sudoers.d/academorix-mobile-build
```

**Step 4. `academorix-deploy` joins group `build`**

The shared pnpm store and `/work` are group `build`: hard links and the store index need it.

Paste:

```bash
cd /tmp && sudo usermod -aG build academorix-deploy
```

CHECK, expect `build`:

```bash
cd /tmp && id -nG academorix-deploy | tr ' ' '\n' | grep -x build
```

**Step 5. The three folders, mode 2750 with the setgid bit**

Paste:

```bash
cd /work/tmp && sudo install -d -o academorix-deploy -g build -m 2750 /work/tmp/mobile-build /work/state/idris-box/artifacts /work/state/idris-box/logs/mobile-build
```

CHECK, expect three lines, each starting `2750 academorix-deploy:build` (the leading 2 of 2750 is the setgid bit):

```bash
cd /work/tmp && stat -c '%a %U:%G %n' /work/tmp/mobile-build /work/state/idris-box/artifacts /work/state/idris-box/logs/mobile-build
```

**Step 6. eas-cli 27.11.0: build the tree unprivileged from the committed lockfile**

The lockfile is read from its git blob, so it cannot differ from the reviewed one; the tool pins this same sha256.

Paste:

```bash
cd /work/tmp && mkdir -p /work/tmp/eas-cli-27.11.0-install
```

```bash
cd /work/git/academorix.git && git cat-file blob 1bae42a6135371e3234cefda671fd42622691cfb > /work/tmp/eas-cli-27.11.0-install/package.json
```

```bash
cd /work/git/academorix.git && git cat-file blob 9c1f8aed689ffb552d8ce99a146258965b231a5b > /work/tmp/eas-cli-27.11.0-install/package-lock.json
```

CHECK, expect `75a69343f52246e0045cad4d3e9a6484953b6af964f76a9f057cf50c3753b4a6  package-lock.json`:

```bash
cd /work/tmp/eas-cli-27.11.0-install && sha256sum package-lock.json
```

**Step 6b. `npm ci --ignore-scripts` (network once: the npm registry)**

Paste:

```bash
cd /work/tmp/eas-cli-27.11.0-install && npm_config_cache=/work/tmp/eas-cli-27.11.0-cache /opt/mise/bin/mise x node@24.22.3 -- npm ci --ignore-scripts --no-audit --no-fund
```

CHECK, expect `27.11.0`:

```bash
cd /work/tmp/eas-cli-27.11.0-install && jq -r .version node_modules/eas-cli/package.json
```

**Step 7. Copy the tree into its own versioned, root-owned folder and switch the symlink**

`cp` writes only to a new path (`test ! -e` first); an existing `eas-cli-27.11.0` is left alone and the CHECK lines show whether it is the right one.

Paste:

```bash
cd /work/tmp && test ! -e /usr/local/lib/academorix-deploy/eas-cli-27.11.0 && sudo cp -a /work/tmp/eas-cli-27.11.0-install /usr/local/lib/academorix-deploy/eas-cli-27.11.0
```

```bash
cd /usr/local/lib/academorix-deploy && sudo chown -R root:root /usr/local/lib/academorix-deploy/eas-cli-27.11.0
```

```bash
cd /usr/local/lib/academorix-deploy && sudo ln -sfn /usr/local/lib/academorix-deploy/eas-cli-27.11.0 /usr/local/lib/academorix-deploy/eas-cli
```

CHECK, expect `/usr/local/lib/academorix-deploy/eas-cli-27.11.0`:

```bash
cd /usr/local/lib/academorix-deploy && readlink -f /usr/local/lib/academorix-deploy/eas-cli
```

CHECK, expect `75a69343f52246e0045cad4d3e9a6484953b6af964f76a9f057cf50c3753b4a6  package-lock.json`, then `27.11.0`:

```bash
cd /usr/local/lib/academorix-deploy/eas-cli && sha256sum package-lock.json && jq -r .version node_modules/eas-cli/package.json
```

CHECK, expect `root`:

```bash
cd /usr/local/lib/academorix-deploy/eas-cli && stat -L -c %U node_modules/.bin/eas
```

**Step 8. bundletool 1.18.3, pinned by version and sha256**

Paste:

```bash
cd /work/tmp && curl -fsSL -o /work/tmp/bundletool-all-1.18.3.jar https://github.com/google/bundletool/releases/download/1.18.3/bundletool-all-1.18.3.jar
```

CHECK, expect `bundletool-all-1.18.3.jar: OK`:

```bash
cd /work/tmp && echo "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29  bundletool-all-1.18.3.jar" | sha256sum -c -
```

**Step 8b. Put the checked jar into its own versioned folder and switch the symlink**

Paste:

```bash
cd /usr/local/lib/academorix-deploy && sudo install -d -o root -g root -m 0755 /usr/local/lib/academorix-deploy/bundletool-1.18.3
```

```bash
cd /work/tmp && test ! -e /usr/local/lib/academorix-deploy/bundletool-1.18.3/bundletool-all-1.18.3.jar && sudo install -o root -g root -m 0644 /work/tmp/bundletool-all-1.18.3.jar /usr/local/lib/academorix-deploy/bundletool-1.18.3/bundletool-all-1.18.3.jar
```

```bash
cd /usr/local/lib/academorix-deploy && sudo ln -sfn /usr/local/lib/academorix-deploy/bundletool-1.18.3 /usr/local/lib/academorix-deploy/bundletool
```

CHECK, expect `bundletool-all-1.18.3.jar: OK`:

```bash
cd /usr/local/lib/academorix-deploy/bundletool && echo "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29  bundletool-all-1.18.3.jar" | sha256sum -c -
```

**Step 9. Java 17, only if it is missing**

Box 1 already has OpenJDK 17 (17.0.21), so the install normally does nothing.

Paste:

```bash
cd /tmp && java -version 2>&1 | grep -q 'version "17' || sudo apt-get install -y openjdk-17-jre-headless
```

CHECK, expect `ok java 17`:

```bash
cd /tmp && java -version 2>&1 | grep -q 'version "17' && echo ok java 17
```

**Step 10. Core dumps off (T6): apport off, so `core_pattern` is a plain file pattern**

Box 1's `core_pattern` pipes crashes to apport, which ignores `ulimit -c 0` and would write a crashing bash or infisical (token inside) to `/var/crash`. The tool refuses to read the token until the pattern is a plain file pattern.

Paste:

```bash
cd /tmp && sudo systemctl disable --now apport.service
```

```bash
cd /etc/default && sudo sed -i 's/^enabled=1/enabled=0/' /etc/default/apport
```

CHECK, expect `core`:

```bash
cd /tmp && cat /proc/sys/kernel/core_pattern
```

**Step 11. Readiness, nothing built**

This is the last step and its own CHECK: it proves the arguments, core dumps, every tool and folder, eas-cli against
the lockfile, runs the same frozen offline install a build runs (offline, from the shared store, a minute or two),
and then reads `EXPO_TOKEN` into memory to prove it is present and non-empty in Infisical `prod` `/box/deploy`, drops
it at once and prints only its name. It builds nothing. If the install fails, the output ends with
`pnpm install (frozen, offline) failed; nothing was built` (no token is read then); if the token is missing or empty,
it ends with `EXPO_TOKEN is missing or empty in Infisical prod:/box/deploy; nothing was built` (or another line naming
`EXPO_TOKEN`). In either case send the output to the CTO.

CHECK, expect the last three lines: `academorix-mobile-build: eas-cli 27.11.0: installed tree matches the committed lockfile (sha256 75a69343f52246e0045cad4d3e9a6484953b6af964f76a9f057cf50c3753b4a6)`, `academorix-mobile-build: install: @academorix/mobile installed frozen and offline from the store, scripts off, as a build installs it` and `academorix-mobile-build: ready: EXPO_TOKEN is present and non-empty in Infisical prod:/box/deploy (held in memory for the check, then dropped; never printed); tools, folders, the store and the install are in place; nothing was built`:

```bash
cd /tmp && sudo -u academorix-deploy /usr/local/bin/academorix-mobile-build fbb0958792 android production --check
```

**First run (after step 11 ends with `ready`):** Android, profile `production`, from the hub's `development`
(`fbb0958792cfc2ba74446c9607d60d388aba25aa` on 29 Nov; the commit `fbb0958792` holds `ce5d84dec8`, PR #1076, the
foreground-service fix, and the resourceClass fix, PR #1077; step 11 proves it is on `development`):

```bash
cd /tmp && sudo -u academorix-deploy /usr/local/bin/academorix-mobile-build fbb0958792 android production --min-version-code 44
```

The proof must show `FOREGROUND_SERVICE*` all `no`, `AD_ID no`, no `mediaPlayback` service, versionCode
44 or higher (EAS's remote counter) and `RESULT PASS`; report the EAS build URL, the versionCode, the
`.aab` path, its sha256 and the proof. Then the owner uploads the `.aab` to Play and revokes the old
`box1-eas-build` token.

## 5. Problems we hit and fixes

| Problem | Cause | Fix |
| --- | --- | --- |
| `Failed to patch capabilities: APPLE_ID_AUTH OFF` | EAS capability sync tries to disable Sign in with Apple | `EXPO_NO_CAPABILITY_SYNC=1` (set in the `base` profile); declare `usesAppleSignIn` |
| Upload to EAS hangs / 76 GB archive | agent worktrees under `.claude/worktrees` inside the project | gitignore (`ba8f4a4`), local `.git/info/exclude`; worktrees cleaned to 4.6 GB |
| Apple limits APNs keys per team | the temporary team already has the maximum | one key carries Sign in with Apple and APNs; or reuse the team's existing key |
| Play blocks the Android production release: `FOREGROUND_SERVICE_MEDIA_PLAYBACK` declared | `expo-audio`'s plugin defaults `enableBackgroundPlayback` to `true` | block both foreground-service permissions, switch background playback off in the `expo-audio` and `expo-video` plugins (section 4e, ACA-2868) |
| 403 on the App Store Connect API key | key role or Apple-side access too low | App Manager key (or Admin on the user) created by Account Holder; details lost, `TODO(verify)` |
| Provisioning profile build failure | stale or revoked profile | `eas credentials -p ios`, delete profile, "All: set up all required credentials", reuse certificate |
| `eas build --local` needs fastlane | not on PATH | fastlane 2.241 present on the Mac; set `LANG`/`LC_ALL` to UTF-8 |
| Local build mismatched OTA runtime | policy changed between builds | pin `runtimeVersion` (`appVersion`), commit `6f3373a2`; third attempt succeeded |
| Release bundle cannot resolve `isomorphic-webcrypto/src/react-native` | lib0 (Yjs) | alias to `shims/isomorphic-webcrypto.js` in `metro.config.js`; keep it |
| `pnpm install` fails on EAS | missing licence tokens in that EAS environment | `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` per environment |
| Build 13 crashed after login (Face ID step) | HeroUI sheet portal sat outside the i18n provider | provider moved above the portal (`6f3373a2`); verified in build 14 via device log over USB |
| EAS upload of build 14 stalled at about 46% | slow network | Transporter drag and drop |
| Demo password rejected on staging and production | production database empty, accounts exist only on staging | seeded the review academy on production (`review@`, `review-coach@`) |
| "Set ascAppId in the submit profile" | non-interactive submit needs it | `ascAppId` committed (`fdbcf827`) |
| EAS credits exhausted (2026-10-04) | automatic per-PR/push builds | preview/staging workflows manual-only; local builds for releases |
| Git pull conflict and a licensed-package stub during EAS setup | installs without tokens create stubs | tokens as EAS secrets; details lost, `TODO(verify)` |
| Encore Cloud prod deploy failing on build-time `encore test` (not mobile) | seed coverage test timeout | opt-in `SEED_COVERAGE=1` (REMAINING-TASKS 0.1); mobile builds depend on prod API being up |
| The app opens on "This app isn't configured" | the build had no `EXPO_PUBLIC_API_URL` | check the profile's `environment` and `eas env:list --environment <env>` |
| A JS change never reaches TestFlight users | the version was bumped (or a build for this runtime is missing), so `staging.yml` built a new binary instead of publishing an update | install the newest TestFlight build |
| Android 1.1.0 (36) died on open: `Stack.Toolbar on Android requires @expo/ui` (ACA-2387) | expo-router draws header `Stack.Toolbar` on Android through `@expo/ui` (an optional peer), which was not installed | `@expo/ui` in the catalog and `apps/academorix/mobile`; guard test `lib/expo-ui-peer.test.ts`; emulator launch smoke (4b) before every Android submit |

## 6. Automation plan

### 6.1 Step by step

| Manual step today | Automate with | Status |
| --- | --- | --- |
| Build iOS/Android | EAS Workflows `build` job (`production.yml`); fallback `eas build --local` | cloud workflow exists, blocked by credits; local is manual |
| iOS upload | `testflight` job / `eas submit` with ASC API key in EAS | workflow exists; ASC key rotation pending |
| Android upload (first) | none: Google requires manual first upload | manual, one time |
| Android upload (later) | `submit` job / `eas submit -p android` with Play service account | service account not created |
| Add build to TestFlight group, changelog | `testflight` job `internal_groups`, `changelog` | in `production.yml` |
| Resolve "Missing Compliance" | already answered by `usesNonExemptEncryption: false` | automated by config |
| Listing text, categories, age rating, review info | `eas metadata:push` from `store.config.json`; run in a workflow step with the ASC key. `TODO(verify)` EAS Metadata accepts API-key auth non-interactively (docs say Apple ID login) | manual today |
| Screenshots | Maestro script generates; upload via `fastlane deliver` / `supply` (EAS Metadata has no images) | generate scripted, upload manual |
| Privacy label, Data safety, content rating | no public API for the Apple label; Play Data safety via CSV upload in Console (`TODO(verify)`); keep answers in repo, review per release | manual, answers versioned |
| Play track promotion, staged rollout | `eas submit` sets track/status; promotion via Google Play Developer API or `fastlane supply --track_promote_to` | manual |
| App Store "Submit for Review" | ASC API (`fastlane deliver --submit_for_review`) or manual | manual by design (human gate) |
| Version bump | changeset or script that edits `app.json` + `store.config.json` together (keep in lockstep, add a CI check) | manual |
| OTA staging | `staging.yml` update jobs | exists (manual trigger) |
| OTA production | `eas update` in a workflow with approval | manual command |
| AASA / assetlinks | served by `apps/academorix/landing` routes; set `ANDROID_CERT_SHA256` env once | assetlinks env pending |
| Credentials (certs, profiles, keystore) | EAS-managed; interactive only on rotation | keep managed |

### 6.2 What `release.yml` automates today

Only the web/versioning half runs on push (Changesets "Version Packages" PR). The `mobile` input on
manual dispatch runs, after the owner's `/approve` on the approval issue (`apps/academorix/docs/src/internal/runbooks/ci.md`), in the `mobile-production` environment: vault secrets
from Infisical `/ci` (prod) via GitHub OIDC, `expo-github-action` with `EXPO_TOKEN`, `expo-doctor`,
`eas build --profile production --platform all --non-interactive --wait`, then
`eas submit --profile production --platform all --latest --non-interactive`. Skipped while
`EXPO_TOKEN` is absent from the vault. It uses EAS build minutes (the thing that ran out), has no
TestFlight group/changelog step, and `--platform all` submit will fail for Android until the Play service account exists.
GitHub Actions on `figentra` was also blocked by billing (REMAINING-TASKS 18.2), so it has not run. `.eas/workflows/production.yml` is the preferred path.

### 6.3 Open work

The ordered list that was here is in `cbc6fc6270:docs/history/REMAINING-TASKS.md`: 4.35 (verify the `TODO(verify)` facts, `ANDROID_CERT_SHA256`,
the permanent build route, EAS ↔ GitHub, the `runtimeVersion` check), 18.6 (ASC key), 18.7 (FCM), 4.18 and 4.8
(builds, Play first upload, service account), 19.1–19.12 (listing, screenshots, privacy, submit), 15.3 (Families
SDK check), 1.3 / 4.16 / 4.21 (Sentry, Stripe key, PostHog), 4.9 (team transfer).
