# Marketing analytics — launch campaign (public launch 2 Nov 2026)

How a trial is tied back to the post or ad that produced it. Code: `@academorix/analytics`
(`web/attribution.ts`, `adapters/ad-pixels.ts`), `apps/web/lib/analytics.tsx`,
`apps/console/src/lib/analytics.tsx`, `apps/console/src/routes/sign-up.tsx`.

## The flow

1. A visitor lands on `academorix.com` from a link carrying `utm_*` (and the platform's click id:
   `gclid`, `fbclid`, `ttclid`, `li_fat_id`). The landing keeps the **first touch** in localStorage
   for 90 days, in two records (`bindAttributionConsent`):
   - `utm_*` — functional storage, campaign codes only; never sent by itself; cleared when the
     visitor rejects or withdraws analytics.
   - click ids — they identify one ad click, so they are **marketing**: kept only once the visitor
     allows marketing (taken from the arrival URL at that moment) and cleared as soon as marketing
     is refused or withdrawn.
2. Every link to `console.academorix.com/sign-up` is decorated at click time with the stored params
   (params already on the link, such as `?plan=pro`, win) — click ids only while marketing is
   allowed. With GA4 consented, gtag's linker also adds `_gl` so the landing and console share one
   GA4 user.
3. The console stores the `utm_*` codes (plus `plan`) as its own first touch on `/sign-up` — never
   the click ids: each ad tag reads its own from the URL, and only loads with marketing consent —
   and sends:

| Event | Fires | Props |
| --- | --- | --- |
| `signup_started` | first input in the account form (`account-step.tsx`) | `plan`, `locale`, `utm_*` |
| `trial_started` | the academy was created (sign-up step 3 success, `sign-up.tsx`) | `plan`, `trial_days`, `locale`, `utm_*` |
| `trial_activated` | server-side, see below | `plan`, `hours_to_activate`, `utm_*` |

No email, name or phone is ever a prop (the catalog refuses such keys). `utm_*` values are scrubbed:
only `[a-z0-9._-]`, no run of 7+ digits; anything else arrives as `[redacted]`.

4. Ad tags (after **marketing** consent only — analytics alone never loads them; no replay, no
   props): Meta `StartTrial`, TikTok `StartTrial`, LinkedIn the event-specific conversion
   `VITE_LINKEDIN_TRIAL_CONVERSION_ID`. Each platform's own tag reads its click id from the console
   URL the landing decorated. Withdrawing marketing stops our sends, removes the injected script
   tags and calls Meta `consent revoke` / TikTok `revokeConsent` (a re-grant calls `grant`);
   LinkedIn has no consent API, so its loaded code stays in memory until the next page load and we
   send it nothing.

## Consent categories

The banner (landing and console) has "Accept all", "Reject all" and "Customise" (separate
switches). Categories are stored per origin (`academorix.landing.consent`,
`academorix.console.consent`):

| Category | Default | Opens |
| --- | --- | --- |
| necessary | always on | the site working, remembering the choice |
| analytics | denied | PostHog, GA4 events, GA4 `analytics_storage`, `utm_*` first touch |
| replay | denied (needs analytics; console only) | masked PostHog replay |
| marketing | denied (independent of analytics) | Meta / TikTok / LinkedIn tags, GA4 `ad_storage` + `ad_user_data` + `ad_personalization`, ad click ids |

Stored record shape is versioned (`CONSENT_SCHEMA`, now 2). A v1 record (from before marketing)
keeps its analytics / replay answers and reads marketing as **denied** — an earlier "Accept all"
never becomes a marketing yes; those visitors get marketing only by choosing it ("Cookie settings").
Bumping the policy version instead re-asks everyone.

Reopening: the landing footer's "Cookie settings" link; the console's account menu → "Cookie
settings".

### `trial_activated` — why server-side

"Academy + ≥ 10 athletes + ≥ 1 session within 3 days" is only honest where the data lives: a
browser check would miss owners who never revisit the dashboard (or decline analytics there) and
double-count across devices.

How it works (`services/platform/tenancy/activation.ts`, tenancy README "Trial activation"):

1. At `POST /signup/academy` the console sends `attribution`: the analytics consent and — only with
   consent — the GA4 client id (`_ga` cookie), the pricing-card `plan` and the first-touch `utm_*`.
   tenancy keeps them in `trial_activations` (utm scrubbed again server-side; nothing kept without
   consent). Academies created another way (sales, demo, seed) have no row and never activate.
2. tenancy follows people `athlete-registered` and scheduling `session-changed` (`created`). The
   first message that brings the academy to ≥ 10 distinct athletes and ≥ 1 session within 72 h of
   creation sets `activated_at` + `hours_to_activate` and publishes the domain event
   `trial-activated` v1 — once per academy.
