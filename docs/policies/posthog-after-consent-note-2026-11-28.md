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
- The events, their properties and their masking are the same as before. The SDK no longer sends
  its own `$opt_in` event when a member says yes, so only catalogued events are sent.

## Consent behaviour

| Moment | What happens |
| --- | --- |
| Before the member answers, or after they refuse | No PostHog code is loaded and no request goes to PostHog: no script, no cookie, no storage. |
| The member allows analytics | One script request goes to PostHog's asset host. After that, the only requests are batches of catalogued events to the ingestion host (`eu.i.posthog.com/e/`). There is no flags request and no remote-settings request. |
| Replay | Replay stays masked (all text and inputs; images, video and canvas blocked) and stays off on medical, safeguarding (cases, raising a concern), incident and return-to-play, community and messages routes, on the front-desk check-in station, and during support sessions. |
| The member withdraws | Recording stops and sending stops, and no further request goes to PostHog from that tab. PostHog's cookie and its storage are deleted: its anonymous id and session (cookie and localStorage `ph_<project key>_posthog`) and its per-tab keys (sessionStorage `ph_<project key>_window_id` and `ph_<project key>_primary_window_exists`). One localStorage entry stays, `__ph_opt_in_out_<project key>`: posthog-js's record of the "no", which holds no id and keeps it from sending in that tab. A later yes turns it back. |
| A download fails (blocked, offline, or the file does not match) | PostHog stays off for that page. The console does not retry. |

## What an event carries

- The catalogued event and its allowed properties, plus the properties posthog-js adds itself:
  browser, operating system, screen and window size, language, time zone, a random anonymous id,
  a session id, the console's host name, and page addresses.
- Every page address is cut down before an event leaves the browser: the query string (search
  text, filters), the fragment, and any id-like path segment are removed, so
  `/athletes/ath_7Qk2/medical?q=Reem` is sent as `/athletes/:id/medical`. This applies to every
  property that holds an address: `$current_url`, `$pathname`, `$referrer`, and every property
  whose name ends in `_url`, `_referrer` or `_pathname` (for example `$session_entry_url`,
  `$session_entry_referrer`, `$prev_pageview_pathname`, `$initial_pathname`), in the event and in
  any person properties it carries.
- The console never sends a person id to PostHog. It never calls `identify`, and person and
  athlete ids are removed from event properties and from page addresses.
- A regression test runs PostHog's real SDK file behind the console's adapter with the network
  replaced, and checks the requests themselves: nothing before consent, no search text, name or
  person id in any request, nothing after withdrawal, and the storage above gone.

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
includes the replay recorder and loads no further scripts. The console also turns off PostHog's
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

## Not changed

- The public landing still bundles posthog-js, with the same consent gate. It uses the same
  adapter, so the settings above (no flags or remote settings, the features turned off, the
  address scrubbing, no `$opt_in` event, the storage removed on withdrawal) apply there too.
- PostHog's place in `sub-processors.md` and `processor-register.md` is unchanged (EU, only after
  consent). The privacy review may want to note that the asset host (PostHog's CDN) now receives
  one request per consenting member's page load.
