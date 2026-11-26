# Mobile release record: App Store Connect, TestFlight, Google Play

The one runbook and record of how the Academorix app (`apps/mobile`, Expo SDK 57 + EAS) reaches App
Store Connect / TestFlight and Google Play Console: the day-to-day procedure (sections 4, 7 to 11), the
one-time setup (section 2), the history and the automation plan, written so each manual step can be
automated later. Compiled 2026-10-14 from `apps/mobile/{eas.json,app.json,app.config.ts,
store.config.json,store/**,.eas/workflows/**}`, `.github/workflows/release.yml`, ADR 0008, REMAINING-TASKS
section 4, `REMAINING-TASKS.md` section 18, git history and earlier session transcripts. On 2026-11-17
the former day-to-day file `docs/MOBILE-RELEASE.md` was merged in (it is now a one-line pointer here);
section numbers 1 to 6 are cited by `apps/mobile/scripts/check-store-version.mjs` and
`apps/mobile/scripts/runtime-policy.mjs`, so the merged material is sections 7 to 11.

Conventions: `TODO(verify)` marks a fact that could not be confirmed from the repo or history. No
secret value appears here, only names and where each one lives. Run every `eas` command from
`apps/mobile`.

## 1. Overview and current state

Identifiers (none secret):

| Item | Value |
| --- | --- |
| EAS project | `@academorix/academorix`, id `87186970-dd0a-46c3-9e24-eefae491db46` (owner `academorix`; the `figentra` EAS user is an Owner member) |
| Bundle id / Android package | `app.academorix.mobile` |
| Apple Team | `X9L33G82W3` (a **temporary third-party team**, REMAINING-TASKS 4.9: transfer to Figentra pending) |
| App Store Connect app | Apple ID (`ascAppId`) `6818081943`, in `eas.json` `submit.production.ios` |
| Marketing version | `1.1.0` on `feat/community` (`apps/mobile/app.json` `version`, `store.config.json` `apple.version`); see §4a |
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

Runtime policy (one statement; `TODO(verify)` the intended policy is still open, REMAINING-TASKS 4.35):
`app.json` has `runtimeVersion.policy: "appVersion"` (commit `6f3373a2` pinned it so local EAS builds
match), so the runtime is the marketing `version`. Under `appVersion`, an OTA update reaches every build
with the same `version`, even if the native layer differs, so a native change needs a version bump and
the native layer must not be relied on to gate updates. `staging.yml` decides build versus update by
`runtime_version` (not by fingerprint), and `apps/mobile/scripts/check-store-version.mjs` (mobile
`lint`) fails when a workflow matches builds by fingerprint under `appVersion`. Verified 2026-11-17:
`app.json` has `appVersion` and the lint check enforces it; change both together if the policy ever
changes. `preview.yml`, `staging.yml` and `e2e.yml` are `workflow_dispatch` only (commit `bcf4f8e6` for
the first two, to save EAS credits; `e2e.yml` by the owner on 2026-10-18); `production.yml` is manual too.

Known doc drift to fix while automating (do not trust these without checking):

- The old store checklist said there is no third-party login (section 19 of `REMAINING-TASKS.md`
  replaces it). Apple and Google sign-in shipped (commit `778359f9`, `usesAppleSignIn: true`, ADR 0009).
  The review notes in `store.config.json` already say the app offers both; check the 4.8 line.
- Resolved: `store/APP-PRIVACY.md` (Diagnostics → Crash Data) and `store/PLAY-CONSOLE.md` (Families SDK
  table, crash logs) declare Sentry (`@sentry/react-native`, ADR 0008). Both stay true only while the
  Sentry project keeps "Prevent Storing of IP Addresses" on (owner decision 2026-10-18).
- The old store checklist section 0 (blank review contact) is partly stale: the review contact name is
  filled (`e5afd795`) and `demoUsername` is set (`review@academorix.com`), but `phone` is still blank in
  `store.config.json` (verified 2026-11-17).

## 2. One-time setup, per store

### 2.1 Apple (App Store Connect, TestFlight)

