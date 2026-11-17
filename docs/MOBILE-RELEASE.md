# Mobile release runbook (EAS)

The Academorix app (`apps/mobile`) builds, signs, submits and updates entirely on Expo
Application Services. Nothing is built on a Mac. EAS project: `@academorix/academorix`
(`87186970-dd0a-46c3-9e24-eefae491db46`). Bundle id and Android package: `app.academorix.mobile`.
Apple Team: `X9L33G82W3`.

Run every `eas` command from `apps/mobile`.

## How it fits together

| Build profile        | Distribution          | EAS environment | Update channel | API                                  | Used by                         |
| -------------------- | --------------------- | --------------- | -------------- | ------------------------------------ | ------------------------------- |
| `development`        | internal, simulator   | `development`   | `development`  | local (`http://127.0.0.1:4000`)      | developers, `expo start`        |
| `development-device` | internal, device      | `development`   | `development`  | local                                | developers on a physical phone  |
| `preview`            | internal (ad hoc/APK) | `preview`       | `preview`      | `https://staging.api.academorix.com` | `preview.yml` (manual)        |
| `staging`            | store (TestFlight)    | `preview`       | `staging`      | `https://staging.api.academorix.com` | `staging.yml` (manual)  |
| `production`         | store                 | `production`    | `production`   | `https://api.academorix.com`         | `production.yml` (manual)       |

- `development*` builds need `expo-dev-client` (installed) and load JS from Metro.
- Build numbers are remote (`cli.appVersionSource: "remote"`). `staging` and `production` both
  auto-increment the same counter, so TestFlight never sees a duplicate. The marketing version is
  `version` in `apps/mobile/app.json`; bump it there for a new App Store version.
- `runtimeVersion` uses the **`appVersion`** policy (`app.json`, pinned in commit `6f3373a2` so local
  builds match): the runtime is the marketing `version`. An OTA update reaches every build with that
  `version`, whatever its native layer. The intended policy is still `TODO(verify)` (see
  `docs/runbooks/mobile-release.md` section 1), so do not rely on the native layer to gate updates.

### EAS environment variables

Build-time values are EAS environment variables, not `eas.json` `env`. One place per value, and
the fingerprint, build and update jobs all read the same set.

| Name                                 | Visibility | development             | preview (also `staging`)             | production                    |
| ------------------------------------ | ---------- | ----------------------- | ------------------------------------ | ----------------------------- |
| `EXPO_PUBLIC_APP_ENV`                | plain text | `development`           | `staging`                            | `production`                  |
| `EXPO_PUBLIC_API_URL`                | plain text | `http://127.0.0.1:4000` | `https://staging.api.academorix.com` | `https://api.academorix.com`  |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` | plain text | Stripe test key         | Stripe test key                      | not set (no production key)   |
| `HEROUI_AUTH_TOKEN`                  | **secret** | human sets              | human sets                           | human sets                    |
| `UNIWIND_AUTH_TOKEN`                 | **secret** | human sets              | human sets                           | human sets                    |
| `EXPO_PUBLIC_POSTHOG_KEY` (optional) | plain text | —                       | when analytics is wanted             | when analytics is wanted      |
| `MAESTRO_DEMO_PASSWORD`              | **secret** | —                       | human sets (staging demo password)   | —                             |
| `MAESTRO_EMAIL_SARA` / `_LINA` / `_ZAIN` / `_HESSA` | **secret** | —        | human sets (staging persona e-mails) | —                             |

- `HEROUI_AUTH_TOKEN`: the `heroui-native-pro` (and `@heroui-pro/react`) postinstall downloads the
  licensed build. `UNIWIND_AUTH_TOKEN`: `apps/mobile/scripts/uniwind-pro-install.mjs` runs Uniwind
  Pro's installer. Every EAS job that installs dependencies (build, fingerprint, update) fails
  without both. EAS gives `secret` values to its jobs but never shows them in the dashboard or the CLI.
- `MAESTRO_*`: read by the Maestro journeys in `e2e.yml` (the EAS `maestro` job cannot pass
  `-e`; Maestro exposes `MAESTRO_`-prefixed variables to flows itself). The same values live in
  Infisical `/ci` (env `staging`) without the prefix — `DEMO_PASSWORD`, `EMAIL_SARA`, … — for the
  GitHub fallback `.github/workflows/mobile-e2e.yml`.
- `EXPO_PUBLIC_*` values are inlined into the JS bundle and are public by design. Never put a
  secret in an `EXPO_PUBLIC_*` variable.
- Check the names with `eas env:list --environment preview`. Values of `secret` variables are
  never shown.
- For a local `expo start` against staging: `eas env:pull --environment preview` writes a
  gitignored `.env.local`. Delete it afterwards.

### Workflows (`apps/mobile/.eas/workflows/`)

| File             | Trigger                                    | What it does                                                                                                                                                                                                                                                                                                  |
| ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview.yml`    | Manual (`workflow_dispatch`); automatic PR runs were turned off in `bcf4f8e6` | Builds `preview` for iOS and Android, then comments on the PR with install links and QR codes. A new push cancels the previous run.                                                                                                                                                                       |
| `staging.yml`    | Manual (`workflow_dispatch`); no run on push since `bcf4f8e6` | Fingerprints the native layer. **Native change:** builds `staging` for iOS and Android, and sends iOS to TestFlight's `Academorix Internal` group. **JS-only change** (a staging build with this fingerprint exists): publishes an EAS Update to the `staging` channel instead. No build, no review. |
| `e2e.yml`        | PR to `main` and push to `main` touching `apps/mobile/**` or `packages/**`; manual | Builds the `e2e` profile (Release iOS simulator, staging API) and runs the Maestro journeys on an iPhone 17 Pro and an iPad Pro 13" simulator. PRs: the `smoke` tag in English. `main` / manual: every journey in English, then Arabic. Fallback: GitHub `mobile-e2e` (manual, `macos-15`). |
| `production.yml` | manual (`eas workflow:run .eas/workflows/production.yml`) | First job `require_e2e` stops the run unless an `e2e.yml` run on the **same commit** succeeded. Then builds `production` for iOS and Android, sends iOS to App Store Connect / TestFlight (`Academorix Internal`), and submits Android to Google Play's **internal** track as a **draft**.                                                                                                                        |

