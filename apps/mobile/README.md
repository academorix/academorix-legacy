# @academorix/mobile

The family / coach / athlete app: Expo SDK 57, expo-router, HeroUI Native + Uniwind.

```bash
pnpm --filter @academorix/mobile start        # Metro (the dev client)
pnpm --filter @academorix/mobile typecheck
pnpm --filter @academorix/mobile lint
pnpm --filter @academorix/mobile test
```

## Run modes

| Mode                     | How                                                                                       | What answers                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| fixture (default)        | nothing to set                                                                            | the in-memory fixture adapter (Elite Sports Academy demo, `signInDemo` by email). Data resets on every launch.                                         |
| http (development)       | `EXPO_PUBLIC_API_MODE=http EXPO_PUBLIC_API_URL=http://localhost:4000`                     | the Encore backend for mapped services (Better Auth bearer token in SecureStore); unmapped methods still run on a fixture as the same person.          |
| **staging / production** | `EXPO_PUBLIC_APP_ENV=staging` or `production` (+ `EXPO_PUBLIC_API_MODE=http` and the URL) | the Encore backend only. **Never demo data**: a method without an endpoint fails with a "not available yet" error, and the fixture code isn't bundled. |

`localhost` works in the iOS simulator. On a device use the machine's LAN address
(`http://192.168.1.20:4000`).

## No demo data in staging / production

`lib/api.ts`, `lib/identity.ts` and `lib/live.ts` only `require("./fixtures")` behind literal
`process.env.EXPO_PUBLIC_APP_ENV` checks. Metro inlines the variable and folds the dead branch away
before it collects dependencies, so a staging or production bundle contains none of the demo world.
The http client is `strict` (`createHttpClient({ strict: true })`).

A build with `EXPO_PUBLIC_APP_ENV=staging|production` but no `EXPO_PUBLIC_API_MODE=http` /
`EXPO_PUBLIC_API_URL` shows a configuration error screen (`app/_layout.tsx`), not the demo.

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
| `EXPO_PUBLIC_APP_ENV`                     | `development` (default), `staging` or `production`: strict, pilot modules            | set in `eas.json` (preview / production)    |
| `EXPO_PUBLIC_API_MODE`                    | `fixture` (default in development) or `http`                                         | `http` (set in `eas.json`)                  |
| `EXPO_PUBLIC_API_URL`                     | Encore API origin                                                                    | an EAS environment variable (required)      |
| `EXPO_PUBLIC_API_SERVICES`                | optional: which mapped services go over http                                         |                                             |
| `EXPO_PUBLIC_MODULES_ON` / `_MODULES_OFF` | optional: module keys to force on / off                                              |                                             |
| `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`      | Stripe **test** publishable key (`pk_test_…`, a public value; live keys are refused) | an EAS environment variable, set by a human |
| `EXPO_PUBLIC_POSTHOG_KEY`                 | product analytics (only after consent)                                               | set by a human                              |

`eas.json`: the `preview` profile is **staging** (`EXPO_PUBLIC_APP_ENV=staging`) and `production` is
production. The API origin is not in the file: set `EXPO_PUBLIC_API_URL` in the matching EAS
environment (`eas env:create --environment preview` / `production`), for example the Encore Cloud
staging URL. A human does that; none of these values is a secret.

The API's CORS list and Better Auth's trusted origins are for browsers; the app talks to the API
with a bearer token, so they don't apply here.

## Card payments (Stripe test mode)

`lib/stripe.ts` decides the state from the build:

| State        | When                                                            | Behaviour                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ready`      | live backend and `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_…` | **Pay** (`app/pay-split.tsx`, also `app/pay/[invoiceId].tsx`): Face ID, then `payWithSplit`; the card part with no saved card opens Stripe's PaymentSheet with the returned `paymentIntent.clientSecret`, and the signed webhook settles the invoice. **Add a card**: `createCardSetup`, then the SetupIntent PaymentSheet, then the card list refreshes. |
| `not_set_up` | live backend, no usable key                                     | "Card payments aren't set up" note; wallet credit still works; nothing fakes a card.                                                                                                                                                                                                                                                                      |
| `demo`       | fixture mode                                                    | the existing demo screens.                                                                                                                                                                                                                                                                                                                                |

Until Stripe Connect is approved, the pilot's main payment path is the academy recording a bank
transfer or cash payment against the invoice in the console (Finance › Invoices).
