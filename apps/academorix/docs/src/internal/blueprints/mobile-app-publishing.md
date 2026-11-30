# Mobile app publishing blueprint (Expo to App Store and Google Play)

A reusable procedure for any Figentra product (Retail OS, Legal OS, ...) that ships an Expo app to the
App Store and Google Play. It is distilled from what Academorix actually did between 2026-10-04 and
2026-10-18, including the parts that went wrong or are still open.

How to read it:

- `<PLACEHOLDER>` is a project-specific value. "Academorix value" shows the worked example. None of the
  example values is a secret.
- A name in `SCREAMING_SNAKE_CASE` or `PascalCase` that is a secret appears as a **name only**, with the
  store that holds it. No value is ever written in a repo file, a chat, a log or a PR (global rule:
  secrets are set by a human).
- "Not done in Academorix yet" marks a step Academorix has not completed. Treat it as unproven.
- File paths are relative to the Academorix repo root. They exist on `origin/main` as of 2026-10-18.
- Source of truth for Academorix details: `apps/academorix/docs/src/internal/runbooks/mobile-release.md` (the one runbook and record),
  `cbc6fc6270:docs/history/REMAINING-TASKS.md` sections 4, 18, 19, `apps/academorix/mobile/src/content/store/`.
- This file also holds the generic EAS how-to that used to live in `apps/academorix/docs/src/internal/blueprints/mobile-app-publishing.md`
  (concepts in 3.0, upload hygiene in 3.5, the local device build in 8.1, rollback in 8.2, the extra
  troubleshooting rows in section 9).

Placeholders used throughout:

| Placeholder | Meaning | Academorix value |
| --- | --- | --- |
| `<APP>` | Display name | Academorix |
| `<SLUG>` | Expo slug | `academorix` |
| `<EXPO_OWNER>` | Expo organisation | `academorix` |
| `<EAS_PROJECT_ID>` | UUID in `extra.eas.projectId` | `87186970-dd0a-46c3-9e24-eefae491db46` |
| `<BUNDLE_ID>` | iOS bundle id and Android package (keep identical) | `app.academorix.mobile` |
| `<APPLE_TEAM_ID>` | 10-character Apple team | `X9L33G82W3` (temporary third-party team, see 1.1) |
| `<ASC_APP_ID>` | Numeric Apple ID of the App Store Connect app | `6818081943` |
| `<DOMAIN>` | Marketing and link domain | `academorix.com` |
| `<API_URL_PROD>` / `<API_URL_STAGING>` | Backend origins | `https://api.academorix.com` / `https://staging.api.academorix.com` |
| `<LEGAL_ENTITY>` | Company on the developer accounts | Figentra Technologies FZ-LLC |
| `<TESTFLIGHT_GROUP>` | Internal TestFlight group | `Academorix Internal` |

---

## 1. Accounts and ownership

Create these first. Several take days to weeks (D-U-N-S, Play verification), so start them before any
code is written.

| Account | Who must own it | What you need | Notes |
| --- | --- | --- | --- |
| Apple Developer Program | The company, as an **organisation** enrolment, with the company's own Apple ID | D-U-N-S number for `<LEGAL_ENTITY>`, legal entity name matching it exactly, a person with authority to bind the company | The Account Holder is the only role that can accept some agreements and create certain keys. Apple allows a limited number of APNs keys per team. |
| Google Play Console | The company, as an **organisation** account | D-U-N-S, identity and organisation verification, payments profile | Verification can take days. A new **personal** account (created after Nov 2023) must run a closed test (12 testers, 14 days) before production; an organisation account avoids that. Academorix has not recorded which type it has (`TODO(verify)` in the runbook). |
| Expo / EAS | An Expo **organisation** (`<EXPO_OWNER>`), not a person | Org owner plus a robot user and an access token for CI | Academorix: org `academorix`, with the `figentra` user as Owner member. Builds consume EAS credits; the plan question is below. |
| Firebase / FCM | The company Google account | One Firebase project per product, with an iOS and an Android app both registered for `<BUNDLE_ID>` | Needed for Android push (FCM V1) and for Google Sign-In config. Two humans must have access (see pitfalls). |
| Sentry | The company | One project for the mobile app, DSN per environment | See ADR `apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md`. |
| PostHog | The company | A project key (optional) | Analytics only after consent. |

### 1.1 Who must own what

- **Apple team roles.** Creating an App Store Connect (ASC) API key requires the **Account Holder** or an
  **Admin**. `eas metadata:push` needs Admin or App Manager. The API key itself should have the
  **App Manager** role. Add each human as a named user with the least role that works. Never share one
  Apple ID.
- **Role per task.** App Manager (with certificate access) or Admin: certificates, profiles, push keys
  (`eas credentials`), the app record in App Store Connect, and uploading a build with an Apple ID plus
  app-specific password. API keys: the **Account Holder** enables API access once, then an **Admin**
  creates the keys; an App Manager cannot. Check your own role in App Store Connect, Users and Access,
  People.
- **Organisation first, always.** Academorix started on a temporary third-party Apple team and had to plan a
  team transfer afterwards (`cbc6fc6270:docs/history/REMAINING-TASKS.md` row 4.9). A transfer needs both teams in good standing and
  changes the Team ID in `eas.json`, the AASA file and every Apple-side secret. Start on the final team.
- **Two humans per store.** The owner could not reach Firebase (the logged-in CLI account saw no projects,
  row 18.7) and the ASC key was created by someone who could not later be identified. Record, in your
  password manager, who owns each account and add a second Admin.
- **EAS org, not a personal account.** The `owner` field in `app.json` and the project id are baked into
  every build and the OTA URL. Moving later is painful.

### 1.2 EAS plan (which plan auto-submit needs)

The repo does not record which Expo plan Academorix is on, so this is **not documented in Academorix**.
What the repo does show:

- EAS **Workflows** (`.eas/workflows/*.yml`), the `testflight` and `submit` job types and cloud builds all
  consume EAS build credits. Academorix ran out of credits on 2026-10-04 and switched `preview.yml` and
  `staging.yml` to manual (`workflow_dispatch`) and built releases 12 to 14 locally (`eas build --local`).
- `eas submit` only needs a valid ASC API key (iOS) or a Play service account (Android) stored in EAS
  credentials. Whether submit is allowed on a given plan must be checked on expo.dev pricing before you
  rely on it; verify when you pick the plan, and write the answer here.
- Decide up front whether releases run in the cloud (needs a paid plan with enough credits) or through a
  scripted local pipeline. Academorix has neither a settled answer nor the script
  (row 4.35 names `scripts/release-mobile.sh`, which does not exist; the guarded local pipeline that does
  exist is `packages/academorix/cli/src/core/scripts/mobile/mobile-release.sh`, run as `pnpm academorix mobile build|submit|release`; its Android submit
  needs the Play service account, which is not created yet). Not done in Academorix yet.

### 1.3 Pitfalls hit

| Pitfall | What happened | Rule |
| --- | --- | --- |
| ASC API key 403 | Key creation and API calls returned 403 because the Apple ID was not Admin or Account Holder (row 4.7) | Create the key as Account Holder or Admin; role App Manager; upload to EAS, never the repo |
| Exposed ASC key | The key leaked and had to be rotated together with the Sign in with Apple client secret (row 18.6) | Rotate in this order: create new key, set in EAS, regenerate the Apple client secret, only then revoke the old key. Not done in Academorix yet |
| APNs key limit | The team was at Apple's maximum number of APNs keys | One key can carry both Sign in with Apple and APNs; reuse before creating |
| Locked out of Firebase | The CLI account saw no projects, so the FCM V1 key could not be generated (row 18.7) | Add a second human as Firebase member on day one |
| Temporary third-party team | The app lives under a team that is not the company's | See 1.1 |

