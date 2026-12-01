# DPIA note: the Meta ad-account connector and Boost (ACA-1521)

Status: **agreed. The owner's sign-off is recorded below (Layla, 29 Nov 2026).** The owner unheld
ACA-1521 on 28 Nov 2026 (late, via the CTO, FIG-88) and ruled that its privacy review counts as done
once this note, the PII rows and the sign-off record exist. Both features are behind per-academy Ops
switches that are off by default in every environment (`marketing.metaAds`, `marketing.boost`). No
Meta app is registered yet: until the owner writes its public id into `services/platform/service-kit/env-config.ts`
(`META_ADS_APP_ID`) and sets `MetaAdsAppSecret` and `MetaAdsTokenEncryptionKey`, connect answers
"isn't set up here yet" whatever the switch says. Tests use a fake Graph API and never call Meta.

Code: `services/academorix/marketing/src/modules/site/actions/meta-ads-config.ts` (configuration, keyring, the one fetch),
`meta-ads-graph.ts` (the only file that talks to Meta), `meta-ads-core.ts` (OAuth state, sealed token,
connection), `meta-ads-gates.ts` (switches and add-on), `api-meta-ads.ts`, `boost-core.ts`,
`api-boost.ts`, `meta-ads-fake.ts` (tests and previews only); `packages/academorix/domain/src/core/site/boost.ts`
(the rules, including the adults-only targeting and the two audiences). Migrations 51 and 52 of marketing.

## What it does

- **Connector.** A marketing manager connects the academy's OWN Meta ad account with Meta's consent
  screen (OAuth with PKCE). Academorix keeps a long-lived access token, sealed, and the list of ad
  accounts and Facebook pages Meta offered, and the manager picks one account and one page.
- **Boost.** One short guided flow, never an ads manager: a name, the advert's headline, text and a
  link to the academy's own page, an area around the venue, a daily budget and dates. The member who
  sends it approves it after a step-up (their second factor proved just now, audited; round 2), or,
  when the academy turns on "Require a second approver for boosts", another member approves it
  (never the one who made or sent it). Academorix then makes the advert in the academy's
  ad account (the academy pays Meta directly; Academorix never holds the money) and, when the boost
  also names the academy's own channels, schedules an ordinary marketing campaign to members who
  opted in.

## Processing

| Item | Answer |
| --- | --- |
| Purpose | Let an academy run a simple paid advert on Facebook and Instagram, and the same promotion on its own channels, from Academorix |
| Who starts it | Staff with `marketing.manage` connect and write; `marketing.approve` approves; both per academy |
| Data sent to Meta | The academy's own advert words and link, a point (the venue) with a radius, the daily budget in minor units of the account's currency, the dates, and age 18 to 65, plus, for the `guardians_nearby` audience, Meta's own "Parents (All)" family status (round 2, CTO 29 Nov 2026: the audience is the server enum `guardians_nearby | adults_18_plus`, both Meta's own targeting inside the venue radius, Advantage+ audience off). **No member, no list, no custom or lookalike audience, no interest, no email, no phone, no id of anyone** (`metaTargeting` is the only place targeting is built and `metaTargetingSafe` re-checks it before an ad set is made; a forged or unknown audience is refused; tests read what the fake received and the Graph adapter's source). The advert's picture (b1, 29 Nov 2026): one picture of the academy's media, as its EXIF-free copy, fetched once by Meta through a five-minute signed link. It may show athletes **only while every tagged athlete's photo consent covers advertising** (people's photo answer, the Consent Centre's Photo yes and its Marketing yes: the public website rule); never a name, never an untagged picture of athletes |
| Data received from Meta | The access token; the ad accounts (id, business name, currency, status) and pages (id, name) the connecting member may use; the chosen page's Instagram account by its @username only (shown on the Meta card; its id and every other field are dropped); Meta's ids for what the boost made; spend, impressions, clicks, reach and reported leads as totals, and the ad's review state (effective status). Everything else Meta sends (a page token, an owner, a person) is dropped by the parsers |
| Stored by Academorix | `meta_ad_connections` (sealed token, ids, names, who connected), `meta_ad_oauth_states` (state SHA-256, sealed verifier, ten minutes), `boosts` (the academy's words, area, budget, Meta's ids, totals, member user ids) |
| Subjects | Staff members who connect (their Meta user is behind the token; Academorix stores no Meta profile, email or name of them). Advert viewers are Meta's users, adults only, reached by area (all adults, or the ones Meta itself counts as parents); Academorix learns nothing about them beyond totals. Members who get the own-channel campaign are guardians and adult athletes who opted in, as with every campaign |
| Recipient | Meta Platforms Ireland Ltd as a separate controller of the academy's own ad account, under the academy's own agreement with Meta (Academorix acts for the academy as its processor) |
| Location | Meta processes in the EU and the US. What leaves for Meta is the academy's own business content and the connecting staff member's authorisation, under the academy's own agreement with Meta; no member's data leaves, except an athlete's likeness in the advert's picture, and only while every tagged athlete's photo consent covers advertising (the families' own yes, shown and revocable in the Consent Centre). Everything Academorix stores stays in the academy's region with the rest of marketing |
| Lawful basis | The academy's legitimate interest in promoting itself; the own-channel part keeps the campaign consent basis (an opt-in in both layers) |
| Retention | The token until disconnect, Meta's refusal (code 190) or tenant erasure; OAuth states a day after their end; boosts and their totals with the academy's marketing records (deleted by tenant erasure) |