1. **Developer Program account, agreements, tax, banking.** Done on team `X9L33G82W3`, which is a
   temporary team. `TODO(verify)`: Paid Applications agreement, tax forms and banking status (needed
   only for paid apps / IAP; the app is free, so only the Free Apps agreement is strictly required).
   Use this team for TestFlight and development; a public release should wait for the transfer to
   Figentra's own team (REMAINING-TASKS 4.9; transfer needs both teams in good standing).
2. **App ID.** `app.academorix.mobile` registered in Certificates, Identifiers & Profiles (register it
   first if it is not listed, before creating the app record).
   Capabilities on the app id: Push Notifications, Associated Domains, Sign in with Apple. Also a
   Services ID for web Sign in with Apple: `app.academorix.signin` (used by the backend, not the app).
3. **App record.** App Store Connect, Apps, +, New App, iOS, bundle id above, SKU `TODO(verify)`.
   Apple ID (App Information, digits only) `6818081943` copied into `eas.json`
   `submit.production.ios.ascAppId` (commit `fdbcf827`); `submit.staging` extends `production`, so that
   one value covers both. Non-interactive submit fails until it is set, so a placeholder would break
   validation and none is committed. Primary language English (U.S.); Arabic added as a localization.
4. **Signing (managed by EAS).** Distribution certificate, App Store provisioning profile and push
   key are held by EAS. Interactive command (once, then whenever the profile is invalid):
   `EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli credentials -p ios`. A broken profile was fixed by deleting
   it and choosing "All: set up all the required credentials" (new profile id recorded in session
   notes, not needed here). For a first set-up run, in order, interactively:
   `eas credentials:configure-build -p ios -e staging` (distribution certificate, store profile, push
   key), then `-e production` (reuses the same certificate). Ad hoc profile for PR previews:
   `eas device:create` per tester iPhone (share the link), then
   `eas credentials:configure-build -p ios -e preview`. Prefix these with `EXPO_NO_CAPABILITY_SYNC=1`
   when run locally (item 5).
