# DPIA addendum: Cloudflare Turnstile and Page Shield (ACA-2952, waves f1 and f4)

> **Addendum to `apps/academorix/docs/src/internal/policies/dpia-pilot-child-data.md`** (ACA-105) and to
> `apps/academorix/docs/src/internal/policies/dpia-sites-forms-bot-check.md`. Status: **draft for the DPO's review and for counsel. Not signed.**
> Prepared on 1 Dec 2026 by Layla (Privacy, an AI role); not legal advice. Privacy reviews never block (owner,
> 28 Nov 2026): this addendum ships with the PII row in `AGENTS.md` and the two rows in
> `apps/academorix/docs/src/internal/policies/processor-register.md`. Page Shield was switched on (monitor) on both zones on 1 Dec 2026, before
> this review; section 3 is the check the README asked for before `academorix.com` went on
> (`infra/cloudflare/README.md`, wave f4, "Switch on", step 0). **The CTO's decision on this review (1 Dec 2026) is
> in section 0.**
>
> Read: the box 1 hub, `development` at `0a6aeda9a9` and `fix/cf-wave1-applied-2026-12-01` at `f5c7422b29`
> (README and `page-shield.json`); Cloudflare's public documentation and Trust Hub on 1 Dec 2026 (section 9).
> Line numbers below are from those commits and may have moved.
> Roles: the academy is the controller of its members' data; Figentra Technologies FZ-LLC, which operates Academorix,
> acts for it; Cloudflare is a sub-processor. For the public landing and Help Centre, who is controller is open
> (FIG-81). **Counsel confirms the roles.**

## 0. Decisions and facts recorded on 1 Dec 2026 (CTO)

- **The fact this review found.** Page Shield keeps page URLs **with their path** (`first_page_url`, `page_urls`),
  even with `use_connection_url_path: false`: that setting covers connection targets only (section 2).
- **Page Shield is OFF on `academorix.com`** (production and GCP staging), and **nothing had been collected**: the
  CTO's read-only check found 0 scripts and 0 page URLs on both zones. `infra/cloudflare/page-shield/page-shield.json`
  says `off` for `academorix.com`, and the test pins it there; it goes on again only through a reviewed change.
  This is option B of section 3, and it closes the README's "Switch on" step 0 for now.
- **`academorix.online` stays ON (monitor) as the test bed**: staging-aws and internal tools, fake data only. The
  read-only `GET /zones/{id}/page_shield/scripts` is re-run there in 24 hours to see whether `first_page_url` and
  `page_urls` are filled on the Free plan (option A of section 3, run on test data instead of production).
- **Codes and tokens move out of URLs.** The product fix of option C (the staff invite code and the password reset
  token carried in the fragment, `#`, not the path or query) is promoted by the CTO as a separate HIGH item; it is
  not part of this change.
- **`remoteip` is no longer sent to Turnstile `siteverify`** (data minimisation): `services/id/identity/src/modules/identity/services/turnstile.service.ts`,
  `services/academorix/assistant/src/modules/ai_consent/functions/public-turnstile.ts` and the academy website forms' check
  (`services/academorix/marketing/src/modules/site/functions/challenge-provider.function.ts`, opt-in, default `first-party`) send the secret and the widget
  token only. `remoteip` is optional in Cloudflare's API [S14]; the rest of the check (action, host, fail closed) is
  unchanged.

## 1. What runs

| Item | Turnstile (wave f1) | Page Shield (wave f4) |
| --- | --- | --- |
| What it does | Tells people from bots on a form, without a puzzle | Lists the scripts our pages run, so a script nobody added is seen |
| Where | Console sign-up and web sign-in link; landing help chat; Help Centre Assistant; academy website forms only as an opt-in exception after counsel | Every proxied HTML page of the zones `academorix.com` (production and GCP staging: landing, Help Centre, console, academy sites) and `academorix.online` (staging-aws, test data only) |
| State on 1 Dec 2026 | Widgets exist (staging, production); **every switch off**, so no page loads the script; no IP address sent to `siteverify` (section 0) | Switched on (monitor) on both zones, then **off on `academorix.com`** (CTO, section 0); **monitor on `academorix.online` only**; reporting endpoint Cloudflare's own; connection URL path off; alerts off; Free plan |
| Evidence | `infra/cloudflare/turnstile.tf:17-24`; `services/id/identity/src/modules/identity/services/turnstile.service.ts` (`enforce: false`); `services/academorix/assistant/src/modules/ai_consent/functions/public-turnstile.ts`; `dpia-sites-forms-bot-check.md:3-5` | `infra/cloudflare/page-shield/page-shield.json`: `academorix.com` `off`, `academorix.online` `monitor`, `useCloudflareReportingEndpoint: true`, `useConnectionUrlPath: false`, `alerts.mode: off`; README wave f4, "The switch" |

