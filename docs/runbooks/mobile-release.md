# Mobile release record: App Store Connect, TestFlight, Google Play

The complete record of how the Academorix app (`apps/mobile`, Expo SDK 57 + EAS) reaches App Store
Connect / TestFlight and Google Play Console, written so each manual step can be automated later.
Compiled 2026-10-14 from `docs/MOBILE-RELEASE.md`, `apps/mobile/{eas.json,app.json,app.config.ts,
store.config.json,store/**,.eas/workflows/**}`, `.github/workflows/release.yml`, ADR 0008, REMAINING-TASKS
section 4, `REMAINING-TASKS.md` section 18, git history and earlier session transcripts.

Conventions: `TODO(verify)` marks a fact that could not be confirmed from the repo or history. No
secret value appears here, only names and where each one lives. Run every `eas` command from
`apps/mobile`. `docs/MOBILE-RELEASE.md` stays the day-to-day runbook; this file is the full record
plus the automation plan.

> **2026-10-15 reconciliation:** the platform's as-built audit of this app settles several `TODO(verify)` items
> below from the executed session logs. Where it contradicts a section here, section 7 (the end of this file) wins.
> One-time enrolment into the platform pipeline and Terraform adoption of the store records are in
> [`store-bootstrap.md`](store-bootstrap.md); this file stays the record and the per-release procedure.

## 1. Overview and current state

Identifiers (none secret):

| Item | Value |
| --- | --- |
| EAS project | `@academorix/academorix`, id `87186970-dd0a-46c3-9e24-eefae491db46` (owner `academorix`; the `figentra` EAS user is an Owner member) |
| Bundle id / Android package | `app.academorix.mobile` |
| Apple Team | `X9L33G82W3` (a **temporary third-party team**, REMAINING-TASKS 4.9: transfer to Figentra pending) |
| App Store Connect app | Apple ID (`ascAppId`) `6818081943`, in `eas.json` `submit.production.ios` |
| Marketing version | `1.0.0` (`apps/mobile/app.json` `version`, `store.config.json` `apple.version`) |
| Build numbers | remote counter (`cli.appVersionSource: "remote"`, `autoIncrement` on `staging` and `production`) |
| OTA | `expo-updates`, `runtimeVersion.policy: "appVersion"`, channels `development` / `preview` / `staging` / `production` |
| Firebase project | `academorix` (526761810384), iOS and Android apps registered for `app.academorix.mobile` |

Build history (iOS, TestFlight, all 1.0.0):

| Build | What | How it got there |
| --- | --- | --- |
| 12 | first TestFlight build | local `eas build --local` + `eas submit` (EAS build credits were exhausted) |
| 13 | crashed on launch / after login (`useI18n must be used inside <I18nProvider>`, fixed in `6f3373a2`) | same route |
| 14 | the fix; confirmed working on a physical iPhone | local build; EAS upload stalled at about 46%, so the `.ipa` was delivered with **Transporter** |
| 15 | **pending**: iOS and Android release candidate (owner item: "device swipe test on build 15") | not yet built. `TODO(verify)` its content and whether it is the one that goes to review |

Android: **no build has reached Play yet.** Play Console app and the "Create internal testing
release" page were reached (owner screenshot, 2026-10-12), but the first `.aab` upload and its
outcome are not recorded. `TODO(verify)` whether the Play app record exists, which listing steps are
complete, and whether any `.aab` was uploaded.

Pending, in rough order (details in section 6): build 15 for both platforms; Play first manual
upload; Play service account for `eas submit`; ASC key rotation; FCM V1 key in EAS; in-app account
deletion; demo account on production; screenshots; privacy label and Data safety submission;
`ANDROID_CERT_SHA256` for `assetlinks.json`; Apple team transfer.

Known doc drift to fix while automating (do not trust these without checking):

- `docs/MOBILE-RELEASE.md` says `runtimeVersion` uses the `fingerprint` policy. `app.json` has
  `appVersion` (commit `6f3373a2` pinned it so local EAS builds match). Under `appVersion`, an OTA
  update reaches every build with the same `version`, even if the native layer differs. `staging.yml`
  still uses the `fingerprint` job to decide build versus update. `TODO(verify)` which policy is intended.
