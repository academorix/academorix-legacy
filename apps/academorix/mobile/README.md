# @academorix/mobile

The family / coach / athlete app: Expo SDK 57, expo-router, HeroUI Native + Uniwind.

```bash
pnpm --filter @academorix/mobile start        # Metro (the dev client)
pnpm --filter @academorix/mobile typecheck
pnpm --filter @academorix/mobile lint
pnpm --filter @academorix/mobile test
```

## Environments

The app only ever talks to the Encore API — there is no fixture or demo mode. The environment
(`EXPO_PUBLIC_APP_ENV`) picks the API origin (`EXPO_PUBLIC_API_URL`):

| Environment             | API origin                                                                    | EAS profile              |
| ----------------------- | ----------------------------------------------------------------------------- | ------------------------ |
| `development` (default) | `EXPO_PUBLIC_API_URL`, or the local Encore API `http://localhost:4000`        | `development`            |
| `staging`               | `https://staging.api.academorix.com`                                          | `preview` / `staging`    |
| `production`            | `https://api.academorix.com`                                                  | `production`             |

`localhost` works in the iOS simulator. On a device use the machine's LAN address
(`EXPO_PUBLIC_API_URL=http://192.168.1.20:4000`); the Android emulator reaches the host at
`http://10.0.2.2:4000`.