Validate after editing: `npx -y eas-cli@latest workflow:validate .eas/workflows/<file>.yml`.

The GitHub Actions `release` workflow still has an opt-in `mobile` input that runs the same
production build and submit from a GitHub runner. Prefer `production.yml`; tick `mobile` only as a
fallback.

## One-time setup (humans, in this order)

Nothing here can be done by an agent: each step needs an Apple, Google or licence credential, or
a console that only a person can use.

1. **Licence tokens as EAS secrets.** Get the CI/CD tokens (not personal tokens) from Infisical
   `/ci`, then from `apps/mobile`:

   ```bash
   eas env:create --name HEROUI_AUTH_TOKEN  --visibility secret \
     --environment development --environment preview --environment production
   eas env:create --name UNIWIND_AUTH_TOKEN --visibility secret \
     --environment development --environment preview --environment production
   ```

   Leave out `--value`, so the CLI prompts and the token stays out of shell history.

2. **App Store Connect app record.** In App Store Connect: Apps → + → New App, platform iOS,
   bundle id `app.academorix.mobile` (register it first in Certificates, Identifiers & Profiles if
   it isn't listed), any SKU. Then App Information → **Apple ID** (digits only). Put it in
   `apps/mobile/eas.json` as `submit.production.ios.ascAppId`, for example `"ascAppId": "6741234567"`.
   `submit.staging` extends `production`, so that one value covers both. **Non-interactive submit
   fails until this is set**, so a placeholder would break validation and none is committed.

3. **App Store Connect API key in EAS.**

   ```bash
   EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli credentials -p ios
   # → production → App Store Connect: Manage your API Key → Set up your project to use an API Key for EAS Submit
   ```

   The key in Project settings → Connections (the App Store Connect app connection) powers App
   Store Connect triggers. The **submit** API key above is what the `testflight` and `submit`
   jobs use. Set up both.

4. **iOS signing credentials.** Run once, interactively:

   ```bash
   eas credentials:configure-build -p ios -e staging      # distribution cert, store profile, push key
   eas credentials:configure-build -p ios -e production   # reuses the same cert
   eas device:create                                      # each tester iPhone (share the link)
   eas credentials:configure-build -p ios -e preview      # ad hoc profile with those devices
   ```

   Capability sync is off (`EXPO_NO_CAPABILITY_SYNC=1` in the `base` build profile's `env`):
   EAS's sync tries to switch Sign in with Apple off and Apple refuses ("Failed to patch
   capabilities: APPLE_ID_AUTH OFF"). Sign in with Apple stays enabled on the bundle id: App Store
   guideline 4.8 requires it, because Google sign-in ships on mobile. Manage the app id's capabilities
   (Push Notifications, Associated Domains, Sign in with Apple) in the Apple Developer portal. To
   run credentials locally, use `EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli credentials -p ios`
   (prefix the `credentials:configure-build` commands above the same way).

5. **TestFlight internal group.** App Store Connect → the app → TestFlight → Internal Testing → +
   → name it exactly **`Academorix Internal`**, with **automatic distribution off** (the workflows
   add each build explicitly). Add the testers. They must be users on the App Store Connect team.

6. **Google Play.**
   - Create the app in Play Console with package `app.academorix.mobile`.
   - Upload keystore: `eas credentials:configure-build -p android -e production` (EAS generates and
     keeps it).
   - Google requires the **first** upload to be manual. Run `production.yml` (or
     `eas build -p android --profile production`), download the `.aab` from the build page, and
     upload it to Testing → Internal testing in Play Console.
   - Service account for submit: create it in Google Cloud and grant it release permissions in
     Play Console → Users and permissions ([guide](https://expo.fyi/creating-google-service-account)).
     Then `eas credentials -p android` → Google Service Account → upload the JSON key. Never commit it.
   - `submit.production.android` uses `track: internal`, `releaseStatus: draft`. Change it to
     `completed` once the Play app has left draft state.

7. **Link GitHub to EAS** (repo `academorix/academorix-legacy`, base directory `apps/mobile`; the project stays on the academorix Expo org; connected on expo.dev 2026-10-14). expo.dev → Academorix project → GitHub → install the Expo GitHub app on
   the `academorix` organisation → connect `academorix/academorix-legacy` → set the **base directory**
   to `apps/mobile` (monorepo). Without this, no `pull_request`/`push` trigger fires and the PR
   comment job can't post. Workflows still run by hand (`eas workflow:run`).

8. **Universal links and passkeys on academorix.com** (served by `apps/web`; see the comment in
   `apps/web/components/share/share-route.tsx`). The app declares
   `applinks:academorix.com` and `webcredentials:academorix.com`. The passkey RP id is
   `academorix.com`, so the identity service's `passkeyRpId` must be `academorix.com` in each
   environment that serves the app. Serve both files over HTTPS, `Content-Type: application/json`,
   with no redirect:

   `https://academorix.com/.well-known/apple-app-site-association`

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

   `https://academorix.com/.well-known/assetlinks.json`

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

   The Play app-signing fingerprint is in Play Console → Test and release → App integrity. The
   upload key's fingerprint is in `eas credentials -p android`. Apple caches the AASA through its
   CDN, so allow up to a day after a change.

9. **Optional:** `EXPO_PUBLIC_POSTHOG_KEY` (plain text) in `preview` / `production` to turn on
   analytics. When a production Stripe publishable key exists, add
   `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` to `production` (plain text) and check `lib/stripe.ts`
   accepts it.

Smoke test after setup: `eas workflow:run .eas/workflows/staging.yml` from `apps/mobile` (or
`eas build -p ios --profile staging --auto-submit`). Expect the build on the project's Builds page,
then the TestFlight processing email about 10–30 minutes after upload.

## Cutting a release

**Staging (manual).** `staging.yml` runs only when started by hand, not on merge. If the native layer changed, a new staging binary reaches
TestFlight's `Academorix Internal` group. If not, an OTA update lands on the `staging` channel.
The run is on expo.dev → Workflows.

**Production (manual).** A release candidate needs **both**:

- a green `e2e.yml` run on the commit you release (`eas workflow:runs --workflow e2e.yml`;
  `production.yml` checks this itself and stops otherwise), and
- a signed copy of [`docs/standards/device-checklist.md`](standards/device-checklist.md) in
  `docs/releases/` for this build (manual checks M1–M6; a human check, not automated).

1. Bump `version` in `apps/mobile/app.json` if this is a new App Store version, and merge.
2. From `apps/mobile` in a clean, up-to-date checkout of `main` (the CLI uploads the local project
   directory): `eas workflow:run .eas/workflows/production.yml`. An optional `changelog`
   input fills TestFlight's "What to Test".
3. iOS: test the build from TestFlight. Then in App Store Connect → the app → the version → pick
   the build → **Submit for Review**. Release is manual or phased, by a human.
4. Android: the release sits as a draft on the internal track. Promote it in Play Console
   (internal → closed → production) once tested.

Check a run: `eas workflow:runs`, `eas build:list`, `eas submit:list -p ios`. A finished build or
a queued submission does not mean Apple accepted it. Check TestFlight processing.

## OTA updates (EAS Update)

- Channels: `development`, `preview`, `staging`, `production`, one per build profile. Each
  build is pinned to its channel at build time. On the server, a channel points to the branch of
  the same name.
- An update reaches a build only when **channel + platform + runtime version**
  match. JS, styling and asset changes can ship as updates. Anything native (a new native module,
  a config plugin, an `app.json` change that alters native config, an Expo SDK upgrade) needs a new build. Under `appVersion` the runtime
  does not change with the native layer, so bump `version` when native code changes. The `staging` workflow makes that call for you.
- **Staging:** automatic, via `staging.yml`.
- **Production:** deliberate and by hand, after the same commit was verified on staging:

  ```bash
  eas update --channel production --environment production --message "<what changed>"
  ```

  Add `--rollout-percentage 10` for a staged rollout. Look at `eas update --help` before relying on
  a flag. To back out, republish the previous update group (`eas update:republish`) or roll back
  from the dashboard.
- Testers see an update after up to **two cold launches**: the first downloads it in the
  background, the next runs it. Swipe the app away fully between launches.

## How testers install

- **TestFlight (staging and production builds):** install Apple's TestFlight app, accept the
  invite for the `Academorix Internal` group, and install. Staging and production share the bundle
  id, so the newest build replaces the previous one. "What to Test" names the API.
- **PR previews (iOS):** register the iPhone once (`eas device:create` produces a link to open on
  the phone). The PR comment's QR code then installs the build. A device registered after the
  build needs the next build, which refreshes the ad hoc profile automatically.
- **PR previews (Android):** the QR code downloads an APK. Allow installs from the browser.
- **Google Play internal testing:** join through the opt-in link in Play Console → Internal testing.
- Preview, TestFlight and dev builds all use bundle id `app.academorix.mobile`, so one phone holds
  one of them at a time. A personal-team local dev build (`ACADEMORIX_SIGNING=personal`) uses `app.academorix.mobile.dev`.

## App Review: staff mode (spec 054)

Staff mode lives in the same app (OD-1). Before submitting a build with it:

- **Demo accounts (OD-11, Requirement 13.1).** One staging staff account per workspace profile:
  branch manager, front desk, finance, medical. A human creates them and types the credentials and
  the steps to reach each task into App Store Connect > App Review Information only. Never in the
  repo, a ticket or chat.
- **Camera (13.2).** The usage string names scanning pickup and check-in codes at the academy desk
  (`expo-camera` and `expo-image-picker` in `app.json`). Change both together.
- **Payments (13.3).** The desk records money taken outside the app (cash, the academy's card
  terminal) for real-world coaching services. No digital content is sold in the app, so no
  in-app purchase applies; say this in the review notes if asked.
- **iPad orientations (13.4).** `ios.infoPlist."UISupportedInterfaceOrientations~ipad"` lists all
  four so the desk board works in landscape; phones stay portrait (`orientation`).
- **Account deletion (B9).** An academy owner is refused with "Transfer ownership in the
  console first" and a link to the console's Users settings; every other staff account deletes
  like any member.
- **Privacy nutrition label (13.5).** Add for staff mode: _Contact Info_ (staff name, email, phone)
  and _Other User Content_ (children's names and attendance shown on the desk board for the day).
  Both are "Linked to the user", used for "App Functionality" only, not for tracking. Clearance status words
  are health data: confirm _Health_ is declared before submitting.

## Troubleshooting

- **The app opens on "This app isn't configured".** The build had no `EXPO_PUBLIC_API_URL`. Check
  the profile's `environment` and `eas env:list --environment <env>`.
- **`pnpm install` fails on EAS (uniwind-pro / heroui-native-pro).** `UNIWIND_AUTH_TOKEN` or
  `HEROUI_AUTH_TOKEN` is missing from that EAS environment.
- **iOS submit: "Set ascAppId in the submit profile".** Do setup step 2.
- **A JS change never reaches TestFlight users.** The fingerprints differ (a native change slipped
  in), so the staging workflow built a new binary instead. Install the newest TestFlight build.
- **Release bundling can't resolve `isomorphic-webcrypto/src/react-native`.** lib0 (Yjs) needs it.
  `apps/mobile/metro.config.js` aliases it to `shims/isomorphic-webcrypto.js` (backed by
  `expo-crypto`). Keep that alias.
