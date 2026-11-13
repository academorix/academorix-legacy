# marketing — agent notes

- Never send directly: hand recipient × channel intents to notifications (`deliverMarketing`)
  with `dedupeKey = mkt:<sendId>`. The `sends` row (UNIQUE campaign × occurrence × user ×
  channel) is the idempotency unit; never insert a second row for a pair.
- Consent is appended, never edited (`appendConsent`; the table has an append-only trigger).
  Every append is mirrored to notifications (`syncMarketingConsent`) in the same flow.
- Recipients come from people's `marketingRecipients` only — never build an audience from
  athletes directly; minors are excluded there.
- Personalisation is closed over `PERSONALISATION_FIELDS` (`@academorix/domain`). Never add a
  child's name, date of birth or any medical / safeguarding detail as a field.
- No address, number, IP address or message body per recipient is stored here; results are
  counts and statuses.
- Website leads reach the Twenty CRM only through `crm-twenty.ts`: demo and DPA requests only
  (`CRM_KINDS`), with a UUID reference, carrying the landing's edge proof (`leadPolicy` in
  website-leads.ts; `edgeClient().trusted`), behind the global flag `marketing.crm.twenty` (read
  with `config.platformCapabilityFlag`, trusted only from the store) AND the secrets
  `TwentyBaseUrl` + `TwentyApiKey` (through `readAppSecret`). Only `CRM_LEAD_FIELDS` go (never the
  free-text message); an existing Twenty Person is never changed (a form is unverified); never
  send an academy member, athlete, guardian or family to the CRM. The `emailed` hand-off has its
  own rate buckets. Tests use the fake in `crm-twenty.test.ts`, never Twenty.
- Settings are `marketing.*` keys (`settings-definitions.ts`), stored by the Settings Service and
  read / written through `settings.ts`; credentials are never
  marketing's (notifications owns the SMS port and its encrypted credentials).

## PII