5. **Capability sync is off** (`EXPO_NO_CAPABILITY_SYNC=1` in the `base` build profile). EAS tried to
   switch Sign in with Apple off and Apple refused ("Failed to patch capabilities: APPLE_ID_AUTH
   OFF"). `ios.usesAppleSignIn: true` was added (`ed6990a8`) but the env var stays; local runs of
   `eas credentials` need the same prefix. Manage app-id capabilities in the Apple Developer portal by hand.
   Sign in with Apple stays enabled on the bundle id: App Store guideline 4.8 requires it because Google
   sign-in ships on mobile.
6. **API access for automation.** App Store Connect API key (role **App Manager**, created by the
   Account Holder or an Admin) uploaded to EAS: `eas credentials -p ios`, production, App Store
   Connect API Key. Stored in **EAS credentials** only; the `.p8` is kept in the owner's password
   manager. The original key (id `5N7FA2XD53`) was exposed and is **due for rotation** (REMAINING-TASKS 18.6): check what it is enabled for, create a new key with the same capabilities,
   set it in EAS, regenerate `AppleClientSecret`, only then revoke the old key. Without an API key,
   `eas submit` falls back to an interactive Apple ID + app-specific password, and Transporter works as a manual path.
   The key in the expo.dev project's Settings, Connections tab (the App Store Connect app connection)
   powers App Store Connect triggers; the **submit** API key above is what the `testflight` and
   `submit` jobs use. Set up both.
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
    `/s/*`, `/ar/s/*`, `/ru/s/*`, `/auth/magic*`, `/join/*`, `/ar/join/*`, `/ru/join/*`, `/pay/inv_*`,
    `/documents/sign/*` (route verified 2026-11-17; live check 2026-10-25). Must be HTTPS,
    `Content-Type: application/json`, no redirect. Apple caches via CDN for up to a day, so allow a day
    after a change. The route is the source of truth; example shapes of both files are in section 11. Identity's `passkeyRpId` must be `academorix.com`.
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
   `UNIWIND_AUTH_TOKEN`. Source: Infisical `/ci` (the CI/CD tokens, not personal tokens). Without them
   `pnpm install` fails on EAS. Create each with `eas env:create --name <NAME> --visibility secret
   --environment development --environment preview --environment production` from `apps/mobile`,
   leaving out `--value` so the CLI prompts and the token stays out of shell history.
2. **Environment variables.** `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_API_URL`,
   `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (test key; production deliberately unset, `lib/stripe.ts`
   refuses live keys; when a production key exists add it to `production` as plain text and check
   `lib/stripe.ts` accepts it), `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_POSTHOG_KEY` (optional, plain
   text in `preview` / `production` to turn on analytics), file vars
   above, `GOOGLE_IOS_URL_SCHEME` (public; without it the iOS Google button is hidden). Table in
   section 7.2. Check names: `eas env:list --environment production`.
3. **Sentry (ADR 0008).** DSN is config, not a secret. For source-map upload add `SENTRY_AUTH_TOKEN`
   (EAS secret, sensitive), `SENTRY_ORG`, `SENTRY_PROJECT` to the EAS environments; `app.config.ts`
   adds the plugin only when the token exists. `TODO(verify)` whether these three are set.
4. **GitHub link.** expo.dev, project, GitHub, install the Expo GitHub app on the organisation that owns
   the repo, connect repo `academorix/academorix-legacy` (canonical since 2026-10-10), set the **base
   directory** to `apps/mobile` (monorepo); the project stays on the academorix Expo org. Recorded as
   connected on expo.dev on 2026-10-14 by the former day-to-day runbook (then for repo `figentra/academorix`); `TODO(verify)` it is still
   linked. Without the link no `pull_request` / `push` trigger fires and the PR comment job can't
   post. Workflows run by hand regardless (`eas workflow:run`).
5. **EAS Update.** `updates.url` and channels are configured. Build pins its channel at build time.
   Production OTA is manual: `eas update --channel production --environment production --message "..."`
   (details in section 8).
6. **Smoke test after setup.** `eas workflow:run .eas/workflows/staging.yml` from `apps/mobile` (or
   `eas build -p ios --profile staging --auto-submit`). Expect the build on the project's Builds page,
   then the TestFlight processing email about 10 to 30 minutes after upload.

## 3. Store listing

Source of truth: `apps/mobile/store.config.json` (EAS Metadata), plus `REMAINING-TASKS.md` section 19,
`store/APP-PRIVACY.md`, `store/PLAY-CONSOLE.md`.

- **Metadata (iOS).** `eas metadata:lint`, then `eas metadata:push` (prompts for Apple ID + 2FA;
  needs Admin or App Manager). Covers en-US and ar-SA: title, subtitle, promo text, description,
  keywords, release notes, URLs (`academorix.com`, `/contact`, `/legal/privacy`, `/ar/...`), copyright
  `2026 Figentra Technologies LLC`, categories SPORTS + EDUCATION, `automaticRelease: false`,
  age-rating advisory (all NONE except Medical/Treatment: Infrequent/Mild), review info.
  `metadata:pull` writes unformatted JSON: run oxfmt after pulling and delete any `demoPassword`.
  `TODO(verify)`: `metadata:push` has never been recorded as run.
- **Play listing text** reuses `apple.info` (name, short description <= 80 chars, full description);
  entered by hand in Play Console (`eas metadata` is Apple-only).
- **Screenshots.** Not uploaded by EAS. Capture with `apps/mobile/scripts/store-screenshots.sh` (Maestro,
  dedicated simulator/emulator, Release build, never the shared dev simulator). Layout and sizes in
  `store/screenshots/README.md`: iPhone 6.9" 1320x2868, 6.5" 1284x2778, iPad 13" 2064x2752 (required:
  `supportsTablet: true`); Android phone 1080x1920, tablets 7"/10" 9:16. Six shots per locale (en-US, ar-SA RTL), in store order:
  family home, safe pickup code, coach register, schedule, invoices, documents / sign. No AI, Studio, Footbar,
  messaging or medical screens. No captured set is in the repo yet.
- **Play graphics.** `node apps/mobile/store/graphics/generate.mjs` (needs `rsvg-convert` and
  ImageMagick) writes `icon-512.png` (opaque RGB) and `feature-graphic-{en,ar}.png` (1024x500) from brand assets.
- **App Privacy (iOS).** Manual in App Store Connect, answers in `store/APP-PRIVACY.md`: tracking No;
  collected, linked, App Functionality: name, email, phone, health (incident reports and status),
  photos (pickup people), customer support, other user content, user id, device id (push token),
  purchase history, other data (child DOB, gender); Product Interaction (not linked) only if a PostHog key
  is set in production. Open items there: push token as Device ID, DOB category, Sentry rows (stale), PostHog key.
- **Data safety (Play).** Manual, answers in `store/PLAY-CONSOLE.md` section 6; encrypted in
  transit; deletion URL `https://academorix.com/legal/delete-account` (the page was added on the
  landing per session notes; `TODO(verify)` live). Target audience: owner picks 13+ (recommended, row 19.12)
  or include under-13 (decision 2026-10-04, then the **Families policy** applies: section 5/5a there).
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
- **Export compliance.** `usesNonExemptEncryption: false`; no questionnaire needed.
- **Pricing and availability.** Free, no IAP; start with UAE, then SA, QA, KW, BH, OM; no pre-orders.
- **Blocker for submission:** in-app account deletion (guideline 5.1.1(v), REMAINING-TASKS 4.5). `PLAY-CONSOLE.md`
  already describes "Me, Settings, Delete account" as if built; `TODO(verify)` whether it shipped.

