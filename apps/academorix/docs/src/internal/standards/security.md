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

`node packages/academorix/cli/src/core/scripts/check/check-url-credentials.mjs` (also `pnpm academorix check url-credentials`) lists every route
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
- **Moved in ACA-2989**: the app's support link `academorix://support/enter#token=` (audit row 14). The app
  reads the fragment, holds the token in memory only (`supportEnterPathOf`; no route param, path or query
  carries it) and still reads the older `?token=` form (class `legacy`, ends 30 days after the app release).
  The builder is not in this repository: the operator side that signs the link builds the fragment form only
  while `identity.appLinksInFragment` is on (OFF in production until the app release is live).
- **Legacy with an end date** (`removeAfter`): the query token on Better Auth's `/reset-password` and
  `/verify-email` stays accepted for 30 days after the app release, then the read is removed. The date
  is set at release; after it the check prints the entry as overdue.

The list of every site and its class at the start is the audit,
[`apps/academorix/docs/src/internal/security/url-credentials-audit-2026-12-01.md`](../security/url-credentials-audit-2026-12-01.md).
A stale entry (the site is gone) is printed, never failed: delete it in the change that removed the site.

## 2. A credential on the wire means a sensitive endpoint

**A credential in a request or response means `sensitive: true` on its endpoint; the CI check enforces
it.** (CTO, 1 Dec 2026, ACA-2952.)

Encore keeps every endpoint's request and response in its traces unless the endpoint says
`sensitive: true`. A token, code, password, secret, signature, cookie or session in a body, a query, a
path parameter, a header or a response would otherwise sit in a trace that every engineer with trace
access can read. `sensitive` only redacts traces: the endpoint, its clients and its tests behave the
same. This covers what a link-creating endpoint returns too (a pay link, a live scoreboard link, a share
token): the link is the credential.

### Sensitive by default (ACA-2952 trace leak lane 1, CTO 1 Dec 2026)

**Every exposed endpoint says `sensitive: true`.** Encore's TypeScript runtime records every request
header of an endpoint that is not sensitive, raw, so the `Authorization` bearer and the session `Cookie`
of every sampled request sat in traces, with every `Set-Cookie` response header and the payload. Browsers
send the session cookie to every endpoint on the API host, `auth: false` ones too. So:

- **Hand-written endpoints** carry `sensitive: true` in their `api()` / `api.raw()` / stream options.
- **Declared services** get it from the generator: `packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs` writes `sensitive: true`
  on every exposed endpoint (always `auth: true`); an internal one only when it declares
  `http.sensitive`.
