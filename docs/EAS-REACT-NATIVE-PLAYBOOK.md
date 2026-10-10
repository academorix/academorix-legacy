# EAS playbook: create, build, ship and update a React Native (Expo) app

A start-to-finish flow for shipping an Expo / React Native app with **EAS** (Expo Application Services):
- creating the project;
- credentials;
- cloud builds;
- TestFlight / Play distribution;
- over-the-air (OTA) updates;
- CI workflows.

The steps are written from a real setup (Academorix, Oct 2026), including every error hit along the way and its fix.
Project-specific values are in the last section. **No secret values belong in this file.**

---

## 0. Concepts in one minute

| Thing | What it is | Changes when |
| --- | --- | --- |
| **Build** (`eas build`) | A native binary (`.ipa` / `.aab` / `.apk`) built on Expo's servers | Native code, native deps, app config or SDK change |
| **Submit** (`eas submit`) | Uploads a build to App Store Connect (TestFlight) / Google Play | After each store build |
| **Update** (`eas update`) | Ships new JS/assets OTA to installed apps on a *channel* | JS-only changes; no store review |
| **Profile** (`eas.json`) | Named build/submit settings: `development`, `preview`, `staging`, `production` | Rarely |
| **Environment** (EAS env vars) | `development` / `preview` / `production` variable sets on expo.dev | When config or secrets change |
| **Channel** | Where a build listens for OTA updates (one per profile) | Set once per profile |
| **Runtime version** | The "native fingerprint" an OTA update must match | Automatically, with the `fingerprint` policy |

Rule of thumb: **native change → new build; JS-only change → OTA update.**

---

## 1. One-time setup

### 1.1 Tools

```bash
npm i -g eas-cli          # or use `npx eas-cli@latest <cmd>` every time
eas login                 # the Expo account that owns the project
eas whoami
```

### 1.2 Link the project

```bash
cd apps/mobile            # monorepo: always run EAS from the app folder
eas init                  # creates/links the EAS project, writes extra.eas.projectId into app config
```

### 1.3 App config essentials (`app.json` / `app.config.ts`)

```jsonc
{
  "expo": {
    "name": "MyApp",
    "slug": "myapp",
    "version": "1.0.0",                          // marketing version (users see this)
    "runtimeVersion": { "policy": "fingerprint" }, // OTA compatibility is computed from native code
    "updates": { "url": "https://u.expo.dev/<projectId>" },
    "ios": {
      "bundleIdentifier": "com.example.myapp",   // NEVER change after the first store upload
      "usesAppleSignIn": true,                    // declare capabilities the Apple bundle has enabled
      "associatedDomains": ["webcredentials:example.com"], // passkeys / universal links
      "config": { "usesNonExemptEncryption": false }       // skips the export-compliance question
    },
    "android": { "package": "com.example.myapp" }
  }
}
```

Validate it with `npx expo config --type public` (and `--type introspect` to see the final Info.plist and entitlements).

### 1.4 `eas.json`: profiles

```jsonc
{
  "cli": { "version": ">= 16.0.0", "appVersionSource": "remote" },  // build numbers kept on EAS
  "build": {
    "base": {
      "node": "24.x",
      "pnpm": "10.12.4",                         // monorepo: pin the package manager
      "env": { "EXPO_NO_CAPABILITY_SYNC": "1" }  // see Troubleshooting §9.1
    },
    "development": { "extends": "base", "developmentClient": true, "distribution": "internal",
                     "ios": { "simulator": true }, "environment": "development", "channel": "development" },
    "preview":     { "extends": "base", "distribution": "internal", "environment": "preview", "channel": "preview" },
    "staging":     { "extends": "base", "environment": "preview", "channel": "staging", "autoIncrement": true },
    "production":  { "extends": "base", "environment": "production", "channel": "production", "autoIncrement": true }
  },
  "submit": {
    "production": {
      "ios": { "appleTeamId": "XXXXXXXXXX", "ascAppId": "1234567890" },  // numeric App Store Connect Apple ID
      "android": { "track": "internal", "releaseStatus": "draft" }
    },
    "staging": { "extends": "production" }
  }
}
```

Check what a profile resolves to with `eas config --profile staging --platform ios`.

### 1.5 Environment variables (expo.dev → Project → Environment variables, or the CLI)

| Visibility | Use for | Can the app read it? |
| --- | --- | --- |
| **Plain text** | `EXPO_PUBLIC_*` (API URL, app env, publishable keys) | Yes, inlined into the JS bundle |
| **Sensitive** | Values hidden in logs but needed locally | Yes |
| **Secret** | Licence tokens, private keys: only the **build servers** see them | No, and not on your Mac either |