## 4. Per-release procedure

Two routes exist. **EAS cloud** (workflows) is the designed path but EAS build credits ran out on
2026-10-04, so **releases to date used local builds**.

**Staging (manual).** `staging.yml` runs only when started by hand, not on merge. If no `staging`
build exists for the current runtime version (the version was bumped), it builds `staging` for iOS and
Android and sends the iOS build to TestFlight's `Academorix Internal` group. If one exists, it
publishes an EAS Update to the `staging` channel instead (no build, no review). The run is on
expo.dev, Workflows.

**Production gate.** A release candidate needs **both**: a green `e2e.yml` run on the commit you
release (`eas workflow:runs --workflow e2e.yml`; `production.yml` checks this itself in its first job
`require_e2e` and stops otherwise, so run `e2e.yml` by hand first) and a signed copy of
`docs/standards/device-checklist.md` (manual checks M1 to M6; a human check) in `docs/releases/` for
this build.

1. **Version.** New App Store version: bump `version` in `app.json` and `apple.version` in
   `store.config.json` together. A new binary of the same version only needs a build number, which
   EAS increments remotely. `TODO(verify)` the remote counter advances for `--local` builds (builds 12 to 14 suggest yes).
2. **Gate.** Clean, up-to-date `main` (the CLI uploads the local project directory); `pnpm verify`;
   `pnpm --filter @academorix/mobile doctor`; the production gate above (green `e2e.yml` on the same
   commit and the signed device checklist); backend and the API the build points at must already be
   deployed (production: `api.academorix.com`).
3. **Build.**
   - Cloud: `eas workflow:run .eas/workflows/production.yml` (`require_e2e`, builds iOS and Android,
     TestFlight job, Android submit job); the optional `changelog` input fills TestFlight's "What to
     Test".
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
8. **Binary or OTA.** OTA (EAS Update, `staging` channel by a manual run of `staging.yml`,
   `production` by hand) for JS, styling and assets only. New native module, config plugin, permission,
   `app.json` native change or SDK upgrade needs a binary and, under `appVersion`, a version bump
   (runtime policy, section 1; details in section 8).
   A JS-only production fix: `eas update --channel production --environment production --message "..."`
   (add `--rollout-percentage 10`; roll back with `eas update:republish`). Testers see it after up to two cold launches.
9. **Check the run.** `eas workflow:runs`, `eas build:list`, `eas submit:list -p ios`. A finished build
   or a queued submission does not mean Apple accepted it: check TestFlight processing.