---

## 2. Project configuration

Source files: `apps/academorix/mobile/src/app.json` (source of truth), `apps/academorix/mobile/src/app.config.ts` (thin wrapper).

### 2.1 Identifiers

- `name`, `slug` (`<SLUG>`), `owner` (`<EXPO_OWNER>`), `scheme` (`<SLUG>`).
- `ios.bundleIdentifier` and `android.package` both `<BUNDLE_ID>`. Register the App ID in the Apple
  Developer portal with the capabilities you need: Push Notifications, Associated Domains, Sign in with
  Apple (and NFC Tag Reading if used).
  **Never change the bundle id after the first store upload.**
- `extra.eas.projectId` is `<EAS_PROJECT_ID>`; create it with `eas init` from the app folder.
- Check what the config resolves to: `npx expo config --type public` (add `--type introspect` for the final
  Info.plist and entitlements) and `eas config --profile <profile> --platform ios` for a build profile.
- Do **not** fork `app.json` per environment. `app.config.ts` wraps it only to inject files and optional
  plugins (see 2.7). Environment differences live in EAS environment variables (section 3).

### 2.2 Versioning

| Field | Where | Academorix value | Rule |
| --- | --- | --- | --- |
| Marketing version | `expo.version` in `app.json` and `apple.version` in `store.config.json` | `1.0.0` | Keep identical. `apps/academorix/mobile/scripts/check-store-version.mjs` (part of `pnpm --filter @academorix/mobile lint`) fails if they drift |
| iOS build number / Android `versionCode` | Not in the repo | remote counter | `cli.appVersionSource: "remote"` in `eas.json` plus `autoIncrement: true` on `staging` and `production` |

A new binary of the same version only needs the counter. A new store version needs both version fields
bumped together. It is not recorded whether the remote counter advances for `--local` builds; builds 12 to
14 suggest it does.

### 2.3 Runtime version and updates (EAS Update)

`app.json` sets `runtimeVersion.policy: "appVersion"` and `updates.url` to
`https://u.expo.dev/<EAS_PROJECT_ID>`. The plugin `expo-updates` is listed.

- Under `appVersion`, an OTA update reaches **every build with the same `version`**, even when the native
  layer differs. So **any native change (new module, config plugin, permission, `app.json` native key, SDK
  upgrade) needs a version bump** or an OTA update can crash an older binary.
