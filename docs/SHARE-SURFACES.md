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
| Family invite (email)                          | `<site>/join/<token>`                                                                | one guardian         | web has no `/join` route: falls to the catch-all 404 inside the locale layout, so the generic brand card; API preview returns academy name + masked email only | `services/academy/people/invites.ts` (`GET /people/invites/preview/:token`), `apps/web/scripts/join-route.test.mjs` |
| Academy join link (staff "share your academy") | `<console>/join/<academy-slug>`                                                      | prospective families | console shell brand card; slug placeholder until a real public join page exists                                                                                | `apps/mobile/app/share-academy.tsx`                                                                                 |
| Staff invite                                   | `<console>/invite/accept?token=`                                                     | one staff member     | console shell brand card (academy branding only after load, as a hint)                                                                                         | `services/platform/iam/invites.ts`, `apps/console/src/lib/invite-flow.ts`                                           |
| Magic sign-in                                  | `<site>/auth/magic?token=` (app opens it)                                            | one account          | web page, `noindex`                                                                                                                                            | `apps/web/app/[locale]/auth/magic`                                                                                  |
| Verify email, reset password                   | `<api>/api/auth/verify-email`, `<console>/reset-password?token=`, `/forgot-password` | one account          | console shell brand card                                                                                                                                       | `packages/academorix/emails`                                                                                        |
| Marketing unsubscribe                          | `<api>/marketing/unsubscribe/:token`                                                 | one recipient        | `noindex` HTML, nothing about the person; GET only confirms                                                                                                    | `services/comms/marketing/api-consent.ts`                                                                           |

## Money and documents (one payer / signer)

| Surface                                                               | URL                                                   | Audience                 | Preview may show                            | Source                                                                                              |
| --------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Pay link                                                              | `<console>/pay/<invoiceId>` (app: `/pay/[invoiceId]`) | the payer                | console shell brand card; no amount in meta | `services/money/commerce/subscriptions.ts`, `packages/academorix/emails/src/emails/payment-due.tsx` |
| Sign link                                                             | in-app `documents/sign/<id>`, console `/documents`    | the signing guardian     | brand card                                  | `apps/mobile/app/documents/index.tsx`, `document-request.tsx`                                       |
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
| iOS AASA                            | claims `/s/*` (en/ar/ru), `/auth/magic*`, `/join/*` | `apps/web/app/.well-known/apple-app-site-association/route.ts`     |
| Android assetlinks + intent filters | `/s/`, `/ar/s/`, …                                  | `apps/web/app/.well-known/assetlinks.json`, `apps/mobile/app.json` |
| Custom scheme                       | `academorix://` (magic-link fallback)               | `apps/mobile/app.json`                                             |

## Not shareable yet (no URL exists)

Public academy page, trial / camp / event public pages, short links, branded QR, per-member calendar
feed. 11.3, 11.4, 11.7 and 11.14 must add them and a row here, with the preview rule above.

## Gaps found (feed the open items)

1. `/join/*` is claimed by AASA but web has no route: a family invite opened with the app installed
   works, without it lands on a 404. Needs a real `/join/[token]` page with generic OG (11.6, 11.9);
   the test in `join-route.test.mjs` already says it must prove og/robots stay generic.
2. Two invite hosts: email uses `<site>/join/<token>`, the mobile "share academy" sheet uses
   `<console>/join/<slug>` (not in the AASA or console router). Pick one (11.7).
3. `/s/<token>` is the only link with personal text in its preview (first name + initial); it is
   `noindex` and owner-initiated, but it has no automated test like console 11.2 has. Add one under 11.8.
4. `robots.ts` has no per-environment `noindex` (11.5); `/s/` is not in `Disallow` (relies on meta).
5. No `/pay` or `/documents/sign` universal-link claim: those open the console web, not the app (11.6).
