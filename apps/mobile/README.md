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
| `staging`               | `https://staging-academorix-xt52.encr.app` (later `staging.api.academorix.com`) | `staging` / `preview` |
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
configuration error screen (`app/_layout.tsx`).

## Module flags ("Coming soon")

`MODULE_FLAGS` in `@academorix/api` (`packages/api/src/flags.ts`) is the one coded list of product
modules; `pilot: true` ones are on in staging and production, and development shows everything.
Mobile routes map to modules in `lib/modules.ts`. A module that is off:

- has no entry (the coach Plans tab is hidden; buttons that lead to it are not rendered);
- shows the "Coming soon" screen (`app/coming-soon.tsx`) if reached anyway (a deep link, a push).

Force one on or off without a code change: `EXPO_PUBLIC_MODULES_ON=studio`,
`EXPO_PUBLIC_MODULES_OFF=athletes` (comma lists of module keys; `off` wins).

## Environment (build time, none secret)

| Variable                                  | Purpose                                                                              | Staging / production                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------- |
| `EXPO_PUBLIC_APP_ENV`                     | `development` (default), `staging` or `production`: strict, pilot modules            | set in `eas.json`                           |
| `EXPO_PUBLIC_API_URL`                     | Encore API origin (development default: `http://localhost:4000`)                     | set in `eas.json` (required)                |
| `EXPO_PUBLIC_API_SERVICES`                | optional: which mapped services go over http                                         |                                             |
| `EXPO_PUBLIC_MODULES_ON` / `_MODULES_OFF` | optional: module keys to force on / off                                              |                                             |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`      | Stripe **test** publishable key (`pk_test_…`, a public value; live keys are refused) | an EAS environment variable, set by a human |
| `EXPO_PUBLIC_POSTHOG_KEY`                 | product analytics (only after consent)                                               | set by a human                              |

`eas.json`: the `staging` (alias of `preview`) profile is **staging** and `production` is
production; each sets `EXPO_PUBLIC_APP_ENV` and its `EXPO_PUBLIC_API_URL` (public origins, not
secrets).

The API's CORS list and Better Auth's trusted origins are for browsers; the app talks to the API
with a bearer token, so they don't apply here.

## Card payments (Stripe test mode)

`lib/stripe.ts` decides the state from the build:

| State        | When                                                            | Behaviour                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ready`      | `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_…`                  | **Pay** (`app/pay-split.tsx`, also `app/pay/[invoiceId].tsx`): Face ID, then `payWithSplit`; the card part with no saved card opens Stripe's PaymentSheet with the returned `paymentIntent.clientSecret`, and the signed webhook settles the invoice. **Add a card**: `createCardSetup`, then the SetupIntent PaymentSheet, then the card list refreshes. |
| `not_set_up` | no usable key                                                   | "Card payments aren't set up" note; wallet credit still works; nothing fakes a card.                                                                                                                                                                                                                                                                      |

Until Stripe Connect is approved, the pilot's main payment path is the academy recording a bank
transfer or cash payment against the invoice in the console (Finance › Invoices).
