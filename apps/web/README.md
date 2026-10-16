# @academorix/web (the landing)

The public marketing site: Next.js 16 + Sanity, deployed to Cloudflare Workers through OpenNext
(`wrangler.jsonc`, not deployed yet).

```bash
pnpm --filter @academorix/web dev          # http://localhost:3100
pnpm --filter @academorix/web build
pnpm --filter @academorix/web build:cf     # OpenNext build for Cloudflare
```

## Environment

Public values (`NEXT_PUBLIC_*`) are baked in at build time. **Secrets are never in a file or a
build log**: a human sets them (`wrangler secret put <NAME>` for a Worker secret, or the deploy
environment's secret store).

| Variable                                        | Kind   | Purpose                                                                                                                             | Staging / production                                |
| ----------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`                          | public | canonical origin for the sitemap, JSON-LD and OG images                                                                             | `https://academorix.com` (staging: the preview)     |
| `NEXT_PUBLIC_CONSOLE_URL`                       | public | the console origin: "Start free trial" goes to `${…}/sign-up` (a plan card adds `?plan=<id>`), "Sign in" to `${…}/sign-in`. Unset: "Book a demo" fallbacks | `https://console.academorix.com` (staging: its preview) |
| `NEXT_PUBLIC_SANITY_PROJECT_ID` / `_DATASET`    | public | the Sanity project and dataset that hold the site copy                                                                              | defaults are the production project                 |
| `NEXT_PUBLIC_SANITY_STUDIO_URL`                 | public | link to the content studio for editors                                                                                              |                                                     |
| `NEXT_PUBLIC_APP_STORE_URL` / `NEXT_PUBLIC_PLAY_STORE_URL` | public | the mobile app's store listings (https). Unset: the store buttons open `/download`, the TestFlight / Google Play testing sign-up | set by a human once each listing is live |
| `NEXT_PUBLIC_DESKTOP_DOWNLOADS_URL` | public | where `/download` reads the desktop app's installer list (`downloads.json`: every installer with its SHA-256, published by `desktop-release.yml` before a release is promoted, ADR 0023). Unset: the latest GitHub Release of the repository; no list yet means no section | optional (staging: the `desktop-staging` release) |
| `NEXT_PUBLIC_POSTHOG_KEY` / `NEXT_PUBLIC_GA_ID` | public | analytics, loaded only after consent                                                                                                | set by a human                                      |
| `NEXT_PUBLIC_SENTRY_DSN` | public | DSN of the `academorix-web` Sentry project: browser error reports, no personal data (ADR 0017); off when unset | set by a human |
| `NEXT_PUBLIC_APP_ENV` / `NEXT_PUBLIC_APP_VERSION` | public | environment and commit sent with error reports | set by `tools/scripts/deploy-frontends.sh` |
| `SENTRY_AUTH_TOKEN` / `SENTRY_ORG` | CI secret / config | switch on the source-map upload after `build:cf` (`scripts/sentry-sourcemaps.mjs`); absent: no maps are built | Infisical `/ci` |
| `ACADEMORIX_API_URL`                            | server | the Encore origin for public share links (`GET /public/shares/:token`) and the form fallback (`POST /public/marketing/website-leads`: a submission Resend could not send is kept there and its email retried) | the API origin                                      |
| `ACADEMORIX_APP_ENV`                            | server | `staging` / `production`: the demo-share fallback is off — without an API origin every share resolves to nothing, never a demo card | `staging` / `production`                            |
| `LEADS_TO` / `LEADS_FROM`                       | server | team inbox and verified sender for the demo / waitlist forms                                                                        | `hello@academorix.com` / a verified sender          |
| `ResendApiKey`                                  | secret | sends the form emails; without it (or when Resend fails) a submission goes to the backend fallback, and fails only if that is unreachable too | Worker secret, set by a human                       |
| `SANITY_API_READ_TOKEN`                         | secret | Viewer token for draft mode                                                                                                         | Worker secret                                       |
| `SANITY_REVALIDATE_SECRET`                      | secret | shared secret of the Sanity webhook that calls `/api/revalidate`                                                                    | Worker secret                                       |
| `SANITY_DISABLED=1`                             | build  | skip Sanity and serve the local TS content (tests, offline builds)                                                                  | unset                                               |

The console's own settings are in `apps/console/README.md`; the mobile app's in
`apps/mobile/README.md`.