### 4a. Version 1.1.0: the first build with the community's native modules (2026-11-11)

The academy community (spec 055, PR 874) added two native modules, `expo-video` and `expo-audio`.
A binary built without them crashes if it loads the community's video code. Two guards keep that
from happening:

1. **Runtime version.** `app.json` `version` and `store.config.json` `apple.version` are **1.1.0**.
   Under the `appVersion` policy every update published from this code carries runtime `1.1.0`, so
   no 1.0.0 binary (TestFlight, internal testing or store) ever receives it.
2. **Native check.** `apps/mobile/lib/community-native.ts` checks for the `ExpoVideo` native
   module before `expo-video` is loaded. Without it the Home community strip is hidden and any
   community video screen shows "Update the app to watch video" instead of loading.

What the QA / release session does for the next store build:

1. Build from the launch branch after `feat/community` is merged into it: version **1.1.0**, on the
   usual production profile. The build picks up `expo-video` and `expo-audio` from
   `apps/mobile/package.json`. Both are also config plugins in `apps/mobile/app.json` `plugins`:
   `expo-video` with no options (playback only, no permission prompt), and `expo-audio` with a
   microphone permission text and `recordAudioAndroid: true`. That microphone entry is for voice
   messages in a conversation (row 2.70), not the community: the community only plays sounds and
   never records.
2. Before it ships, check on the TestFlight / internal build that a community sound plays with the
   ringer on (the community module must be switched on for the test academy). **A community clip
   can't be checked on this build**: a production build talks to the production backend, where
   video is `off` (`CloudflareStream` = `off`, owner decision 2026-11-12), so the app hides clip
   upload and Go live. Check that a clip plays on a development build instead, after the
   real-account smoke test in `docs/runbooks/cloudflare-stream-setup.md` (section 6) has passed.
3. **`react-native-webrtc` is not part of 1.1.0.** There is no in-app phone broadcasting for
   launch (decisions.md CD-21): a broadcaster uses a separate streaming app over RTMPS. 1.1.0 asks
   for no camera or microphone permission for the community.
4. **Never publish an over-the-air update to runtime `1.0.0`** from code that contains the
   community. If a 1.0.0 fix is needed, publish it from a branch without the community (the
   commit before the merge), or ship it in 1.1.0.
5. After 1.1.0 is live in both stores, publish updates to runtime `1.1.0` as usual.
6. `apps/mobile/scripts/check-store-version.mjs` (mobile `lint`) fails if `app.json` and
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
| The app opens on "This app isn't configured" | the build had no `EXPO_PUBLIC_API_URL` | check the profile's `environment` and `eas env:list --environment <env>` |
| A JS change never reaches TestFlight users | the version was bumped (or a build for this runtime is missing), so `staging.yml` built a new binary instead of publishing an update | install the newest TestFlight build |
| Android 1.1.0 (36) died on open: `Stack.Toolbar on Android requires @expo/ui` (ACA-2387) | expo-router draws header `Stack.Toolbar` on Android through `@expo/ui` (an optional peer), which was not installed | `@expo/ui` in the catalog and `apps/mobile`; guard test `lib/expo-ui-peer.test.ts`; emulator launch smoke (4b) before every Android submit |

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
manual dispatch runs, after the owner's `/approve` on the approval issue (`docs/runbooks/ci.md`), in the `mobile-production` environment: vault secrets
from Infisical `/ci` (prod) via GitHub OIDC, `expo-github-action` with `EXPO_TOKEN`, `expo-doctor`,
`eas build --profile production --platform all --non-interactive --wait`, then
`eas submit --profile production --platform all --latest --non-interactive`. Skipped while
`EXPO_TOKEN` is absent from the vault. It uses EAS build minutes (the thing that ran out), has no
TestFlight group/changelog step, and `--platform all` submit will fail for Android until the Play service account exists.
GitHub Actions on `figentra` was also blocked by billing (REMAINING-TASKS 18.2), so it has not run. `.eas/workflows/production.yml` is the preferred path.