- `docs/MOBILE-RELEASE.md` says `preview.yml` / `staging.yml` run on PR / push. Commit `bcf4f8e6`
  made them manual (`workflow_dispatch` only) to save EAS credits. `preview.yml` was not re-read for
  this record; `TODO(verify)`.
- The old store checklist said there is no third-party login (section 19 of `REMAINING-TASKS.md` replaces it). Apple and Google sign-in shipped (commit
  `778359f9`, `usesAppleSignIn: true`, ADR 0009). Update the review notes in `store.config.json`
  ("email and password only") and the 4.8 line.
- `store/APP-PRIVACY.md` says no Sentry / crash SDK. ADR 0008 added `@sentry/react-native`. The
  Diagnostics rows (iOS) and the Families SDK table (Play) must say so.
- `docs/MOBILE-RELEASE.md` setup step 3 (ASC key in EAS) and the old store checklist section 0 (blank review
  contact) are partly stale: `ascAppId` is set; the review contact name is filled (`e5afd795`) but
  `phone` and `demoUsername` are still blank in `store.config.json`.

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
   TestFlight build (`apps/mobile/lib/push.ts`, `expo-notifications`). `.p8` and key ids live in
   EAS credentials / Infisical, never in the repo.
8. **TestFlight internal group.** Group named exactly `Academorix Internal`, automatic distribution
   off (the workflows add builds explicitly), testers are App Store Connect users. `TODO(verify)`
   that it exists and has testers (REMAINING-TASKS 0.10 asks to confirm). External testing and Beta App
   Review: not set up.
9. **Export compliance.** `ios.config.usesNonExemptEncryption: false` in `app.json`. If App Store
   Connect still shows "Missing Compliance", answer "None of the algorithms mentioned above" (HTTPS only).
10. **Universal links / passkeys.** `associatedDomains: applinks:academorix.com`,
    `webcredentials:academorix.com`. The AASA file is served by `apps/web/app/.well-known/
    apple-app-site-association/route.ts` with appID `X9L33G82W3.app.academorix.mobile`, paths
    `/s/*`, `/ar/s/*` (and `/auth/magic`, `TODO(verify)` in the route). Must be HTTPS, JSON, no
    redirect. Apple caches via CDN for up to a day. Identity's `passkeyRpId` must be `academorix.com`.
    `TODO(verify)`: both files answer 200 on production `academorix.com`.

### 2.2 Google (Play Console)

1. **Developer account, payments profile, identity verification.** `TODO(verify)` all (REMAINING-TASKS 4.8
   is owner-owned). Personal accounts created after Nov 2023 need a closed test (12 testers, 14 days)
   before production access; confirm whether the account is organisation or personal.
2. **App record.** Create app in Play Console, package `app.academorix.mobile`, free, app category
   Sports. `TODO(verify)` created and its name.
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
   `/auth/magic`. `assetlinks.json` is served by `apps/web/app/.well-known/assetlinks.json/route.ts`
   from env `ANDROID_CERT_SHA256` (comma-separated SHA-256: the **Play App Signing** key and the
   **EAS upload** key; both public). **Pending:** set it once Play shows the app-signing fingerprint
   (Play Console, Test and release, App integrity) and read the upload fingerprint from
   `eas credentials -p android`. Until then the route returns no fingerprints.
8. `com.google.android.gms.permission.AD_ID` is blocked (`android.blockedPermissions`, Families
   policy). `scripts/check-android-permissions.mjs` (`pnpm --filter @academorix/mobile
   check:android-permissions`) guards the merged manifest.

### 2.3 EAS, Sentry, OTA

1. **Licence tokens** (EAS secrets, all three environments): `HEROUI_AUTH_TOKEN`,
   `UNIWIND_AUTH_TOKEN`. Source: Infisical `/ci`. Without them `pnpm install` fails on EAS.