3. tenancy's own subscriber sends `trial_activated` (`plan`, `hours_to_activate`, `utm_*`) to GA4
   over the **Measurement Protocol**, only when the founder had consented, once. It reuses the
   founder's GA4 client id, so the event joins their landing → console session in GA4; with no
   `_ga` cookie a fresh client id is used (the utm params still attribute it). Ad signals are sent
   as denied (`ad_user_data`, `ad_personalization`), matching the console's Consent Mode.

Server-side configuration (a human sets each):

| Where | Name | What |
| --- | --- | --- |
| `services/lib/env-config.ts` `GA4_MEASUREMENT_ID` (staging, production) | `ga4MeasurementId` | the same GA4 measurement id `G-…` as `NEXT_PUBLIC_GA_ID` (public, in code) |
| Encore secret (tenancy) | `GA4MeasurementApiSecret` | GA4 → Admin → Data streams → the web stream → **Measurement Protocol API secrets** → Create. `encore secret set --type <dev\|prod> GA4MeasurementApiSecret` |

Either unset → tenancy logs `trial_activated: GA4 measurement id or GA4MeasurementApiSecret unset,
not sent` and goes on; the activation itself is still recorded and `trial-activated` still published.
To make it a key event: once the first `trial_activated` shows in GA4 → Events, toggle **Mark as key
event** (same as `trial_started`, below).

Not covered: academies created before this shipped have no `trial_activations` row; athletes
archived after registering still count (the metric is "reached 10 within 72 h").

## UTM convention

| Param | Value | Examples |
| --- | --- | --- |
| `utm_source` | the channel | `instagram`, `tiktok`, `linkedin`, `facebook`, `google`, `x`, `youtube` |
| `utm_medium` | the format | `reel`, `story`, `carousel`, `post`, `cpc` |
| `utm_campaign` | the campaign | `launch-2026-11` |
| `utm_content` | the creative: `fNN-<lang>` | `f03-ar`, `f12-en` |
| `utm_term` | optional (paid search keyword, lower-case, `-` for spaces) | `football-academy-software` |

Lower-case, `-` instead of spaces, no personal data. Example:
`https://academorix.com/?utm_source=instagram&utm_medium=reel&utm_campaign=launch-2026-11&utm_content=f03-ar`

## GA4: `trial_started` as a key event, then Google Ads

The console sends `trial_started` to the same GA4 property as the landing (`VITE_GA_ID` =
`NEXT_PUBLIC_GA_ID`).

1. GA4 → Admin → Data display → Events: wait for `trial_started` to appear (up to 24 h after the first
   one; DebugView shows it at once), then toggle **Mark as key event**. Do the same for
   `signup_started` if you want it as a secondary signal.
2. GA4 → Admin → Data streams → the web stream → Configure tag settings → **Configure your domains**:
   add `academorix.com` and `console.academorix.com` (the code also sets the linker; this keeps the
   console from appearing as a referral).
3. GA4 → Admin → Product links → **Google Ads links**: link the Ads account.
4. Google Ads → Goals → Conversions → **New conversion action → Import → Google Analytics 4 → Web**,
   pick `trial_started`, category "Sign-up", count "One". Set it as a primary goal for the launch
   campaigns.

Note: GA4 runs with Consent Mode v2: all four signals start `denied`; `analytics_storage` follows
the analytics choice and `ad_storage`, `ad_user_data`, `ad_personalization` follow the marketing
choice, updated on every change. gtag.js itself loads only with analytics, so a visitor with
marketing but not analytics sends Google nothing; Ads reports modelled conversions for visitors
who did not allow marketing. Google signals stay off.

## Env names a human sets per environment

Public build ids, not secrets — set in Infisical `/ci` per environment (staging, prod);
`tools/scripts/deploy-frontends.sh --ensure-keys` creates any missing one as `__unset__` (= off).
Unset = that tag is off.

| App | Name | What |
| --- | --- | --- |
| landing | `NEXT_PUBLIC_GA_ID` | GA4 measurement id `G-…` (existing) |
| landing | `NEXT_PUBLIC_META_PIXEL_ID` | Meta pixel id |
| landing | `NEXT_PUBLIC_TIKTOK_PIXEL_ID` | TikTok pixel id |
| landing | `NEXT_PUBLIC_LINKEDIN_PARTNER_ID` | LinkedIn Insight Tag partner id |
| console | `VITE_GA_ID` | the same GA4 measurement id as the landing |
| console | `VITE_META_PIXEL_ID` | the same Meta pixel id |
| console | `VITE_TIKTOK_PIXEL_ID` | the same TikTok pixel id |
| console | `VITE_LINKEDIN_PARTNER_ID` | the same LinkedIn partner id |
| console | `VITE_LINKEDIN_TRIAL_CONVERSION_ID` | the event-specific conversion created in Campaign Manager ("Start trial", method: Insight Tag event) |

Platform setup: Meta Events Manager and TikTok Events Manager show `StartTrial` once the first trial
arrives; mark it as the optimisation event for the launch ad sets.
