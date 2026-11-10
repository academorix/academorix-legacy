# @academorix/analytics

Product analytics for the console, the web landing and the mobile app, with no child personal data.
It holds a typed event catalog (`defineEvents`, with a property allowlist), `track()`, a consent state
machine (necessary / analytics / replay), the redaction that runs before anything leaves the device,
replay rules, `<Trackable>` for web and native, and provider adapters: PostHog (web and React Native),
GA4 (landing only) and a console debug adapter. The package holds no keys. Each app reads its own
environment variable name and falls back to the debug adapter when it is unset.

## Public surface

| Entry                           | What it gives                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `@academorix/analytics`         | `defineEvents`, `p`, `mergeCatalogs`, `AnalyticsRegister` (the product registers its catalog type; here `@academorix/definitions`), `createAnalytics`, consent store and reducer, `sanitizeProps`, `normalizePath`, `scrubLabel`, replay config, `debugAdapter` |
| `@academorix/analytics/react`   | `AnalyticsProvider`, `useTrack`, `useTrackPage` / `useTrackScreen`, `useConsent`                              |
| `@academorix/analytics/web`     | `<Trackable>`, `<ConsentBanner>`, PostHog web adapter, GA4 adapter (landing)                                  |
| `@academorix/analytics/native`  | `<Trackable>` and the PostHog React Native seam                                                                |

## Test

```bash
pnpm --filter @academorix/analytics test
```

The tests cover the catalog, redaction and the consent machine. Adapters are exercised through the
debug adapter, so the tests need no network.