2. **Environment variables.** `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_API_URL`,
   `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (test key; production deliberately unset, `lib/stripe.ts`
   refuses live keys), `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_POSTHOG_KEY` (optional), file vars
   above, `GOOGLE_IOS_URL_SCHEME` (public; without it the iOS Google button is hidden). Table in
   `docs/MOBILE-RELEASE.md`. Check names: `eas env:list --environment production`.
3. **Sentry (ADR 0008).** DSN is config, not a secret. For source-map upload add `SENTRY_AUTH_TOKEN`
   (EAS secret, sensitive), `SENTRY_ORG`, `SENTRY_PROJECT` to the EAS environments; `app.config.ts`
   adds the plugin only when the token exists. `TODO(verify)` whether these three are set.
4. **GitHub link.** expo.dev, project, GitHub, Expo GitHub app, repo `figentra/academorix` (canonical
   since 2026-10-10), base directory
   `apps/mobile`. `TODO(verify)` linked. Workflows run by hand regardless.
5. **EAS Update.** `updates.url` and channels are configured. Build pins its channel at build time.
   Production OTA is manual: `eas update --channel production --environment production --message "..."`.

## 3. Store listing

Source of truth: `apps/mobile/store.config.json` (EAS Metadata), plus `REMAINING-TASKS.md` section 19,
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
- **Screenshots.** Not uploaded by EAS. Capture with `apps/mobile/scripts/store-screenshots.sh` (Maestro,
  dedicated simulator/emulator, Release build, never the shared dev simulator). Layout and sizes in
  `store/screenshots/README.md`: iPhone 6.9" 1320x2868, 6.5" 1284x2778, iPad 13" 2064x2752 (required:
  `supportsTablet: true`); Android phone 1080x1920, tablets 7"/10" 9:16. Six shots per locale (en-US, ar-SA RTL):
  family home, schedule, payments, coach today, register, athlete progress. No AI, Studio, Footbar,
  messaging or medical screens. Current repo state: `store/screenshots/en` only; the five `*ai*.png` files must be deleted.
- **Play graphics.** `node apps/mobile/store/graphics/generate.mjs` (needs `rsvg-convert` and
  ImageMagick) writes `icon-512.png` (opaque RGB) and `feature-graphic-{en,ar}.png` (1024x500) from brand assets.
- **App Privacy (iOS).** Manual in App Store Connect, answers in `store/APP-PRIVACY.md`: tracking No;
  collected, linked, App Functionality: name, email, phone, health (incident reports and status),
  photos (pickup people), customer support, other user content, user id, device id (push token),
  purchase history, other data (child DOB, gender); Product Interaction (not linked) only if a PostHog key
  is set in production. Open items there: push token as Device ID, DOB category, Sentry rows (stale), PostHog key.
- **Data safety (Play).** Manual, answers in `store/PLAY-CONSOLE.md` section 6; encrypted in
  transit; deletion URL `https://academorix.com/legal/delete-account` (the page was added on the
  landing per session notes; `TODO(verify)` live). Target audience is **13+** (owner decision 2026-10-16: children do not sign in, minors' data only through guardian accounts; section 7.1), so the Families policy does not apply unless children ever use the app directly (section 5/5a there; SDK
  self-certification checks for PostHog, Sentry, Stripe, FCM, Google Sign-In are all still PENDING).
- **Age / content rating.** iOS: advisory in config; newer Apple questions answered by hand (Messaging
  No, UGC No, Ads No, parental controls No, age assurance No); expected 4+. Play: IARC questionnaire
  (All other app types; interaction No while messaging is off), expected Everyone / PEGI 3.
- **Review notes and demo account.** Notes are in `apple.review.notes`. Demo guardian account on
  **production** in a dedicated review academy (seeded; also `review-coach@academorix.com` for the
  coach tabs). Username `review@academorix.com` (in `PLAY-CONSOLE.md`; `apple.review.demoUsername`
  is still blank). Password: secret **`DemoAccountPassword`**, Infisical prod `/services/backend`,
  mirrored as an Encore secret; typed by the owner into App Store Connect and Play App access,
  never in `store.config.json`. Earlier failure: production was empty, so the demo password did not
  work until the review academy was seeded. `apple.review.phone` is blank (`metadata:push` refuses
  until filled).