```bash
eas env:create --name EXPO_PUBLIC_API_URL --value https://api.example.com --environment production --visibility plaintext
eas env:create --name SOME_LICENCE_TOKEN --visibility secret --environment development --environment preview --environment production   # prompts for the value
eas env:list --environment preview
```

Notes:
- `env:create` is deprecated in favour of `eas env:set`, but still works.
- **Never put secret values in `eas.json`, app config or the repo.** Anything `EXPO_PUBLIC_*` ships inside the app, so treat it as public.
- Licensed npm packages (HeroUI Pro, Uniwind Pro and similar) need their **CI/CD** licence token as a *secret* EAS variable. Your personal or "Individual" licence stays on your machine.

### 1.6 `.gitignore` before the first build (important in monorepos)

EAS uploads **every file git doesn't ignore** (tracked plus untracked non-ignored). Make sure these are ignored:
- `node_modules/`
- native folders when you use prebuild (`ios/`, `android/`)
- Xcode DerivedData
- agent or tool worktrees (`.claude/worktrees/`)
- test output (`.playwright-mcp/`, `coverage/`)

If `eas build` hangs on **"Compressing project files"**, something huge isn't ignored:

```bash
git status --short | grep '^??'            # untracked files that will be uploaded
du -sh <suspicious-folder>
git check-ignore -v <path>                 # explains why a path is or isn't ignored
```

Immediate local fix without a commit: add the path to `.git/info/exclude`. Permanent fix: add it to `.gitignore`.
An `.easignore` file *replaces* `.gitignore` for uploads entirely, so copy the gitignore rules into it if you use one.

---

## 2. iOS credentials (one time per app)

### 2.1 Who you need on the Apple team

| Task | Minimum Apple role |
| --- | --- |
| Certificates, profiles, push keys (`eas credentials`) | App Manager (with certificate access) or Admin |
| Create the app record in App Store Connect | App Manager / Admin |
| **Create App Store Connect API keys** (needed for automatic TestFlight from CI) | **Account Holder** enables API access once; then **Admin** creates keys. App Managers can't. |
| Upload builds with Apple ID + app-specific password | App Manager |

Check your role: App Store Connect → **Users and Access → People**.
If the app lives under someone else's Apple team, plan an **app transfer** to your own Account Holder account before going public.

### 2.2 App record in App Store Connect