### 6.3 Open work

The ordered list that was here is in `REMAINING-TASKS.md`: 4.35 (verify the `TODO(verify)` facts, `ANDROID_CERT_SHA256`,
the permanent build route, EAS ↔ GitHub, the `runtimeVersion` check), 18.6 (ASC key), 18.7 (FCM), 4.18 and 4.8
(builds, Play first upload, service account), 19.1–19.12 (listing, screenshots, privacy, submit), 15.3 (Families
SDK check), 1.3 / 4.16 / 4.21 (Sentry, Stripe key, PostHog), 4.9 (team transfer).

## 7. Reference: profiles, environments and workflows

### 7.1 How it fits together

| Build profile        | Distribution          | EAS environment | Update channel       | API                                  | Used by                                           |
| -------------------- | --------------------- | --------------- | -------------------- | ------------------------------------ | ------------------------------------------------- |
| `development`        | internal, simulator   | `development`   | `development`        | local (`http://127.0.0.1:4000`)      | developers, `expo start`                          |
| `development-device` | internal, device      | `development`   | `development-device` | local                                | developers on a physical phone                    |
| `preview`            | internal (ad hoc/APK) | `preview`       | `preview`            | `https://staging.api.academorix.com` | `preview.yml` (manual)                            |
| `e2e`                | internal, simulator   | `preview`       | `e2e`                | `https://staging.api.academorix.com` | `e2e.yml` (manual), Release iOS simulator build   |
| `staging`            | store (TestFlight)    | `preview`       | `staging`            | `https://staging.api.academorix.com` | `staging.yml` (manual)                            |
| `production`         | store                 | `production`    | `production`         | `https://api.academorix.com`         | `production.yml` (manual)                         |

Profiles and channels are read from `apps/mobile/eas.json` (2026-11-17); the API origins are the EAS
variable values recorded in 7.2, which cannot be read from the repo.

- `development*` builds need `expo-dev-client` (installed) and load JS from Metro.
- Build numbers are remote (`cli.appVersionSource: "remote"`). `staging` and `production` both
  auto-increment the same counter, so TestFlight never sees a duplicate. The marketing version is
  `version` in `apps/mobile/app.json` (and `apple.version` in `store.config.json`, kept equal by
  `check-store-version.mjs`); bump it there for a new App Store version.

### 7.2 EAS environment variables

Build-time values are EAS environment variables, not `eas.json` `env` (the one exception is
`EXPO_PUBLIC_APP_ENV=production` and `EXPO_NO_CAPABILITY_SYNC` in `eas.json`). One place per value, and
the build, update and workflow jobs all read the same set.