## 2. Page Shield: what Cloudflare keeps

**How it collects.** Cloudflare adds a `content-security-policy-report-only` header to a sample of HTML responses.
It blocks nothing. The visitor's browser sends a report for each script to
`csp-reporting.cloudflare.com`, so Cloudflare sees the visitor's IP address and browser in transit. From the
reports, Cloudflare builds a list of scripts and the connections they make. [S1, S3]

**What it keeps, per script** (the API's fields): the script URL; `host` (the host it was seen on);
`first_page_url` (the page where it was first seen); `page_urls` (the most recent pages, up to 10); first and last
seen times; versions and their scores. The documented examples are full page URLs with their path (for example
`https://example.net/one.html`). [S4, S5]

**What `use_connection_url_path: false` does, and does not do.** It applies to **connection targets** only: the
URLs that a script on our page connects to. With it off, Cloudflare checks and keeps the target's host, not its
path, because a target URL "can sometimes include sensitive data such as session ID". [S2] It does **not** apply to
the page URL where a script or a connection was seen. **So page paths are kept despite the setting.** The repository
says the same: "Kept by Cloudflare: … the page a script was first and last seen on" (README wave f4, "What
Cloudflare keeps").

**The Free plan.** Both zones are on Free. Cloudflare's availability table: script monitoring yes; connection
monitoring no; cookie monitoring no; page attribution no. [S6, S7] So today:

- connections are not monitored at all, and the path setting has nothing to act on yet (it matters on a paid plan);
- cookie names are not collected (cookie monitoring is not on Free; the README no longer says they are kept);
- the dashboard does not show the page a script was seen on. The documentation **does not say** whether Cloudflare
  still collects and stores page URLs for a zone on the Free plan, or only hides them. **Unclear; to verify** (section 8).

**Query strings.** The documentation does not say whether `first_page_url` and `page_urls` keep a query string.
The examples show none. **Unclear; to verify.** Under the browser reporting standard, the fragment (after `#`) is
not sent; that is general knowledge, not from Cloudflare's pages. **To verify.**

**Retention.** "After 30 days without any report, Cloudflare will delete information about a previously reported
resource." [S5] A script that keeps being reported keeps its record, and its first page, for as long as it is
reported. Our bundles are named per release, so a release usually starts a new record and the old one ages out 30
days later (inference from how the apps are built; to verify). How long Cloudflare keeps the raw reports is not
stated. Cloudflare keeps log data about visitors "for a limited period of time". [S8]

**Location and transfer.** Cloudflare: "Metadata about this activity is processed on behalf of our customers in our
data centers in the United States and Europe." [S8] The Customer Metadata Boundary can keep Page Shield data in the
EU or the US, but it is part of the Data Localization Suite, an Enterprise-only add-on; our zones are Free, so it is
not in use. [S9, S10, S11] For data leaving the EEA, Switzerland or the UK, Cloudflare relies on the SCCs and the
Data Privacy Framework [S8]; the Trust Hub has no UAE page. **The basis for a transfer from the UAE is for counsel.**

## 3. The path risk: console and academy pages carry record ids, and one carries a code

`academorix.com` carries the console (`app`, `auth`, `console`, `staging.console`) and academy sites (README wave
f4, "What it covers"). Many console routes carry a record id in the path (`apps/academorix/console/src/app/router.tsx` at
`0a6aeda9a9`), for example:

| Route | Line | What the id points to |
| --- | --- | --- |
| athletes, `:id` | 1170 | a child's profile |
| families, `:householdId` | 1182 | a household |
| `health/safeguarding/:caseId` | 1786-1788 | a safeguarding case (special category) |
| `health/incidents/:incidentId` | 1791-1795 | an injury or incident report |
| `i/:code` | 962 | **a staff invite code: a credential, not an id** |

and `/reset-password?token=…` carries a reset token in the query (`apps/academorix/console/src/routes/reset-password.tsx:16-19`).

**Why it matters.** A page URL that Page Shield keeps could hold:

1. **A record id.** The id is opaque and Cloudflare holds no name next to it. But an id is linked to a person in
   our database, and a safeguarding case id in a third-party dashboard shows that a case exists at an academy.
   Whether such an id is personal data under the UAE PDPL is **for counsel**.
2. **A live one-time code.** The console takes the invite code out of the address bar at boot
   (`router.tsx:960-961`; `reset-password.tsx:17-19` for the token). But the scripts that load with the page load
   **before** the app boots, so their reports could carry the page URL with the code still in it (inference from how
   report-only policies work; to verify). The code would then be readable by anyone with access to the zone's
   client-side security data for as long as the record lives. Whether the code is single-use and short-lived is
   not verified here.
3. **Single-page navigation.** After the first page, the console changes the path without a new HTML response. A
   script loaded later (a lazy chunk) is reported with the page the person is on then, which may be an id path
   (inference; to verify).

**What the path setting mitigates.** The console calls our API with ids and codes in the request path. Those are
connection targets. With `useConnectionUrlPath: false` (pinned by `page-shield.mjs:116-118`), Cloudflare keeps only
the API's host, never the path, so an id or code in an API call is not kept. That is a real control for connection
URLs. It does not cover the page URL.

**Mitigating facts.** Monitor mode blocks nothing; only a sample of responses carries the header [S3]; on Free the
page URL is not shown in the dashboard [S6]; reports go to Cloudflare's endpoint, never our logs
(`page-shield.mjs:113-115`); `academorix.online` holds test data only.

**Options for the CTO and owner** (an owner decision; the review does not block). **Taken on 1 Dec 2026 (section
0): B for `academorix.com`, A on `academorix.online` (test data), and C promoted as a separate HIGH item.**

- **A. Keep both zones on and verify now.** The CTO runs one read-only call per zone,
  `GET /zones/{id}/page_shield/scripts` (and one script's details), and checks whether `first_page_url` and
  `page_urls` are filled on Free and whether any holds a query, an id path or `/i/`. If they are empty on Free, the
  risk is the in-transit report only. Recommended first step.
- **B. Switch `academorix.com` to `off` until A is done.** This is what the README's step 0 asked for. The landing
  and Help Centre lose script monitoring meanwhile.
- **C. Product changes, whichever of A or B:** carry the invite code and reset token in the fragment (`#`), which
  report standards do not send, instead of the path or query; this also keeps them out of Cloudflare's edge logs and
  referrers. A builder task; found-by-agent for the CTO to promote under the privacy exception.

## 4. Turnstile: what it reads, cookies, transfer, retention

**Signals.** Turnstile runs small non-interactive JavaScript challenges in the browser "to gather signals about the
visitor or browser environment": proof of work, proof of space, probing for web APIs, and other checks for browser
quirks and human behaviour. "Turnstile does not access, store, or transmit user communications, form entries, or
other page inputs." [S12] In managed mode, Cloudflare uses "client-side signals and risk levels" to decide whether
to show a checkbox. [S13] Our widget is managed (`turnstile.tf:21`) and rendered `interaction-only`
(`apps/academorix/console/src/components/signup/turnstile-field.tsx:17-18`).

**IP address.** The browser loads the script and challenge from `challenges.cloudflare.com`, so Cloudflare sees the
IP address. Our server used to send `remoteip` with the token to `siteverify` (`identity/turnstile.ts`; the public
AI only when our own Worker vouched for the address; the academy website forms' `marketing/challenge-provider.ts`).
`remoteip` is optional in Cloudflare's API [S14]. **Since 1 Dec 2026 it is not sent** (data minimisation, section 0):
`siteverify` gets the secret and the token only, and the check of the answer (success, `action`, host, fail closed)
is unchanged. We never log the token or the secret (`identity/turnstile.ts`; `public-turnstile.ts`).

**Cookies.** Pre-clearance (a `cf_clearance` cookie on our host) is off by default: "All widgets have pre-clearance
mode set to false and the security clearance is set to `no_clearance` by default." [S15] `turnstile.tf` sets no
clearance level, so **no `cf_clearance` cookie is set on our hosts by the widget** (to confirm on the live widget).
Cloudflare's mobile guide says Turnstile "relies on" cookies and local storage "to maintain state and track visitor
behavior" [S16], and the Challenge Platform uses `cf_chl_rc_*` cookies "for internal use" [S17]. So the challenge
frame on `challenges.cloudflare.com` may use its own cookies or storage. **Unclear which, and for how long; for
counsel with the Turnstile Privacy Addendum** (not read here, see section 8). Whether that storage needs consent
under the cookie rules that apply is **for counsel**; Turnstile is not in our consent banner today (to verify).

**Transfer.** As for Page Shield: Cloudflare's metadata in the US and Europe [S8]. For Turnstile, the Customer
Metadata Boundary covers analytics only and "there are no regionalization guarantees for the Siteverify API yet". [S9]
**Transfer basis from the UAE: for counsel**, as already asked in `dpia-sites-forms-bot-check.md:46-51`.

**Retention.** Ours: none (reason codes only, `dpia-sites-forms-bot-check.md:40-42`). Cloudflare's: not stated on
the pages read; the Turnstile Privacy Addendum is the source. **For counsel.**

## 5. Children

- Page Shield would sample academy sites on `academorix.com`, which children may open; it is off there (section 0),
  and nothing had been collected. When on, Cloudflare keeps no name, form content or response body (README wave
  f4). It sees the IP address and browser in transit.
- Turnstile is off. When on, academy website forms stay on the first-party check unless counsel confirms the
  exception (`dpia-sites-forms-bot-check.md:53-59`). Console sign-up and sign-in are for adults.
- A child's record id may appear in a kept page URL (section 3). The child is not named there.

## 6. Risks and controls

| Risk | Likelihood / impact (draft, for the DPO) | Control in place | Evidence | Remaining |
| --- | --- | --- | --- | --- |
| A page URL with a record id kept outside our region | Unlikely now / low to medium (safeguarding case ids are the sensitive case) | `academorix.com` off (nothing collected); `academorix.online` holds fake data only; Free plan hides page attribution | `page-shield.json`; [S4, S6]; README wave f4 | The 24-hour re-check on `academorix.online`; C before `academorix.com` goes on again |
| A one-time invite code or reset token kept in a page URL | Unlikely now / medium (a credential) | `academorix.com` off; code removed from the address bar at boot (after first scripts load) | `router.tsx:960-962`; `reset-password.tsx:16-19` | Option C (separate HIGH item); check codes are single-use and expire |
| An id or code in an API call kept as a connection URL | Low / medium | Connection URL path pinned off; on Free, connections not monitored | `page-shield.mjs:116-118`; [S2, S6] | None |
| Reports pass through our logs | None | Cloudflare's endpoint pinned | `page-shield.mjs:113-115` | None |
| Transfer of visitor IP and browser data to the US / EU | Certain when the page loads / low | Cloudflare DPA; SCC / DPF for EU-origin data; no IP address sent to `siteverify` | [S8] | UAE basis for counsel |
| Turnstile storage on the visitor's device | Possible when switched on / low | No pre-clearance cookie; script only when the server asks | `turnstile.tf:17-24`; `apps/academorix/console/src/functions/turnstile.function.ts:7-8`; [S15] | Counsel on cookies / consent |
| Turnstile data reaching Cloudflare before counsel | None today | All switches off; academy forms default first-party | `identity/turnstile.ts:57-58`; `public-turnstile.ts:30-31` | Switch-on order in README "Switch on" |

## 7. Questions for counsel

1. Is a Cloudflare-held page URL that carries an opaque record id (no name) personal data under the UAE PDPL, and
   does it change the answer that the id can point to a child's safeguarding case?
2. Does the existing Cloudflare listing (privacy policy and DPA Annex C, "protection against attacks",
   `dpia-sites-forms-bot-check.md:48-51`) cover Page Shield's script monitoring and Turnstile on our own pages, or
   do they need their own line?
3. What is the transfer basis for visitor IP addresses, browser data and page URLs from the UAE to Cloudflare in the
   US and EU?
4. Do Turnstile's challenge cookies or storage need consent, or do they count as strictly necessary for security?
   (Read with the Turnstile Privacy Addendum.)
5. For the landing and Help Centre (no academy involved), who is the controller, and is Figentra Technologies FZ-LLC's
   role there controller rather than processor (FIG-81)?
6. Is 30 days after the last report an acceptable retention for page URLs, or should the zones wait for a plan that
   lets us keep page attribution off?

## 8. Unverified

- Whether Cloudflare collects and stores `first_page_url` / `page_urls` for a zone on the Free plan, or only hides them (the
  read-only check is re-run on `academorix.online` 24 hours after 1 Dec 2026; section 0).
- Whether a kept page URL includes the query string. (Fragment: not sent under the reporting standard; general
  knowledge, not a Cloudflare page.)
- That initial script reports fire before the console boot removes the invite code; that lazy chunks report the
  current SPA path; that Page Shield samples the console Worker's HTML responses.
- How long Cloudflare keeps raw CSP reports, and the Turnstile data retention: the Turnstile Privacy Addendum
  (`https://www.cloudflare.com/turnstile-privacy-policy/`) and the Cloudflare DPA (`/cloudflare-customer-dpa/`) were
  not fetched (outside the two sources allowed for this review).
- Which cookies or storage the Turnstile challenge frame sets, and for how long.
- Who holds access to the Academorix Cloudflare account's client-side security data.
- Whether invite codes and reset tokens are single-use and how long they live.
- The meaning of `region = "world"` on the widget (`turnstile.tf:22`).
- Whether Turnstile is named in the consent banner or cookie notice.

## 9. Sources (Cloudflare, read 1 Dec 2026)

- [S1] How client-side security works: https://developers.cloudflare.com/client-side-security/how-it-works/
- [S2] Configuration settings, "Connection target details": https://developers.cloudflare.com/client-side-security/reference/settings/
- [S3] CSP HTTP header format: https://developers.cloudflare.com/client-side-security/reference/csp-header/
- [S4] Client-side security API (fields `first_page_url`, `page_urls`, settings `use_connection_url_path`): https://developers.cloudflare.com/client-side-security/reference/api/
- [S5] Monitor resources and cookies (30-day deletion; "First seen on"; "Seen on pages", up to 10): https://developers.cloudflare.com/client-side-security/detection/monitor-connections-scripts/
- [S6] Client-side security overview, "Availability" table: https://developers.cloudflare.com/client-side-security/
- [S7] Release notes ("script monitor now available in Free plan"): https://developers.cloudflare.com/client-side-security/release-notes/
- [S8] Trust Hub, GDPR (US and Europe data centres; SCCs and DPF): https://www.cloudflare.com/trust-hub/gdpr/
- [S9] Data Localization Suite, product compatibility (client-side security supports CMB; Turnstile siteverify no regional guarantee): https://developers.cloudflare.com/data-localization/compatibility/
- [S10] Data Localization Suite ("Enterprise-only paid add-on"): https://developers.cloudflare.com/data-localization/
- [S11] Customer Metadata Boundary (EU or US): https://developers.cloudflare.com/data-localization/metadata-boundary/
- [S12] Turnstile overview, "How Turnstile works": https://developers.cloudflare.com/turnstile/
- [S13] Turnstile widgets, "Managed mode": https://developers.cloudflare.com/turnstile/concepts/widget/
- [S14] Validate the token (`remoteip` optional; response fields): https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- [S15] Clearance, "Pre-clearance support in Turnstile": https://developers.cloudflare.com/cloudflare-challenges/concepts/clearance/
- [S16] Turnstile mobile implementation, "Cookie and storage issues": https://developers.cloudflare.com/turnstile/get-started/mobile-implementation/
- [S17] Cloudflare cookies, "Additional cookies used by the Challenge Platform": https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/

## 10. Sign-off

| Role | Decision | Date |
| --- | --- | --- |
| DPO (named, FIG-84) | | |
| Counsel | | |
| Owner | | |
