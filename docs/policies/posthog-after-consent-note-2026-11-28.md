# PostHog in the console: loading after consent (note for privacy review)

28 Nov 2026 · ACA-2643 (console bundle diet, cut 5) · for Layla (privacy). This note describes
what the code does. It is not legal advice, and it does not decide anything for the privacy
review.

## What changed

- The console no longer ships PostHog's SDK (posthog-js) inside its own code.
- When a member allows analytics, and only then, the console adds one script: PostHog's own
  ready-made SDK file, fetched from PostHog's asset host for the project's region
  (`eu-assets.i.posthog.com` for the EU project).
- The events, their properties and their masking are the same as before. Only the place the SDK
  comes from has changed.

## Consent behaviour

| Moment | What happens |
| --- | --- |
| Before the member answers, or after they refuse | No PostHog code is loaded and no request goes to PostHog: no script, no cookie, no storage. |
| The member allows analytics | One script request goes to PostHog's asset host, and then the catalogued events go to the ingestion host (`eu.i.posthog.com`). |
| Replay | Replay stays masked (all text and inputs; images, video and canvas blocked) and stays off on medical, safeguarding, incident, community, messages and check-in routes, and during support sessions. |
| The member withdraws | Recording stops and sending stops. PostHog's own cookie and storage (its anonymous id and session) are deleted. Nothing more is sent from that tab. |
| A download fails (blocked, offline, or the file does not match) | PostHog stays off for that page. The console does not retry. |

- The console never sends a person id to PostHog. It never calls `identify`, and person and
  athlete ids are removed from events before they leave the browser.
- The script request carries no cookies and no `Referer`, so PostHog's asset host does not learn
  which console page the member is on.
- Like any web request, it does reach PostHog with the member's IP address and browser user
  agent. That happens only after consent, and the ingestion requests already did the same.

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
- A test fails the build when the installed package, the catalogue version and the pinned hash
  disagree. So a posthog-js upgrade must change the pin in the same reviewed change.
- A second check fails the build if any PostHog code ends up inside the console bundle again.

**Why PostHog's host and not our own copy.** PostHog's host serves pinned, unchanging versions
and allows the integrity check. A copy on our own host would only move the same bytes, and the
bundle plan rules that out as a way of hiding them from the size gate.

## Content Security Policy

| Surface | Policy |
| --- | --- |
| Desktop app | Its policy allows PostHog's ingestion origin and asset host only when the build has a PostHog key, and allows scripts only from the app itself and PostHog's asset host. Before this change, its policy blocked PostHog entirely. |
| Web console | It still sends only `frame-ancestors 'none'`. The full policy is planned in row 20.39, so there is no `script-src` or `connect-src` to widen yet. That row should name exactly these two origins. |

## Not changed

- The public landing still bundles posthog-js, with the same consent gate. It was out of scope
  for this change.
- PostHog's place in `sub-processors.md` and `processor-register.md` is unchanged (EU, only after
  consent). The privacy review may want to note that the asset host (PostHog's CDN) now receives
  one request per consenting member's page load.
