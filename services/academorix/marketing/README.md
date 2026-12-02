# marketing (`services/academorix/marketing`)

Marketing (spec 048, Phase 1 + SMS by owner decision 2026-10-04): campaigns and single sends,
saved audiences, templates with allow-listed personalisation, the append-only consent ledger
and unsubscribe, results and reports, and the academy's marketing settings. Promotional
messages only — operational notifications and announcements stay in `services/platform/notifications`
and the console's Communication group.

Delivery is notifications' pipeline: each recipient × channel becomes one intent in category
`marketing` with `dedupeKey = mkt:<sendId>` (`deliverMarketing`). Notifications applies the
recipient's quiet hours, routes SMS through the academy's provider (Unifonic or Twilio, the SMS
port in `notifications/providers/`) and refuses a marketing intent without an opt-in in its own
read model (`syncMarketingConsent`) — the second consent layer.

## Rules

- Recipients are guardians and athletes aged 18+ (people's `marketingRecipients`); a minor —
  including a minor's own login — is never returned, whatever the filters (3.2).
- A pair is sent only with an effective opt-in for that person, channel and academy, and no CRM
  opt-out (`marketingBlocker`, 6.1, 6.9). The ledger is append-only (trigger), latest record
  wins, an opt-out wins a tie, `import_declared` never counts as an opt-in.
- Quiet hours (default 21:00–08:00 academy time, never shorter than 21:00–07:00) move a send to
  the end of the window; the frequency cap (default 3 per channel per 7 days, 1–7) skips the pair
  with reason `frequency_cap` (6.5).
- Above the approval threshold (default 200 reachable recipients) a campaign waits in
  `awaiting_approval` until a member with `marketing.approve` other than the requester approves.
- Every message carries its unsubscribe: an email link (+ `List-Unsubscribe` one-click), the
  STOP line in SMS, the preference line / deep link in in-app and push (6.2).
- Personalisation fields: `first_name`, `academy_name`, `team_name` only (3.4). No child's name.

## Automations

An automation is a saved audience + a wait (0–90 days) + a message. The dispatcher looks at
each active automation's audience at most every 5 minutes: the first look records who is already
there (`automation_enrolments.state = existing`, never messaged); anyone seen later is enrolled
`waiting` and, once due, gets one send per channel through the same `sends` pipeline
(`campaign_id` = the automation, `occurrence = 'automation'`), so consent, the CRM blocker, quiet
hours and the frequency cap apply, and a person is messaged at most once per automation; someone
held back by the frequency cap on every channel is enrolled `skipped`, not `sent`. Pausing enrols
nobody and hands nothing over: queued sends and people still waiting go out after it is switched
back on (late, by design — the message was already promised), and people who joined while it was
paused are enrolled then. Archiving skips queued sends and is final. Changing the wait re-times
everyone still waiting (`due_at = enrolled_at + new wait`). Changing the audience looks at the new
one afresh.

## Endpoints

| Endpoint                   | Method | Path                                         | Permission                    |
| -------------------------- | ------ | -------------------------------------------- | ----------------------------- |
| `marketingOverview`        | GET    | `/marketing/overview`                        | `marketing.view`              |
| `campaigns`                | GET    | `/marketing/campaigns`                       | `marketing.view`              |
| `campaign`                 | GET    | `/marketing/campaigns/:campaignId`           | `marketing.view`              |
| `createCampaign`           | POST   | `/marketing/campaigns`                       | `marketing.manage`            |
| `updateCampaign`           | PATCH  | `/marketing/campaigns/:campaignId`           | `marketing.manage`            |
| `scheduleCampaign`         | PUT    | `/marketing/campaigns/:campaignId/schedule`  | `marketing.manage`            |
| `approveCampaign`          | PUT    | `/marketing/campaigns/:campaignId/approve`   | `marketing.approve` (≠ requester) |
| `cancelCampaign`           | PUT    | `/marketing/campaigns/:campaignId/cancel`    | `marketing.manage`            |
| `testSendCampaign`         | POST   | `/marketing/campaigns/:campaignId/test-send` | `marketing.manage` (to self)  |
| `campaignResults`          | GET    | `/marketing/campaigns/:campaignId/results`   | `marketing.view`              |
| `audiences` / `createAudience` / `updateAudience` | GET / POST / PATCH | `/marketing/audiences[/:audienceId]` | view / manage |
| `audienceOptions`          | GET    | `/marketing/audience-options`                | `marketing.view`              |
| `previewMarketingAudience` | POST   | `/marketing/audiences/preview`               | `marketing.view`              |
| `marketingTemplates` / `createMarketingTemplate` / `updateMarketingTemplate` | GET / POST / PATCH | `/marketing/templates[/:templateId]` | view / manage |
| `automations` / `createAutomation` / `updateAutomation` | GET / POST / PATCH | `/marketing/automations[/:automationId]` | view / manage |
| `setAutomationStatus`      | PUT    | `/marketing/automations/:automationId/status` | `marketing.manage` (active · paused · archived) |
| `marketingReport` / `marketingReportCsv` | GET | `/marketing/reports`, `/marketing/reports/export` | `marketing.view` |
| `marketingSettings` / `updateMarketingSettings` | GET / PATCH | `/marketing/settings` | view / `settings.tenant.edit` |
| `personMarketingConsent`   | GET    | `/marketing/consent/:userId`                 | `marketing.view` or `registrations.review` |
| `recordMarketingConsent`   | POST   | `/marketing/consent`                         | `marketing.manage` or `registrations.review` |
| `myMarketingConsent` / `setMyMarketingConsent` | GET / PUT | `/me/marketing-consent` | the caller (opt-in: recipients only) |
| `unsubscribeLink`          | GET / POST | `/marketing/unsubscribe` (`#t=<token>`; one-click `?t=`) | **public** — random token, hashed, in the link's fragment (trace leak f2); GET only confirms; the legacy `/marketing/unsubscribe/:token` (`unsubscribe`) redirects GET to the fragment form and ends 2027-01-31 |
| `runDispatch` (cron `marketing-dispatch`, 1 min) | POST | `/internal/marketing/dispatch/run` | internal |
| `submitWebsiteLead`        | POST   | `/public/marketing/website-leads`            | **public** — the landing's fallback when its form email fails, and its CRM hand-off (`emailed: true`, landing `CRM_HANDOFF`) when it did not: validated, 10 / 10 min per IP + 300 / h overall (the hand-off has its own buckets), honeypot, idempotent on `ref`; emailed to the team inbox via notifications; a demo / DPA lead with the landing's edge proof is queued for the Twenty CRM while `marketing.crm.twenty` is on (a hand-off without the proof is dropped) |
| `myReferral`               | GET    | `/me/referral`                               | the caller (code made on first ask while the programme is on) |
| `referrals`                | GET    | `/marketing/referrals`                       | `marketing.view` (cursor-paginated; `status` pending · qualified · owed) |
| `applyReferralReward`      | PUT    | `/marketing/referrals/:referralId/reward`    | `marketing.manage` (one side owed → applied; repeat is a no-op) |
| `retryWebsiteLeads` (cron `marketing-website-leads-retry`, 5 min) | POST | `/internal/marketing/website-leads/retry` | internal — backoff 5 min → 6 h, 12 tries; row deleted once sent, purged after 30 days |
| `syncCrmLeads` (cron `marketing-crm-leads-sync`, 5 min) | POST | `/internal/marketing/crm-leads/sync` | internal — flag `marketing.crm.twenty` + `TwentyBaseUrl` / `TwentyApiKey`: each queued lead → Twenty Person (upsert by email) + Opportunity (deduped by ref); backoff 5 min → 6 h, 12 tries; row deleted once synced, purged after 30 days |

### The Meta ad-account connector and Boost (ACA-1521)

Both are per-academy Ops switches, off by default (`marketing.metaAds`, `marketing.boost`); the Meta
part also needs the Ads connector add-on (`ads_connector`) and a configured Meta app (`META_ADS_APP_ID`
in env-config + `MetaAdsAppSecret`). Stopping is never gated by a switch, the add-on or the module.

| Endpoint | Method | Path | Permission |
| --- | --- | --- | --- |
| `metaAdsConnection` | GET | `/marketing/meta-ads` | `marketing.view` |
| `connectMetaAds` | POST | `/marketing/meta-ads/connect` | `marketing.manage` + both gates → Meta's consent address (10 min, PKCE) |
| `metaAdsCallback` | GET (raw) | `/integrations/meta-ads/callback` | **public** — single-use hashed state; asks the switch and the add-on again; 302 to `/marketing/settings?metaAds=<word>` |
| `chooseMetaAdAccount` | POST | `/marketing/meta-ads/account` | `marketing.manage` (by random choice ids) |
| `disconnectMetaAds` | POST | `/marketing/meta-ads/disconnect` | `marketing.manage` (pauses running adverts, removes the grant, purges the token) |
| `boosts` / `boost` | GET | `/marketing/boosts[/:boostId]` | `marketing.view` |
| `createBoost` / `updateBoost` | POST / PATCH | `/marketing/boosts[/:boostId]` | `marketing.manage` (a draft) |
| `submitBoost` | PUT | `/marketing/boosts/:boostId/submit` | `marketing.manage` |
| `returnBoost` | PUT | `/marketing/boosts/:boostId/return` | `marketing.approve` |
| `approveBoost` | PUT | `/marketing/boosts/:boostId/approve` | `marketing.approve` (≠ maker, ≠ sender): makes the advert, schedules the campaign |
| `cancelBoost` / `pauseBoost` / `resumeBoost` / `endBoost` | PUT | `/marketing/boosts/:boostId/<verb>` | `marketing.manage` (resume asks every gate again) |
| `runBoostSync` (cron `marketing-boost-sync`, 1 h) | POST | `/internal/marketing/boost-sync` | internal — pauses adverts whose switch or add-on ended, ends finished boosts, refreshes counts, sweeps OAuth states |


Writes carry `Idempotency-Key` (24 h replay, `cache.ts`). Schedules are limited to 30 per academy
per hour and test sends to 20 per member per hour; the dispatcher hands at most 300 pairs per
academy per run.

## Events

- publishes `marketing-consent-changed` v1, `campaign-state-changed` v1 (`events.ts`), audit
  events for every campaign step, consent change and settings change (`audit-publish.ts`);
- subscribes to notifications' `delivery-updated` (results) and `inbound-keyword` (SMS STOP →
  opt-out, source `keyword`);