- **The allow-list** `packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json` `public` is **empty** (CTO 1 Dec 2026, trace
  leak f1c). The machine probes and static metadata it used to list (`/health`, `/health/deep`,
  `/health/pubsub`, `/health/payments-webhook`, `/oauth/jwks`, `/oauth/metadata`,
  `/.well-known/oauth-protected-resource` and its `/mcp`) are sensitive too: they return public data, so
  only trace detail is lost, and a signed-in browser that opens one no longer leaves its session cookie
  in a trace. A new entry needs a `proof`, `{ "host": "<hostname>", "evidence": "<where the host is
  configured and why no browser cookie reaches it>" }`: the endpoint is served only on a host no browser
  cookie is scoped to. A bare reason is not proof, and a host under `academorix.com`,
  `academorix.online` or `localhost` (the session cookie's domains) is refused. An `auth: true` endpoint
  is never listed: the check refuses it, and one with a credential-shaped field or a token in its path.
- **The check** (T1): `node packages/academorix/cli/src/core/scripts/check/check-sensitive-credential-fields.mjs --only exposed` fails on any
  exposed endpoint (typed, raw or streaming) of the inventory that is neither sensitive nor listed, and
  cross-checks the inventory against the source with the TypeScript parser: a file that declares more
  `expose: true` endpoints than the inventory holds from it (an alias of `api`) fails.
- **Tools**: `sensitive` no longer says anything about an endpoint's data, so the action catalogue reads
  the endpoints that are never an AI or MCP tool for their data from
  `.generated/tool-sensitive-endpoints.json` (the set that was sensitive before the switch; a
  declared endpoint can say `meta.sensitive: true`). An endpoint whose data keeps it off tools is added
  there by hand. The list is committed (`.gitignore` un-ignores it) and no command writes it (ACA-3145).

**AuthData carries ids only.** Encore writes the authHandler's answer whole into the auth span of every
sampled request, sensitive or not, and into the `x-encore-meta-authdata` header of every
service-to-service hop. So AuthData holds ids and authorization state (`AUTH_DATA_KEYS` in
`packages/figentra/backend-kit/src/core/auth-data.ts`, pinned by its test; the authHandler passes its
answer through `slimAuthData`): no display name, no email, no session row id. A service that names
the person who acted fetches the name per request from identity (`services/platform/service-kit/caller-name.ts`, each
service's `caller-name.ts`; identity's internal `callerNames` is sensitive). The session travels as
`sessionRef`, an opaque per-session handle only identity opens (`identity/session-ref.ts`). AuthData
the server builds for itself names its actor in `actorLabel` ("Calendar sync"), never a person.

`sensitive` keeps the URL path in the trace. **A token in a path is recorded anyway**, so (T2)
`--only token-paths` fails on any path parameter, exposed or internal, named like a token: one word is
`token`, `secret`, `signature`, `sig`, `otp`, `password`, `passcode`, `credential`, `jwt`, `bearer`,
`nonce`, `cookie` or `authorization`, or the last word is `code`, `key`, `pin` or `ticket` (`:codeId`,
`:keyId` and any name ending in `Id` do not fire). The name is read without regard to case and inside
one run-together word too (`:apikey`, `:accesstoken`, `:urlsig`); the short names `t`, `tok`, `pwd`,
`passwd` and `hmac` fire as a whole word (`:t`, `:resetTok`; never reviewed); and every wildcard
(`*path`) counts whatever it is named (trace leak f2, f2v). `tokenPaths.baseline` (the F3 paths of 1 Dec 2026) is **empty**
since trace-leak lane 2 (f2) and stays empty. A `:key` or `:code` that names a thing (a setting, a form,
a sport, a public short link) or a wildcard mount is `tokenPaths.reviewed` with its reason; a `:token`,
`:secret` or `:signature` never is. An old path form kept for a dated window (old app builds, sent
emails, a provider's registered URL, a calendar subscription) is `tokenPaths.legacy`: it names its
`window` (`services/platform/service-kit/legacy-window.ts`), `removeAfter` (no later than 2027-01-31), `replacedBy` and
what it still `answers` (a hint, 410, its one write, or, with the CTO's `ruling`, its data); past
`removeAfter` the check fails until the route and the entry are deleted. While a legacy row is still
called, its path is recorded: each row's trace sampling is 0% in the Encore Platform dashboard for its
window (`apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md`).

Where a token goes instead: the request **body** (an API call), the **fragment** of a page link with a
POST exchange (an emailed link: `services/platform/service-kit/fragment-link.ts`), or, for a consumer that can only send
a bare URL (a calendar app, an uploader holding a presigned-style URL, a provider webhook, the RFC 8058
`List-Unsubscribe` one-click), the **query of a sensitive endpoint**: Encore 1.58.8 records
`rpc.path = uri.path()` (no query, `runtimes/core/src/api/endpoint.rs:724`) and writes `<redacted>` for
the whole payload of a sensitive endpoint (`trace/protocol.rs:228`, `:262`); `path_and_query` is never
written to a trace. A short-link code that only redirects to a public page and grants nothing is a
name; a code whose target carries a secret is a capability (`shortTargetCarriesSecret` in
`@academorix/domain`) and rides the fragment (`go.<apex>/#c=<code>`).

### The check

`node packages/academorix/cli/src/core/scripts/check/check-sensitive-credential-fields.mjs` (also `pnpm academorix check sensitive-credentials`) reads
the endpoint inventory (`apps/e2e/src/__tests__/api/inventory.json`, which `pnpm api:inventory --check` keeps fresh)
and walks every request field and every response field at any depth. A field is credential-shaped when
one word of its name (split at camelCase humps and `_` / `-`) is `token`, `password`, `secret`, `code`,
`otp`, `pin`, `key`, `signature`, `credential`, `cookie`, `authorization`, `ticket` or `passcode`, or its
plural, and its type can carry a secret (a free string or a list of them; never a boolean, number, enum
or date). So `inviteToken`, `api_key` and `backupCodes` fire; `postcode`, `keyboard`, `pinned`,
`hasPassword: boolean` and `code: "not_found" | "expired"` do not. It fails on an endpoint that holds
such a field, is not `sensitive`, and is not covered by
`packages/academorix/cli/src/core/scripts/check/sensitive-credential-fields-allowlist.json`. Its test,
`packages/academorix/cli/__tests__/ci/sensitive-credential-fields.test.mjs`, runs it over the repository in
`pnpm ci:scripts:test`.

When the check fails:

- **It is a credential**: add `sensitive: true` to the endpoint's options and run `pnpm api:inventory`
  (and `pnpm api:catalogue`). Never list it. A credential keeps the endpoint off AI and MCP tools: add
  its key to `.generated/tool-sensitive-endpoints.json` (the assistant's safety lines refuse a
  catalogue row marked `sensitive`: a `sensitive` row is never an AI or MCP tool), then regenerate
  `pnpm academorix gen mcp-manifest` and `pnpm academorix gen ai-tool-table`.
- **It is not a credential**: add the field to the allow-list with its reason. `fields` holds a name or
  path suffix that is never a credential anywhere in the API (`idempotencyKey`, `sportKey`,
  `errors[].code`); `endpoints` holds one field of one endpoint (`GET /me/referral`
  `response:code`, a referral code made to be passed on). The reviewer of the change checks the reason.

A name whose last word is `access` fires too (`siteAccess`, the signed access value of a
password-mode site), while `accessEndsAt` does not. A raw endpoint's path parameters are read as
request fields (`PUT /file-uploads/:token` fires).

A credential a raw or streaming endpoint reads from a header, the query or the body, and a credential
inside a whole `url` field, are out of the check's reach: such an endpoint says `sensitive: true` by
hand, and the repository test pins it. They are the pay link and scoreboard link creators, the
calendar feed creator (its `.ics` URL), the chat link start, the payment provider's onboarding link,
the erasure certificate links, the site picture and download proxies (`X-Site-Access`), the WhatsApp
verify handshake, the calendar push notifications and the OAuth client registration (its client
secret).

### Legacy links and traces (ACA-2990 F21)

An older emailed link (`/auth/verify-email?token=`, `/auth/magic-link/verify?token=`,
`/auth/delete-user/callback?token=`, `/auth/reset-password?token=`) is read for 30 days after the app release,
then the read is removed. Every one of them is answered by the raw Better Auth mount `/auth/*path`, which says
`sensitive: true`, with ONE redirect to the fragment form (`no-store`, `no-referrer`, nothing logged). The typed
legacy path forms (family invite preview, pay link, Oversight invitation, push device revoke) are sensitive
too. `packages/academorix/cli/__tests__/ci/legacy-token-traces.test.mjs` pins the mount, the redirect's
headers and that nothing logs the value, and fails on a new `legacy` allow-list entry under `services/` that no
pin covers. What it cannot prove is what Encore's trace keeps of a raw request's URL: read one staging trace of
`GET /auth/verify-email?token=x` once the window opens; if the query shows, the only fix is a redirect in front
of Encore (an edge or DNS change, the owner's), and the window's end is the other.

### Resend tracking stays off (ACA-2990 F19)

Resend click tracking rewrites every link in an email into a tracking URL that carries the original address,
and open tracking adds a pixel. Both are DOMAIN settings in Resend (the send call has no per-email switch), off
on `mail.academorix.com` and `academorix.com` (read by the CTO on 1 Dec 2026). Keep them off:
`node packages/academorix/cli/src/core/scripts/check/check-resend-tracking.mjs` reads both domains with GET
requests only and exits 1 when `open_tracking` or `click_tracking` is on, missing or not reported, and 2 when it
cannot prove it. It uses `RESEND_API_KEY` from the runner's environment (a full-access key; the sending key may
answer 401), declares no secret and prints no key; `--domains-file <json>` runs it offline. Its test,
`packages/academorix/cli/__tests__/ci/check-resend-tracking.test.mjs` (in `academorix test ci`), also pins that
no sender in the tree sets a tracking field, and `check links` already refuses `click_tracking: true` in
transactional code. The live check belongs on the box gate (never a GitHub workflow job).

### The website's older links (ACA-2990 F20)

`/auth/magic?token=` and `/join/<token>` get ONE redirect to `/auth/magic#token=` and `/join#token=` on the
website, behind the build value **`NEXT_PUBLIC_LINKS_IN_FRAGMENT`** (`on` = on, anything else or unset = off).
It is OFF in production, with the platform flag `identity.appLinksInFragment`: an app build from before
ACA-2952 reads only the query form, and the page's app button hands the app the form the page was opened with.
Turn both on together once the app release that reads the fragment is live. A `/join/<slug>` shorter than
eight characters stays on its path page. `apps/academorix/landing/src/functions/fragment-links.function.ts` holds
the switch; the pages take the fragment out of the address bar in the browser (`takeFragmentToken`).

### App links for `/join` (ACA-2990 F18)

`/join#token=…` is the bare `/join` page. iOS claims `/join`, `/ar/join`, `/ru/join` and the `/join/*` forms
(`/.well-known/apple-app-site-association`); Android's intent filters in `apps/academorix/mobile/app.json` claim the
same, `path` for the bare page and `pathPrefix` for the rest (a `pathPrefix` of `/join/` never matched `/join`).
`apps/academorix/landing/scripts/__tests__/join-route.test.mjs` pins both lists.

### Bank fields (ACA-2952 s2)

A full bank value in a request or response means `sensitive: true` too (AGENTS.md PII "Staff bank
details": the full IBAN, account holder, WPS routing code and MOL personal number never leave the
service except inside the audited bank CSV / WPS SIF exports). The check reads a field as bank-shaped
when one word of its name is `iban`, `bic`, `swift`, `routing`, `wps` or `mol` (or its plural), or two
words in a row make `accountNumber` or `accountHolder`, unless a word says the value is `masked`
(`ibanMasked`, `wpsPersonIdMasked` do not fire). A bank field is never allow-listed: the allow-list
refuses one, and no entry covers one. So the payroll endpoints that return the bank details' routing
code and account holder (pay profiles, payroll preview, pay runs, the staff file, finance settings),
the pay-profile save (the full IBAN) and the academy entity save (its IBAN) are sensitive, and so is
`POST /internal/files/generated`, which receives the bank CSV / WPS SIF as base64 (the repository test
pins it: a `base64` field is not name-shaped).

### A short-lived bearer link is a sensitive endpoint (ACA-3002)

A link that is live for a few minutes is a bearer credential while it lives: whoever holds it can
upload, download, pay, authorise or sign in. So every endpoint that hands one out or takes one in says
`sensitive: true`, as a class: the signed file links (download, status, upload, complete, the
incident, safeguarding, pickup-photo, support-file, entity, requirement and register document links,
the deletion confirmation), the Stripe Checkout, billing portal and Connect links, the OAuth
`authorizeUrl` of the calendar, Footbar and Meta Ads connects, the identity verification `launchUrl`,
the single sign-on test and sign-in `startUrl`, the raw `GET /public/sso/start` (its test ticket is in
the query) and the community clip `uploadUrl`.

The check reads a link by name: two words in a row that make `uploadUrl`, `downloadUrl`, `signedUrl`,
`startUrl`, `checkoutUrl`, `authorizeUrl`, `launchUrl`, `confirmationUrl`, `oauthUrl` or `oauthLink`
(`BEARER_LINK_PHRASES`) fire on a request or response field, and such a field is never allow-listed. A
link under a bare `url` (or a raw endpoint's query) is not name-shaped, so the allow-list's
`bearerLinks` list names its endpoint with the field and the reason; the check fails when a listed
endpoint is not `sensitive`, and reports it stale when the endpoint is gone. A new signed-link endpoint
that answers a bare `url` goes in that list the day it is built. A public short link or a feed image
URL is not a bearer link (it is made to be passed on and carries no authority); the check does not
read them.

### The two meanings of `sensitive` (ACA-3002)

Two flags shared the word. `meta.sensitive` in a service declaration means special-category data:
the client keeps no read of it (`gcTime: 0`) and the endpoint is no AI or MCP tool. Encore's
`api({ sensitive: true })` means the request and response stay out of traces. They drifted apart:
26 special-category endpoints (a child's medical card, safeguarding cases, incidents, marketing
consent) were still traced when this was checked (the first report counted 66 against an older
tree). So the registry flag was renamed (CTO ruling, 1 Dec 2026, ACA-3002 item 3): in
`services/endpoints.json`, and in what is generated from it (the hooks' query keys, the client
contract), the key is **`specialCategory`**, and **`sensitive` is never a key of the registry**:
`sensitive` is Encore's word for traces only. The declaration sites (`meta.sensitive`,
`http.sensitive`) keep their names. The rule is one way and the check enforces it: **an endpoint the
registry marks `specialCategory` is `sensitive: true` in Encore too.** The check reads
`services/endpoints.json` beside the inventory, fails on a `specialCategory` endpoint the inventory
does not mark, and fails on any registry row that has a `sensitive` key (`registrySensitiveKeys`, in
`sensitive-credential-fields.test.mjs` too). A registry row from a credential endpoint
(`http.sensitive` alone) is also `specialCategory` today, so the client keeps no read of it.

### Reviewed, not sensitive

The allow-list's `reviewed` list names an endpoint read by hand and left non-sensitive because
nothing on its wire is a credential, with the reason: the OAuth write step-up rule and the operator
step-up trail (both internal; the exposed step-up code sender is sensitive by default since trace leak
lane 1). An entry goes stale when its
endpoint is gone or turns sensitive. The step-up starts that hand out a one-time state (single
sign-on) or a WebAuthn challenge (passkey) are sensitive.

The bare `key` rule in `fields` matches a field named exactly `key` (`settings[].key`), never a camel
part: `apiKey` and `streamKey` still fire (the test pins it).