- **Export compliance.** `usesNonExemptEncryption: false`; no questionnaire needed.
- **Pricing and availability.** Free, no IAP; start with UAE, then SA, QA, KW, BH, OM; no pre-orders.
- **Blocker for submission:** in-app account deletion (guideline 5.1.1(v), REMAINING-TASKS 4.5). `PLAY-CONSOLE.md`
  already describes "Me, Settings, Delete account" as if built; `TODO(verify)` whether it shipped.

## 4. Per-release procedure

Two routes exist. **EAS cloud** (workflows) is the designed path but EAS build credits ran out on
2026-10-04, so **releases to date used local builds**.

1. **Version.** New App Store version: bump `version` in `app.json` and `apple.version` in
   `store.config.json` together. A new binary of the same version only needs a build number, which
   EAS increments remotely. `TODO(verify)` the remote counter advances for `--local` builds (builds 12 to 14 suggest yes).
2. **Gate.** Clean, up-to-date `main`; `pnpm verify`; `pnpm --filter @academorix/mobile doctor`;
   backend and the API the build points at must already be deployed (production: `api.academorix.com`).
3. **Build.**
   - Cloud: `eas workflow:run .eas/workflows/production.yml` (builds iOS and Android, TestFlight job, Android submit job).
   - Local iOS (used for builds 12 to 14): `export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 && eas build -p ios --profile production --local --output ./dist/academorix.ipa` (needs Xcode 26, CocoaPods, fastlane 2.241; answer the Apple login prompts, regenerate the profile, reuse the certificate).
   - Local Android: command in section 2.2 item 4.
4. **Submit.**
   - iOS: `eas submit -p ios --profile production --path ./dist/academorix.ipa` (uses the ASC key in
     EAS). If it stalls, deliver the `.ipa` with Transporter.
   - Android: `eas submit -p android --profile production --path ./dist/academorix.aab` (internal track, draft; needs the Play service account).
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
   A JS-only production fix: `eas update --channel production --environment production --message "..."`
   (add `--rollout-percentage 10`; roll back with `eas update:republish`). Testers see it after up to two cold launches.

## 5. Problems we hit and fixes

| Problem | Cause | Fix |
| --- | --- | --- |
| `Failed to patch capabilities: APPLE_ID_AUTH OFF` | EAS capability sync tries to disable Sign in with Apple | `EXPO_NO_CAPABILITY_SYNC=1` (set in the `base` profile); declare `usesAppleSignIn` |
| Upload to EAS hangs / 76 GB archive | agent worktrees under `.claude/worktrees` inside the project | gitignore (`ba8f4a4`), local `.git/info/exclude`; worktrees cleaned to 4.6 GB |
| Apple limits APNs keys per team | the temporary team already has the maximum | one key carries Sign in with Apple and APNs; or reuse the team's existing key |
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
| AASA / assetlinks | served by `apps/web` routes; set `ANDROID_CERT_SHA256` env once | assetlinks env pending |
| Credentials (certs, profiles, keystore) | EAS-managed; interactive only on rotation | keep managed |

### 6.2 What `release.yml` automates today

Only the web/versioning half runs on push (Changesets "Version Packages" PR). The `mobile` input on
manual dispatch runs, behind the `mobile-production` environment (required reviewers): vault secrets
from Infisical `/ci` (prod) via GitHub OIDC, `expo-github-action` with `EXPO_TOKEN`, `expo-doctor`,
`eas build --profile production --platform all --non-interactive --wait`, then
`eas submit --profile production --platform all --latest --non-interactive`. Skipped while
`EXPO_TOKEN` is absent from the vault. It uses EAS build minutes (the thing that ran out), has no
TestFlight group/changelog step, and `--platform all` submit will fail for Android until the Play service account exists.
GitHub Actions on `figentra` was also blocked by billing (REMAINING-TASKS 18.2), so it has not run. `.eas/workflows/production.yml` is the preferred path.

### 6.3 Ordered TODO list