Locally: `cd services && encore run`, then `curl -X POST http://localhost:4000/dev/seed` once.
In development the sign-in screen lists the dev seed's accounts (the backend's local-only
`GET /dev/demo-accounts`); tapping one fills in its email, and you sign in with its password
(the seed's `ACADEMORIX_DEMO_PASSWORD`, from your shell — never in the repo).

A method without an endpoint (or of a switched-off service, like the person registry) fails with
a "not available" error. A staging / production build without `EXPO_PUBLIC_API_URL` shows a
configuration error screen (`src/app/_layout.tsx`).

## Module flags ("Coming soon")

`MODULE_FLAGS` in `@academorix/api` (`packages/academorix/api/src/core/flags.ts`) is the one coded list of product
modules; `pilot: true` ones are on in staging and production, and development shows everything.
Mobile routes map to modules in `src/functions/modules.function.ts`. A module that is off:

- has no entry (the coach Plans tab is hidden; buttons that lead to it are not rendered);
- shows the "Coming soon" screen (`src/app/coming-soon.tsx`) if reached anyway (a deep link, a push).

Force one on or off without a code change: `EXPO_PUBLIC_MODULES_ON=studio`,
`EXPO_PUBLIC_MODULES_OFF=athletes` (comma lists of module keys; `off` wins).

## Environment (build time, none secret)

| Variable                                  | Purpose                                                                              | Staging / production                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------- |
| `EXPO_PUBLIC_APP_ENV`                     | `development` (default), `staging` or `production`: strict, pilot modules            | an EAS environment variable                 |
| `EXPO_PUBLIC_API_URL`                     | Encore API origin (development default: `http://localhost:4000`)                     | an EAS environment variable (required)      |
| `EXPO_PUBLIC_API_SERVICES`                | optional: which mapped services go over http                                         |                                             |
| `EXPO_PUBLIC_MODULES_ON` / `_MODULES_OFF` | optional: module keys to force on / off                                              |                                             |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`      | Stripe **test** publishable key (`pk_test_…`, a public value; live keys are refused) | an EAS environment variable, set by a human |
| `EXPO_PUBLIC_POSTHOG_KEY`                 | product analytics (only after consent)                                               | set by a human                              |

Build-time values live in **EAS environment variables** (`development`, `preview`, `production`),
not in `eas.json`; each build profile names its environment. `preview` (internal) and `staging`
(TestFlight) both use the `preview` environment (staging API); `production` uses `production`.
Profiles, workflows, OTA channels and the release runbook:
[`apps/academorix/docs/src/internal/runbooks/mobile-release.md`](../docs/src/internal/runbooks/mobile-release.md).

The API's CORS list and Better Auth's trusted origins are for browsers; the app talks to the API
with a bearer token, so they don't apply here.

## Desk hardware (receipt printer, cash drawer, card terminal)

The desk's receipt printer (Epson and Star over TCP, Sunmi and PAX built-in) and cash drawer are reached only through
`useDeskPeripherals()` (`src/hooks/use-desk-peripherals.ts`), the ports of `@academorix/peripherals` built by the desk
hardware home [`peripherals/`](peripherals/README.md) over the local Expo modules `modules/receipt-printer` and
`modules/cash-drawer` (ACA-2792). Every device is off until the academy's Ops switch and this device's setting are
both on. Vendor SDKs are linked only by the `development-printer` EAS profile (`ACADEMORIX_DESK_PRINTER_VENDORS`,
`ACADEMORIX_DESK_DRAWER_VENDORS`); every other build compiles the modules alone. Not certified on a device.

The card terminal (wave h5: Stripe Terminal, a Bluetooth reader or Tap to Pay on the phone) is the local module
`modules/card-terminal` behind the `CardTerminal` and `CardPayment` ports; its connection tokens, reader location and
card-present payment come from commerce (`services/pay/commerce/src/modules/commerce/actions/terminal.ts`) through the api hooks, and the card
stays inside Stripe Terminal. **Off**: the academy's Ops switch `peripherals.cardTerminal` is off everywhere, and
commerce refuses while Stripe does not offer Terminal in the academy's Stripe account country, which today excludes the
UAE and Qatar (checked 29 Nov 2026). Stripe Terminal is linked only by the `development-card-terminal` EAS profile
(`ACADEMORIX_DESK_CARD_TERMINAL=1`, `ACADEMORIX_TAP_TO_PAY=1` for the Tap to Pay on iPhone entitlement); every other
build compiles the module's off half. The desk's "Take payment" offers Tap to Pay only on the server's word.

## Release build on a physical iPhone (staging)

A Release build embeds the JS bundle, so it runs without Metro and talks to staging. The values
are the `preview` EAS environment's (`eas env:list preview`) — one source.

**Local (no EAS cloud).** From `apps/academorix/mobile`, with the iPhone connected (USB or same-network
pairing) and trusted:

```bash
xcrun devicectl list devices                   # the iPhone's UDID (or use its name)

EXPO_PUBLIC_APP_ENV=staging \
EXPO_PUBLIC_API_URL=https://staging.api.academorix.com \
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY="$(eas env:get preview --variable-name EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY --format short | cut -d= -f2-)" \
npx expo run:ios --configuration Release --device <udid>
```

- `--configuration Release` builds, signs, installs and launches; it starts no Metro and the
  phone doesn't need the Mac afterwards.
- `EXPO_PUBLIC_*` are inlined when Xcode's "Bundle React Native code and images" phase runs, which
  inherits this shell's environment — set them on the same command line. A build without
  `EXPO_PUBLIC_API_URL` opens on "This app isn't configured" (`src/functions/config.function.ts`), which is the quick
  check that the variables reached the bundle.
- `ios/` is generated and gitignored. `expo run:ios` reuses it when present (run
  `npx expo prebuild -p ios` first if it's missing). Device signing uses the team set in the
  generated Xcode project (`DEVELOPMENT_TEAM`, Academorix team `X9L33G82W3`); it isn't committed,
  so set it again in Xcode › Signing & Capabilities after a clean prebuild.
- The binary has no EAS Update channel, so expo-updates finds no update and runs the embedded
  bundle.
- PostHog stays off unless `EXPO_PUBLIC_POSTHOG_KEY` is also exported (EAS supplies it from the
  `preview` environment).

**EAS (cloud), internal distribution.** The same `preview` profile, signed with an ad-hoc
profile that includes the registered devices:

```bash
eas device:create                              # once per new iPhone (registers its UDID)
eas build --profile preview --platform ios     # install from the build page / QR code
```

`staging` is the store build of the same configuration (staging API), sent to TestFlight by the
`staging` EAS Workflow, which is started by hand (`workflow_dispatch` only; it does not run on a push
to `main`) — see [`apps/academorix/docs/src/internal/runbooks/mobile-release.md`](../docs/src/internal/runbooks/mobile-release.md).

## Cloud simulators (EAS, Expo Starter)

`.eas/workflows/simulators.yml` opens the app on a cloud **iPhone simulator** and an **Android
emulator** and runs the Maestro flows in `__tests__/maestro/simulators/`: the sign-in smoke (the
family demo persona signs in, Home shows, signs out), then screenshots of every family tab in
English and Arabic × light and dark (`sim-shots/<lang>-<theme>-NN-<tab>.png`, uploaded as the
run's `ios-screenshots` / `android-screenshots` artifacts).

- **When:** after each preview build (`preview.yml` calls it with its Android APK; the iPhone gets a
  simulator build of the same commit), weekly on Monday at 01:30 GMT (schedules run only on the
  default branch; there is no nightly run), or by hand. Never on a push or a pull request.
- **Builds:** the `e2e` profile (iOS simulator, Android APK, staging API). A build of the same
  app version (the runtime version) is repacked with the new JavaScript; a version bump builds again.
- **Accounts:** the demo academy's seeded family account only. The EAS `preview` environment holds
  `MAESTRO_EMAIL_SARA` and `MAESTRO_DEMO_PASSWORD` as secret variables, set by a human (the same
  ones `e2e.yml` uses). No value is ever written in a flow or a workflow.
- **Caps and cost:** the Starter plan gives 60 free simulator minutes a month, then USD 0.10 a
  minute, 115-minute sessions and 2 concurrent macOS jobs. One run at a time (a newer run waits);
  each run uses at most one macOS job at once; each session is shut down after 60 minutes by a
  watchdog; each session prints `[simulators] <platform> session: N min` in its "Minutes used"
  step. The run's last job, "Estimated minutes and cost", prints `[simulators] estimated run: N min`
  (the sessions' minutes added up, an upper bound) and `estimated cost: up to USD …` (minutes ×
  USD 0.10; the first 60 minutes a month are free and a run can't see the month's usage, so the
  real cost may be lower). It and the two session clocks run on the default Linux runner.
- **Cost estimate:** about **20 to 40 minutes a run** (two sessions). The weekly run alone is 4 or 5
  runs, about 80 to 200 minutes a month: roughly USD 2 to 14 over the free 60. Each preview build
  adds a run (about USD 2 to 4 once the free minutes are used). Check the Expo usage page after
  the first runs. `scripts/functions/simulators-workflow.function.mjs` (its unit test) refuses a per-change
  trigger, a schedule that is not one weekly cron, a cap at or over 115 minutes, a missing minute
  log or a run without the end-of-run estimate.

```bash
# in apps/academorix/mobile (each run uses paid minutes)
npx eas-cli workflow:validate .eas/workflows/simulators.yml
npx eas-cli workflow:run .eas/workflows/simulators.yml
# the same flows on your own simulator with an e2e build installed (never the shared dev one):
maestro --device <udid> test -e EMAIL_SARA=… -e DEMO_PASSWORD=… __tests__/maestro/simulators
```

## Card payments (Stripe test mode)

`src/functions/stripe.function.ts` decides the state from the build:

| State        | When                                                            | Behaviour                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ready`      | `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_…`                  | **Pay** (`src/app/pay-split.tsx`, also `src/app/pay/[invoiceId].tsx`): Face ID, then `payWithSplit`; the card part with no saved card opens Stripe's PaymentSheet with the returned `paymentIntent.clientSecret`, and the signed webhook settles the invoice. **Add a card**: `createCardSetup`, then the SetupIntent PaymentSheet, then the card list refreshes. |
| `not_set_up` | no usable key                                                   | "Card payments aren't set up" note; wallet credit still works; nothing fakes a card.                                                                                                                                                                                                                                                                      |

Until Stripe Connect is approved, the pilot's main payment path is the academy recording a bank
transfer or cash payment against the invoice in the console (Finance › Invoices).
