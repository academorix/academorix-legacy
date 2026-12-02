# 0021 — Academy website: `apps/sites`, a schema-driven site document, slug and custom-domain hosts

- Status: Proposed
- Date: 2026-10-17
- Amended by: ADR 0050 (2026-11-16, the website revamp: see its sections for this record); sections 8 and 9 below (2026-11-16 and 2026-11-17)
- Deciders: Claude (row 15.22); owner to confirm the host apex (row 3.14)
- Amends: ADR-0014 §7 (custom domains gain a purpose); spec 051 §68 (Website / Tenant CMS)
- Amended: 2026-11-26 §8 (the form bot check is a setting; Turnstile is an opt-in residency exception, ACA-1059)
- Amended: 2026-12-01 §10 by ADR 0083 (CTO, ACA-2942): the Turnstile opt-in covers website forms only, not public AI answers; Turnstile runs before every public AI answer, academy sites included.
- Amended: 2026-12-01 §8 and §10 (no visitor IP is sent to Cloudflare `siteverify`, ACA-2952)

## Context

Each academy needs a public website: its menus, pages, sections and SEO, on an Academorix host or
its own domain (spec 051 §68, row 15.22). ADR-0014 gives `<slug>.academorix.com` to the academy's
console and lets custom domains route to the console, so the website needs its own host rule. The
permission `site.content.edit` (owner, admin) exists; nothing stores or serves a site yet.

Spec 051 asks for a controlled, schema-driven page model — no raw HTML, no WordPress.

## Decision

### 1. One new app, no new service

- **`apps/sites`** — one multi-tenant Cloudflare Worker (Next.js through OpenNext, like `apps/web`)
  that renders any academy's site. It resolves the request host with `GET /sites/resolve?host=` and
  renders the returned document with the academy theme, HeroUI components and `ui.md` tokens. It
  caches each answer at the edge (short TTL, purge on publish later) and forwards the visitor IP.
- **Content lives in `services/comms/marketing`** (an academy's website is its promotional
  surface, next to campaigns and the website-lead fallback): table `site_documents`, one row per
  academy, `draft` + `published`. Tenant-owned, RLS ENABLE + FORCE, explicit `tenant_id`
  predicates. No new Encore service.

### 2. The site document

`SiteDocument` (`@academorix/domain/site`): `defaultLocale`, `menus.header` / `menus.footer`
(links to an existing page path, `https://`, `mailto:` or `tel:`), up to 20 `pages` (path, title,
allow-listed sections, optional SEO) and site SEO (title, description, `https://` OG image,
`noIndex`). Sections are a closed union: `hero`, `text`, `features`, `cta`, `contact`, `events`
(row 11.4: sessions, camps and trials the academy advertises, in its own words). Text is
per language (en / ar / ru); the default language is required. `validateSite` runs on save and
again on publish. New section kinds are added to the union, never as HTML or scripts.

### 3. Editing and publishing

`GET /marketing/site`, `PUT /marketing/site` (optimistic `version`, Idempotency-Key) and
`PUT /marketing/site/publish` — all `site.content.edit`. Visitors only ever see the published
copy. Saves and publishes are audited. The console editor was a later slice; it now exists as the Website editor at
`/website` (section 7, and section 9 for how it sits in the console).

### 4. Hosts

- `<slug>.<sites apex>` — one label, slug rules of ADR-0014 §2. The apex is a **separate
  registrable domain** from `academorix.com` (proposed `academorix.site`), so a public site never
  shares cookies or the console's wildcard with the signed-in app. It is the owner's call (row
  3.14); until set, `envConfig().sites.apex` is empty and slug hosts are off outside local.
- **Custom domains** gain `purpose` (`console` | `website`, default `console`). A website domain
  CNAMEs to `envConfig().sites.domainTarget` and is verified by the same TXT + routing check.
  Only a *verified website* domain resolves to a site; console and pending domains never do.