1. Verify the `TODO(verify)` items above, starting with Play app record and TestFlight group.
2. Rotate the ASC key (REMAINING-TASKS 18.6), re-upload to EAS, regenerate `AppleClientSecret`, revoke the old key.
3. Obtain Firebase access; upload the FCM V1 key; send a test push to a TestFlight and a Play build.
4. Build 15 (iOS + Android) with the chosen route; deliver iOS (submit or Transporter); do the **Play first manual upload**.
5. Create the Play service account, upload to EAS, test `eas submit -p android` on the internal track.
6. Read the Play app-signing and EAS upload SHA-256, set `ANDROID_CERT_SHA256` on the web deploy, confirm both `.well-known` files on production.
7. Fix doc drift (section 1) and complete `store.config.json` (`phone`, `demoUsername`); run `eas metadata:lint` and `metadata:push`.
8. Build/confirm in-app account deletion and the `/legal/delete-account` page.
9. Capture screenshots (en + ar, all device classes), delete AI shots, upload; submit privacy label, Data safety, content rating, target audience, Families SDK check.
10. Add `EXPO_PUBLIC_SENTRY_DSN` / `SENTRY_*` / PostHog decisions; set `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` for production only when live cards ship.
11. Restore EAS credits or pick the permanent route: either EAS workflows (cloud) or a scripted local pipeline (`scripts/release-mobile.sh`: doctor, local build, submit, with `LANG` and `ANDROID_HOME` handled). Wire either behind `release.yml` approval.
12. Add a CI check that `app.json` `version` equals `store.config.json` `apple.version`, and that `runtimeVersion` policy matches the workflows.
13. Link GitHub to EAS, then re-enable `preview.yml` triggers only if credits allow.
14. Transfer the app from the temporary Apple team to Figentra's (REMAINING-TASKS 4.9); redo signing, APNs and the ASC key afterwards; update `X9L33G82W3` in `eas.json`, `store.config.json` and the AASA route.

## 7. As-built reconciliation (2026-10-15)

Source: the platform's audit `docs/research/mobile-as-built.md` (enterprise-ci-cd, 2026-10-15), compiled from
this repository's history at `83a124d7` and the executed session transcripts. Names and public identifiers only.
**Conflict rule used there: where a document here and an executed action disagree, the executed action wins.**

### 7.1 Corrections to the sections above

| Section above says | What was executed | Now |
| --- | --- | --- |
| 1: build 12 was the first TestFlight build | 12 most likely failed; **13** was the first on TestFlight (and crashed), 14 is the working one | Build 13 first; medium confidence (inferred from the counter) |
| 1, 2.2: Play app record `TODO(verify)` | App created 2026-10-04; 7 of 10 App content items saved (privacy policy, ads, government, financial, health, advertising ID, IARC Everyone / PEGI 3) | The app exists |
| 1, 2.2 item 5: Play service account not created | SA `release-manager` (GCP project **`figentra`**, not `academorix`) was invited in Play with production + testing-track release rights on 2026-10-04 and its JSON key uploaded to EAS credentials | It exists; recreate it under Terraform in `academorix` at the next rotation (section 7.4) |
| 2.1 item 6, 5: an ASC API key (App Manager) was uploaded to EAS and later exposed | **No ASC API key was ever created**: the owner is App Manager and only the third-party Account Holder can enable API access (403 on 2026-10-04; "ASC API Keys cannot be set up in --non-interactive mode" on 2026-10-11). The exposed key is the Apple `.p8` that serves **APNs and Sign in with Apple** | Rotate that `.p8` in the order of 7.3; creating a real ASC key is a prerequisite of unattended iOS submit |
| 3: `metadata:push` never recorded as run | Pushed on 2026-10-04 (en-US and ar-SA); only the review contact failed (blank phone) | Run; re-push after the 19.2 fix |
| 3: screenshots `TODO(verify)` | English iPhone 6.5" and iPad 13" (6 each, `06-payments` left out) uploaded 2026-10-04; **Arabic not uploaded**; App Privacy published 2026-10-04 and now **stale** (messaging, medical profiles and Footbar are on in production); pricing set (Free, UAE base, GCC) | Re-enter App Privacy and Data safety before Submit for Review |
| 1: builds 15 pending | `.ipa` files for 15, 18 and 21 exist on disk, none recorded as uploaded; nothing has ever been **submitted for review**; the 76 GB upload of 2026-10-04 came from `.claude/worktrees` | Submit build 21 or newer after a device test |
| 2.3 item 2: EAS production has no Stripe key | A production `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` was added 2026-10-11; its mode is unconfirmed (`lib/stripe.ts` refuses live keys) | Confirm the mode |
| 2.3: environments are the "Starter plan" set | The Expo org `academorix` is on the **Free** plan; build credits ran out 2026-10-04 and reset 2026-11-01; `eas submit` does not use build credits | Buy Starter at minimum; Production for code-signed updates |
| 2.2 item 2, 3: "target audience includes under-13" | The platform's store-bootstrap said 13+; this repository's `PLAY-CONSOLE.md` said under-13 | **Decided 2026-10-16 (owner): target audience 13+** (13-15, 16-17, 18+). Academorix serves sports for all ages, but children do not sign in; a minor's data is handled only through parent/guardian accounts. Data safety must reflect collection of minors' data via guardians (data types, purposes, parental consent); the Families policy does not apply unless children ever use the app directly, in which case redo the audience, Families SDK certifications and Data safety first. See `apps/mobile/store/PLAY-CONSOLE.md` and REMAINING-TASKS 7.10 |

