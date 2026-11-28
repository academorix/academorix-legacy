# PostHog in the console: loading after consent (note for privacy review)

28 Nov 2026 · ACA-2643 (console bundle diet, cut 5) · for Layla (privacy). This note describes
what the code does. It is not legal advice, and it does not decide anything for the privacy
review.

## What changed

- The console no longer ships PostHog's SDK (posthog-js) inside its own code.
- When a member allows analytics, and only then, the console adds one script: PostHog's own
  ready-made SDK file, fetched from PostHog's asset host for the project's region
  (`eu-assets.i.posthog.com` for the EU project).
- The SDK asks PostHog for no feature flags and no remote settings (`advanced_disable_flags`).
  Neither the console nor the landing reads a flag. Features PostHog's project settings could
  otherwise switch on from PostHog's side are turned off in the code: heatmaps, dead clicks,
  exception capture, web vitals and surveys.
- Each event is sent in its own request at the moment it is captured: no batching
  (`request_batching: false`), so no batch waits on a timer, and no compression step
  (`disable_compression: true`), because the browser's asynchronous compression would make the
  request leave a moment after the event, possibly after a withdrawal. The requests are
  therefore uncompressed.
- Session replay is off. posthog-js starts a recording only on PostHog's remote settings, which
  the SDK no longer requests, so no recording is made or sent.
- The events and their properties are the same as before. The SDK no longer sends its own
  `$opt_in` event when a member says yes, so only catalogued events are sent.

## Consent behaviour

| Moment | What happens |
| --- | --- |
| Before the member answers, or after they refuse | No PostHog code is loaded and no request goes to PostHog: no script, no cookie, no storage. |
| The member allows analytics | One script request goes to PostHog's asset host. After that, the only requests go to the ingestion host (`eu.i.posthog.com/e/`), one catalogued event per request. There is no flags request and no remote-settings request. If a send fails (offline, blocked), posthog-js retries it while consent stands. |
| Replay | Session replay is off. The console still tells the SDK when the member's replay choice and the route would allow a recording (never on medical, safeguarding (cases, raising a concern), incident and return-to-play, community and messages routes, on the front-desk check-in station, or during support sessions), and the masking settings stay in the code (all text and inputs; images, video and canvas blocked). But posthog-js starts a recording only on PostHog's remote settings, which it no longer requests, so it records nothing and sends no recording. Turning replay back on with local settings only is a follow-up after launch. |
| The member withdraws | Sending stops and no further request goes to PostHog from that tab, retries included. Whatever the SDK still held to send is dropped: a failed send waiting for its retry, and anything queued. Every way the SDK sends (a new send, a retry on its timer or when the browser comes back online, a beacon when the page closes) is closed while consent is withdrawn, so even a send that was in flight at the withdrawal and fails afterwards is not retried. PostHog's cookie and its storage are deleted: its anonymous id and session (cookie and localStorage `ph_<project key>_posthog`) and its per-tab keys (sessionStorage `ph_<project key>_window_id` and `ph_<project key>_primary_window_exists`). One localStorage entry stays, `__ph_opt_in_out_<project key>`: posthog-js's record of the "no", which holds no id and keeps it from sending in that tab. A later yes turns it back. |
| A download fails (blocked, offline, or the file does not match) | PostHog stays off for that page. The console does not retry. |

## What an event carries

- The catalogued event and its allowed properties, plus the properties posthog-js adds itself:
  browser, operating system, screen and window size, language, time zone, a random anonymous id,
  a session id, the console's host name, and page addresses.
- Every page address is cut down before an event leaves the browser: the query string (search
  text, filters), the fragment, and any id-like path segment are removed (public ids, display ids
  such as `ATH-000123`, signed ids such as a record QR token `rqr_<id>.<signature>`, numbers,
  emails), and whatever follows a staff invite link (`/i/<code>`) or a record link (`/r/<ref>`)
  becomes `:id`. The address is decoded once and doubled slashes are collapsed before this, so
  `//i/<code>` and `/i%2F<code>` are cut like `/i/<code>`, and an address with a broken escape is
  replaced by `[redacted]` whole. So `/athletes/ath_7Qk2/medical?q=Reem` is sent as
  `/athletes/:id/medical`, and `/r/ATH-000123` as `/r/:id`. In a full address the scheme and
  host stay, any user name or password in it goes, and the same rule applies to its path:
  `https://console.academorix.com/i/<code>?q=Reem` is sent as
  `https://console.academorix.com/i/:id`.
- This applies to `$current_url`, `$pathname`, `$referrer`, to every property whose name ends in
  `_url`, `_referrer` or `_pathname` (for example `$session_entry_url`, `$session_entry_referrer`,
  `$prev_pageview_url`, `$prev_pageview_pathname`, `$initial_current_url`, `$initial_pathname`),
  and to any other property whose value is a full address, whatever its name, nested up to six
  levels deep (for example the `u` and `r` of `$initial_person_info`). It covers the event
  properties and any person properties the event carries. `$direct` (no referrer) is left as it
  is, and a full address that cannot be read is replaced by `[redacted]`.