- Academorix first documented `fingerprint`, then pinned `appVersion` (commit `6f3373a2`) so local EAS
  builds matched. Pick one policy, write it once, and make CI enforce it:
  `scripts/check-store-version.mjs` fails when a workflow matches builds by fingerprint while the policy is
  `appVersion` (PR #288, #187).
- Channels are set per build profile in `eas.json` (`development`, `preview`, `staging`, `production`). A
  build pins its channel at build time.

### 2.4 Icons, splash, adaptive icon

- `icon`: `./assets/brand/icon.png` (1024x1024, no transparency, no rounded corners; Apple rounds it).
- `expo-splash-screen` plugin with a light and a `dark` variant (image, background colour).
- Android `adaptiveIcon`: foreground, monochrome (themed icon) and `backgroundColor`. Keep the monochrome
  image; Android 13 themed icons use it.
- Play needs a separate 512x512 opaque icon and a 1024x500 feature graphic. Academorix generates both with
  `node apps/academorix/mobile/src/content/store/graphics/generate.mjs` (needs `rsvg-convert` and ImageMagick; checks size and no
  alpha). A Russian feature graphic reuses the English one because the brand font has no Cyrillic.
- Alternate app icons: ADR `apps/academorix/docs/src/internal/adr/0002-alternate-app-icons.md` (optional).

### 2.5 Deep links and universal links

| Platform | Config | Served file |
| --- | --- | --- |
| iOS | `ios.associatedDomains`: `applinks:<DOMAIN>` and `webcredentials:<DOMAIN>` (the second is for passkeys) | `/.well-known/apple-app-site-association`, route `apps/academorix/landing/src/app/.well-known/apple-app-site-association/route.ts`, appID `<APPLE_TEAM_ID>.<BUNDLE_ID>` |
| Android | `android.intentFilters` with `autoVerify: true`, one `data` entry per host and path prefix | `/.well-known/assetlinks.json`, route `apps/academorix/landing/src/app/.well-known/assetlinks.json/route.ts`, built from env `ANDROID_CERT_SHA256` |

Rules learned:

- The AASA file must be HTTPS, JSON, **no redirect**. Apple caches it via its CDN for up to a day.
- `assetlinks.json` needs the SHA-256 of **both** the Play App Signing key (Play Console, Test and release,
  App integrity) and the EAS upload key (`eas credentials -p android`). Both are public. Until the Play app
  exists the route returns no fingerprints. Not done in Academorix yet (row 4.35).
- Passkey RP id must equal `<DOMAIN>` on the backend.
- A personal Apple team cannot sign associated domains or push. `app.config.ts` has a development-only
  `ACADEMORIX_SIGNING=personal` mode that renames the bundle id to `<BUNDLE_ID>.dev`, drops associated
  domains, NFC and `expo-notifications`. Use it only for on-device debugging, never for a store build.
- A Smart App Banner on the web side is optional (PR #171).

### 2.6 Push notifications

- **iOS (APNs).** Enable Push Notifications on the App ID. EAS holds the APNs key
  (`eas credentials -p ios`). `.p8` files live in the owner's password manager and EAS, never in the repo.
  Plugin `expo-notifications` (also sets the Android notification icon and colour).
- **Android (FCM V1).** Create the Firebase project, register the Android app for `<BUNDLE_ID>`,
  download `google-services.json`. Generate a service-account JSON (Firebase, Project settings, Service
  accounts) and upload it with `eas credentials -p android` (Google Service Account Key for Push
  Notifications (FCM V1)). Not done in Academorix yet (row 18.7).
- **Client config files** (`GoogleService-Info.plist`, `google-services.json`) are not secret but are kept
  out of git. EAS builds get them through **file** environment variables `GOOGLE_SERVICE_INFO_PLIST` and
  `GOOGLE_SERVICES_JSON`; `app.config.ts` reads those, falling back to gitignored local copies.
- **Server-side sending** uses Expo push with a token named `ExpoAccessToken` (Encore secret).
- Test a real push on a physical device with the app closed (device checklist M5). The Maestro push test
  (`xcrun simctl push`, `apps/academorix/mobile/__tests__/maestro/push/schedule-changed.apns`) only proves tap routing.
- Notification payloads must not name a child or carry sensitive detail.

### 2.7 Plugins and wrapper logic worth copying

- Optional plugins are added in `app.config.ts` only when their inputs exist, so local and preview builds
  never fail: Sentry source-map plugin only if `SENTRY_AUTH_TOKEN` is set; Google Sign-In iOS URL scheme
  only if `GOOGLE_IOS_URL_SCHEME` is set.
- `ios.config.usesNonExemptEncryption: false` answers export compliance in the binary.
- `EXPO_NO_CAPABILITY_SYNC=1` in the `base` build profile (see section 3 and 9).
- `android.blockedPermissions` holds `com.google.android.gms.permission.AD_ID` (advertising ID, needed for
  the Families policy) and the two foreground-service permissions `android.permission.FOREGROUND_SERVICE`
  and `android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK` (no background playback, ACA-2868).
  `scripts/check-android-permissions.mjs`
  (`pnpm --filter @academorix/mobile check:android-permissions`) guards `app.json`.

### 2.8 Permission strings

Every permission string must say **why**, in the app's voice, and ask for the least access. Academorix
examples (all in `app.json` plugins):

- Camera: scan pickup and check-in codes, photograph pickup people. Microphone: `false`.
- Photos: add a picture of a pickup person or attach a document.
- Calendar: `writeOnlyAccess: true`, "adds sessions to your calendar only when you tap Add to calendar";
  reminders `false`.
- Face ID: unlock the app and confirm payments.
- `NFCReaderUsageDescription` plus the `com.apple.developer.nfc.readersession.formats` entitlement.
- Android permissions are declared explicitly (`CAMERA`, calendar, `USE_BIOMETRIC`, `NFC`); anything not
  needed is removed. Before the Families form, build the merged manifest
  (`npx expo prebuild --platform android`, then `./gradlew :app:processReleaseManifest` in `android/`) and
  inspect `merged_manifests/release/AndroidManifest.xml`. Not done in Academorix yet.

Note: Academorix's `app.json` repeats the `ios.infoPlist` key twice with identical content. JSON keeps the
last one, so it works, but delete the duplicate in a new project.

### 2.9 Locales, RTL, tablets

- Listing and app locales: English plus Arabic (RTL) plus Russian (beta label until a native read, row
  18.17). App Store Connect: primary language English (U.S.), add Arabic (`ar-SA`) as a localization.
  Play locales `en-US`, `ar`, `ru-RU`.
- RTL: the app sets a default RTL base direction on every `Text`, and a language change needs a reload to
  flip layout (PR #281 keeps the new language across it). Guard icons with
  `scripts/check-rtl-icons.mjs` and literals with `scripts/check-i18n-literals.mjs --max 0`. Arabic large
  titles were garbled until a dedicated title face was added (PR #282). Device QA still lists Arabic
  titles and "reverts to English" as open (row 4.12).
- `ios.supportsTablet: true` has real consequences: Apple then **requires iPad screenshots** (13"), the
  review runs on iPad, and layouts must work in all orientations and Split View (decision 8.20 allows all
  four orientations on iPad via `UISupportedInterfaceOrientations~ipad`; phones stay portrait). If you
  cannot test iPad, set `supportsTablet: false`.
- `userInterfaceStyle: "automatic"`; ship light and dark.

---

## 3. EAS

Everything below runs **from the app folder** (`apps/academorix/mobile`), not the repo root. `eas credentials` run
from the root silently targets no project or the wrong one. Cloud builds run on Expo's servers, so the
terminal can be closed once it says "Build queued"; follow the build through the printed link or
`eas build:list`.

### 3.0 Concepts in one minute

| Thing | What it is | Changes when |
| --- | --- | --- |
| Build (`eas build`) | A native binary (`.ipa`, `.aab`, `.apk`) | Native code, native dependencies, native app config or SDK change |
| Submit (`eas submit`) | Uploads a build to App Store Connect (TestFlight) or Google Play | After each store build |
| Update (`eas update`) | New JS and assets, over the air, to installed builds on a channel; no store review | JS-only changes |
| Profile (`eas.json`) | Named build and submit settings (3.1) | Rarely |
| Environment | EAS variable set (`development`, `preview`, `production`) a profile names (3.4) | When config or secrets change |
| Channel | Where a build listens for updates, pinned at build time | Once per profile |
| Runtime version | What an update must match to reach a build; Academorix uses the `appVersion` policy (2.3), not `fingerprint` | With `version`, on purpose |

Rule of thumb: a native change needs a new build (and a `version` bump under `appVersion`); a JS-only
change is an OTA update.

### 3.1 `eas.json` profiles

Academorix `apps/academorix/mobile/eas.json` (generic shape):

| Profile | Extends | Distribution | Channel | EAS environment | Purpose |
| --- | --- | --- | --- | --- | --- |
| `base` | | | `base` | | `pnpm` version pin, `EXPO_NO_CAPABILITY_SYNC=1` |
| `development` | base | internal, `developmentClient: true`, iOS simulator | `development` | `development` | dev client |
| `development-device` | development | internal, real device | `development-device` | `development` | dev client on a phone |
| `preview` | base | internal, Android `apk` | `preview` | `preview` | PR builds against the staging API; iOS needs ad hoc profile with registered devices |
| `e2e` | base | internal, iOS simulator | `e2e` | `preview` | Release simulator build for Maestro |
| `staging` | base | **store**, `autoIncrement` | `staging` | `preview` | TestFlight build against staging API |
| `production` | base | **store**, `autoIncrement` | `production` | `production` | store release against the production API |

`cli.version` is `>= 16.0.0` and `cli.appVersionSource` is `remote`.

Submit config:

```json
"submit": {
  "staging": { "extends": "production" },
  "production": {
    "ios": { "appleTeamId": "<APPLE_TEAM_ID>", "ascAppId": "<ASC_APP_ID>" },
    "android": { "track": "internal", "releaseStatus": "draft" }
  }
}
```

- `ascAppId` is required for non-interactive iOS submit ("Set ascAppId in the submit profile" otherwise).
- Keep Android `releaseStatus: "draft"` until the Play app has left draft state, then `completed`.
- Neither the production iOS release nor Play promotion is automatic: a human presses Submit for Review
  and promotes tracks.

### 3.2 Credentials

- iOS: distribution certificate, App Store provisioning profile and push key are EAS-managed. Interactive:
  `EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli credentials -p ios`. A broken profile is fixed by deleting it and
  choosing "All: set up all the required credentials", reusing the certificate.
- Ad hoc profile for internal `preview` iOS builds: `eas device:create` per tester device, then
  `eas credentials:configure-build -p ios -e preview` (workflows can pass
  `refresh_ad_hoc_provisioning_profile: true`).
- Android: EAS generates the **upload keystore** (`eas credentials:configure-build -p android -e production`).
  Accept the **Google-generated Play App Signing key**. Never replace the upload key after the first
  upload.
- ASC API key (App Manager) and Play service account are uploaded to EAS credentials, nowhere else.
- Push key at Apple's limit of APNs keys per team (one key serves every app of the team): in
  `eas credentials -p ios`, Push Notifications, "Add a new push key", answer **No** to "Generate?" and
  upload the existing `AuthKey_<KEYID>.p8` with its Key ID and Team ID. Revoke a key only if no live app
  uses it.
- Creating the ASC API key in the EAS prompt ("Generate") works only in an Admin or Account Holder
  session; otherwise Apple answers 403 "The API key in use does not allow this request". Then an Admin
  creates it in App Store Connect, Users and Access, Integrations, App Store Connect API, Team Keys,
  role **App Manager**, and you upload the `.p8` with its Key ID and Issuer ID. The `.p8` downloads
  **once**: put it in a password manager, never in the repo.
- Without an API key `eas submit` falls back to Apple ID plus an app-specific password (create it at
  account.apple.com, Sign-In and Security, App-Specific Passwords; paste it only at the terminal
  prompt). That route is interactive only, so the `testflight` workflow job and CI submits need the key.

### 3.3 EAS workflows (`apps/academorix/mobile/.eas/workflows/`)

| File | Trigger | What it does |
| --- | --- | --- |
| `preview.yml` | manual | builds `preview` for iOS and Android, comments install links on the PR (`github-comment` job) |
| `staging.yml` | manual | reads `runtimeVersion` from `app.json`; if no `staging` build exists for it, builds and sends to the TestFlight internal group, else publishes an EAS Update to the `staging` channel (`get-build`, `update` jobs) |
| `production.yml` | manual, input `changelog` | `require_e2e` gate (latest Mobile E2E run on this commit must be SUCCESS), then build iOS and Android, `testflight` job to `<TESTFLIGHT_GROUP>`, `submit` job to Play internal track |
| `e2e.yml` | PR and push to main touching the app, or manual | builds the `e2e` simulator profile, runs Maestro on iPhone and iPad (PR: tag `smoke`; main: all journeys, `en` then `ar`) |

Run: `cd apps/academorix/mobile && eas workflow:run .eas/workflows/production.yml`. Validate first with
`npx -y eas-cli@latest workflow:validate <file>`. The `e2e.yml` and the `require_e2e` job are marked
"unvalidated" in their own headers: Academorix has not done a first run (row 4.31). A GitHub Actions
fallback exists at `.github/workflows/mobile-e2e.yml`, and a manual release path in `.github/workflows/release.yml`
(behind a `mobile-production` environment with required reviewers, secrets via Infisical OIDC `/ci`); neither
has run because GitHub Actions billing was blocked (row 18.2).

To link GitHub: expo.dev, project settings, GitHub, install the Expo GitHub app, connect the repo with
base directory `apps/academorix/mobile`. An automatic TestFlight submit from a workflow needs the ASC API key (3.2).

Preview and staging were switched from automatic to manual on 2026-10-04 because per-PR builds burned all
EAS credits. Keep expensive workflows manual unless the plan has headroom.

### 3.4 Environment variables vs secrets

- Build-time values live in **EAS environments** (`development`, `preview`, `production`), not in
  `eas.json`. Each build profile names its environment.
- `EXPO_PUBLIC_*` variables are **inlined into the JavaScript bundle and are public**. Never put a secret
  in one. Safe examples: API origin, Stripe **publishable** key, Sentry DSN, PostHog project key.
- EAS visibility: `plaintext` (an `EXPO_PUBLIC_*` value, inlined into the bundle) or `sensitive` (hidden
  in logs, still readable by the app) for values the build needs; `secret` for licence tokens and
  private keys, readable only by the EAS build servers (not on your Mac either); **file** variables for
  `google-services.json` and `GoogleService-Info.plist`.
  Example: `eas env:create --name <NAME> --visibility secret --environment development --environment preview --environment production`
  (prompts for the value, so it never lands in shell history or a file).
- A personal or "Individual" licence of a licensed package stays on the developer's machine; EAS and CI
  need the package's **CI/CD** licence token as a secret variable.
- Check names with `eas env:list --environment production`. Local release build reading from EAS:
  `eas env:get preview --variable-name <NAME> --format short`.
- Licensed UI packages (HeroUI Pro, Uniwind Pro) need tokens in **every** EAS environment, else
  `pnpm install` on EAS fails or leaves stub packages.
- Production deliberately leaves `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` unset while payments are test-only; the
  app refuses live keys until enabled (`lib/stripe.ts`).
- A build without `EXPO_PUBLIC_API_URL` shows a configuration-error screen. Use that as the quick check that
  variables reached the bundle.

### 3.5 What EAS uploads (keep the archive small)

Without an `.easignore`, EAS uploads every file git does not ignore (tracked plus untracked and not ignored). In a monorepo make
sure these are ignored: `node_modules/`, `ios/` and `android/` when you use prebuild, Xcode DerivedData,
agent or tool worktrees (`.claude/worktrees/`), test output (`.playwright-mcp/`, `coverage/`). The
Academorix `.gitignore` already covers `.claude/worktrees/`, `.playwright-mcp/` and `coverage/`.

If `eas build` hangs at "Compressing project files", something large is not ignored:

```bash
git status --short | grep '^??'     # untracked files that will be uploaded
du -sh <suspicious-folder>
git check-ignore -v <path>          # why a path is or is not ignored
```

Quick local fix without a commit: add the path to `.git/info/exclude`; permanent fix: `.gitignore`. An
`.easignore` file **replaces** `.gitignore` for uploads entirely, so it must repeat every `.gitignore` rule.
Academorix has a root `.easignore` that does this and then cuts what a mobile build never reads; keep its
first block in sync with `.gitignore`.

---

## 4. Secrets inventory

Names only. "Set by" is a human in every case (agents declare the name, never the value).

| Name | Stored in | Set by | Purpose |
| --- | --- | --- | --- |
| `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` | EAS secrets (all three environments); source Infisical `/ci` | Developer | Install licensed UI packages during EAS builds |
| `EXPO_TOKEN` | Infisical `/ci`, used by `release.yml` and EAS CLI in CI | Expo org owner | CLI auth in CI. Absent today, so `release.yml` mobile job is skipped |
| App Store Connect API key (App Manager, `.p8`) | EAS credentials (iOS, production); `.p8` copy in the owner's password manager | Account Holder or Admin | `eas submit`, `testflight` job, Metadata |
| APNs key (`.p8`) | EAS credentials (iOS) | Account Holder | Push to iOS |
| Distribution cert and provisioning profile | EAS credentials | EAS, interactive | Signing |
| Android upload keystore | EAS credentials | EAS | Signing (Play re-signs with Play App Signing key) |
| Google Play service account JSON | EAS credentials (Android, "for submissions") | Play Console admin plus Google Cloud | `eas submit -p android`. Not done in Academorix yet |
| FCM V1 service account JSON | EAS credentials (Android, push) | Firebase owner | Android push. Not done in Academorix yet |
| `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST` | EAS file env vars (`production`, `preview`) | Developer | Firebase client config (not secret, kept out of git) |
| `GOOGLE_IOS_URL_SCHEME` | EAS env var (public) | Developer | iOS Google Sign-In URL scheme; the Google button is hidden without it |
| `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_API_URL` | EAS env vars (public) | Developer | Environment and API origin |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | EAS env var (public by design) | Human | Stripe publishable key; production value not set yet |
| `EXPO_PUBLIC_SENTRY_DSN` | EAS env var (public; a DSN only submits events) | Developer | Crash reporting |
| `EXPO_PUBLIC_POSTHOG_KEY` | EAS env var (public) | Human | Analytics after consent. Production value not set yet |
| `SENTRY_AUTH_TOKEN` (sensitive), `SENTRY_ORG`, `SENTRY_PROJECT` | EAS secrets/env | Sentry admin | Source-map upload. Not confirmed set |
| `ANDROID_CERT_SHA256` | Web deploy environment (not EAS) | Human, after Play shows the signing fingerprint | Builds `assetlinks.json`. Not done in Academorix yet |
| `AppleSignInPrivateKey`, `AppleSignInKeyId`, `AppleTeamId` (fallback `AppleClientSecret`) | Encore secrets, per environment; `.p8` also in Infisical | Account Holder | Backend mints the Sign in with Apple client secret |
| `GoogleClientSecret` (+ client ids in config) | Encore secret | Google Cloud owner | Google sign-in; mobile also needs iOS and Android OAuth client ids (bundle id, package plus SHA-1 of the Play app-signing key) |
| `ExpoAccessToken` | Encore secret | Expo owner | Server-side Expo push |
| `DemoAccountPassword` | Infisical prod `/services/backend`, mirrored as an Encore secret | Human | Store review demo account. Typed by hand into ASC and Play, never in `store.config.json` |
| `MAESTRO_DEMO_PASSWORD`, `MAESTRO_EMAIL_<PERSONA>` | EAS `preview` environment as secret variables; Infisical `/ci` | Human | Maestro journeys in CI |

Rules: Encore `secret("Name")` for application secrets, Infisical for developer and CI tokens, EAS for
build-time inputs. A new secret is declared by an agent and set by a human. If a value is ever pasted into a
chat or file, treat it as exposed and rotate it.

---

## 5. App Store Connect

### 5.1 One-time setup

1. App ID registered with capabilities (2.1). A Services ID for web Sign in with Apple is separate
   (`app.academorix.signin`, used by the backend only).
2. App Store Connect, Apps, +, New App: iOS, bundle id `<BUNDLE_ID>`, SKU (Academorix SKU not recorded),
   primary language English (U.S.). Copy the numeric Apple ID into `eas.json` `submit.production.ios.ascAppId`.
   The bundle id can still be switched in App Information only until the first build is uploaded. Never
   delete the app record to "fix" a wrong bundle id: the bundle id, and often the name, become
   permanently unusable.
3. Add **Arabic** (`ar-SA`) and any other locale (Academorix: `ru`) as localizations.
4. Agreements, tax and banking: the Free Apps agreement is enough for a free app with no in-app purchase. The
   Paid Applications agreement is only needed for paid apps or IAP. Academorix status is `TODO(verify)`.
5. Category: primary Sports, secondary Education (Academorix). Pricing: Free, no IAP (academy fees pay for
   real-world coaching, guideline 3.1.3(e)). Availability: start with the launch country, expand as customers
   exist. Pre-orders off. Standard EULA.

### 5.2 Listing from config (EAS Metadata)

`apps/academorix/mobile/src/content/store.config.json` is the single source for the listing. Per locale: title (30), subtitle (30),
promo text (170), description (4000), keywords (100 total), release notes, marketing, support and privacy
URLs. Plus copyright, categories, `release.automaticRelease: false` and the `advisory` age-rating block.

```bash
cd apps/academorix/mobile
npx eas-cli@latest metadata:lint   # must print "Store configuration is valid."
npx eas-cli@latest metadata:push   # prompts for Apple ID + 2FA; needs Admin or App Manager
```

- `apps/academorix/mobile/src/content/store/__tests__/listing.test.ts` checks field limits in CI.
- `metadata:pull` writes unformatted JSON: run the formatter and **delete any `demoPassword`** it writes.
- `review.phone` is left blank on purpose so `lint` and `push` fail until a real number is entered.
- `metadata:push` has never been recorded as run for Academorix. Not done in Academorix yet.
- EAS Metadata is Apple-only and cannot upload images or set App Privacy.

### 5.3 Privacy nutrition labels (from the PII table)

Done by hand in App Store Connect, App Privacy, then **Publish**. Academorix keeps the answers in
`apps/academorix/mobile/src/content/store/app-privacy.md`, derived from the PII table in `AGENTS.md` and from which product
modules are on in production (`packages/academorix/api/src/core/flags.ts`, `pilot: true`).

Method to copy:

1. List every data item in the project PII table with where it lives.
2. Map each to an Apple data type, answer Linked / Tracking / Purpose. Academorix: tracking **No** for all
   (no ad SDK, no IDFA, no ATT prompt); almost everything is "Linked, App Functionality".
3. Include health-adjacent data (incident reports, medical status), photos, user ids, push token (Device
   ID), purchase history, crash data (Diagnostics). Product Interaction (not linked) only if analytics is
   configured in production.
4. Re-answer **before** any release that turns a module on (live card payments, messaging, marketing).

Open drift in Academorix: `APP-PRIVACY.md` still says "no Sentry / crash SDK" although ADR 0008 added
`@sentry/react-native`; the Diagnostics rows must be corrected. Not done in Academorix yet.

### 5.4 Age rating, Kids, children

- Rating is partly in config (`advisory`): all NONE except Medical or Treatment Information
  Infrequent/Mild (injury reports). Apple's newer questions are **not** in the EAS schema and are answered
  by hand: messaging and chat, user-generated content, advertising, parental controls, age assurance.
  Expected 4+ (9+ under Apple's 2025 scale).
- **Kids Category: not entered** (`kidsAgeBand: null`). The Kids Category forbids third-party analytics and
  links out; a youth-sports app that also has adult users does not belong in it. Children are never
  account holders for young ages: accounts are created by the organisation and guardians manage them.
- Answers must stay consistent with the Play content rating. Academorix has a known inconsistency
  (see 9): the messaging module was decided "on" on 2026-10-18 (owner decision OD-3, `owner-decisions-2026-10-18.md`),
  but `PLAY-CONSOLE.md` and row 19.7 still say "No".

### 5.5 Export compliance

`ios.config.usesNonExemptEncryption: false` (HTTPS only). If ASC still shows "Missing Compliance", answer
"None of the algorithms mentioned above".

### 5.6 Account deletion (guideline 5.1.1(v))

Any app that creates accounts must let the user delete the account **inside the app**. Academorix:
`apps/academorix/mobile/src/app/account-deletion.tsx`, reached from Settings (Me, Settings, Delete account), Maestro
journey `account-delete.yaml`; policy (owner decision 8.20): deactivate now, hard-delete after 30 days
(cancellable), legally required records kept de-identified. The web page
`https://<DOMAIN>/legal/delete-account` (PR #5) is also required by Play. Also add the path to the review
notes. Whether the screen is verified on a device with a throwaway account is **not done in Academorix yet**
(row 19.1).

Also required when you offer Google/third-party sign-in on iOS: Sign in with Apple
(`ios.usesAppleSignIn: true`, plugin `expo-apple-authentication`, ADR 0009).

### 5.7 Demo / review account

- A guardian account in a dedicated **review organisation on production** (fictional children, upcoming
  sessions, an open invoice, a document to sign, a pickup person), seeded with `POST /ops/seed-demo`
  mode `review`. A second account for the coach tabs.
- Username in `store.config.json` `apple.review.demoUsername`; password is the secret `DemoAccountPassword`,
  typed by a human into ASC (version, App Review Information, Sign-In Information) and into Play (App access).
  `demoRequired: true`.
- Earlier failure: the demo password was rejected because production was empty (accounts existed only on
  staging). Verify the login on the production build before submitting.

### 5.8 Review notes template

Keep these headings (Academorix notes live in `apple.review.notes`):

```
WHO THE APP IS FOR
<One paragraph: audience; who creates accounts; there is no public sign-up.>

HOW TO SIGN IN
<Demo username; password is in the Sign-In Information fields. Sign in with email and password
 (or the native Apple/Google options for already-linked accounts only).>

WHAT TO TRY
<3 to 5 steps, with real menu paths: schedule, pickup code, invoice, Settings > Delete account.>

PRIVACY
<Children's data handling; no ads; no tracking; analytics only after consent; link to policy.>

NOTES
<Features that are switched off in production; permissions and why; push and NFC/camera caveats.>
```

Optional attachment: a short screen recording of sign-in, home and the key flow. Known stale text in
Academorix: the notes still say "email and password only" though Apple/Google sign-in shipped.

### 5.9 TestFlight

- Internal group named exactly `<TESTFLIGHT_GROUP>`, automatic distribution **off** (the workflow adds
  builds explicitly), testers are App Store Connect users.
- Wait 10 to 30 minutes for processing, resolve "Missing Compliance" if shown, add the build to the group,
  install from the TestFlight app, smoke test (sign in, Face ID unlock, push, key flow).
- Crash reports: Xcode Organizer or the Expo `testflight_crashes` tool.
- **External testing and Beta App Review: not set up in Academorix yet.** External testers need the Beta
  App Review and a "What to Test" note.
- If the EAS upload stalls (build 14 stalled at about 46%), deliver the `.ipa` with **Transporter**.

### 5.10 Screenshots

Not uploaded by EAS; upload manually in App Store Connect per locale.

| Set | Pixels (w x h) | Required when |
| --- | --- | --- |
| iPhone 6.9" | 1320 x 2868 (alt 1290 x 2796) | Always (Apple scales for smaller iPhones) |
| iPhone 6.5" | 1284 x 2778 (alt 1242 x 2688) | Only if no 6.9" set |
| iPad 13" | 2064 x 2752 (alt 2048 x 2732) | **Required if `supportsTablet: true`** |

1 to 10 per set, 3 to 5 is enough. Show only features that are on in production, fictional data only, no
real child's face or name. The Arabic set must show the app in Arabic and RTL with no clipped titles.
Capture procedure in section 7.4.

### 5.11 Tap to Pay on iPhone (if relevant)

Needs a separate Apple entitlement request (form in the Developer account). Academorix decided Tap to Pay is
phase 2 and the owner requests the entitlement (OD-6, row 18.16): **not done in Academorix yet**. Day one
desk payments use cash, an external card terminal reference, pay link/QR and card on file. Related, already
shipped: NFC Tag Reading entitlement `com.apple.developer.nfc.readersession.formats: ["TAG"]` plus
`NFCReaderUsageDescription` (a paid team is required; personal-team builds strip it).

---

## 6. Google Play Console

### 6.1 App creation

1. Create the app: package `<BUNDLE_ID>`, free, category (Academorix: Sports, tags Sports and Education).
   Delete stray drafts with wrong package names (Academorix has two: `com.academorix.app`,
   `com.academorix.coach`, row 4.17).
2. Store settings: contact email, website, phone optional. Store listing text reuses the Apple info; Play has
   a short description (<= 80 characters) with no Apple field (kept in `apps/academorix/mobile/src/content/store/play-console.md`,
   section 11). Graphics from `apps/academorix/mobile/src/content/store/graphics/`. Phone screenshots (>= 2, 9:16), 7" and 10" tablet
   screenshots if you target tablets.
3. **First upload is manual** (Google requirement for a new app). Build the bundle
   (`production.yml`, or locally
   `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 ANDROID_HOME=$HOME/Library/Android/sdk eas build -p android --profile production --local --output ./dist/<SLUG>.aab`,
   not at the same time as an iOS local build), then Testing, Internal testing, Create release, upload.
   Academorix reached the "Create internal testing release" page on 2026-10-12 but **no `.aab` has reached
   Play yet** (row 4.18; a broken NDK 27.0.12077973 was replaced). Not done in Academorix yet.

### 6.2 App content forms

Academorix answers: `apps/academorix/mobile/src/content/store/play-console.md`.

| Form | Answer pattern | Academorix |
| --- | --- | --- |
| Privacy policy | URL | `https://<DOMAIN>/legal/privacy` |
| Ads | Does the app contain ads | No |
| App access | Restricted; add demo credentials (human types the password) | Demo guardian account |
| Content rating (IARC) | Questionnaire, email, category | "All other app types", expected Everyone / PEGI 3. Interaction answer must match whether messaging is on |
| Target audience | Age bands | 6-8, 9-12, 13-15, 16-17, 18+ (includes under 13, so Families policy applies; row 19.12 recommended 13+ instead, owner chose to include under-13) |
| Data safety | Table of data types, encryption in transit, deletion | See `PLAY-CONSOLE.md` section 6; deletion in-app plus web URL |
| Government apps | No | No |
| Financial features | None | None (invoices for real-world services) |
| Health | None, with a borderline note | Borderline: incident reports and medical status are record-keeping |
| Advertising ID | Declaration | No (`AD_ID` permission blocked) |

None of these forms has been submitted in Academorix yet.

### 6.3 Tracks

Internal testing (draft release, add testers, opt-in link), then Closed testing, then Production. Use a
**staged rollout** in production (start at 10 to 20 percent, halt on crash spikes in Play vitals and
Sentry). A personal developer account needs the 12-tester, 14-day closed test first. Play App Signing: accept
Google-generated signing key; the EAS keystore is the upload key only.

### 6.4 Service account for auto-submit

Create a service account in Google Cloud, invite it in Play Console (Users and permissions) with release
permissions, create a JSON key, upload with `eas credentials -p android` (Google Service Account, for
submissions). A **second, separate** service account (Firebase) serves FCM V1. Not done in Academorix yet
(row 4.8). Until then `submit_android` in `production.yml` and `--platform all` submit will fail for Android.

### 6.5 Families-policy SDK check

Required when the audience includes under-13s. Academorix:

- `apps/academorix/mobile/scripts/check-families-sdks.mjs` (deny-list in `families-sdks.mjs`, runs in `lint`) fails
  the build if someone adds an ads, attribution or device-identifier SDK or removes a child-safe option.
- A per-SDK table (PostHog, Sentry, Stripe, FCM, Google Sign-In) is in `PLAY-CONSOLE.md` section 5a:
  consent state, identifiers, child handling, verdict.
- Still open: Sentry project setting "Prevent storing of IP addresses"; merged manifest inspection; filling
  in the Play target-audience form; re-reading the current policy text in the console (`TODO(verify)`).

---

## 7. Testing before release

### 7.1 Maestro journeys

Location `apps/academorix/mobile/__tests__/maestro/` (`config.yaml`, `journeys/`, `subflows/`, `scripts/`, `push/`).
About 22 journeys: first run per persona, auth (password, magic link), payment with a Stripe **test** card,
offline attendance, pickup code, Arabic RTL, session isolation between personas, push tap, account delete,
sign out. Selectors use `testID` (convention `<route>.<element>[.<id>]`). Persona accounts and the demo
password come from `-e` variables sourced from Infisical `/ci`, never from files. Run order and caveats are
in `.maestro/journeys/README.md`. The `smoke` tag is the PR gate; `dev-only` and `android` tags are excluded
from CI. `session-isolation.yaml` was expected red until fixes landed. "Maestro flows green against
staging" is still open (row 4.11).

### 7.2 Simulator vs real device

Simulators cover layout, flows and the Release bundle. They cannot prove: push (APNs/FCM), Face ID,
camera/NFC, universal and app links verification, TestFlight/Play install, biometric lock after 30 s in the
background, Network Link Conditioner behaviour. Do a smoke pass on a physical device of the **store build**
(Academorix build 14 was confirmed on a physical iPhone). Use a dedicated simulator for screenshots and
E2E; never the shared dev simulator.

### 7.3 Device QA matrix

Template `apps/academorix/docs/src/internal/standards/device-checklist.md` (copy per release into `apps/academorix/docs/src/internal/release/`, sign each row, never
record a password):

| Row | Check |
| --- | --- |
| M1 | Tablet layout on a physical iPad: portrait/landscape, Split View 1/2 and 1/3, Slide Over |
| M2 | VoiceOver on iPhone and iPad (TalkBack on Android is not in the template; add it) |
| M3 | Largest accessibility text size, Bold Text, Increase Contrast |
| M4 | Arabic (mirrored, joined headings) and Russian read-through by a native reader |
| M5 | Privacy cover in the app switcher, Face ID after 30 s, push permission and a real notification, deep links |
| M6 | Airplane mode and poor network: cached screens, queued writes, recovery |
| Native modules | Camera, image picker, notifications, calendar, Face ID |

Run each across every persona (family, coach, athlete, front desk). The template is unsigned for
Academorix; the QA slice that landed (#281, #311, #495) leaves the rest open (rows 4.12, 4.33). Static guards in
`lint`: pressable labels (`check-a11y-pressables.mjs`), RTL icons, hex colours, i18n literals, route inventory.

### 7.4 Store screenshots script

```bash
cd apps/academorix/mobile
export EMAIL_SARA=... EMAIL_LINA=... EMAIL_ZAIN=... DEMO_PASSWORD=...   # from your shell, never a file
./scripts/store-screenshots.sh --platform ios --device <udid> --size iphone-6.9 --locale en
./scripts/store-screenshots.sh --platform ios --device <udid> --size iphone-6.9 --locale ar
./scripts/store-screenshots.sh --platform android --device <emulator-id> --size android-phone --locale en
```

The script refuses the shared dev simulator, runs `.maestro/store-screenshots.yaml`, signs in each
persona, shoots six screens, and verifies pixel sizes with `sips`. Use a Release build on a dedicated
device. Layout and sizes: `apps/academorix/mobile/src/content/store/screenshots/README.md`. Status in Academorix: only
`store/screenshots/en` exists, the AI screenshots must be deleted, there is no Arabic or iPad set, and the
`compose.mjs` / `captions.json` composer named in row 19.6 does not exist yet. Not done in Academorix yet.

---

## 8. Release procedure

Based on `cbc6fc6270:docs/history/REMAINING-TASKS.md` section 19 and `apps/academorix/docs/src/internal/runbooks/mobile-release.md` section 4.

### 8.1 Checklist

1. **Backend first.** The API the build points at (`<API_URL_PROD>`) is deployed and healthy; the review
   organisation is seeded on production.
2. **Gate.** Clean, current `main`. `pnpm verify`; `pnpm --filter @<scope>/mobile doctor` (expo-doctor);
   `lint` (includes version check, families SDKs, i18n, RTL, a11y).
3. **Version.** Bump `version` in `app.json` and `apple.version` in `store.config.json` together if this is
   a new store version or a native change.
4. **Listing.** `metadata:lint`, then `metadata:push`. Privacy label and Data safety re-checked against the
   modules now enabled. Review notes and demo account verified (including the delete-account path).
5. **E2E gate.** Mobile E2E run is green on this exact commit (`production.yml` enforces it) and the signed
   device checklist exists.
6. **Build.** `cd apps/academorix/mobile && eas workflow:run .eas/workflows/production.yml` (cloud), or local:
   `export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 && eas build -p ios --profile production --local --output ./dist/<SLUG>.ipa`
   (Xcode, CocoaPods, fastlane required) and the Android command in 6.1.
7. **Submit.** iOS: `eas submit -p ios --profile production --path ./dist/<SLUG>.ipa` (or Transporter).
   Android: `eas submit -p android --profile production --path ./dist/<SLUG>.aab` (internal, draft).
8. **TestFlight and Play internal.** Smoke test the store build on real devices (5.9).
9. **App Store.** Screenshots uploaded for each locale, App Privacy published, pick the build in the version,
   Add for Review, **Submit for Review**. Release stays manual (`automaticRelease: false`); phased release
   is a human choice.
10. **Play.** Internal, closed, then production with a staged rollout.
11. **Announce.** Store URLs go to the landing page badges (row 18.13).

Local builds are for debugging and for the out-of-credits route above. To try a Release build against a
chosen API on a physical device (needs the generated `ios/` folder; not for the store):

```bash
cd apps/academorix/mobile/ios && EXPO_PUBLIC_API_URL=<API_URL> xcodebuild -workspace App.xcworkspace -scheme App \
  -configuration Release -destination 'id=<device-udid>' -allowProvisioningUpdates DEVELOPMENT_TEAM=<APPLE_TEAM_ID> build
xcrun devicectl device install app --device <device-udid> <path>/App.app
```

A development-signed build may show "Untrusted Developer" on first open (section 9).

### 8.2 Rollback and hotfix

| Situation | Path |
| --- | --- |
| JS, styling or asset bug, same native layer | **EAS Update**: `eas update --channel production --environment production --message "..."`. Use `--rollout-percentage 10` first; roll back with `eas update:republish`. Staging goes through `staging.yml`. Users receive it after up to two cold launches |
| New native module, config plugin, permission, `app.json` native change, SDK upgrade | New **binary** with a bumped `version` (required under the `appVersion` policy) |
| Bad binary live | App Store: remove the build from sale or submit a fixed build with expedited review; Play: halt the staged rollout, then ship a fixed build. An OTA fix can mask a JS-only fault immediately |
| Crash on launch (Academorix build 13) | Fix, rebuild, push to TestFlight; verify on a physical device with the device log over USB |

Stores do not support true binary rollback; plan fixes as "forward".

OTA commands beyond the table (run from `apps/academorix/mobile`):

- `eas update:list` shows the update groups. `eas update:rollback` rolls a channel back to the previous
  update (or the embedded build); `eas update:republish --group <id> --destination-channel production`
  promotes a tested update group to another channel **without rebuilding**.
- JS-only loop: publish to `staging` (manual `staging.yml`, or `eas update --channel staging --environment preview`),
  test on a staging build, then republish that group to `production`.
- Apple's rule: an OTA update may fix bugs and change JS and UI but must **not change the app's core
  purpose**; a big new feature goes through App Review as a binary.

### 8.3 Post-release monitoring

- **Sentry** (`@sentry/react-native`, ADR 0008): crashes and handled errors, no user, no IP, no
  screenshots, tracing off, source maps need `SENTRY_AUTH_TOKEN`. Watch the new release for spikes.
- **Play vitals** and **Xcode Organizer / TestFlight crash reports** for native crashes Sentry cannot see.
- **Store reviews**: the Expo tools `appstore_reviews` / `playstore_reviews` list and reply. Reply to
  reviews without personal data.
- **EAS Update** health for OTA releases.
- Product analytics only after consent (PostHog).

---

## 9. Timeline and gotchas learned

Dates are from the repo history and runbook (all 2026).

| Date | Event |
| --- | --- |
| 10-04 | EAS build credits exhausted; owner decides to include under-13 (Families policy); `preview.yml` and `staging.yml` become manual |
| 10-10 | `AD_ID` permission blocked (#4); Play icon and feature graphics (#6); Firebase config files (#16); `/legal/delete-account` page (#5) |
| 10-11 | Native Apple/Google sign-in (ADR 0009), Sentry ADR 0008 |
| 10-12 | First TestFlight builds (12, 13); Play "Create internal release" page reached |
| 10-13 | Crash after login fixed twice (#72, #73, #74): UI portals inside providers |
| 10-14 | Build 14 confirmed on a physical iPhone; mobile release record written (#106, #117); legacy GitHub repo removed |
| 10-15 | Demo sign-in becomes the review-academy guardian (#147); one task file |
| 10-17 | Store version, runtimeVersion and Families-SDK CI checks (#187, #288, #291); e2e workflow and device checklist (#178, #285); Russian listing (#319); tablet layout, push-tap routing, screenshot compare |
| 10-18 | NFC gate check-in (#517); app icon picker (#475); owner decisions turn on messaging, front desk, expenses, medical records |

Problems and fixes:

| Problem | Cause | Fix |
| --- | --- | --- |
| `Failed to patch capabilities: APPLE_ID_AUTH OFF` | EAS capability sync tried to turn off Sign in with Apple | `EXPO_NO_CAPABILITY_SYNC=1` in the `base` profile (and in local `eas credentials` runs); declare `ios.usesAppleSignIn`; manage capabilities in the Apple portal by hand |
| EAS upload hangs, 76 GB archive | Agent worktrees inside the project folder (`.claude/worktrees`) | Gitignore them; keep worktrees outside the project |
| APNs key limit | Team already had the maximum | One key for Sign in with Apple and APNs |
| 403 on the ASC API key | Apple ID was not Admin/Account Holder; key role too low | See 1.3 |
| Provisioning profile build failure | Stale or revoked profile | `eas credentials -p ios`, delete profile, "All: set up all the required credentials" |
| `eas build --local` fails | fastlane not on PATH, locale not UTF-8 | Install fastlane; set `LANG` and `LC_ALL` |
| Local build mismatched the OTA runtime | `runtimeVersion` policy changed between builds | Pin the policy (`appVersion`), commit `6f3373a2`; enforce it in CI |
| Release bundle could not resolve `isomorphic-webcrypto/src/react-native` | lib0 (Yjs) dependency | Alias to a shim in `metro.config.js` (`shims/isomorphic-webcrypto.js`); keep it |
| `pnpm install` fails on EAS | Missing licence tokens in that EAS environment | Set `HEROUI_AUTH_TOKEN` and `UNIWIND_AUTH_TOKEN` in every environment |
| Build 13 crashed after login | A sheet portal rendered outside the i18n provider | Provider above the portal; every sheet, dialog and toast inside all providers (#72-#74) |
| EAS upload of build 14 stalled at about 46% | Slow network | Transporter drag and drop |
| Demo password rejected on production | Production database was empty | Seed the review academy on production (`ops/seed-demo`, mode `review`) |
| "Set ascAppId in the submit profile" | Non-interactive submit requires it | Commit `ascAppId` to `eas.json` |
| EAS credits exhausted | Automatic per-PR and per-push builds | Manual workflows; local builds for releases |
| Production deploy failing on a build-time test | Seed-coverage test timeout (not mobile) | Opt-in `SEED_COVERAGE=1`. Mobile builds depend on the production API being up |
| Docs said `fingerprint`, config said `appVersion` | Runbook drift | One policy, one CI check (`check-store-version.mjs`) |
| Privacy docs said no crash SDK after Sentry shipped | Doc drift | Update `APP-PRIVACY.md` and `PLAY-CONSOLE.md` in the same PR as any SDK change; `check-families-sdks.mjs` guards the deny-list only |
| Rating answers disagree (messaging "No" vs "Yes") | Module flipped on after the forms were drafted | Treat a module flag change as a store-forms change |
| Duplicate `ios.infoPlist` key in `app.json` | Merge artefact | Delete one; do not rely on last-wins |
| `Generate updates resources for expo-updates` fails, or `Error loading assets JSON from Metro` | The JS bundle failed to build; the Metro error is above the Gradle or Xcode one | Read the Metro error, fix or shim the module (see the `isomorphic-webcrypto` row); reproduce with `npx expo export --platform ios` before building |
| `Can't resolve '<pkg>/css'` on a licensed package in CI | The package's install script downloads the real build only when its token is set, and a pnpm store cached by a token-less run replays the stub | Token as a secret variable in EAS and CI; in CI install with `pnpm install --frozen-lockfile --config.side-effects-cache=false` (Academorix: `.github/actions/setup/action.yml`) |
| `Cannot find module 'babel-preset-expo'` in a Release build | pnpm does not hoist it | Declare `babel-preset-expo` as a devDependency of the app (Academorix does: `apps/academorix/mobile/package.json`) |
| App signed but will not open on the device ("Untrusted Developer") | Development-signed build | Settings, General, VPN & Device Management, trust the team; TestFlight builds do not need it |
| `git pull` refuses ("local changes would be overwritten") after a fix landed upstream | The same fix exists locally as an uncommitted or untracked copy | `git diff origin/main -- <file>`; if identical, `git checkout -- <file>` (and delete identical untracked copies), then pull |
| `eas build` stuck at "Compressing project files" | A large folder is not ignored (worktrees, DerivedData, tool output) | See 3.5 and the 76 GB row above |
| `You have already reached the maximum allowed number of team scoped Keys` (push) | Apple allows only 2 APNs keys per team | Upload an existing `.p8` (3.2); revoke a key only if no live app uses it |

---

## 10. New-project quick start (15 steps)

1. Enrol `<LEGAL_ENTITY>` in Apple Developer (organisation, D-U-N-S) and Google Play (organisation), and
   create the Expo org, Firebase project, Sentry project. Add a second admin to each.
2. Pick `<BUNDLE_ID>` (same for iOS and Android), register the App ID with Push, Associated Domains and
   Sign in with Apple, and create the App Store Connect app (note `<ASC_APP_ID>`) and the Play app.
3. Create the app in `apps/academorix/mobile`: `app.json` with identifiers, `version`, icons, splash, permission strings,
   locales (en plus Arabic), `usesNonExemptEncryption: false`, `blockedPermissions` for AD_ID.
4. Run `eas init` from the app folder; set `owner`, `extra.eas.projectId`, `updates.url`, and
   `runtimeVersion.policy` (choose `appVersion` or `fingerprint` once, and add the CI check).
5. Copy `eas.json` (profiles `base`, `development`, `preview`, `e2e`, `staging`, `production`, `submit`),
   including `EXPO_NO_CAPABILITY_SYNC=1`, `appVersionSource: remote`, `autoIncrement` on store profiles,
   `ascAppId`.
6. Create EAS environments (`development`, `preview`, `production`); set licence tokens, `EXPO_PUBLIC_*`
   values and the Firebase file variables. Remember: `EXPO_PUBLIC_*` is public.
7. From `apps/academorix/mobile`: `eas credentials -p ios` (distribution cert, profile, push key, ASC API key as App
   Manager) and `-p android` (upload keystore). Upload the FCM V1 key. Accept Play App Signing.
8. Serve `apple-app-site-association` and `assetlinks.json` from `<DOMAIN>` (no redirect); set
   `ANDROID_CERT_SHA256` after Play shows the signing fingerprint.
9. Add Sentry (ADR 0008 pattern: no personal data, DSN public, source maps behind a token) and, if the
   audience includes children, the Families SDK deny-list check.
10. Build the account-deletion screen (in-app plus a public web page), Sign in with Apple if any social
    login exists, and a consent screen before analytics.
11. Write the Maestro journeys (smoke tag plus full set, en and ar), the device checklist, and the
    screenshot script; make `lint` run the version, SDK, i18n, RTL and a11y checks.
12. Fill `store.config.json`, run `eas metadata:lint` and `metadata:push`; enter App Privacy and the age
    rating by hand; seed the review organisation on production and type the demo password into ASC and Play.
13. First build: `eas workflow:run .eas/workflows/production.yml` (or local build), submit to TestFlight,
    smoke test on a real device; upload the first `.aab` to Play internal **manually**, then add the service
    account for later automatic submits.
14. Capture screenshots (iPhone 6.9", iPad 13" if tablet, Android phone) for each locale; complete the Play
    App content forms and Data safety; Submit for Review; staged rollout on Play.
15. After release: watch Sentry, Play vitals and TestFlight crashes; ship JS fixes by `eas update` and
    native fixes by a bumped version; rotate any exposed key in the order of 1.3.

---

## Appendix: status of this blueprint's source in Academorix (what is not done yet)

- Play: app record unverified, no `.aab` uploaded, no submit service account, closed-test requirement
  unknown, `assetlinks.json` fingerprints unset, Play forms and Data safety unsubmitted, Families form
  unfilled, merged manifest unchecked.
- Apple: team is temporary and third-party (transfer planned); ASC key exposed and not yet rotated;
  `metadata:push` never run; review phone blank; App Privacy not published; external TestFlight and Beta
  App Review absent; Tap to Pay entitlement not requested; Paid Applications agreement status unknown.
- Push: FCM V1 key not uploaded (no Firebase access); no physical-device push test recorded.
- Build route: EAS cloud credits exhausted, no scripted local pipeline, `release.yml` and `e2e.yml` never
  run, `EXPO_TOKEN` absent, GitHub billing blocked.
- Quality: Maestro flows not green on staging, device checklist unsigned, Arabic and Russian store
  screenshot sets and iPad set missing, `compose.mjs` absent, `APP-PRIVACY.md` and review notes stale
  (Sentry, third-party login, messaging).