## Threat model and controls

| Threat | Control | Test |
| --- | --- | --- |
| The token leaks to a client, log, audit or URL | Sealed at rest (AES-256-GCM, associated data = academy + a fresh connection key, so a copied blob opens nowhere else); sent to Meta only in the Authorization header with an `appsecret_proof`; no wire type has a token, id or Meta object id; nothing in the adapter logs; errors carry Graph's code only | `meta-ads.test.ts` (no secret on the wire or in the row; no secret in a URL; header + proof on every call) |
| A forged or replayed OAuth callback | Random 32-byte state, only its SHA-256 stored, consumed once atomically, ten minutes, bound to the academy and member; PKCE; an unknown, used or expired state never reaches Meta; callback rate-limited per network; `sensitive` (no URL in traces); fixed return address with one word | `meta-ads.test.ts` (single use, expired, unknown, oversize, cancelled) |
| A switch or the add-on ended between press and callback | The callback asks both again for the stored academy before exchanging the code | `meta-ads.test.ts` |
| Another academy reads or acts on a connection or a boost | Tenant from AuthData only; tables RLS ENABLE + FORCE; a foreign boost id answers not found | `meta-ads.test.ts`, `boost.test.ts`, `isolation.test.ts`, `migrations.test.ts` |
| One member spends the academy's money alone, or twice | Approval needs `marketing.approve`. The member who made or sent the boost approves only after a fresh step-up on their own session (never a support session), each step-up approving one boost (its hashed reference under a unique index), audited with who, when and the step-up's reference; with the academy's "Require a second approver for boosts" on, only a member who neither made nor sent it approves (server check + database CHECK, a failed setting read counts as on); approval claims the row once by version (a replay with the same key replays the answer, another key is refused; Meta is asked once) | `boost.test.ts` (round 2), domain `boost-approval.test.ts`, `migrations.test.ts` |
| An advert reaches a child, or carries a person | Targeting is built in one place: a circle and age 18–65, and for parents Meta's own parents status, nothing else; the audience is a server enum (a forged value is refused, no age is read from a request); `metaTargetingSafe` refuses any younger age, any list, custom, lookalike or saved audience before Meta is asked; an advert with a `{{…}}` field is refused; no member data is ever sent | `boost.test.ts`, `meta-ads-audience.test.ts`, `boost.test.ts` in the domain |
| An advert shows a child without consent that covers advertising | The picture check (`boostPictureCheck`, `pictureConsent`) runs on the server at send, at approval, just before Meta is asked and hourly while it runs; an untagged picture of athletes never passes; a Consent Centre Photo or Marketing no, or people's photo no / archive, pauses every advert whose picture tags the athlete at once (`boost-consent.ts`, reason `consent_withdrawn`), and it runs again only once every tagged athlete is covered; the console only shows the check (Continue disabled with the reason) | `boost.test.ts` (picture and photo consent), domain `boost.test.ts` |
| The own-channel part breaks marketing consent | It is an ordinary campaign requested by the sender and approved by the approver; the dispatcher re-checks every rule at send (guardians and adult athletes only, opt-in in both layers, allow-listed fields, never a child's name) | `boost.test.ts`, the campaign suite |
| An advert keeps spending after a switch, the add-on or the connection ends | Stopping is never gated; disconnect pauses every running advert first; the hourly check pauses on a switch off or add-on end and ends finished boosts; a half-made launch is deleted at Meta; an advert is only switched in the ad account it was made in | `boost.test.ts` |
| Money as floats | Budgets and spend are integer minor units; Meta's decimal text is parsed with integer arithmetic | domain `boost.test.ts` |

Out of model (runbook notes, not code): a member who removes Academorix in Meta's own settings while a
boost runs (the next call answers code 190: the connection is flagged and the advert must be stopped
in Meta Ads Manager, as the error says); Meta's own processing of its users.

## Owner sign-off record

| Step | Who | Date | Record |
| --- | --- | --- | --- |
| Privacy review agreed as done (PII rows, this note) | Owner, via the CTO (FIG-88) | 28 Nov 2026 | "Privacy reviews count as done (PII row + DPIA note + Layla records sign-off)" |
| Facts checked against the code, sign-off recorded | Layla (Privacy, an AI role of the Figentra team) | 29 Nov 2026 | This note; root `AGENTS.md` and `services/academorix/marketing/AGENTS.md` PII rows |

Before the switches turn on for a real academy: the owner registers the Meta app (Marketing API with
the scopes in `META_ADS_SCOPES`, redirect `<apiBaseUrl>/integrations/meta-ads/callback`) and passes
Meta's app review, then sets the two secrets in Infisical.