- The console never sends a person id to PostHog. It never calls `identify`, and person and
  athlete ids are removed from event properties and from page addresses.
- A regression test runs PostHog's real SDK file behind the console's adapter with the network
  replaced, and checks the requests themselves: nothing before consent; no search text, name,
  invite code or person id in any request; no recording sent even when replay is allowed; and the
  storage above gone after withdrawal. On a fake clock it lets 35 seconds pass after a withdrawal
  and checks that not one request goes out: not for an event captured just before, not for a send
  that had failed and was waiting for its retry, not for one queued while the browser was
  offline, not for one in flight that fails afterwards, and not when the page closes. The same
  test shows that, while consent stands, a failed send is retried on that clock, so the quiet
  after a withdrawal is not an artefact of the test. It runs these checks on PostHog's script
  build (the console) and on the npm module build the landing bundles, where it also checks that
  an event captured just before a withdrawal has already left when the withdrawal happens.

## Requests and what reaches PostHog

- The script request carries no cookies and no `Referer`, so PostHog's asset host does not learn
  which console page the member is on.
- The event requests carry the console's origin in the browser's standard headers, not the page
  address.
- Like any web request, both reach PostHog with the member's IP address and browser user agent.
  That happens only after consent.

## Supply chain

**What is loaded.** One fixed file: `array.full.no-external.js` from posthog-js version 1.450.0,
at a versioned address that does not change
(`https://eu-assets.i.posthog.com/static/1.450.0/array.full.no-external.js`). This build
includes the replay recorder, which is never started (session replay is off), and loads no further
scripts. The console also turns off PostHog's
own loading of extra scripts.

**How it is checked.** The page names the file's SHA-384 hash (Subresource Integrity). If PostHog's
host ever served different bytes, the browser would refuse to run the file and analytics would
stay off. Nothing else happens.

**Where the hash comes from.** The hash is taken from the same file in the posthog-js npm
package that our lockfile pins and checks. On 28 Nov 2026 we confirmed that PostHog's EU and US
asset hosts serve byte-identical files at that address.

**How it stays honest.**
- A console test fails when the installed package, the catalogue version and the pinned hash
  disagree. So a posthog-js upgrade must change the pin in the same reviewed change.
- A check chained into the console build fails the build if any PostHog code ends up inside the
  console bundle again.

**Why PostHog's host and not our own copy.** PostHog's host serves pinned, unchanging versions
and allows the integrity check. A copy on our own host would only move the same bytes, and the
bundle plan rules that out as a way of hiding them from the size gate.

## Content Security Policy

| Surface | Policy |
| --- | --- |
| Desktop app | Its policy allows PostHog's ingestion origin and asset host only when the build has a PostHog key, and allows scripts only from the app itself and PostHog's asset host. Before this change, its policy blocked PostHog entirely. |
| Web console | It still sends only `frame-ancestors 'none'`. The full policy is planned in row 20.39, so there is no `script-src` or `connect-src` to widen yet. That row should name exactly these two origins. |

## For the privacy review to note

- While analytics is allowed, PostHog keeps its anonymous id and session in a first-party cookie
  and a localStorage entry (`ph_<project key>_posthog`). That entry also records the full address
  of the first page seen. posthog-js does not send it to PostHog here (no flags request, no
  `identify`), but as a first-party cookie the browser sends it with the console's own requests to
  Academorix's servers until the member withdraws.

## Known gaps (runbook notes)

Both sit outside this change's scope (no invite code, display id, QR token, public id or name in
any address property) and are tracked as one Backlog issue.

- **Withdrawal in one tab does not reach other open tabs.** A withdrawal stops sending, drops the
  queue and clears PostHog's storage in the tab where the member makes it. Another console tab
  already open keeps its own consent state and its loaded SDK until it is reloaded or the member
  withdraws there too; the console does not pass the change between tabs (no `storage` event or
  `BroadcastChannel` for consent). This was so before this change. Until it is fixed, the support
  answer to "I withdrew but another tab was open" is: close or reload the other tabs.
- **`$title` and campaign properties are not scrubbed.** The scrub covers address-valued
  properties only. posthog-js can also send the page title (`$title`), and, when the landing or
  console is opened from a campaign link, the campaign and click-id parameters it reads from the
  query (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `gclid`, `fbclid`
  and the like, also as `$initial_*` person properties). A page title or a campaign value that
  names a person would reach PostHog. The fix is to drop or scrub these in the same `before_send`
  step.

## Not changed

- The public landing still bundles posthog-js, with the same consent gate. It uses the same
  adapter, so the settings above (no flags or remote settings, the features turned off, one event
  per request, session replay off, the address scrubbing, no `$opt_in` event, nothing sent after
  a withdrawal, retries included, and the storage removed) apply there too.
- PostHog's place in `sub-processors.md` and `processor-register.md` is unchanged (EU, only after
  consent). The privacy review may want to note that the asset host (PostHog's CDN) now receives
  one request per consenting member's page load.
