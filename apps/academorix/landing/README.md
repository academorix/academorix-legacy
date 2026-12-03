# @academorix/landing (the landing)

The public marketing site: Next.js 16 + Sanity, deployed to Cloudflare Workers through OpenNext
(`wrangler.jsonc`).

**Status.** The Worker is `academorix-web` (`academorix.com`, `www.academorix.com`); `wrangler.jsonc` also declares
`staging` (`staging.academorix.com`), `staging-aws` (`academorix.online`) and `dev` (`academorix-web-dev` on
workers.dev). Deploys run from CI: `.github/workflows/frontends.yml` calls `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh`
(staging on a push to `main`, dev on a green push to `integrate/launch`, production through the `production` GitHub
environment after the owner's approval; `previews.yml` per pull request). Deploy is the build lane's: nobody else
runs it or starts the workflow. Which URL shows what: `apps/academorix/docs/src/internal/runbooks/staging.md`, `apps/academorix/docs/src/internal/runbooks/review-loop.md`.

**Agents and contributors: read [`AGENTS.md`](AGENTS.md) first** (the rules, the tests and gates, how to regenerate
frames, dictionaries and add-on pages). How a page is built and the owner's page rules are in
[`src/components/land/README.md`](src/components/land/README.md); the UI standard is `apps/academorix/docs/src/internal/standards/ui.md`. The decisions
behind the architecture are ADRs 0067 (architecture and delivery), 0068 (fifteen languages), 0069 (generated live-shot
frames) and 0070 (website control from Ops).

```bash
pnpm --filter @academorix/landing dev          # the Next dev server (on the build box use the lane's port range, `lane ports`)
pnpm --filter @academorix/landing build
pnpm --filter @academorix/landing build:cf     # OpenNext build for Cloudflare
pnpm --filter @academorix/landing smoke:cf     # run that build under local workerd and fetch a few pages
pnpm --filter @academorix/landing typecheck    # tsc --noEmit
pnpm --filter @academorix/landing test         # node tests in scripts/*.test.mjs (two chains; the second runs through scripts/run-node-tests.mjs)
pnpm --filter @academorix/landing lint         # oxlint, check-cursors, check-rtl, check-illustrations, check-states, check-words, check-pickers
```

## Layout

The directory map (routes, kit, shell, sections, content, prices, live shots, website endpoints, locales, styles,
dictionaries, scripts) is the "Structure" section of [`AGENTS.md`](AGENTS.md).

`smoke:cf` (after `build:cf`) starts the built Worker with `wrangler dev` on a free local port,
fetches `/`, `/pricing`, `/ar`, two on-demand languages (`/hi`, `/ur/pricing`) and a dictionary asset
(`/i18n/de.json`), `/robots.txt`, `/sitemap.xml`, `/llms.txt` and a missing page, and fails when one does not
answer as expected. It needs no network and deploys nothing;
`packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` runs it between the build and the deploy. It exists because a
bundle can build cleanly and still answer 500 on every page (`next` 16.4.1 with
`@opennextjs/cloudflare` 1.20.11 did: keep the two on versions OpenNext supports together — its
peer range names the minimum `next`). Local D1 errors about a missing `revalidations` table in
its log are expected: the tag cache table is created by the real deploy.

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
| `NEXT_PUBLIC_DESKTOP_MAC_URL` / `NEXT_PUBLIC_DESKTOP_WINDOWS_URL` | public | a fixed installer URL (https) for `/download`'s Mac and Windows buttons. Unset: the stable addresses on our download host (`DOWNLOADS_URL` in `src/functions/marketing/site.function.ts`: `/mac/Academorix.dmg`, `/windows/Academorix-setup.exe`), once `/release.json` there lists a production release (`desktop-release.yml` publishes it); until then the button says "Coming soon" and offers the email sign-up | optional; set by a human only if installers are served from a fixed address |
| `NEXT_PUBLIC_TESTFLIGHT_URL` / `NEXT_PUBLIC_PLAY_TESTING_URL` | public | the public beta links (TestFlight public link, Google Play testing opt-in, https) used by the store buttons and `/app` while a listing is unset | set by a human when each public beta opens |
| `NEXT_PUBLIC_POSTHOG_KEY` / `NEXT_PUBLIC_GA_ID` | public | analytics, loaded only after consent                                                                                                | set by a human                                      |
| `NEXT_PUBLIC_META_PIXEL_ID` / `NEXT_PUBLIC_GOOGLE_ADS_ID` + `NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL` / `NEXT_PUBLIC_SNAP_PIXEL_ID` / `NEXT_PUBLIC_TIKTOK_PIXEL_ID` / `NEXT_PUBLIC_LINKEDIN_PARTNER_ID` (+ `NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID`, the Campaign Manager conversion for the sign-up CTA) | public | ad conversion pixels (a sign-up CTA click), loaded only after the "Advertising" consent; set any and the banner offers that toggle. No Google Tag Manager, on purpose: a container lets anyone add a tag past the consent and PII rules | set by a human |
| `NEXT_PUBLIC_COOKIE_DOMAIN` | public | the parent domain of the shared `amx_ad` / `amx_gclid` cookies (row 20.16): the visitor's Advertising yes and the Google Ads click id, written only after that yes and cleared on no, so the console's sign-up can forward the ad attribution and fire its pixel with the server's event id. Unset: host-only cookies the console cannot read (no attribution) | `.academorix.com` |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` / `NEXT_PUBLIC_BING_SITE_VERIFICATION` | public | optional ownership tags for Google Search Console (`google-site-verification`) and Bing Webmaster Tools (`msvalidate.01`), rendered in every page's `<head>` (`src/functions/marketing/verification.function.ts`). Unset: no tag. Not needed when the domain is verified by DNS TXT | the string each tool shows, set by a human (production only) |
| `NEXT_PUBLIC_SENTRY_DSN` / `NEXT_PUBLIC_APP_ENV` / `NEXT_PUBLIC_APP_VERSION` | public | browser error reporting with no personal data (`src/functions/error-reporting.function.ts`); unset DSN: nothing is sent. `NEXT_PUBLIC_APP_ENV` names the Sentry environment, `NEXT_PUBLIC_APP_VERSION` the release | the `academorix-web` project DSN (Sentry EU org); `staging` / `production`; a version or commit sha |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`            | public | Stripe publishable key for the hosted invoice pay page `/pay/<token>` (row 2.59; the Payment Element runs on the academy's connected account). Unset: the page shows the amount and "card payments aren't set up" | set by a human (`pk_test_…` on staging) |
| `ACADEMORIX_API_URL`                            | server | the Encore origin for the public website endpoints (`/website/public/*`: prices, promotions, status chips, providers, redirects; `lib/website`, cached 60 s; unset: the code price book is drawn), public share links (`POST /public/shares/view`, the token in the body), where academy data is served from now (`GET /platform/residency`, read by /trust at request time, ISR five minutes; unset or unreachable: the always-true "one location at a time" words, ACA-3137) and the form fallback (`POST /public/marketing/website-leads`: a submission Resend could not send is kept there and its email retried) | the API origin                                      |
| `ACADEMORIX_APP_ENV`                            | server | `staging` / `production`: the demo-share fallback is off — without an API origin every share resolves to nothing, never a demo card | `staging` / `production`                            |
| `CRM_HANDOFF`                                   | server | `on`: after emailing a demo / DPA lead, hand it to the API (`emailed: true`, with the edge proof) for the Twenty CRM (`marketing.crm.twenty`). `off` (or anything else that is set): nothing extra is sent. Unset or empty: read from `ACADEMORIX_APP_ENV`, never from a region: ON in `production` (the owner's rule: every feature is on from day 1) and off in staging and development. It needs `EDGE_WORKER_SHARED_SECRET` set (the API drops a hand-off without the proof) and the platform flag `marketing.crm.twenty` with Twenty's keys (the owner's) before a lead reaches the CRM; that flag stays off by default in every environment | unset: on in production, off elsewhere (Infisical `/ci`, per environment) |
| `LEADS_TO` / `LEADS_FROM`                       | server | team inbox and verified sender for the demo / waitlist forms                                                                        | `hello@academorix.com` / a verified sender          |
| `LEADS_REPLY_TO`                                | server | where a visitor's reply to the form acknowledgement (NL2, `src/functions/forms/acknowledge.function.ts`) goes; unset: `LEADS_TO` | a monitored inbox, e.g. `hello@academorix.com` |
| `ResendApiKey`                                  | secret | sends the form emails; without it (or when Resend fails) a submission goes to the backend fallback, and fails only if that is unreachable too | Worker secret, set by a human                       |
| `SANITY_API_READ_TOKEN`                         | secret | Viewer token for draft mode                                                                                                         | Worker secret                                       |
| `SANITY_REVALIDATE_SECRET`                      | secret | shared secret of the Sanity webhook that calls `/api/revalidate`                                                                    | Worker secret                                       |
| `SANITY_DISABLED=1`                             | build  | skip Sanity and serve the local TS snapshot (tests, offline builds). Otherwise Sanity is the only source: an outage fails the build| unset                                               |

The console's own settings are in `apps/academorix/console/README.md`; the mobile app's in
`apps/academorix/mobile/README.md`.