### 7.2 Build history, corrected (iOS, marketing 1.0.0)

| Build | Date | How | Result |
| --- | --- | --- | --- |
| 1-3 | 10-04 | EAS cloud `staging` | Errored: capability sync, 76 GB upload, HeroUI licence at install |
| 5 | 10-04 | EAS cloud `production`, `--auto-submit` | Hung at the Apple login; created the `production` channel and branch |
| 6-12 | 10-11 | `--local` attempts | Failed (runtime fingerprint mismatch twice, profile/certificate mismatch) |
| 13 | 10-11 | `--local`, `eas submit --path` | First TestFlight build; crashed after login (`useI18n` outside `<I18nProvider>`) |
| 14 | 10-11 | `--local`; submit stalled at 46% | Delivered with Transporter; **works** (owner, 10-12) |
| 15, 18 | 10-13 | `--local` (owner) | `.ipa` on disk; upload unknown. `apps/mobile/build-*.ipa` is untracked and not gitignored |
| 19-20 | 10-14 | `--local` | Consumed by failed or aborted runs |
| 21 | 10-14 | `--local` (owner) | `.ipa` on disk, not submitted; iOS Google sign-in hidden (`GOOGLE_IOS_URL_SCHEME` missing in EAS production) |

Android: versionCode 6 (cloud) stopped by the credit limit; versionCode 7 (`--local`) failed on a corrupt NDK
27.0.12077973 (no `source.properties`). **No `.aab` has ever been built**; the first manual Play upload, Play App Signing
acceptance and `ANDROID_CERT_SHA256` are all still open. Prefer an EAS cloud build for the first `.aab`.

### 7.3 The Apple `.p8`: rotate in this order

One key backs both the APNs push key in EAS and the Sign in with Apple signing behind `AppleClientSecret`. The
team is at Apple's APNs key limit, so revoking first breaks push and sign-in together.

1. Apple Developer, Keys: list both APNs-enabled keys and what the other one serves (it is a third-party team). Whether the uploaded key is the SIWA key or an older APNs key is **unreconciled**; check before acting.
2. Create a **SIWA-only** key; regenerate `AppleClientSecret` from it; a human sets it in Infisical and Encore (prod and staging) and deploys; verify Sign in with Apple on staging, then prod.
3. Free an APNs slot without breaking anyone, create the new APNs key, upload it with `eas credentials -p ios` (push key), send a test push to a TestFlight build.
4. Only then revoke the exposed key; move every new `.p8` into the vault and delete local copies. Scrub the old key id from tracked docs.

The Apple team move (section 6.3 item 14) redoes all of this, but rotation still comes first.

### 7.4 Secrets and credentials: state by name (no values)