- Host → academy lookup is `tenancy.academyProfile({ host })` (`tenancy/site-host.ts`). Verified
  hostnames are public (they are in DNS), so a narrow RLS policy lets a transaction that sets
  `app.domain_lookup` read *verified* rows of any academy; the query filters status and purpose
  itself as well. The tenant used to read `site_documents` comes from that lookup, never from the
  request.

**Amendment, 2026-11-11 — interim apex under `academorix.com` (owner decision).** Until the
separate sites domain is bought, slug hosts are `<slug>.sites.academorix.com` in production and
`<slug>.sites-staging.academorix.com` in staging (`envConfig().sites`, routes in
`apps/sites/wrangler.jsonc`; the zone routes are more specific than the console's
`*.academorix.com/*`, so they win). `sites` and `sites-staging` are reserved workspace slugs.

- **Cookie consequence.** This gives up the "never shares cookies" property above. Production's
  session cookie is `Domain=academorix.com` (ADR 0014 §4: `__Secure-`, HttpOnly, SameSite=Lax), and
  the landing's ad-attribution cookies are on `.academorix.com` too, so a signed-in visitor's
  browser sends them to every `<slug>.sites.academorix.com` **and to every
  `<slug>.sites-staging.academorix.com`**: the staging apex is inside production's cookie domain.
  (Staging's own session cookie is host-only and goes to neither.) A production user who opens a
  staging site link therefore hands the production cookie to the staging Worker. **Accepted by
  the owner on 2026-11-12** ("fine for the staging academy sites"): staging stays under
  `academorix.com`, relying on the edge wrapper and its build gate below. The alternative, a
  staging apex outside `academorix.com`, was not taken.
- **Mitigation at the Worker.** The sites Worker drops `Cookie` and `Authorization` at its edge
  before the app runs, and any `Set-Cookie` on the way out (`apps/sites/custom-worker.mjs`,
  `lib/edge-request.ts`). The app reads `Host` and `CF-Connecting-IP` only, forwards only the
  visitor IP to `GET /sites/resolve`, logs nothing, and keys its cache by host. The one route that
  authenticates, `POST /api/revalidate`, keeps `Authorization` (its bearer token), never `Cookie`.
  The wrapper is the entry in every environment of `wrangler.jsonc`, and `build:cf` runs
  `scripts/check-worker-entry.mjs` first, so a deploy without it fails before upload. Tests:
  `apps/sites/scripts/site-edge.test.mjs`.
- **A site host is never a trusted origin (review 2026-11-12, S1).** The wrapper protects the
  Worker, not the browser: a page on a site host is same-site with `api.academorix.com`, and site
  hosts fall inside three wildcard lists — Better Auth's `trustedOrigins`
  (`https://*.academorix.com`), `isTrustedCallbackURL`, and the API's CORS list
  (`services/encore.app` `allow_origins_with_credentials`). Encore's CORS config has no
  exclusion and its documentation does not say whether `*` is bounded to one label; workspace
  hosts need the wildcard. So the refusal is in code, for every site apex of every environment,
  current and former (`ALL_SITE_APEXES`, `services/lib/site-hosts.ts`):
  - `isTrustedCallbackURL` refuses a site URL; `/auth/*` and a Better Auth plugin
    (`identity/site-origin-guard.ts`) refuse a request whose `Origin` is a site host and any
    `callbackURL` / redirect field (body or query) that names one, so no sign-in lands on a site;
  - the authHandler refuses a site `Origin` on every authenticated endpoint, whatever the
    credential. The CORS list itself is unchanged: a preflight from a site origin may still be
    answered, but the request is refused.
  - Every site answer carries
    `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'`
    (`connect-src 'self'` alone stops a page reading the API), HSTS, `nosniff`, and
    `X-Robots-Tag: noindex, nofollow` outside production (`apps/sites/security-headers.mjs`; static
    assets from `public/_headers`). Inline script and style stay allowed because Next writes the
    page data inline and the brand colour is a style attribute; content is still plain text in
    allow-listed sections, so an academy cannot write script.
  - A logo, favicon or share image may not point at one of our own hosts (`httpsUrl`,
    `apps/sites/lib/site-url.ts`): the browser would fetch it with the visitor's cookie.
  What all this does not remove: the cookie still travels to site hosts over TLS, so the
  separate domain remains the goal.
- **Known limits, recorded for after launch (re-review 2026-11-12).**
  - *Inline script is still allowed* (`script-src 'self' 'unsafe-inline'`). If script ever ran on
    a site host it could not read the API or post a form, but it could set cookies for
    `Domain=academorix.com` (cookie tossing against the console), read the non-HttpOnly cookies
    and send them out through an image URL, and fire blind same-site GETs through images.
    Follow-up: a per-request nonce minted in the Worker wrapper
    (`script-src 'nonce-…' 'strict-dynamic'`, passed to Next as a request header and sent on the
    response), which removes `'unsafe-inline'`.
  - *An image on a foreign host can redirect to one of ours.* `httpsUrl` checks the URL as
    typed; a 302 from `https://elsewhere.example/r` to an `academorix.com` host is followed by
    the browser, in some browsers with the session cookie. A blind GET only. There is no small
    fix short of proxying images, so API GETs must stay free of side effects.
  - `Origin: null` sent with the session cookie is refused by `/auth/*` and the authHandler.
    Requests that carry no `Origin` at all (plain image or navigation GETs) are not seen by
    the guard.
  - The build gate (`scripts/check-worker-entry.mjs`) runs the edge helpers on real requests,
    but no gate can stop a branch that edits the gate; staging deploys need no approval.
  All four end when the sites move to their own registrable domain.
- **Website custom domains stay off (review S2).** `sites.domainTarget` is `""` in staging and
  production, so tenancy refuses `purpose: "website"`: the zone's catch-all route sends an
  academy's own domain to the console Worker, not to the sites Worker. When they are switched on
  (a route for them on the sites Worker first), a custom domain becomes `primaryHost` only once
  it is live (`live_at`), never merely verified.
- **Moving to the separate domain later.** Set `sites.apex` to the new domain and add the old one
  to `sites.formerApexes`. A host under a former apex still finds its academy
  (`parseSiteHost`), `GET /sites/resolve` answers `moved: true` with `primaryHost` on the new
  apex (a verified custom domain stays primary when the academy has one), and `apps/sites`
  answers a permanent redirect to the same path there. Canonical, `og:url`, hreflang, the sitemap
  and JSON-LD ids already come from `primaryHost`, so they switch with the config. Keep the old
  wildcard DNS and route until search engines have followed the redirects.

**Amendment, 2026-11-26 — staging site hosts on `academorix.com` are one label (ACA-2171, CTO
decision under the owner's "apply all recommendations").** `<slug>.sites-staging.academorix.com` is
two levels under the zone. Universal SSL covers `academorix.com` and `*.academorix.com` only, so
those hosts never completed a TLS handshake, and the edge host check failed on them. Staging
academy sites on this zone move to the single-level host **`<slug>-sites-staging.academorix.com`**,
which the free certificate covers. No Advanced Certificate is bought.

- **Edge.** The staging edge Worker owns `*-sites-staging.academorix.com/*` (`apps/edge/src/owned.ts`)
  and sends `<one label>-sites-staging.academorix.com` to the sites Worker (`apps/edge/src/table.ts`,
  a `join: "-"` family). The leading-wildcard route is more specific than production's
  `*.academorix.com/*`, so it wins; the edge host check probes
  `edge-check-sites-staging.academorix.com` and proves it (the edge header, below 500). The
  two-level route is retired: never owned again, handed back to `academorix-sites-staging` if it
  still points at the edge, and deleted by the owner (`apps/academorix/docs/src/internal/runbooks/edge.md`).
- **Reserved suffix.** A workspace slug ending in `-sites-staging` is refused (the `-staging`
  pattern of `RESERVED_WORKSPACE_SLUG_PATTERNS`, `packages/academorix/domain`), so a production
  academy host `<slug>.academorix.com` can never be a staging site host. The sites Worker's preview
  check never treats a `-staging` label as a console origin.
- **Production is unchanged:** `<slug>.academorix.site`, and `<slug>.sites.academorix.com`
  redirecting to it.
- **The cookie note above still holds.** `<slug>-sites-staging.academorix.com` is inside
  production's cookie domain exactly like the two-level host was; the Worker wrapper and its build
  gate stay the mitigation.
- **Services (done 27 Nov, next amendment).** The host → academy lookup reads the new hosts.

**Amendment, 2026-11-27 — `<slug>-sites-staging.academorix.com` is staging's primary site host
(ACA-2171, CTO ruling).** Staging's academy sites are served, linked and made canonical on
**`<slug>-sites-staging.academorix.com`** only. Nothing redirects to `<slug>.academorix.online` any
more; the `.online` previews retire once staging matches.

- **The join apex.** `envConfig().sites.apex` for staging is `-sites-staging.academorix.com`: an
  apex that starts with `-` joins the slug into the same DNS label (`siteSlugHost`,
  `siteHostPrefix` in `services/lib/site-hosts.ts`), so the host stays one level under the zone
  and Universal SSL covers it. Tenancy's `parseSiteHost` accepts exactly one label in front of it
  that is a valid workspace slug; `a.b-sites-staging.academorix.com`, reserved and invalid slugs are
  no site at all (never a custom-domain candidate either).
- **Former hosts.** `academorix.online` and `sites-staging.academorix.com` are staging's
  `formerApexes`: `<slug>.academorix.online` and `<slug>.sites-staging.academorix.com` still find
  their academy and answer a permanent redirect **to** `<slug>-sites-staging.academorix.com` until
  they retire, never the reverse. Every apex, join or dotted, current or former, stays in
  `ALL_SITE_APEXES`: any host ending in `-sites-staging.academorix.com` (at any depth) is refused as
  an Origin and as a sign-in return address by identity (`isSiteHost`), in every environment.
- **Links.** Every staging site link is minted from that apex: tenancy's `academySiteHosts`
  (`slugHost`, `primary`, hence canonical, `og:url`, hreflang, the sitemap and JSON-LD), the publish
  purge, and the console Website editor's preview frame (`VITE_SITES_APEX=-sites-staging.academorix.com`
  in `tools/scripts/deploy-frontends.sh`, `siteOrigin` in the console's `website-model.ts`).
- **Hosts elsewhere.** The console Worker never treats a `-staging` label as a workspace (it
  answers 404, `RESERVED_LABEL_PATTERNS` = the domain's `RESERVED_WORKSPACE_SLUG_PATTERNS`); the
  WordPress plugin maps `<one label>-sites-staging.academorix.com` to the staging API and never
  accepts a `-staging` label as a console (approval page) origin.
- **Never indexed.** Every staging answer carries `X-Robots-Tag: noindex, nofollow` and
  `robots.txt` is `User-agent: *` / `Disallow: /` (AI crawlers named too) without asking the API;
  production is unchanged (`apps/sites/scripts/site-seo.test.mjs`).
- **Production is unchanged:** `<slug>.academorix.site`, `<slug>.sites.academorix.com` redirecting
  to it. staging-aws (`<slug>.sites.academorix.online`) is untouched until the `.online` hosts retire.

### 5. Public surface

`GET /sites/resolve` is `auth: false` by design (published site content), rate-limited per IP,
and answers `not_found` for every miss (unknown host, inactive academy, never published) without
saying which. It returns the academy's public branding and the published document only — no
tenant id.

### 6. Page cache and publish purge (row 15.22)

`apps/sites` keeps each host's `sites/resolve` answer for 60 s in the OpenNext cache (KV, tags in
D1), tagged `site:<host>`. `PUT /marketing/site/publish` then asks tenancy for the academy's hosts
(`academySiteHosts`: slug host + verified website domains) and posts them to the Worker's
`POST /api/revalidate`, which expires those tags. The call carries a shared bearer token (Encore
secret `SitesRevalidateToken` = Worker secret `SITES_REVALIDATE_TOKEN`) and goes only to
`envConfig().sites.purgeOrigin`, a host we own — never to an academy's domain, whose DNS the
academy can repoint. The purge is best effort: a failure leaves the 60 s window as the fallback
and never fails the publish.

### 7. Amendment, 2026-11-12 — site document v2 and live data (plan `cbc6fc6270:docs/plans/sites-builder-2026-11-12.md`)

Behind two flags (`sites.builder`, `sites.renderer`); an academy whose flags are off keeps exactly the behaviour
above. (Written as "off in staging and production"; superseded 2026-11-16: the flags are on everywhere from day 1,
ADR 0050 section 1.)

- **Document v2** (`@academorix/domain/site-v2`): stable ids, hide and spacing per section, an
  announcement, a header and footer of its own, the site-only design (preset, light / dark), and
  "from your academy" sections (programmes, weekly schedule, trials, fees, branches). Still typed
  fields in allow-listed sections. A v1 document is upgraded at read time (`upgradeSite`); stored
  rows are never rewritten.
- **Two checks instead of one.** Anything that reaches an attribute, a URL, an id, a style or JSON-LD
  is *safety*: checked on every save (autosave too), at publish, and again on every public read
  (`safePublicSiteView` drops a failing part). Required text, existing link targets and chosen
  records are *completeness*: checked at publish. No link may carry an internal id or the
  tenant-keyed public registration path. A v2 document is at most 256 KB.
- **Kept apart on the server.** The Website editor has its own endpoints (`/marketing/site/v2…`).
  The v1 editor's PUT refuses a v2 draft and its GET answers `canEdit: false` with the last v1 draft.
  The last v1 published document is kept (`classic_published`): the way back (revert) and what a
  sites Worker that cannot draw v2 is served — the Worker says it can (`/sites/resolve?accept=v2`).
  Deploy order: the Worker first, the API second. Publish compares document and renderer.
- **Live data is chosen, never assumed.** Every programme, schedule group, trial, plan and branch on
  a site is chosen one by one, with a public label typed in the document. `GET /sites/data?host=`
  (public, rate-limited, one `not_found`, tenant from the host) returns numbers, times, prices in
  integer minor units and enums for those records only, keyed by an HMAC under a per-academy salt;
  never a name, title, venue or note written in tenancy, scheduling or commerce, never a person,
  never an id that works elsewhere. Groups under six places and private sessions are never shown;
  availability is a word. Choices are re-checked as the editor, in the owning services. The answer
  is cached per academy and published version for at most 120 s and dropped when a chosen record
  changes at the source; the Worker never caches it.
- **Unpublish** (`PUT /marketing/site/unpublish`, audited): the site answers `not_found` at once.
- Migration: marketing 12 (11 is taken on remote branches).

### 8. Amendment, 2026-11-16: the exceptions of the revamp (audit w12)

Three places now differ from the policy of section 4. Each is narrow, tested and written here so the ADR
matches the code (`apps/sites/security-headers.mjs`, `lib/embed.ts`, `lib/preview.ts`). The decision record for
them is ADR 0050 section 2; this section is the same text kept beside the policy it amends.

- **Cloudflare Turnstile on form paths (plan sites-builder R6, "the one approved exception").** A public
  site never loads a third-party script, except `https://challenges.cloudflare.com` on the paths that draw a
  form with the security check: the trial and registration steps, the contact page and the form widget
  frames (`isFormPath`). On those paths only, the policy adds that origin to `script-src` and a
  `frame-src` for it (`contentSecurityPolicy(path)`, repeated in `next.config.mjs` `headers()`); `connect-src`
  stays `'self'`, so the check still cannot read the API, and every other path keeps the policy above.
  The Home page does not draw the register or question form in place for this reason (it leads to the
  form's page). Consequence for the cookie risk of section 4: on a form page, script from that one origin
  may run on a host under `academorix.com`; it could set a cookie for `Domain=academorix.com` (cookie
  tossing against the console) if Cloudflare's script were ever compromised. The Worker still drops
  `Cookie` and `Authorization` before the app and `Set-Cookie` on the way out, and the console refuses a site
  origin everywhere, so the risk is limited to tossing, which the follow-up nonce policy (limits above)
  and the separate site domain remove.
- **Residency.** Turnstile sees the visitor's IP address and browser signals in Cloudflare's network. The
  marketing service sends only the widget token to Cloudflare's `siteverify`
  (`services/academorix/marketing/src/modules/site/actions/challenge-siteverify.ts`); no visitor IP is sent to `siteverify` (1 Dec 2026). That is personal data leaving the UAE, the one exception to
  "all personal data stays in the UAE" for the public site. It is limited to a visitor who opens a form,
  carries no form content, and is recorded in the AGENTS.md PII row of the website booking forms. Open for
  the owner: confirm the exception, and add Cloudflare Turnstile to the processor and residency lists of
  the DPIAs under `apps/academorix/docs/src/internal/policies`.
- **Widget frames (`/~embed/<widget>`) and the editor's preview.** Both answer with `frame-ancestors` for
  one origin instead of `'none'`: a widget frame for the embedding page's origin only when the key's allowed
  sites list it (read by the Worker from `GET /sites/widget-access`, sent with the visitor's address and the
  Worker's proof so the API limits visitors, not the Worker), the console origin (the set-up preview) or
  `SITES_EMBED_FRAMING`; the preview for the token's console origin, `no-store`. Nothing else changes: no
  cookie, no `Authorization`, the same CSP otherwise.
- **Response headers added.** `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(),
  usb=()` and `Cross-Origin-Opener-Policy: same-origin` on every answer and on static assets. `img-src`
  stays `'self' https: data:` because the academy's logo, favicon and share image are the academy's own
  https URLs, which a static policy cannot name (the page's own pictures are same-origin, `/~img`); HSTS has
  no `includeSubDomains` because a custom domain's apex may carry subdomains the academy runs over http.

### 9. Amendment, 2026-11-17: the editor is a work surface, and Shopify has an embedded app

- **The Website editor is a route of the console shell, not a modal over it.** `/website` is a work-surface page
  (`apps/console/src/components/platform/work-surface/`, rule W1 to W12 in the design lane's `UI-STANDARD-NOTICE.md`, kept outside the repository under `.claude/worktrees/`): the rail
  folds to icons by itself and opens over the content, there is no page header, the top bar carries the
  breadcrumb "Website > page" and the four views (Website, Mobile app, Email, Invoice) as one segmented
  control, one 48 px toolbar holds the one Filter menu, and the pages list (start side) and the settings aside
  (end side) are docked panels that push the canvas (never under 640 px). Under 1000 px both are bottom sheets.
  Each person's panel choice is remembered in the user setting `website.editor.panels` (localStorage is the
  first paint). Nothing about the document, the endpoints, publish, schedule, the Beta confirmation or
  co-editing changed. One addition to the preview bridge (section 8, widget frames and the preview): the frame
  tells the editor about an Escape press made inside it (`{ source: "academorix-preview", type:
  "academorix:escape" }`, to the one console origin the bridge already uses).
- **Shopify: an embedded app beside the theme extension.** `integrations/shopify/academorix-app/` is a
  Cloudflare Worker (own host, `shopify.academorix.com`; no database, no cookie, no access scopes). It checks
  Shopify's session token, runs the public connect handshake of `integrations/CONNECT-CONTRACT.md` (request,
  poll, left), stores the one result in an app-owned metafield (the academy's public site address and publishable
  key), and answers the three privacy webhooks and the uninstall webhook. The theme blocks read that
  metafield first and keep the by-hand settings as the fallback. It adds no new way into academy data: the
  admin's yes on the console approval page still makes the key, and the key is the public one a widget already
  uses (ADR 0050 section 7). The app's two Worker secrets (`SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`) are set by a
  human through Infisical and the sync script. It has not been run against a real development store.

### 10. Amendment, 2026-11-26 — the form bot check is a setting; Turnstile is an opt-in residency exception (SITE-T35, ACA-1059)

CTO decision under the owner's "apply all recommendations" (26 Nov). It replaces the plan's
"Turnstile from day one" (`cbc6fc6270:docs/plans/sites-builder-2026-11-12.md` §9.1, R6): a website form no
longer sends every visitor to Cloudflare by default.

- **The setting.** `sites.forms.botCheck` (platform and tenant scopes; the academy edits it with
  `settings.tenant.edit` under Settings → Privacy → Website forms;
  `services/platform/forms/settings-definitions.ts`). Ops holds the global value and an academy may
  only tighten it (`stricterOnly: rank`, strictest first for residency): while the global value is
  `first-party` no academy can switch Turnstile on; once counsel confirms the exception and Ops sets
  the global value to `turnstile`, an academy may still keep the first-party check. There is no
  "off" value, so no academy can switch the check off. Two values:
  - **`first-party` (the default).** Everything runs on our own hosts (the region that holds academy
    data, Doha, Qatar today; ACA-2125) and **no third party sees the visitor**:
    a hidden honeypot field that must stay empty; a challenge signed per render and per host (HMAC
    over host, issue time, nonce and difficulty; secret by name `SitesFormSigningKey`, value set by
    the owner) that is refused when filled in under 3 s, older than 2 h or used before (the nonce is
    claimed once); a small proof of work the page solves in the browser (SHA-256, 16 leading zero
    bits); and rate limits per visitor network (5 / 10 min) and per site host (60 / h), taken
    first. The page policy is unchanged (`script-src 'self'`).
  - **`turnstile` (opt-in).** Cloudflare Turnstile replaces the proof of work; the honeypot, the
    signed challenge, the timing, the nonce claim and the limits still run. It is the **one
    residency exception** for the public site: Cloudflare sees the visitor's IP address and browser
    signals in its network, and the server sends only the token to Cloudflare's `siteverify`
    (secret by name `TurnstileSecretKey`); no visitor IP is sent to `siteverify` (1 Dec 2026). Fail closed: no token, no verifier, a
    failed check or an unreachable Cloudflare refuses the post.
- **Form pages only.** With `turnstile`, only a page that draws a form adds
  `https://challenges.cloudflare.com` to `script-src` and a `frame-src` for it
  (`formPageContentSecurityPolicy`, `apps/sites/security-headers.mjs`); every other page keeps the
  policy of §4, and `connect-src` stays `'self'` everywhere. The cookie-tossing note of the revamp
  (script from that origin on a host under `academorix.com`) applies to those pages only, and only
  for an academy that opted in.
- **Cloudflare is named in the notice.** The notice above the send button says which check runs
  (`apps/sites/lib/bot-check.ts`, en / ar / ru). With `turnstile` it names Cloudflare and says the IP
  address and browser details go to Cloudflare's global network; with `first-party` it says
  nothing leaves the academy's site. The console's setting text says the same before an academy switches.
- **Unknown means first-party.** A missing, unreadable or unknown value reads as `first-party`
  (`botCheckMode`, `siteBotCheck`), so an outage or a bad value never sends a visitor's data to a third party.
- **Records.** The check is `services/platform/forms/bot-check.ts` (reason codes only; nothing it
  sees is logged or stored besides the used nonce, for 2 h). The assessment, the transfer note and
  the notice text are `apps/academorix/docs/src/internal/policies/dpia-sites-forms-bot-check.md`. Cloudflare is already a listed
  sub-processor ("protection against attacks", "international networks") in the v1.0 privacy policy
  and DPA Annex C, so no legal version changes; the opt-in is recorded per academy by the setting's
  history (who and when).
- **Still to build (Stage 4 forms).** The public form endpoint and the form section that call this
  check and draw the notice; until they land, no academy site draws a form and neither value
  changes what a visitor's browser loads.

## Consequences

- One Worker serves every academy; adding an academy needs no deploy.
- Console domains and website domains are separate rows; one hostname can't be both.
- Owner actions: choose the sites apex (3.14), buy it, wildcard DNS + Cloudflare for SaaS fallback
  origin for `apps/sites`, set the per-environment values in `services/lib/env-config.ts`.

## Revival trigger

A visual page builder or free-form blocks: only if academies outgrow the section union; then add
kinds, never raw HTML.

## Rows

15.22 (this), 3.14 (host apex — owner), 20.15 / 20.27 (custom domains, ADR-0014).