| Name                                                | Visibility | development             | preview (also `staging`)             | production                   |
| --------------------------------------------------- | ---------- | ----------------------- | ------------------------------------ | ---------------------------- |
| `EXPO_PUBLIC_APP_ENV`                               | plain text | `development`           | `staging`                            | `production`                 |
| `EXPO_PUBLIC_API_URL`                               | plain text | `http://127.0.0.1:4000` | `https://staging.api.academorix.com` | `https://api.academorix.com` |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`                | plain text | Stripe test key         | Stripe test key                      | not set (no production key)  |
| `HEROUI_AUTH_TOKEN`                                 | **secret** | human sets              | human sets                           | human sets                   |
| `UNIWIND_AUTH_TOKEN`                                | **secret** | human sets              | human sets                           | human sets                   |
| `EXPO_PUBLIC_POSTHOG_KEY` (optional)                | plain text | none                    | when analytics is wanted             | when analytics is wanted     |
| `MAESTRO_DEMO_PASSWORD`                             | **secret** | none                    | human sets (staging demo password)   | none                         |
| `MAESTRO_EMAIL_SARA` / `_LINA` / `_ZAIN` / `_HESSA` | **secret** | none                    | human sets (staging persona e-mails) | none                         |

Other variables (Sentry, the Google and Firebase file variables, `GOOGLE_IOS_URL_SCHEME`) are in
section 2.2 item 6 and section 2.3.

- `HEROUI_AUTH_TOKEN`: the `heroui-native-pro` (and `@heroui-pro/react`) postinstall downloads the
  licensed build. `UNIWIND_AUTH_TOKEN`: `apps/mobile/scripts/uniwind-pro-install.mjs` runs Uniwind
  Pro's installer. Every EAS job that installs dependencies (build, update, workflow steps) fails
  without both. EAS gives `secret` values to its jobs but never shows them in the dashboard or the CLI.
- `MAESTRO_*`: read by the Maestro journeys in `e2e.yml` (the EAS `maestro` job cannot pass `-e`;
  Maestro exposes `MAESTRO_`-prefixed variables to flows itself). The same values live in Infisical
  `/ci` (env `staging`) without the prefix (`DEMO_PASSWORD`, `EMAIL_SARA`, and so on) for the GitHub
  fallback `.github/workflows/mobile-e2e.yml`.
- `EXPO_PUBLIC_*` values are inlined into the JS bundle and are public by design. Never put a secret
  in an `EXPO_PUBLIC_*` variable.
- Check the names with `eas env:list --environment preview`. Values of `secret` variables are never shown.
- For a local `expo start` against staging: `eas env:pull --environment preview` writes a gitignored
  `.env.local`. Delete it afterwards.

### 7.3 Workflows (`apps/mobile/.eas/workflows/`)

All four are `workflow_dispatch` only (verified 2026-11-17). Validate after editing:
`npx -y eas-cli@latest workflow:validate .eas/workflows/<file>.yml`.

| File             | What it does                                                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview.yml`    | Builds `preview` for iOS and Android, then comments on the PR with install links and QR codes. A new push cancels the previous run (concurrency group). Automatic PR runs were turned off in `bcf4f8e6`.                                                                               |
| `staging.yml`    | Reads the runtime version from `app.json`. No `staging` build for it: builds `staging` for iOS and Android and sends iOS to TestFlight's `Academorix Internal` group. A build exists: publishes an EAS Update to the `staging` channel instead. No run on push since `bcf4f8e6`.        |
| `e2e.yml`        | Builds the `e2e` profile (Release iOS simulator, staging API) and runs the Maestro journeys on an `iPhone 17 Pro` and an `iPad Pro 13-inch (M5)` simulator: every journey in English, then Arabic. Manual only (owner, 2026-10-18); the file's pull-request `smoke` jobs never fire. Fallback: GitHub `mobile-e2e` (manual, `macos-15`). |
| `production.yml` | First job `require_e2e` stops the run unless an `e2e.yml` run on the **same commit** succeeded. Then builds `production` for iOS and Android, sends iOS to App Store Connect / TestFlight (`Academorix Internal`), and submits Android to Google Play's **internal** track as a **draft**. |

The GitHub Actions `release` workflow still has an opt-in `mobile` input that runs the same
production build and submit from a GitHub runner (section 6.2). Prefer `production.yml`; tick `mobile`
only as a fallback.

## 8. OTA updates (EAS Update): details

- Channels: `development`, `development-device`, `preview`, `e2e`, `staging`, `production`, one per
  build profile. Each build is pinned to its channel at build time. On the server, a channel points to
  the branch of the same name.
- An update reaches a build only when **channel + platform + runtime version** match. JS, styling
  and asset changes can ship as updates. Anything native (a new native module, a config plugin, an
  `app.json` change that alters native config, an Expo SDK upgrade) needs a new build. Under `appVersion`
  the runtime does not change with the native layer, so bump `version` when native code changes
  (section 1).
- **Staging:** by a manual run of `staging.yml` (it publishes an update when a build for the runtime
  exists).
- **Production:** deliberate and by hand, after the same commit was verified on staging:
  `eas update --channel production --environment production --message "<what changed>"`. Add
  `--rollout-percentage 10` for a staged rollout; look at `eas update --help` before relying on a flag.
  To back out, republish the previous update group (`eas update:republish`) or roll back from the
  dashboard.
- Testers see an update after up to **two cold launches**: the first downloads it in the background,
  the next runs it. Swipe the app away fully between launches.