| Name | State on 2026-10-15 |
| --- | --- |
| Apple `.p8` (APNs + SIWA), `AppleClientSecret` (expires 2027-04-01) | Exposed; rotate (7.3). A local `.p8` and `.env.secrets` exist on a disk: move to the vault, delete the files |
| ASC API key | **Missing** (7.1). Needs the Account Holder; then an App Manager Team key uploaded to EAS |
| Distribution certificate, App Store profile, push key | EAS-managed; certificate valid to 2027-10-04; the profile was regenerated 2026-10-11 |
| Android upload keystore | EAS-managed; never used for a successful build |
| `release-manager` SA JSON key | In EAS credentials; a local copy sits in a Downloads folder: delete it |
| FCM V1 service-account key | **Missing**; Firebase CLI access is lost (project `academorix`) |
| `EXPO_TOKEN` | In Infisical `/ci`; whether it is a robot or a personal token is unknown. Use a robot (`ci-academorix`, Developer) |
| `HEROUI_AUTH_TOKEN` | EAS secret in 3 environments; the 2026-10-04 value was the wrong licence type; replacement unconfirmed |
| `UNIWIND_AUTH_TOKEN` | EAS secret in 3 environments; shown in a screenshot: rotate |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Not set in EAS; source maps are not uploaded |
| `GOOGLE_IOS_URL_SCHEME`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Not set in EAS production |
| `EXPO_PUBLIC_POSTHOG_KEY`, `ANDROID_CERT_SHA256` | Not set (the second blocks `assetlinks.json` until the first Play upload) |
| `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST` | EAS **file** variables in 3 environments (public client config) |
| `DemoAccountPassword` | Infisical prod `/services/backend` and an Encore secret; typed into the consoles by hand |

### 7.5 Defects found, not yet fixed

- **Push is broken end to end.** No FCM V1 key, and the app registers raw device tokens (`getDevicePushTokenAsync()` in `lib/push.ts`) while the backend sends through the Expo push API, which expects `ExponentPushToken[...]`. Either register `getExpoPushTokenAsync({projectId})` or send to APNs and FCM directly. `academorix-mobile.patch` (see `patches/`) carries the `push.ts` change.
- **`modules/subject-lift` native source is missing from git**: the root `.gitignore` rule `ios/` also ignores `modules/subject-lift/ios/*`, so every EAS build ships without it (the feature falls back silently). Anchor it as `/apps/mobile/ios/` and commit the module. The mobile patch anchors the rule.
- **Deep-link drift.** The AASA covers `/s/*`, `/ar/s/*`, `/ru/s/*`, `/auth/magic*`, `/join/*`; the Android intent filters cover only `/s/`, `/ar/s/`, `/auth/magic`. Align `app.json`.
- **Two pipelines, neither ever run to green**: `release.yml`'s `mobile-build` job and `.eas/workflows/production.yml`; eas-cli is unpinned. The mobile patch removes the duplicate and pins eas-cli; `.easignore` is absent until it lands.
- **CI never built the app.** The Maestro mobile job disappeared with `verify.yml` (2026-10-13); `check:android-permissions` is not wired in; `apps/mobile` is not enrolled in `figentra.yaml` (the mobile patch enrols it).
- **OTA**: no `eas update` has ever been published and there is no update code signing. Under `appVersion` an update reaches every 1.0.0 build whatever its native layer. The platform's decision is to return to `fingerprint` once builds run on EAS cloud with an `.easignore`; until then do not publish an OTA update from a build whose native layer differs.
- **Old Play drafts** `com.academorix.app` and `com.academorix.coach` exist in the account; deleting them is the owner's.

### 7.6 Console-only questions (confirm, then delete the line)

Is the uploaded APNs `.p8` the SIWA key (Apple, Keys)? Was the ASC app's bundle id corrected from `app.Academorix.com` to
`app.academorix.mobile`, and what is its SKU? Which builds reached TestFlight (13, 14, 15, 18, 21)? Does `Academorix Internal`
exist and with which testers? Are the Arabic screenshots and the review contact (phone, demo user) saved? Is the Paid Apps agreement
and ASC API access state known? Plan and credits of the Expo org; is there a robot user; was any `eas update` published? Does
`https://academorix.com/.well-known/apple-app-site-association` and `.../assetlinks.json` answer 200 in production? Does a push reach
a TestFlight build? Are the Android Publisher API and the SA's IAM roles in GCP `figentra` as expected?
