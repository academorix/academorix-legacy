# Codes, tokens and secrets in URLs: audit (ACA-2952 u1, 1 Dec 2026)

Scope: the CTO's rule of 1 Dec ("no code, token or secret in a URL path or query, ever: use the
fragment + exchange"). This is wave 1, the audit. It changes no code. Waves 2 (fix) and 3 (rule +
CI check) work from this list; the allow-list file of wave 3 takes its reasons from the X and P
rows below.

Base: hub `development` at `ba47d3153c`. Line numbers are at that commit.

Why it matters: Cloudflare Page Shield, analytics, `Referer`, proxies, CDN and API request logs,
and browser history all keep full page URLs. A fragment (`#code=…`) is never sent to a server and
never put in `Referer`.

## Classes

| Class  | Meaning                                                                                                                                     | Wave 2                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **C1** | Credential that signs in, changes an account, accepts an invitation, moves money or deletes data                                            | Must move (fragment + POST exchange; old links redirect once) |
| **C2** | Credential that reads personal or unpublished data, or takes a low-impact action (opt-out, revoke)                                          | Must move, or the CTO allow-lists it with a reason          |
| **X**  | Credential that a protocol or a third party puts in the URL (OAuth / OIDC / PKCE code, calendar subscription, RFC 8058 unsubscribe, inbound webhook, custom-scheme QR) | Allow-list candidate: CTO decides, reason recorded          |
| **P**  | Opaque public id or config key; worthless without a session, or public by design                                                          | Fine (allow-list entry with reason if the CI check names it) |
| **S**  | Signed, short-lived object-storage or upload URL                                                                                            | Fine while it never becomes a page address                  |

## C1: must move

