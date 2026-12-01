# Security standard

Rules every change follows, on every surface (console, website, academy sites, mobile, oversight,
Workers and services). A rule here is checked in CI where a check can see it. A needed exception is
reviewed and written down with its reason, never added quietly.

## 1. Credentials never ride in a URL

**No code, token or secret in a URL path or query, ever: use the fragment + exchange.**
(CTO, 1 Dec 2026, ACA-2952.)

### Why

Cloudflare Page Shield, analytics, `Referer` headers, proxies, CDN and API request logs, crash
reports and the browser history all keep full page URLs, path and query. A fragment (`#token=…`) is
never sent to a server and never put in `Referer`.

A credential is anything that signs someone in, accepts an invitation, changes or deletes an account,
moves money, or reads personal or unpublished data on its own: a one-time code, a reset or magic-link
token, an invite code, a signature, an OTP or PIN, a password, an API or signing key.

### The pattern

1. **The link carries the value in the fragment**: `https://console.academorix.com/reset-password#token=…`.
   Build it with `fragmentLink` / `toFragmentLink` (`@academorix/domain` `link-credentials`); every
   account email goes through the mailer's `withFragmentLinks`. New emails, SMS and QR codes use this
   form only.
2. **The page reads the fragment at once and removes it** with `history.replaceState` BEFORE the
   router, analytics or any third-party script loads (`takeFragmentCredentials`; the console does it
   in the first import of `main.tsx`, the website in `fragment-token`). It holds the value in memory
   (and this tab's `sessionStorage` at most, short-lived) and never writes it back to the address,
   not even inside a sign-in `next=` or `callbackURL`: those carry the bare page.
3. **The page POSTs the value in a request body** to an exchange endpoint, which checks it
   (single-use, short TTL, rate-limited) and answers the next step, or sets a short-lived `httpOnly`,
   `Secure`, `SameSite=Lax` cookie. A GET never consumes a one-time value.
4. **Where the server must see the value without JavaScript**, use the POST-exchange cookie flow and
   redirect to a clean URL.
5. **Old links keep working**: the server or edge route for the old path or query answers with ONE
   redirect to the fragment form, with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`
   (`legacyCredentialLocation`, `CREDENTIAL_REDIRECT_HEADERS`). It never logs the value.
6. **Pages that receive a credential** send `Referrer-Policy: no-referrer` (or `strict-origin`),
   `no-store` and `noindex`, and keep analytics off.
7. **Mobile deep links** follow the same rule: no credential in a universal-link path or query that
   can reach the web or analytics. A native handler that needs the value reads the fragment or uses
   an exchange. An in-app screen param never leaves the phone: analytics send the bare path
   (`normalizePath`) and error reports scrub navigation breadcrumbs (`scrubBreadcrumb`).
8. **Scrubbers stay proven**: `normalizePath` and the error scrubber drop the query and the fragment
   and make token path segments opaque; their tests in `packages/figentra/analytics` cover each
   credential path.

A behaviour change for live users ships behind the flow's flag where one exists (for example
`identity.appLinksInFragment` for links an installed app opens); otherwise the old-link redirect keeps
old links working and no flag is needed.

### The check

`node packages/academorix/cli/src/core/scripts/check/check-url-credentials.mjs` (also `pnpm url-credentials:check`) lists every route
param, file-system route segment and query key named `code`, `token`, `secret`, `key`, `otp`, `pin`,
`password` or `signature` (alone, or as the last word of a longer name such as `inviteToken`,
`api_key`) in the console, website, sites, mobile and oversight routes and Workers, the services and
the shared link builders (`@academorix/domain`, `@academorix/emails`). It fails on any site that
`packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json` does not list. Its test,
`packages/academorix/cli/__tests__/ci/check-url-credentials.test.mjs`, runs the check over the repository in
`pnpm ci:scripts:test`, so the CI gate (`ci.yml`, repository checks) fails on a new one.

When the check fails:

- **It is a credential**: move it to the fragment + exchange (above). Never list it.
- **It is not a credential** (a config key such as `/settings/:key`, a public widget key, a
  provider's protocol query, a header rule that protects the path): add an entry to the allow-list
  with `file`, `kind`, `name`, `count` (how many such sites the file may hold), `class` and `reason`.
  The reviewer of the change checks the reason.

| Class      | Meaning                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| `P`        | Opaque public id or config key: worthless without a session, or public by design                                         |
| `S`        | Signed, short-lived storage or upload capability, never a page address                                                    |
| `X`        | Protocol-bound value that is not a page address of ours (otpauth key URI from a body, a handshake, an inbound webhook)    |
| `by-design` | CTO ruling: stays in the URL by design; the entry names its `ruling`, whose reason is in the allow-list's `rulings`      |
| `capability` | CTO ruling: a capability URL that stays; the entry names its `route` in `packages/academorix/cli/src/core/scripts/check/capability-urls.mjs` (below)        |
| `C2`       | Low-impact credential the CTO has not ruled on yet (move or keep): none since u5 (the live scoreboard moved)              |
| `outbound` | A request our server sends to a provider's API, whose URL the provider defines                                            |
| `native`   | An in-app screen param of the native app that never becomes a web address                                                 |
| `guard`    | Names the path only to protect it (headers, a validator, a scrubber); adds no route and builds no link                    |
| `preview`  | Sample data in an email template's preview props; never sent                                                              |
| `legacy`   | Reads an OLD link only to redirect it once to the fragment form, or keeps a third-party endpoint's own contract           |
| `open`     | A credential still in a URL that ACA-2952 moves next. This class only shrinks: never add to it                            |

### CTO rulings (1 Dec 2026)

- **By design** (class `by-design`, each with its reason in the allow-list's `rulings`): OAuth / OIDC /
  PKCE authorization codes; the `.ics` calendar feed (read-only, revocable, rotatable token); RFC 8058
  one-click unsubscribe; short links that carry no credential; the Esri browser key
  (referrer-restricted); the pickup QR (single use, short expiry); and (u5, CTO 1 Dec ~09:40Z) the
  certificate QR `/c/`, which opens ONLY the certificate's public face (name as printed, award, date,
  academy): no profile, contact or other records. `apps/academorix/landing/scripts/__tests__/certificate-public-face.test.mjs`
  proves the `/c/` route keeps only those fields of any answer.
- **Capability URLs** (class `capability`): the player card share `/s/`, the academy website's draft
  preview `~preview` and the marketing double opt-in confirm link. Each stays
  in the path only while it is **unguessable** (at least 128 random bits), **expiring**, **revocable**,
  served with **`Referrer-Policy: no-referrer`** and **noindex** (`X-Robots-Tag` or the robots meta).
  `packages/academorix/cli/src/core/scripts/check/capability-urls.mjs` holds the evidence for each condition, route by route, and its test
  (`capability-urls.test.mjs`, in `pnpm ci:scripts:test`) runs it. A new capability URL needs a row
  there before the URL check accepts its allow-list entry. What cannot be proven in this repository is
  pinned as pending in that test, so the list only shrinks.
- **Moved in u5 (CTO 1 Dec ~09:40Z)**: the family invite preview (`POST /people/invites/preview`), the
  Oversight invitation (`/invitation#token=`, `POST /public/authority/invitations/lookup`, a form POST
  to the Worker), the pay link (`/pay#token=`, `POST /commerce/pay-links/view` and `/intent`), the
  push device revoke (`POST /notifications/push-devices/revoke`) and the live score
  (`/live#token=`, `POST /public/scoreboard`). Their old path forms are class `legacy`: a one-time
  redirect, or an API route kept only for installed apps or the deploy window, each with its end.
- **Workers Logs** (R2): the website and sites Workers keep their own log lines but no invocation
  log (`logs.invocation_logs: false`), pinned by `packages/academorix/cli/__tests__/ci/workers-invocation-logs.test.mjs`.
- **Open**: `academorix://support/enter?token=` (audit row 14) moves to the fragment; its builder is not
  in this repository.
- **Legacy with an end date** (`removeAfter`): the query token on Better Auth's `/reset-password` and
  `/verify-email` stays accepted for 30 days after the app release, then the read is removed. The date
  is set at release; after it the check prints the entry as overdue.

The list of every site and its class at the start is the audit,
[`apps/academorix/docs/src/internal/security/url-credentials-audit-2026-12-01.md`](../security/url-credentials-audit-2026-12-01.md).
A stale entry (the site is gone) is printed, never failed: delete it in the change that removed the site.
