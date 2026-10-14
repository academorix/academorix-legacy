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
| `preview`            | internal (ad hoc/APK) | `preview`       | `preview`      | `https://staging.api.academorix.com` | `preview.yml` (every PR)        |
| `staging`            | store (TestFlight)    | `preview`       | `staging`      | `https://staging.api.academorix.com` | `staging.yml` (push to `main`)  |
| `production`         | store                 | `production`    | `production`   | `https://api.academorix.com`         | `production.yml` (manual)       |

- `development*` builds need `expo-dev-client` (installed) and load JS from Metro.
- Build numbers are remote (`cli.appVersionSource: "remote"`). `staging` and `production` both
  auto-increment the same counter, so TestFlight never sees a duplicate. The marketing version is
  `version` in `apps/mobile/app.json`; bump it there for a new App Store version.
- `runtimeVersion` uses the **`fingerprint`** policy: the runtime is a hash of the native layer
  (native deps, config plugins, app config). An OTA update only reaches builds with the same
  fingerprint, so a JS update can never land on a binary that lacks the native code it needs.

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

- `HEROUI_AUTH_TOKEN`: the `heroui-native-pro` (and `@heroui-pro/react`) postinstall downloads the
  licensed build. `UNIWIND_AUTH_TOKEN`: `apps/mobile/scripts/uniwind-pro-install.mjs` runs Uniwind
  Pro's installer. Every EAS job that installs dependencies (build, fingerprint, update) fails
  without both. EAS gives `secret` values to its jobs but never shows them in the dashboard or the CLI.
- `EXPO_PUBLIC_*` values are inlined into the JS bundle and are public by design. Never put a
  secret in an `EXPO_PUBLIC_*` variable.
- Check the names with `eas env:list --environment preview`. Values of `secret` variables are
  never shown.
- For a local `expo start` against staging: `eas env:pull --environment preview` writes a
  gitignored `.env.local`. Delete it afterwards.

### Workflows (`apps/mobile/.eas/workflows/`)

| File             | Trigger                                    | What it does                                                                                                                                                                                                                                                                                                  |
| ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview.yml`    | PR to `main` touching the app or `packages/` | Builds `preview` for iOS and Android, then comments on the PR with install links and QR codes. A new push cancels the previous run.                                                                                                                                                                       |
| `staging.yml`    | push to `main` touching the app or `packages/` | Fingerprints the native layer. **Native change:** builds `staging` for iOS and Android, and sends iOS to TestFlight's `Academorix Internal` group. **JS-only change** (a staging build with this fingerprint exists): publishes an EAS Update to the `staging` channel instead. No build, no review. |
| `production.yml` | manual (`eas workflow:run .eas/workflows/production.yml`) | Builds `production` for iOS and Android, sends iOS to App Store Connect / TestFlight (`Academorix Internal`), and submits Android to Google Play's **internal** track as a **draft**.                                                                                                                        |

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
   guideline 4.8 requires it once Google sign-in ships on mobile. Manage the app id's capabilities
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

7. **Link GitHub to EAS** (done 2026-10-14: `figentra/academorix`, base directory `apps/mobile`; project stays on the academorix Expo org). expo.dev → Academorix project → GitHub → install the Expo GitHub app on
   the `figentra` organisation → connect `figentra/academorix` → set the **base directory**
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

**Staging (automatic).** Merge to `main`. If the native layer changed, a new staging binary reaches
TestFlight's `Academorix Internal` group. If not, an OTA update lands on the `staging` channel.
The run is on expo.dev → Workflows.

**Production (manual).**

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
- An update reaches a build only when **channel + platform + runtime version (fingerprint)**
  match. JS, styling and asset changes can ship as updates. Anything native (a new native module,
  a config plugin, an `app.json` change that alters native config, an Expo SDK upgrade) changes the
  fingerprint and needs a new build. The `staging` workflow makes that call for you.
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
  one of them at a time.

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