| Data                                    | Table                   | Class    | Notes                                                                         |
| --------------------------------------- | ----------------------- | -------- | ----------------------------------------------------------------------------- |
| Consent records (user, channel, value, source, text version, actor, evidence) | `consent_records` | internal | append-only; evidence is free text with "no personal details" guidance; staff with `marketing.view`, the person themself |
| Recipient ids per send, status, reason  | `sends`                 | internal | user ids only; names resolved from identity per read, never stored            |
| Unsubscribe token                       | `sends.unsubscribe_hash` | internal | SHA-256 only; the token itself lives only in the email                        |
| Campaign / template content             | `campaigns`, `templates` | public  | the academy's own words; allow-listed placeholders, no child data            |
| Audience filters                        | `audiences`, `campaigns.audience` | internal | ids and enums; a single send lists ≤ 10 user ids                    |
| Automation content + enrolments (user id, state, due time) | `automations`, `automation_enrolments` | internal | user ids only; content is the academy's own words (allow-listed placeholders) |
| Recipient first name, language, team    | —                       | pii      | read from people at send time to personalise, never stored                    |
| Website form fallback (form kind, visitor name / email / answers, attempts) | `website_leads` | pii | global by design (no tenant, no RLS): written only by the public `submitWebsiteLead`, read only by the retry job; deleted once emailed to the team inbox, purged after 30 days; logs carry only kind + short ref |
| Website leads for the CRM (demo / DPA only: form kind, ref, work email, name / phone / academy / role / size / country / plan, Twenty ids, attempts) | `crm_leads` | pii | global by design (no tenant, no RLS): written only by `submitWebsiteLead`, with the landing's edge proof, while `marketing.crm.twenty` is on and Twenty is configured, read only by the sync job; never the free-text message; deleted once in Twenty, purged after 30 days; logs carry kind + short ref + step / status only |
| Short links (label, target URL with UTM, expiry, revocation, creator user id) and scan counts per UTC day | `short_links`, `short_link_scans`, `short_link_codes` | internal | a scan records only (link, day) +1: no IP, user agent, device or user id; `short_link_codes` is a global code -> tenant index for the public resolver (no personal data, no RLS); codes are HMAC-signed with `secret("ShortLinkSigningKey")` |
| Conversions (user id, campaign / send id, kind, source id, amount) | `campaign_conversions` | internal | signup (athlete id) or paid invoice (id + amount) within 14 days of a send, last touch; one row per source event; ids and amounts only, never names; shown only as counts in results |
| Academy website (draft + published `SiteDocument`, editor / publisher ids) | `site_documents` | public | the academy's own public words, contact details (address, social profiles) and advertised events (`events` sections: name, time, venue, price, booking link — row 11.4) (ADR-0021); no child data by UI rule, events never carry a person, roster or head count; edited with `site.content.edit`; the published copy is served by the PUBLIC `GET /sites/resolve` (v2: only `publicSiteView`, which drops the chosen record refs); v2 also keeps `classic_published` / `classic_draft` (the last v1 copies) and `data_salt` (random; keys the public live data) |
| Website shared live draft (Stage 3b, plan sites-builder §18, behind `sites.coedit`): the merged Yjs state of the draft, its size, the draft version folded in, the last persisting member's id | `site_live_documents` (migration 13, RLS ENABLE + FORCE) | public | exactly the draft's content (the academy's public words and chosen record refs), no person data; written only by `saveSiteLiveDocument` / `siteLiveDocument` (internal, called by site-sync as the member: own academy, `site.content.edit` re-read from iam, both flags); merged, never replaced, except a compaction rebuilt from the draft when no live session holds it; deleted by tenant erasure; logs carry the tenant id, sizes and codes only |
| Academy website live data (v2) | none stored; composed per request from tenancy / scheduling / commerce, cached 120 s per academy + published version (`siteDataCache`) | public | PUBLIC `GET /sites/data`: only records the academy chose one by one, with its typed labels; numbers, times, minor-unit prices, enums and an HMAC key; never a name, title, venue or note from the owning services, never a person; groups under six and private sessions excluded |
| Website preview grants and view handles (Stage 3a, plan sites-builder §10, review H1): token SHA-256 → tenant, user id, console origin, publish stamp, salt; the member's current token HASH; view-handle SHA-256 → grant hash, end time | cache only (`marketing/site-preview/:hash`, `marketing/site-preview-member/:tenant/:user`, 10 min, renewed by the editor; `marketing/site-preview-view/:hash`, 60 s) | internal | no plaintext token or handle is stored anywhere; the token travels only in headers (`X-Preview-Token`) between the console and the API, never in a URL; the framed address `/~preview/<handle>/…` carries a 60 s handle (24 random bytes, minted by `POST /marketing/site/v2/preview/view`) and `GET /sites/preview` answers `not_found` to a raw token; mint, view and read are `sensitive: true` (no payload or header in Encore traces); never logged by us; a renewal needs the current token; ends on DELETE (handles stop resolving with the grant), publish / revert / take-down, a lost `site.content.edit` (iam re-checked per read) or `sites.builder` off; `GET /sites/preview` returns only the draft's public view and live data for choices the member may make |
| Referrals (referrer / referee user ids, placed athlete id, code, status, reward states) | `referral_codes`, `referrals` | internal | ids only, names resolved per read; the family sees its own code and counts, staff with `marketing.view` the list; one referral per new family |
| Server-side ad conversions (row 20.16): founder email SHA-256, Meta `_fbp` / `_fbc`, GA4 client id, Google Ads click id (`gclid`), user agent, hashed event id | none (tenancy's `academy-signed-up` topic → `ad-conversions.ts` → Meta CAPI / GA4 MP / Google Ads `uploadClickConversions`, credentials in headers only); cache claim `marketing/adconv/…` (provider + event id, 7 days) | pii | Academorix's own sign-ups (adult founders) only, never an academy's members; published only with the visitor's Advertising yes; no plain email, name, IP or tenant id leaves; logs carry provider + HTTP status only |
