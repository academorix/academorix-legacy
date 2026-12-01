# 0002 — Alternate app icons: `expo-alternate-app-icons`

- Status: Proposed (becomes Accepted when spec 057 task V.2 passes on SDK 57 device builds)
- Date: 2026-10-11
- Deciders: the owner (scope request 2026-10-11); Claude (library choice)
- Refines: `apps/academorix/docs/src/internal/specs/057-app-icons-branding-persona-settings/brief.md` §3

## Context

Spec 057 lets a member pick one of a few app icons, with the academy's choice as the default.
The app runs **Expo SDK 57** (`expo ~57.0.25`, React Native 0.86) with CNG (`app.json` +
`app.config.ts`, no checked-in `ios/` or `android/`). Neither platform lets an app download an
icon at run time:

- **iOS** ships every alternate icon in the binary (`CFBundleAlternateIcons`) and switches with
  `setAlternateIconName`. That call always shows the system alert "You have changed the icon for
  Academorix". No public API suppresses it. iOS 18 adds dark and tinted appearances per icon.
- **Android** has no alternate-icon API. The pattern is one `<activity-alias>` per icon in the
  manifest; the app enables one alias and disables the others.

Candidates checked on npm on 2026-10-11:

| Package | Latest | Published | Expo peer | Notes |
| --- | --- | --- | --- | --- |
| `expo-alternate-app-icons` (pchalupa) | 8.0.0 | 2026-02-25 | `>=53` | config plugin; iOS light / dark / tinted per icon; Android adaptive icon via activity-alias; `supportsAlternateIcons`, `setAlternateAppIcon`, `getAppIconName`, `resetAppIcon` |
| `@howincodes/expo-dynamic-app-icon` | 3.0.2 | 2026-04-03 | `>=53` | fork of the older `expo-dynamic-app-icon`; smaller user base |
| `expo-app-icon` (Daniel-Griffiths) | 1.6.0 | 2026-09-07 | `^52 … ^56` | its peer range **excludes SDK 57** |
| `expo-dynamic-app-icon` (outsung) | 1.2.0 | 2023-07-19 | `>=49` | unmaintained |

## Decision

1. Use **`expo-alternate-app-icons` 8.x**. It is the most used maintained option. It models the
   iOS 18 light / dark / tinted set per icon and generates the Android activity-aliases from
   one config-plugin entry. Its peer range (`expo >=53`) admits SDK 57, but no release notes
   name SDK 57. Task V.2 therefore proves it on an SDK 57 prebuild and on device builds (iOS 18+
   and Android 13+) before this ADR moves to Accepted. Pin the exact version in the catalog.
2. **One wrapper, one caller.** `apps/mobile/lib/app-icon.ts` is the only module that imports the
   library, the same way `push-primer` is the only caller of the notification prompt. A unit
   test enforces this.
3. **The primary icon** uses the `app.json` `ios.icon` appearance variants
   (`{ light, dark, tinted }`) for iOS 18. Android keeps `adaptiveIcon` with the
   `monochromeImage` it already has (Android 13 themed icons).
4. **Never switch silently.** The icon changes only after a member taps a variant. When the
   academy default changes, the app offers it in an in-app sheet and applies nothing until the
   member says yes (brief §3.4). This keeps the iOS alert tied to a deliberate action.

## Consequences

- Every variant is in every binary. Adding or removing one needs a store build, not an OTA
  update. The variant list is a closed, coded set (`APP_ICON_VARIANTS`); the settings key only
  stores a variant id.
- Academy logos cannot be app icons. That would mean one binary per academy, logo rights under
  App Review 5.2, and a bigger binary. Academy-branded variants are a fixed set of colourways
  (brief §3.2). A true white-label app is a separate product decision.
- Android: switching aliases can remove pinned home-screen shortcuts, and on some launchers the
  app closes. The switch therefore runs when the app goes to the background, and the picker
  says so.
- If V.2 fails on SDK 57: fall back to `@howincodes/expo-dynamic-app-icon`, or to a small local
  Expo module in `apps/mobile/modules/` (the folder already exists). Record the outcome here.

## Revival trigger

Revisit if Expo ships a first-party alternate-icon API, if the package stops supporting the
current SDK within one SDK cycle, or if the owner commissions white-label builds.