- subscribes to people's `athlete-registered` (signup: the guardians) and commerce's
  `invoice-changed` kind `paid` (payment: the payer) → `campaign_conversions` (`conversions.ts`):
  the latest `sent` / `delivered` send to that person in the last `CONVERSION_WINDOW_DAYS` (14)
  gets the conversion (last touch), once per source event. Results count them per channel.

## Referral programme (row 15.25)

Owner decision 2026-10-11 #10: one month free for both families. Settings `marketing.referralsEnabled`
(off by default), `marketing.referralRewardMonths` (1–3, default 1) and `marketing.referralQualify`
(`first_payment` default · `registration`). A family's 8-character code (`referral_codes`) is made
the first time it opens its invite. The join link carries `?ref=<code>`; people stores it on the
registration (only for a family new to the academy) and passes it in `athlete-registered.referralCode`
when the child is placed. `referrals.ts` then records one referral per new family (UNIQUE referee;
unknown code, self-referral or programme off record nothing), qualifies it on that family's first
paid invoice (`invoice-changed` kind `paid`) or at once under `registration`, and marks both rewards
`owed` (audited `referral.qualified`). Staff give the free month and mark each side `applied`
(audited `referral.reward_applied`). Ids only — names are resolved from identity per read.

## Integration stubs (parallel build)

