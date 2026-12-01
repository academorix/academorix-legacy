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

`node ci/scripts/check-url-credentials.mjs` (also `pnpm url-credentials:check`) lists every route
param, file-system route segment and query key named `code`, `token`, `secret`, `key`, `otp`, `pin`,
`password` or `signature` (alone, or as the last word of a longer name such as `inviteToken`,
`api_key`) in the console, website, sites, mobile and oversight routes and Workers, the services and
the shared link builders (`@academorix/domain`, `@academorix/emails`). It fails on any site that
`ci/scripts/url-credentials-allowlist.json` does not list. Its test,
`ci/scripts/check-url-credentials.test.mjs`, runs the check over the repository in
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
| `X`        | Protocol-bound: OAuth / OIDC / PKCE code, calendar subscription, RFC 8058 unsubscribe, inbound webhook, custom-scheme QR  |
| `C2`       | Low-impact credential (a share, a preview, an opt-in) waiting on the CTO's move-or-keep decision                          |
| `outbound` | A request our server sends to a provider's API, whose URL the provider defines                                            |
| `native`   | An in-app screen param of the native app that never becomes a web address                                                 |
| `guard`    | Names the path only to protect it (headers, a validator, a scrubber); adds no route and builds no link                    |
| `preview`  | Sample data in an email template's preview props; never sent                                                              |
| `legacy`   | Reads an OLD link only to redirect it once to the fragment form, or keeps a third-party endpoint's own contract           |
| `open`     | A credential still in a URL that ACA-2952 moves next. This class only shrinks: never add to it                            |

The list of every site and its class at the start is the audit,
[`docs/security/url-credentials-audit-2026-12-01.md`](../security/url-credentials-audit-2026-12-01.md).
A stale entry (the site is gone) is printed, never failed: delete it in the change that removed the site.
