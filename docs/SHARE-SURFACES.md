# Share-surface inventory (backlog 11.1)

Every URL a person can paste into WhatsApp, iMessage, Telegram, Slack or an email, and what a crawler
or chat app may learn from it without signing in. Built from the code on 2026-10-15; the cited path is
the source of truth. Later items build on this table: 11.3 (OG factory), 11.6 (universal links),
11.7 (short links + QR), 11.8 (preview matrix), 11.9 (console meta).

**Preview rule (11.2):** an unauthenticated fetch of a link that targets one person (invite, pay, sign,
reset, magic) shows the brand card only: generic title, no child name, amount or document title,
`noindex`. Only `/s/<token>` carries personal content, because the owner chose to share it.

Hosts: web = `academorix.com` (Next.js on Workers, `apps/web`), console = `console.academorix.com`
(Vite SPA, static shell, `apps/console/index.html`), api = `api.academorix.com` (Encore).

## Public marketing (indexable)

| Surface                   | URL                                                                                                                                    | Audience       | Preview may show                                    | Source                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------------------------------------------------- | -------------------------------------- |
| Landing + marketing pages | `/`, `/{ar,ru}/…` (features, pricing, solutions, sports, safety, trust, ai, about, careers, contact, demo, families, legal, resources) | anyone, search | page title, description, per-page `opengraph-image` | `apps/web/app/[locale]/*`              |
| Sitemap, robots           | `/sitemap.xml`, `/robots.txt`                                                                                                          | crawlers       | n/a                                                 | `apps/web/app/sitemap.ts`, `robots.ts` |
| App download              | `/download`                                                                                                                            | prospects      | brand card, store badges                            | `apps/web/app/[locale]/download`       |
| App store listings        | `NEXT_PUBLIC_APP_STORE_URL`, `NEXT_PUBLIC_PLAY_STORE_URL`                                                                              | anyone         | whatever the store shows (11.16)                    | `apps/web/lib/marketing/site.ts`       |
| Status page               | `status.academorix.com`                                                                                                                | anyone         | provider's                                          | `site.ts` `STATUS_URL`                 |

## Academy websites (indexable unless the academy turns it off)

Host: `<slug>.academorix.com` or the academy's verified custom domain (Next.js on Workers,
`apps/sites`, ADR-0021). Everything on it is the published `SiteDocument`: the academy's own public
words, served by the PUBLIC `GET /sites/resolve?host=`. No sign-in, no member data.

| Surface                      | URL                                                                   | Audience       | Preview may show                                                                                                                                                                                                                                              | Source                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Academy site pages           | `https://<academy host>/`, `/<page>`, `/{en,ar,ru}/…`                 | anyone, search | page title, description, the academy's sharing image; JSON-LD `SportsOrganization` + `SportsActivityLocation` (name, logo, address, phone, email, social profiles) on the home page, `BreadcrumbList` on every other page; `noindex` when the academy says so | `apps/sites/app/[locale]/[[...path]]/page.tsx`, `apps/sites/lib/ld.ts`, `services/comms/marketing/site.ts` (`GET /sites/resolve`)      |
| Public sessions, camps, trials | any site page with an `events` section (for example `/events`)      | anyone, search | what the academy typed: event name, details, venue-local start and end, venue and address, price, booking link, cancelled or not; one JSON-LD `SportsEvent` per upcoming event. Never an athlete, guardian, roster or head count                              | `packages/academorix/domain/src/site.ts` (`SiteEventsSection`), `apps/sites/components/sections.tsx`, `apps/sites/lib/ld.ts` (`eventsLd`) |
| Academy sitemap, robots      | `https://<academy host>/sitemap.xml`, `/robots.txt`                   | crawlers       | n/a                                                                                                                                                                                                                                                           | `apps/sites/app/sitemap.ts`, `robots.ts`                                                                                               |

No `WebSite` `SearchAction` is emitted on either host: neither has a search endpoint.

## Short links and QR posters (row 11.7)