## 9. How testers install

- **TestFlight (staging and production builds):** install Apple's TestFlight app, accept the invite
  for the `Academorix Internal` group, and install. Staging and production share the bundle id, so
  the newest build replaces the previous one. "What to Test" names the API.
- **PR previews (iOS):** register the iPhone once (`eas device:create` produces a link to open on
  the phone). The PR comment's QR code then installs the build. A device registered after the build
  needs the next build, which refreshes the ad hoc profile automatically
  (`refresh_ad_hoc_provisioning_profile` in `preview.yml`).
- **PR previews (Android):** the QR code downloads an APK. Allow installs from the browser.
- **Google Play internal testing:** join through the opt-in link in Play Console, Internal testing.
- Preview, TestFlight and dev builds all use bundle id `app.academorix.mobile`, so one phone holds
  one of them at a time. A personal-team local dev build (`ACADEMORIX_SIGNING=personal`, see
  `apps/mobile/app.config.ts`) uses `app.academorix.mobile.dev`.

## 10. App Review: staff mode (spec 054)

Staff mode lives in the same app (OD-1). Before submitting a build with it:

- **Demo accounts (OD-11, Requirement 13.1).** One staging staff account per workspace profile:
  branch manager, front desk, finance, medical. A human creates them and types the credentials and
  the steps to reach each task into App Store Connect, App Review Information only. Never in the
  repo, a ticket or chat.
- **Camera (13.2).** The usage string names scanning pickup and check-in codes at the academy desk
  (and photos of the people collecting a child); it is set for `expo-camera` and `expo-image-picker`
  in `app.json`. Change both together.
- **Payments (13.3).** The desk records money taken outside the app (cash, the academy's card
  terminal) for real-world coaching services. No digital content is sold in the app, so no in-app
  purchase applies; say this in the review notes if asked.
- **iPad orientations (13.4).** `ios.infoPlist."UISupportedInterfaceOrientations~ipad"` in `app.json`
  lists all four so the desk board works in landscape; phones stay portrait (`orientation`).
- **Account deletion (B9).** An academy owner is refused with "Transfer ownership in the console
  first" and a link to the console's Users settings; every other staff account deletes like any member.
- **Privacy nutrition label (13.5).** Add for staff mode: _Contact Info_ (staff name, email, phone)
  and _Other User Content_ (children's names and attendance shown on the desk board for the day).
  Both are "Linked to the user", used for "App Functionality" only, not for tracking. Clearance status
  words are health data: confirm _Health_ is declared before submitting.

## 11. Universal links and App Links files (examples)

Both are served by `apps/web`, over HTTPS, `Content-Type: application/json`, with no redirect, and the
identity service's `passkeyRpId` must be `academorix.com` in each environment that serves the app. The
routes are the source of truth: `apps/web/app/.well-known/apple-app-site-association/route.ts` (the
full `components` list is in section 2.1 item 10) and `apps/web/app/.well-known/assetlinks.json/route.ts`.

`https://academorix.com/.well-known/apple-app-site-association` (shape; the real list has more paths):

```json
{
  "applinks": {
    "details": [
      {
        "appIDs": ["X9L33G82W3.app.academorix.mobile"],
        "components": [{ "/": "/s/*" }, { "/": "/ar/s/*" }]
      }
    ]
  },
  "webcredentials": { "apps": ["X9L33G82W3.app.academorix.mobile"] }
}
```

`https://academorix.com/.well-known/assetlinks.json` (404 until `ANDROID_CERT_SHA256` is set):

```json
[
  {
    "relation": [
      "delegate_permission/common.handle_all_urls",
      "delegate_permission/common.get_login_creds"
    ],
    "target": {
      "namespace": "android_app",
      "package_name": "app.academorix.mobile",
      "sha256_cert_fingerprints": ["<Play app signing key SHA-256>", "<EAS upload key SHA-256>"]
    }
  }
]
```

The Play app-signing fingerprint is in Play Console, Test and release, App integrity. The upload
key's fingerprint is in `eas credentials -p android`.