1. **Apps → "+" → New App:** iOS, name, primary language, **bundle ID = the one in app config**, SKU (internal label, can't be changed).
2. Note the numeric **Apple ID** (App Information, for example `6818081943`) and put it in `eas.json` → `submit.production.ios.ascAppId`.
3. **Bundle ID mismatch:** the bundle can be switched in **App Information** only **until the first build is uploaded**. Never delete the app to "fix" it: the bundle ID and often the name become **permanently unusable**.

### 2.3 Generate credentials

```bash
cd apps/mobile
EXPO_NO_CAPABILITY_SYNC=1 eas credentials -p ios
```

- **Profile:** `production` (then repeat for `staging` and the others; they reuse the same certificate).
- **Build Credentials → All: set up all required credentials.** Log in to Apple (Apple ID plus 2FA), then generate the **distribution certificate** and the **provisioning profile**.
- **Push Notifications → Set up your project to use Push Notifications:**
  - Apple allows **only 2 APNs keys per team**, and one key works for every app in the team.
  - At the limit: **Add a new push key → "Generate?" No → upload** your existing `AuthKey_<KEYID>.p8`, with its Key ID and Team ID.
- **App Store Connect: Manage your API Key → Set up … for EAS Submit:**
  - "Generate" works only for Admin / Account Holder sessions. Otherwise you get *"403 … The API key in use does not allow this request"*.
  - In that case an Admin creates the key: **Users and Access → Integrations → App Store Connect API → Team Keys → "+"**, role **App Manager**. You then upload the `.p8` with its **Key ID** and **Issuer ID**.
  - The `.p8` downloads **once**, so store it in a password manager and never commit it.

Device builds for testers (internal distribution):
```bash
eas device:create                                   # register each tester iPhone (UDID via a link)
eas credentials:configure-build -p ios -e preview   # ad-hoc profile that includes those devices
```

## 3. Android credentials (one time)

```bash
eas credentials -p android            # production → generate an upload keystore (EAS stores it)
```

1. **Play Console:** create the app, then upload the **first `.aab` manually** to an internal track. Google requires this before any API upload.
2. **Google Cloud:** create a service account, grant it Play Console access (release manager), and download its JSON.
3. Upload that JSON with `eas credentials -p android` → **Google Service Account**.

---

## 4. Build

```bash
cd apps/mobile
eas build --profile preview    --platform ios       # internal install via QR/link (registered devices)
eas build --profile staging    --platform ios --auto-submit   # build + upload to TestFlight
eas build --profile production --platform all  --auto-submit
eas build:list                                        # history and links
```

- Builds run on Expo's servers, so you can close the terminal once it says *"Build queued"*. Follow it via the printed link.
- `autoIncrement: true` plus `appVersionSource: remote` bumps the **build number** automatically. Bump the **marketing version** (`version`) yourself for each store release.
- Local builds are for debugging only (`eas build --local`, or Xcode). A local Release build pointed at an API:
  ```bash
  cd apps/mobile/ios && EXPO_PUBLIC_API_URL=… xcodebuild -workspace App.xcworkspace -scheme App \
    -configuration Release -destination 'id=<device-udid>' -allowProvisioningUpdates DEVELOPMENT_TEAM=<team> build
  xcrun devicectl device install app --device <udid> <path>/App.app
  ```

## 5. Submit and distribute

### iOS → TestFlight
- `--auto-submit` on the build does it, or run `eas submit -p ios --profile production --latest`.
- **Without an API key:** submit with your **Apple ID + app-specific password**. Create the password at account.apple.com → Sign-In and Security → App-Specific Passwords, and paste it **only into the terminal prompt**.
- **Fallback:** download the `.ipa` and drag it into Apple's **Transporter** app.
- **After upload:** Apple processes it (10–30 minutes). Then go to **TestFlight → Internal Testing → group** (for example "App Internal"), add testers, and testers install through the **TestFlight** app.
- **External testers** need one Beta App Review.

### Android → Play
- `eas submit -p android --profile production --latest` sends it to the `internal` track as a draft.
- Promote it in Play Console when ready.

### Store release (public)
Before the first public release, complete in App Store Connect:
- category and age rating;
- the privacy questionnaire ("App Privacy");
- screenshots, description and keywords;
- a support URL and privacy policy URL;
- a review demo account, if the app needs sign-in.

---

## 6. Over-the-air updates (EAS Update)

```bash
cd apps/mobile
eas update --channel staging    --message "Fix register toggle"     # JS-only fix to staging builds
eas update --channel production --message "Copy fixes"
eas update:list
eas update:republish --group <id> --destination-channel production   # promote a tested update
eas update:rollback                                                  # roll back a bad update
```

- **An update reaches only builds with the same runtime version.** With `fingerprint`, any native change gives a new runtime version, so you need a new build first.
- **Promote, don't rebuild:** test on the `staging` channel, then republish the same update group to `production`.
- **Apple's rules:** OTA can fix bugs and change JS/UI, but **must not change the app's core purpose**. Big features go through review.

---

## 7. CI: EAS Workflows (`apps/mobile/.eas/workflows/*.yml`)

| Workflow | Trigger | Does |
| --- | --- | --- |
| `preview.yml` | pull request | Builds a preview (iOS + Android) and comments QR codes on the PR |
| `staging.yml` | push to `main` | Fingerprint check: native changed → build `staging` + submit to TestFlight; JS only → `eas update --channel staging` |
| `production.yml` | manual (`workflow_dispatch`) | Builds `production` → submits to App Store Connect + Play internal (draft) |

Setup and use:
1. **Link GitHub:** expo.dev → Project settings → **GitHub** → install the Expo GitHub app → connect the repo → **base directory `apps/mobile`**.
2. **Validate:** `eas workflow:validate .eas/workflows/staging.yml`.
3. **Run by hand:** `eas workflow:run .eas/workflows/production.yml`.
4. **Prerequisite:** automatic TestFlight submit from CI needs the **App Store Connect API key** (§2.3). The Apple-ID-plus-password route is interactive only.

---

## 8. Release checklists

**Every JS-only change**
1. Merge to `main`; the workflow publishes OTA to `staging`.
2. Test on a staging build.
3. Run `eas update:republish` to `production`.

**Every native change** (new native dependency, SDK upgrade, app config, permissions)
1. Merge; the workflow builds `staging` and sends it to TestFlight.
2. Testers verify.
3. Bump `version` if this is a store release.
4. Run the production workflow.
5. App Store review, then release.

**Before the first public release**
- **Production values:** API URL and production keys in the EAS **production** environment, and **live** payment keys only there.
- **Apple listing:** privacy answers, age rating, screenshots in each language, review notes and a demo account.
- **Passkeys / universal links:** `/.well-known/apple-app-site-association` and `assetlinks.json` served on the domain.
- **Account ownership:** the app sits under **your own** Apple and Google accounts (transfer it if not).

---

## 9. Troubleshooting (all seen for real)

### 9.1 `Failed to patch capabilities: APPLE_ID_AUTH OFF` … "bundle cannot be deleted"
**Cause:** the Apple bundle has a capability enabled (for example Sign in with Apple) that the app config doesn't declare. EAS tries to turn it off, and Apple refuses because an App Store app uses the bundle.

**Fix:**
- declare the capability (`ios.usesAppleSignIn: true`), or
- prefix local commands with `EXPO_NO_CAPABILITY_SYNC=1`. The `eas.json` `env` value only applies on the build server; the sync runs **locally first**.

### 9.2 `You have already reached the maximum allowed number of team scoped Keys` (push)
**Cause:** Apple's limit of 2 APNs keys per team.

**Fix:** reuse an existing `.p8` (§2.3), or revoke a key **only if no live app uses it**.

### 9.3 `Apple 403 … The API key in use does not allow this request` (generating an API key)
**Cause:** your Apple role can't create App Store Connect API keys.

**Fix:** an Admin or the Account Holder creates the key (§2.1), or you submit with Apple ID + app-specific password.

### 9.4 `eas build` stuck at "Compressing project files"
**Cause:** huge un-ignored folders (worktrees, DerivedData, tool output) are being uploaded.

**Fix:** §1.6.

### 9.5 `Generate updates resources for expo-updates` fails / `Error loading assets JSON from Metro`
**Cause:** the JS bundle failed to build. Read the Metro error above it. Example: `Unable to resolve module isomorphic-webcrypto/src/react-native` from `lib0` (Yjs).

**Fix:**
- shim the module in `metro.config.js` → `resolver.resolveRequest` (return `{ type: "sourceFile", filePath }`);
- or keep web-only code out of the native bundle.

Reproduce locally with `npx expo export --platform ios` before building.

### 9.6 Licensed package resolves to an empty stub in CI (`Can't resolve '<pkg>/css'`)
**Cause:** the package's install script downloads the real build only when its token env var is set, and a pnpm store cached by a token-less run replays the stub.

**Fix:**
- set the token as a **secret** env var (EAS and CI);
- in CI, install with `pnpm install --frozen-lockfile --config.side-effects-cache=false`.

### 9.7 `Cannot find module 'babel-preset-expo'` in a Release build (pnpm)
**Fix:** declare `babel-preset-expo` as a devDependency of the app (pnpm doesn't hoist it).

### 9.8 Build signed but the app won't open on device ("Untrusted Developer")
**Fix:** Settings → General → VPN & Device Management → trust the team. That's for development-signed builds; TestFlight builds don't need it.

### 9.9 `git pull` refuses: "local changes would be overwritten" after a fix landed upstream
**Fix:** compare first: `git diff origin/main -- <file>`. If it's identical, `git checkout -- <file>` (and remove the identical untracked copies), then pull.

---

## 10. Project values: Academorix

| Item | Value |
| --- | --- |
| Expo project | `@academorix/academorix` (run EAS from `apps/mobile`) |
| Bundle ID / Android package | `app.academorix.mobile` |
| Apple team | `X9L33G82W3` (AL ALMIYA AL HURAH GENERAL TRADING L.L.C, a third-party team: plan the transfer) |
| App Store Connect Apple ID | `6818081943` |
| Profiles → EAS environment → channel | development → development; preview / staging → preview → preview / staging; production → production |
| API per environment | local `http://127.0.0.1:4000`, staging `https://staging.api.academorix.com`, production `https://api.academorix.com` |
| Secret EAS variables (names only) | `HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN` (the CI/CD licences) |
| Push key | team key `5N7FA2XD53` (reused; the team is at Apple's 2-key limit) |
| TestFlight internal group | `Academorix Internal` |
| Passkey RP id / associated domain | `academorix.com` → `webcredentials:academorix.com` |
| Repo runbook | `docs/MOBILE-RELEASE.md` in the Academorix repo |

**Daily commands**

```bash
cd ~/Projects/academorix/apps/mobile
eas build --profile staging --platform ios --auto-submit      # new TestFlight build
eas update --channel staging --message "…"                    # JS-only fix to testers
eas workflow:run .eas/workflows/production.yml                # store release
```