- Marketing settings (done): the `marketing.*` keys are Setting Values (`settings-definitions.ts`);
  `settings.ts` reads them with `tenantValuesInternal` and writes through `importLegacyOverrides`.
  A former `marketing_settings` row is moved on its first read, then deleted.
- BYO SMS credentials (done): settings `secret` keys owned by notifications
  (`notifications/settings-definitions.ts`); former `provider_credentials` rows move on first use.

## Phase 2 (done)

- A/B tests (row 2.74): `campaigns.ab_test` (2–3 variants, 10–50 % test share, metric, 1–72 h
  wait); `sends.variant`. The dispatcher sends the test share first (stable hash per person),
  then `decideAbTests` picks the best rate (tie → A), audits `campaign.ab_winner` and queues the
  winner for everyone else. One-off campaigns only.
- CSV contact import with double opt-in (row 2.75, `imports.ts`): only the email column is read;
  members of this academy who are Recipients (guardians / adults, never a minor) get
  `pending_double_opt_in` / `import_declared` (never an opt-in) and a confirmation email; only
  their POST on `/marketing/confirm` (the token in the link's fragment, then the form body; trace leak f2)
  appends the opt-in (source `link`). Opted-out people
  are never asked again. Imports keep counts only; tokens are stored hashed.
  Link lifetime: setting `marketing.importConfirmDays`.

## Not yet

WhatsApp, credits / top-ups and metering (SMS already records provider, account model and units
per send), open / click tracking (provider events not wired yet — A/B on opened / clicked picks A
until they are).