| # | Flow | Where it is in a URL | Builders and readers (file:line) | Notes |
| - | ---- | -------------------- | -------------------------------- | ----- |
| 1 | Staff invite (new emails) | console path `/i/:code` | `apps/console/src/app/router.tsx:962`; built `services/platform/iam/invites.ts:205` (`inviteLink`), mailed `:434` (`acceptUrl`); read `apps/console/src/lib/invite-flow.ts:42-66` (boot strips it, `replaceState`) | Stripped only after the document request: the first GET (CDN log, Page Shield, history entry before replace) carries it |
| 2 | Staff invite (older emails) | console query `/invite/accept?token=` | `apps/console/src/lib/invite-flow.ts:46`; `services/platform/identity/mailer.ts:411-442` (invite token read back from a sign-in `next=/invite/accept?token=…`) | Also rides inside `callbackURL` / `next=` of sign-in links |
| 3 | Password reset | console query `/reset-password?token=` | built `services/platform/identity/better-auth.ts:336-352` (`url.searchParams.set("token", token)`); read `apps/console/src/routes/reset-password.tsx:37-53` (read once, cleaned after); server `services/platform/identity/password-policy.ts:124` (`body.token ?? query.token`), `password-reset.ts:99` | The CTO's named example |
| 4 | Better Auth built-in reset redirect | API path `/auth/reset-password/:token` | Better Auth route, inventoried in `services/platform/identity/one-time-links-better-auth.test.ts:448` ("redirects with the token") | Our email does not use it, but it is live and answers with the token in a redirect `Location` |
| 5 | Magic link (email, web fallback) | API query `/auth/magic-link/verify?token=`; site query `/auth/magic?token=` | `services/platform/identity/better-auth.ts:141-152` (`magicLinkURL`), `:684-742` (`sendMagicLink`); `services/platform/identity/one-time-links.ts:43-55, 456-472` (GET answers a button page, POST consumes); `apps/web/components/auth/magic-link-route.tsx:2, 96` | GET no longer consumes (ACA-2199), but the token is still in the query of the API page and the site page |
| 6 | Magic link (app) | universal link `/auth/magic?token=`; custom scheme `academorix://magic-link?token=` | `apps/mobile/lib/magic-link.ts:14-21`; `apps/mobile/app/+native-intent.tsx:11-26`; `apps/web/components/auth/magic-link-route.tsx:96` | |
| 7 | Email verification | API query `/auth/verify-email?token=` | `services/platform/identity/better-auth.ts:412-414` (`sendVerificationEmail` mails Better Auth's `url`); `one-time-links.ts:45` | Signs in after verification (`autoSignInAfterVerification`) |
| 8 | Delete-user confirmation | API query `/auth/delete-user/callback?token=` | `services/platform/identity/one-time-links.ts:46` | |
| 9 | Account deletion (website) | site path `/delete-account/:token` | built `services/platform/identity/web-deletion-link.ts:41`; page `apps/web/app/[locale]/delete-account/[token]/page.tsx` | |
| 10 | "This wasn't me" (email unlock) | console query `/security/wasnt-me?token=` | built `services/platform/identity/email-unlock-rule.ts:139`, `apps/console/src/lib/wasnt-me.ts:28`; read `apps/console/src/routes/wasnt-me.tsx:42`; re-sent inside `/sign-in?next=` at `:51-52`; notification link check `packages/academorix/domain/src/notifications.ts:1819` | The page says "the token stays in the address": never cleaned |
| 11 | Family invite | site path `/join/:token`; app `academorix://join/<token>`; API `/people/invites/preview/:token` | built `services/academy/people/invites.ts:227, 249, 258`; API `:636`; page `apps/web/app/[locale]/join/[token]/page.tsx`, deep link `apps/web/components/join/join-route.tsx:241`; app `apps/mobile/app/join/[token].tsx` | |
| 12 | Authority (oversight) invitation | auth host query `/authority-invite?token=`; API `/public/authority/invitations/:token`; oversight path `/invitation/:token`, query `/auth/invitation?token=` | `services/platform/identity/authority-members.ts:385, 496-502`; `apps/oversight/src/app.tsx:590`; `apps/oversight/worker/auth.ts:129-136`; `apps/oversight/src/lib/signin-url.ts:31` | |
| 13 | Pay link | site path `/pay/:token`; site API `/api/pay/:token/intent`; API `/commerce/pay-links/:token[/intent]` | built `services/money/commerce/pay-links.ts:56-57, 224, 344`, `services/academy/facilities/hire-packages.ts:1002-1003, 1154`; API `pay-links.ts:423, 455`; site `apps/web/app/[locale]/pay/[token]/page.tsx`, `apps/web/app/api/pay/[token]/intent/route.ts`, `apps/web/components/pay/pay-form.tsx:117`, `apps/web/lib/pay/api.ts:52` | Money; SMS copies go through secure short links (row 30) |
| 14 | Mobile "Open in console" support session | custom scheme `academorix://support/enter?token=` | `apps/mobile/app/support/enter.tsx:25`; `apps/mobile/lib/support-session.ts:5`; `apps/mobile/lib/deep-link.ts:21` | Operator-signed impersonation token. Native only (never a web page), but see gap G2 (mobile breadcrumbs) |
| 15 | Website widget connect (WordPress / Shopify) | console query `/connect/<platform>?code=` | built `services/comms/marketing/site-widget-connect.ts:282`; `apps/console/src/components/website/widgets/connect-model.ts:23-37`; read `connect-page.tsx:66`, re-sent in `/sign-in?next=` at `:73` | One-time, 10 minutes |
| 16 | Assistant approval by email | console query `/ai/approve?c=<id>&s=<signature>` | built `services/insights/assistant/approvals/render.ts:171-174`; page `apps/console/src/routes/ai-approve.tsx:21-44` | `s` is the credential; `c` is an id. Needs a session too |

## C2: move, or allow-list with a reason

| # | Flow | Where | file:line | Notes |
| - | ---- | ----- | --------- | ----- |
| 17 | Player card share | site path `/s/:token`; app `app/s/[token]`; API `/public/shares/:token`; authed `PUT /development/shares/:token/revoke` | `services/coaching/development/api-shares.ts:352, 444`; `apps/web/app/[locale]/s/[token]/page.tsx`; `apps/web/lib/share/resolve.ts:30`; `apps/mobile/app/s/[token].tsx` | A child's card; made to be forwarded. The revoke path uses the token as the id |
| 18 | Certificate QR | site path `/c/:token`; API `/recognition/public/certificate/<value>` | `apps/web/app/[locale]/c/[token]/page.tsx` ("the token is the credential"); `apps/web/components/land/routes/certificate-route.tsx:114`; `apps/web/lib/recognition/client.ts:205` | Printed on paper: old QR codes can never be reissued, so the redirect must stay |
| 19 | Live scoreboard | site path `/live/:token`; API `/public/scoreboard/:token` | `packages/academorix/domain/src/match/scoreboard-link.ts:153`; `services/academy/competition/scoreboard-links.ts:444`; `apps/web/lib/scoreboard/resolve.ts:37` | Counts and team names only: allow-list candidate |
| 20 | Unpublished website preview | sites path `/~preview/:token` | `apps/sites/next.config.mjs:30-38`; `apps/console/src/components/website/website-model.ts:608-610`; `apps/sites/app/site-preview/[locale]/[token]/` | Draft academy content |
| 21 | Morning brief opt-out | console query `/ai/brief/stop?t=` | built `services/insights/assistant/brief/rules.ts:565, 594`; `apps/console/src/lib/ai-brief-stop.ts:15, 26`; page `apps/console/src/routes/ai-brief-stop.tsx:41`, re-sent in sign-in `next=` at `:49` | Needs a session too |
| 22 | Marketing double opt-in confirm | API path `/marketing/confirm/:token` | `services/comms/marketing/imports.ts:477, 615-620` | GET shows, POST confirms |

## X: protocol-bound, allow-list candidates (CTO decides)

| # | Flow | Where | file:line | Reason it is in the URL |
| - | ---- | ----- | --------- | ----------------------- |
| 23 | Desktop sign-in callback | `academorix://auth/callback?code=&state=` (custom scheme) | `apps/console/src/lib/desktop-browser-sign-in.ts:77`; `apps/console/src-tauri/src/auth.rs:296`; `services/platform/identity/desktop-sign-in.ts:46-50` | RFC 8252 native-app OAuth; PKCE-bound, one-time; never a web page address |
| 24 | Custom-domain sign-in return | custom host `/auth/callback?code=&state=` | `apps/console/worker/custom-host.ts:120-140` | PKCE (verifier in an httpOnly cookie); the Worker exchanges server-side and redirects to a clean URL: already the brief's "server must see it" shape, but the code is in the query |
| 25 | Oversight OIDC return | oversight `/auth/callback?code=&state=` | `apps/oversight/worker/auth.ts:102`; `packages/academorix/oversight-api/src/contracts/auth.ts:296, 580, 733` | OIDC authorization code |
| 26 | Realm SSO (OIDC) callback | API query `code` | `services/platform/identity/sso.ts:1466-1492` | OIDC; the console side (`/sso/complete`) already uses the fragment |
| 27 | Provider OAuth callbacks (calendar, Footbar, Meta Ads) | API query `code` | `services/academy/calendar-sync/api.ts:321`; `services/coaching/wearables/connect.ts:573`; `services/comms/marketing/api-meta-ads.ts:195` | The provider chooses; `state` echoed to the console/app (`calendar-sync/api.ts:253`, `wearables/connect.ts:400`) is a spent CSRF nonce (P) |
| 28 | Calendar feed | `/feeds/:feedId/:token.ics` (`cal.` host) | `packages/academorix/domain/src/scheduling/calendar-feed.ts:37-39`; `services/academy/scheduling/feeds.ts:429` | Calendar apps subscribe by URL only (no fragment, no POST); revocable |
| 29 | Marketing and lead unsubscribe | API path `/marketing/unsubscribe/:token`, `/people/leads/unsubscribe/:token` | `services/comms/marketing/api-consent.ts:546-552`, `campaigns.ts:796`; `services/academy/people/crm/lead-unsubscribe.ts:50, 101-106` | RFC 8058 `List-Unsubscribe` / one-click POST needs the URL |
| 30 | Notification short links | `/go/:code`, `/go/l/:code`, `/public/marketing/l/:code` | `services/platform/notifications/short-links.ts:25-45, 152, 245`; `services/comms/marketing/short-links.ts:49, 367-382` | A public QR code is P. A "secure code" (target holds an invite, pay or sign token) is a forwarder: it 302s to a C1 URL. Fixing the targets (fragment form) fixes this; the code itself must stay a path for SMS |
| 31 | Footbar webhook | API path `/integrations/footbar/webhook/:token` | `services/coaching/wearables/src/modules/wearables/actions/footbar-webhook.action.ts:94-100`; `services/lib/provider-mode.ts:117` | Footbar posts unsigned; the path token is the only check (signing it is a separate, frozen finding) |
| 32 | Pickup QR | `academorix://pickup?code=` | `packages/academorix/domain/src/safety/pickup.ts:102-112`; kiosk read `apps/console/src/lib/kiosk-scan.ts:6` | One-time pickup code; scanned by the kiosk, no app route opens it. Could be `#code=` at no cost |
| 33 | Esri imagery style | `?token=<Esri key>` | `services/academy/facilities/map-imagery-core.ts:71-72` | Third-party, referrer-restricted browser key; the request goes to Esri, not a page address of ours |

## P: opaque public ids and config keys (fine)

- Document signing: `/documents/sign/:id` (`apps/web/app/[locale]/documents/sign/[id]/page.tsx`, `packages/academorix/domain/src/notifications.ts:1762`); signing needs a session (`services/care/documents/signatures.ts:211`).
- Record links and record QR: `/r/<display id or QR token>` (`apps/console/src/components/platform/records/display-id.tsx:178`, `record-links.ts:26`, `apps/console/src/routes/record-redirect.tsx:13`): resolved only inside the signed-in academy.
- Certificate number: `/check/:number` (`apps/web/app/[locale]/check/[number]/page.tsx`): typed by a person from the paper.
- Referral code: `?ref=` (`apps/mobile/lib/referral.ts:19`, `apps/web/components/join/join-route.tsx:206`).
- Widget publishable key: `/sites/widget-access?host=&key=` (`services/comms/marketing/site-widget-keys.ts:1063`, `apps/sites/lib/embed.ts:88, 285, 432`).
- Site file keys: `/~img/:key`, `/~dl/:key`, `/sites/image?key=`, `/sites/download/:key` (`apps/sites/next.config.mjs:51, 54`, `apps/sites/lib/site-download.ts:19-23`, `services/comms/marketing/site-images.ts:976-996`, `site-downloads.ts:465-474`): public files; the answer is a 302 to an S URL.
- Ids in authed API paths: `/identity/api-keys/:keyId`, `/support/api-keys/:keyId/requests`, `/iam/invites/:inviteId/revoke`, `/facilities/recorder-codes/:codeId`, `/facilities/phone-codes/:codeId`, `/documents/signature-requests/:requestId/*`.
- Config keys: `/forms/:key`, `/settings/:key`, `/settings/effective/:key`, `/settings/history/:key`, `/reports/:key`, `/notifications/admin/templates/:key/:locale`, `/internal/ops/notifications/platform-copy/:key/...`, `/support/operator/notification-copy/:key/...`, `/tenancy/requirements/:key/...`, `/ocr/jobs/:id/fields/:key`, `/website/operator/providers/:key`, `/marketing/site/v2/images/:key`, console routes `forms/:key`, `reports/:key` (`apps/console/src/app/router.tsx:1107, 1575`).
- PKCE `state` and `code_challenge` (`/desktop/authorize`, `/custom-host`): not secrets.
- Signed-in inbox pay path `/pay/${invoiceId}` (`packages/academorix/domain/src/inbox-model.ts:74`, `services/money/commerce/invoice-pay-state.ts:58`): an invoice id, not a pay token (wave 2 confirms the site never treats it as one).

## S: signed short-lived URLs (fine while never a page address)

- Upload capability: `PUT /file-uploads/:token` (`services/platform/files/upload.ts:32, 113-117`, `video-storage.ts:245`): single-use, 15 minutes, an API request, never a page.
- SigV4 presigned object URLs (`services/lib/sigv4.ts:147`); GCS signed video URLs (`services/platform/files/gcs-video.ts`).
- Cloudflare Stream signed playback URLs (`services/academy/facilities/stream-provider-cloudflare.ts:248`, `services/comms/community/video/cloudflare.ts:161`): media `src`, not a page address.
- Data export email link (`packages/academorix/emails/src/emails/data-export-ready.tsx:228`, preview shape): a direct download; opening it shows no page of ours.
- Signed document links (`services/platform/tenancy/requirements.ts:438-447`) and the oversight fixture's signed file URLs (`packages/academorix/oversight-api/src/fixture/files-data.ts:204`).

## Already compliant (the pattern wave 2 copies)

- Console "Open in console" hand-off: token in the fragment, read then `replaceState` (`apps/console/src/routes/auth-status.tsx:570-578`).
- Realm SSO completion `/sso/complete`: one-time code in the fragment (`apps/console/src/app/router.tsx:969-971`).
- Assistant chat link `/link/chat`: token in the fragment (`apps/console/src/app/router.tsx:996-998`).

## Mitigations in place today (keep; not a substitute)

- Edge Worker logging is off because sign-in links carry `?code=` and `?token=` (`apps/edge/wrangler.jsonc:42-45`).
- Site sends `Referrer-Policy: no-referrer`, `noindex` and (most) `no-store` on `/c`, `/join`, `/documents/sign`, `/delete-account`, `/auth/magic`, `/s`, `/pay` (`apps/web/next.config.mjs:185-215`).
- Site analytics stay off on private paths and mask them (`apps/web/lib/analytics-private-guard.ts`, `apps/web/lib/recognition/private-path.ts`), with a stated residual risk (an already loaded script reads `location.href`).
- One-time links never consumed by a GET (`services/platform/identity/one-time-links.ts`, ACA-2199).
- Analytics `normalizePath` drops the query and fragment and turns `/i/…` and `/r/…` into `:id` (`packages/figentra/analytics/src/core/redact.ts:51-85`); Sentry scrubber drops `query_string` and invite tokens (`packages/figentra/analytics/src/core/error-scrub.ts:14-38, 108`).

## Gaps for wave 2 (in scope: "confirm the scrubbers")

- **G1** `normalizePath` treats only `/i/` and `/r/` as opaque (`redact.ts:51`). A random token segment (`/join/<43 chars>`, `/s/<token>`, `/pay/<token>`, `/delete-account/<token>`, `/live/<token>`, `/c/<token>`) is kept (sliced to 64 chars). The mobile screen-view tracker sends `normalizePath(pathname)` (`apps/mobile/lib/analytics.tsx:70`), so `app/join/[token]` and `app/s/[token]` would send the token.
- **G2** Mobile Sentry keeps navigation breadcrumbs unscrubbed (`apps/mobile/lib/error-reporting.ts:37-38`), so `join/<token>`, `s/<token>`, `magic-link?token=` and `support/enter?token=` routes can reach Sentry.
- **G3** `GET /config/bootstrap` still accepts `&invite=<invite token>` on a public, `max-age=60` cacheable endpoint (`services/platform/config/api.ts:25`, `hints.ts:23-28`; client `packages/academorix/api/src/http/routes-config.ts:47`). No caller found today (the console stopped sending it, `apps/console/src/components/config-gate.tsx:101-102`). Remove the parameter.
- **G4** Tokens re-sent inside sign-in `next=` / `callbackURL` (rows 2, 10, 15, 21): the move must cover these round trips too.
- **G5** `DELETE /notifications/push-devices/:token` (`services/platform/notifications/api.ts:734-742`) puts the push device token in an authed API path; AGENTS.md says push tokens are "never logged". Move it to the body or use a device id.

## Counts

16 C1, 6 C2, 11 X, plus P and S lists. Highest risk first for wave 2: rows 3-8 (sign-in and account), 1-2 and 11-12 (invitations), 13 (money), 9-10 (deletion, session end), 14-16.

## Flag

Wave 1 changes no behaviour, so no flag. Wave 2: old links keep working through one redirect to the fragment form, so no flag is needed for the redirect itself; any flow that has a flag today ships the new form behind it (wave 2 names each key).

## Status after u5 (CTO 1 Dec ~09:40Z)

| Row | Flow | Now | Old form |
| --- | ---- | --- | -------- |
| 11 tail (R1) | Family invite preview API | `POST /people/invites/preview`, token in the body | `GET /people/invites/preview/:token` legacy: the preview while `identity.appLinksInFragment` is off, a redirect hint only once it is on; remove 30 days after the app release |
| 12 | Oversight (authority) invitation | email `/authority-invite#token=`; page `/invitation#token=`; lookup `POST /public/authority/invitations/lookup`; hand-off a form POST to `/auth/invitation`, then `/authority-invitation?return=<host>#token=` | `/invitation/<token>`: one Worker redirect; `GET /public/authority/invitations/:token` legacy until 2026-12-15 |
| 13 | Pay link | `/pay#token=`; `POST /api/pay/view` and `/api/pay/intent`; `POST /commerce/pay-links/view` and `/intent` | `/pay/<token>`: one redirect; the commerce path routes legacy until 2026-12-15; `/api/pay/<token>/intent` removed |
| 18 | Certificate QR `/c/` | by design (public face only), `apps/web/scripts/certificate-public-face.test.mjs` | — |
| 19 | Live scoreboard | `/live#token=`; `POST /api/live`; `POST /public/scoreboard` | `/live/<token>`: one redirect; the API path is gone |
| G5 | Push device revoke | `POST /notifications/push-devices/revoke`, token in the body | `DELETE /notifications/push-devices/:token` legacy for installed app builds |
| R2 | Workers Logs | web and sites: `logs.invocation_logs: false` | old records age out |