| Surface            | URL                                                                              | Audience                       | Preview may show                                                                                                                                                                             | Source                                                                             |
| ------------------ | -------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Campaign short link | `<api>/go/l/:code` (older codes: `<api>/public/marketing/l/:code`)              | whoever sees the flyer or post | nothing of its own: 302 to the academy's target (its preview is the target's), 410 once expired or revoked, 404 otherwise; `no-store`, `no-referrer`. A scan counts +1 for (link, UTC day) only | `services/comms/marketing/short-links.ts`                                          |
| Branded QR poster  | printed or saved PNG of a short link (the code is the short link's URL)         | whoever scans it               | same as the short link; the poster shows the academy name, the label and the URL                                                                                                             | `apps/console/src/components/dashboard/marketing/short-links-view.tsx`             |

## Share links minted by the app

| Surface                            | URL                                            | Audience                                    | Preview may show                                                                                                                                                                                                | Source                                                                                                                                                              |
| ---------------------------------- | ---------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Player card / award / goal / match | `/s/<token>`, `/ar/s/<token>`, `/ru/s/<token>` | whoever the guardian or athlete sends it to | minor: first name + last initial, achievement, sport, academy name, date. Never photo, surname, branch or place. `noindex`; expires (default TTL, max 90 days) or is revoked, then a generic "unavailable" card | `apps/web/components/share/share-route.tsx`, `services/coaching/development/api-shares.ts` (`POST /development/shares`, revoke, public `GET /public/shares/:token`) |
| Live scoreboard (L-C1, ACA-1452) | `/live/<token>`, `/ar/live/<token>`, `/ru/live/<token>` | whoever the coach sends it to | counts, phase, minute, our team's name and, only when the coach chose it, the other club's name. Never a child's name, id, shirt number, card, substitution, injury or note; no counts for a team under 9. `noindex`; expires within 48 hours or is stopped, then a generic "unavailable" card | `apps/web/app/[locale]/live/[token]/page.tsx`, `services/academy/competition/scoreboard-links.ts` (`POST /competition/fixtures/:fixtureId/scoreboard-links`, revoke, public `GET /public/scoreboard/:token`) |

## Invites, sign-in and account links (one recipient)

| Surface                                        | URL                                                                                  | Audience             | Preview may show                                                                                                                                               | Source                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Family invite (email)                          | `<site>/join/<token>`                                                                | one guardian         | generic "open in the app" page (`/join/[token]`, never resolves the token), download card, `noindex`; in the app the API preview returns academy name + masked email only | `services/academy/people/invites.ts` (`GET /people/invites/preview/:token`), `apps/web/components/join/join-route.tsx`, `apps/web/scripts/join-route.test.mjs` |
| Academy join link (staff "share your academy") | `<site>/join/<academy-slug>` (same host as invites)                                  | prospective families | the same generic `/join` page; slug placeholder until a real public join page exists                                                                                | `apps/mobile/app/share-academy.tsx`                                                                                 |
| Staff invite                                   | `<console>/invite/accept?token=`                                                     | one staff member     | console shell brand card (academy branding only after load, as a hint)                                                                                         | `services/platform/iam/invites.ts`, `apps/console/src/lib/invite-flow.ts`                                           |
| Magic sign-in                                  | `<site>/auth/magic?token=` (app opens it)                                            | one account          | web page, `noindex`                                                                                                                                            | `apps/web/app/[locale]/auth/magic`                                                                                  |
| Verify email, reset password                   | `<api>/api/auth/verify-email`, `<console>/reset-password?token=`, `/forgot-password` | one account          | console shell brand card                                                                                                                                       | `packages/academorix/emails`                                                                                        |
| Marketing unsubscribe                          | `<api>/marketing/unsubscribe/:token`                                                 | one recipient        | `noindex` HTML, nothing about the person; GET only confirms                                                                                                    | `services/comms/marketing/api-consent.ts`                                                                           |

## Money and documents (one payer / signer)

| Surface                                                               | URL                                                   | Audience                 | Preview may show                            | Source                                                                                              |
| --------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Pay link                                                              | `<site>/pay/<invoiceId>` (app: `/pay/[invoiceId]`)    | the payer                | generic "open in the app" page, `noindex`; no amount in meta | `services/money/commerce/subscriptions.ts`, `packages/academorix/emails/src/emails/payment-due.tsx` |
| Sign link                                                             | `<site>/documents/sign/<id>` (app route of the same path) | the signing guardian | generic "open in the app" page, `noindex` | `apps/mobile/app/documents/index.tsx`, `document-request.tsx`                                       |
| Record deep links (events, players, billing, notifications) in emails | `<console>/events/<id>`, `/players/<id>`, …           | signed-in staff / family | brand card                                  | email templates                                                                                     |

## Codes shown as QR (not URLs)

| Surface                     | Content          | Audience                          | Notes                                                  |
| --------------------------- | ---------------- | --------------------------------- | ------------------------------------------------------ |
| Pickup / gate one-time code | code, not a link | the pickup person + on-duty coach | `apps/mobile/app/safety/code.tsx`; single-use, expires |
| 2FA enrolment               | `otpauth://`     | the account owner                 | `apps/mobile/app/security/two-factor.tsx`              |
| Console QR (teams)          | record link      | staff                             | `apps/console/src/components/dashboard/teams-view.tsx` |

## Deep-link plumbing

| Piece                               | State                                               | Source                                                             |
| ----------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| iOS AASA                            | claims `/s/*` (en/ar/ru), `/auth/magic*`, `/join/*` (en/ar/ru), `/pay/*`, `/documents/sign/*` | `apps/web/app/.well-known/apple-app-site-association/route.ts`     |
| Android assetlinks + intent filters | `/s/`, `/ar/s/`, `/ru/s/`, `/auth/magic`, `/join/`, `/pay/`, `/documents/sign/`                                  | `apps/web/app/.well-known/assetlinks.json`, `apps/mobile/app.json` |
| Custom scheme                       | `academorix://` (magic-link fallback)               | `apps/mobile/app.json`                                             |

## Not shareable yet (no URL exists)

Per-member calendar feed. 11.14 must add it and a row here, with the preview rule above.

## Gaps found

Closed by row 11.21: the web `/join/[token]` page, one invite host (`<site>/join/…`), the automated
`/s/<token>` preview test (`apps/web/scripts/share-preview.test.mjs`) and the `/pay` and
`/documents/sign` universal-link claims. The pay and sign emails (and their SMS / WhatsApp short
links) now point at `<site>/pay/inv_…` and `<site>/documents/sign/<id>`
(`notificationLink` in `services/platform/notifications/core.ts`), and without the app the web
answers both with the same generic "open in the app" page as `/join` (`joinRoute("pay" | "sign")`).
Per-environment `noindex` is done (`apps/web/app/robots.ts`, `INDEXABLE`).
