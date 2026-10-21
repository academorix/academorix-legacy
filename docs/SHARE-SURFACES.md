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

## Share links minted by the app

| Surface                            | URL                                            | Audience                                    | Preview may show                                                                                                                                                                                                | Source                                                                                                                                                              |
| ---------------------------------- | ---------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Player card / award / goal / match | `/s/<token>`, `/ar/s/<token>`, `/ru/s/<token>` | whoever the guardian or athlete sends it to | minor: first name + last initial, achievement, sport, academy name, date. Never photo, surname, branch or place. `noindex`; expires (default TTL, max 90 days) or is revoked, then a generic "unavailable" card | `apps/web/components/share/share-route.tsx`, `services/coaching/development/api-shares.ts` (`POST /development/shares`, revoke, public `GET /public/shares/:token`) |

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

Public academy page, trial / camp / event public pages, short links, branded QR, per-member calendar
feed. 11.3, 11.4, 11.7 and 11.14 must add them and a row here, with the preview rule above.

## Gaps found

Closed by row 11.21: the web `/join/[token]` page, one invite host (`<site>/join/…`), the automated
`/s/<token>` preview test (`apps/web/scripts/share-preview.test.mjs`) and the `/pay` and
`/documents/sign` universal-link claims. The pay and sign emails (and their SMS / WhatsApp short
links) now point at `<site>/pay/inv_…` and `<site>/documents/sign/<id>`
(`notificationLink` in `services/platform/notifications/core.ts`), and without the app the web
answers both with the same generic "open in the app" page as `/join` (`joinRoute("pay" | "sign")`).
Per-environment `noindex` is done (`apps/web/app/robots.ts`, `INDEXABLE`).
