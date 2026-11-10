# @academorix/analytics — agent rules

- Import only through the exports in `package.json`. Never reach into `src/core/*` from an app.
- Track only catalogued events with declared props (`defineEvents`, `p`). Add a prop to the catalog
  in a reviewed change; never pass free-form objects to `track()`.
- Redaction is the last line of defence and runs in `sanitizeProps`. Do not bypass it or add a
  path that sends raw props to a provider.
- Keys are never here. Apps read their own env var names and fall back to the debug adapter.
- No product literal anywhere in the package: a product keeps its event catalog in its own package
  (here `@academorix/definitions`), registers its type through `AnalyticsRegister`, and passes the
  catalog to `createAnalytics`.
- Never import from `services/` or `apps/`.
- Replay stays masked and off on medical and safeguarding routes (`REPLAY_BLOCKED_ROUTES`).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Person-identifying ids (`ath_`, `per_`, `usr_`, `stf_`, `enr_`, `doc_`, `dcs_`, `gdn_`) | never sent | Redacted by `PERSON_ID_PREFIXES`, even opaque |
| Emails, phone numbers, dates in free text | never sent | Scrubbed by `scrubLabel` and `sanitizeProps` |
| Analytics consent choice | browser storage on web (`storage.ts`); the `privacy.analytics` setting for a signed-in member | Consent is the record of who chose and when |
| Product events | PostHog or GA4, only after consent; debug adapter locally | Catalogued props only, no personal data |
| Ad conversions (`funnel_step` → `Lead` / a Google Ads label) | Meta Pixel, Google Ads — landing only, only after the separate `advertising` consent | Event name only, no props; no advanced matching / enhanced conversions on the client |
