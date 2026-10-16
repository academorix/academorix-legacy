# @academorix/analytics — agent rules

- Import only through the exports in `package.json`. Never reach into `src/core/*` from an app.
- Track only catalogued events with declared props (`defineEvents`, `p`). Add a prop to the catalog
  in a reviewed change; never pass free-form objects to `track()`.
- Redaction is the last line of defence and runs in `sanitizeProps`. Do not bypass it or add a
  path that sends raw props to a provider.
- Keys are never here. Apps read their own env var names and fall back to the debug adapter.
- No product literal in the core: event names that belong to Academorix live in `ACADEMORIX_EVENTS`,
  and new shared behaviour takes a `define*()` factory.
- Never import from `services/` or `apps/`.
- Ad tags (`adapters/ad-pixels.ts`) are category `marketing`: they load only on the marketing
  choice (analytics never implies it), get a page view and `trial_started` only — never props, never
  advanced matching / hashed contact data. A new conversion is a catalog event first.
- A change to the stored consent shape bumps `CONSENT_SCHEMA` and migrates in `readStoredConsent`;
  a migrated record never gains a "yes" it did not have.
- Replay stays masked and off on medical and safeguarding routes (`REPLAY_BLOCKED_ROUTES`).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Person-identifying ids (`ath_`, `per_`, `usr_`, `stf_`, `enr_`, `doc_`, `dcs_`, `gdn_`) | never sent | Redacted by `PERSON_ID_PREFIXES`, even opaque |
| Emails, phone numbers, dates in free text | never sent | Scrubbed by `scrubLabel` and `sanitizeProps` |
| Consent choice (analytics, replay, marketing) | browser storage on web (`storage.ts`, record schema 2); the `privacy.analytics` setting for a signed-in member (analytics only; marketing is web, per origin) | Consent is the record of who chose and when; marketing defaults to denied and a v1 record migrates with marketing denied |
| Product events | PostHog or GA4, only after consent; debug adapter locally | Catalogued props only, no personal data |
| Campaign codes (`utm_*`), first touch | browser localStorage (`web/attribution.ts`), 90 days, per origin; cleared when analytics is refused / withdrawn | Functional storage. Ride on `signup_started` / `trial_started` as `p.utm()` (scrubbed) |
| Ad click ids (`gclid`, `fbclid`, `ttclid`, `li_fat_id`), first touch | landing localStorage (`academorix.landing.click-ids`), 90 days, **only while marketing is allowed**; cleared when it is not. Never stored by the console | Marketing data. Only travel in the sign-up link's URL, never in an event |
| Ad-platform signals (Meta pixel, TikTok pixel, LinkedIn Insight Tag; Google Ads via GA4 Consent Mode `ad_*`) | the platforms, only after **marketing** consent | A page view and the `trial_started` conversion, with no event property; no email, name or phone, no advanced matching |
