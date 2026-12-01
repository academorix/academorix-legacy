# DPIA: Footbar wearable data of minors (W10, ACA-934)

**Draft for counsel review.** This is not legal advice.

| | |
| --- | --- |
| Who reviews | Counsel or the data protection officer (DPO). Then the owner signs. |
| What we need back | (1) A yes or a fix on each row of sections 2 to 7. (2) An answer to each question in section 10. (3) The sign-off in section 12, or the changes needed before it. |
| By when | TO SET |
| Prepared | 26 November 2026, by the CTO's drafting agent, from the code on `development` (commit `8b099f243c`). Every fact names its file. Where the code does not answer, the text says "TO CONFIRM". |
| Decision behind it | CTO, 26 November 2026 (owner: "apply all recommendations"): a privacy assessment **is required** for Footbar data of minors. **Wearables stay off until it is signed.** |

Related: `services/coaching/wearables/AGENTS.md` and `README.md`, `AGENTS.md` (PII table: Footbar rows),
`apps/academorix/help/src/internal/policies/dpia-stylised-avatars.md` (the shape this note follows), `apps/academorix/help/src/internal/policies/dpia-video-analysis.md`
(fuses Footbar data with video), `apps/academorix/help/src/internal/policies/tenant-erasure.md`, `apps/academorix/help/src/internal/policies/legal/v1.0/dpa.en.md` (Annex A lists
"wearable data, where a guardian connects a device"; Annex C lists Footbar), `apps/academorix/mobile/src/content/store/app-privacy.md`,
ACA-932 (store privacy text on wearables). The consent wording the family and staff see is in the review sheet
`cbc6fc6270:docs/history/reviews/footbar-consent/footbar-consent-review.csv` (made by `make.mjs` in the same folder).

## 1. Status today

- **Off everywhere that matters.** The `wearables` module is off for the pilot and in staging
  (`packages/academorix/api/src/flags.ts`: `pilot: false`, `staging: false`). The production Footbar app "Academorix" (app 1305) was
  registered on 2026-11-28 and its public client id is set (`services/lib/env-config.ts`:
  `FOOTBAR_PRODUCTION_CLIENT_ID`), so Footbar is configured but not on: the module flag is what keeps connect
  closed until an operator turns `wearables` on for one academy.
  The flag expires on 2027-03-31 (`flags.meta.ts`: "waits for a Footbar account and the FootbarClientSecret").
- **The code is built.** Connect, consent record, token storage, import, matching to sessions, EPTS (paid match
  timeline), coach suggestions, disconnect and tenant erasure all exist and are tested.
- **The store labels declare no fitness data** while the module is off (`APP-PRIVACY.md`, `PLAY-CONSOLE.md`). They
  must change the day it is turned on (section 8, F6).

## 2. Processing

| Item | Answer | Source |
| --- | --- | --- |
| Purpose | Show an athlete's measured training and match load (distance, sprints, speed, shots, 5-minute splits) to their coaches, guardians and the athlete. Match sessions to the academy's schedule. Suggest PlayerCard rating changes that a coach must approve. | `packages/academorix/domain/src/wearables.ts` (header, `applySuggestion`), `services/coaching/wearables/README.md` |
| Controller / processor | The academy is the controller. Figentra Technologies FZ-LLC is the processor. Footbar is a sub-processor (DPA Annex C: "Footbar — optional wearables integration, only when a guardian consents"). | `apps/academorix/help/src/internal/policies/legal/v1.0/dpa.en.md` §17 |
| Subjects | Football athletes of the academy, **mostly children**. Only athletes with an active enrolment in a sport Footbar supports (football) can connect. | `checkCanConnect` in `wearables.ts`; `WEARABLE_PROVIDERS.footbar.sports = ["football"]` |
| Device | Footbar Meteor tracker. The platform app uses the scope `read_from_trackers` (the academy's own fleet of trackers lent to players), decided 2026-09-28. | `WEARABLE_PROVIDERS.footbar` |
| Data in (from Footbar) | Session list and session detail: title, activity (match, small-sided, training, running), position, start and end, metrics in SI units. Profile: user id, nickname, preferred foot, preferred position, first and last name (read to confirm the link). | `packages/shared/integrations/footbar/src/schemas.ts`, `wearables.ts` (`WearableMetrics`) |
| Data stored | See section 3. | `services/coaching/wearables/migrations/1_wearables.up.sql` |
| Not stored | Date of birth, height and weight from the Footbar profile (dropped on read). The raw EPTS position stream (only aggregates are kept). OAuth tokens in plain text (sealed, section 7). | `schemas.ts` (profile comment), `epts-metadata.ts`, `AGENTS.md` (wearables) |
| Lawful basis | Consent of the guardian, recorded before connecting ("Share Footbar data with <academy>"). TO CONFIRM: the basis for an adult athlete (18+), who cannot connect themself today (section 8, F5). | `connect.ts` (`consent` must be `true`), `AGENTS.md` PII table |
| Special category | Not health data by design, but classed **"pii (health-adjacent)"**: physical performance and workload of a child. Treated with the same care as health data. | `services/coaching/wearables/AGENTS.md` |
| Scale | Per academy that turns it on. Every session a connected athlete records on an academy tracker. TO CONFIRM: expected athletes per academy in the first year. | — |
| Cost data | A paid per-match timeline (EPTS) is billed to the academy, after a coach or admin confirms the price. The cost posts to the academy's ledger. | `epts.ts`, `services/money/finance/subscriptions.ts` |

**Why a DPIA is required:** systematic monitoring of children's physical activity, by a new technology (wearable
tracking), with data shared with a third-party processor, and data used to inform an assessment of the child
(PlayerCard suggestions).

## 3. Data and retention

| Data | Where | Class | Kept for | Source |
| --- | --- | --- | --- | --- |
| Consent record (athlete, provider, who granted it, when, when revoked) | `data_consents` | internal | Kept after revoke (`revoked_at` set). Deleted with the academy (tenant erasure). TO CONFIRM: a fixed period after revoke. | migration `1_wearables.up.sql`; `connect.ts` disconnect |
| Connection (status, scope, Footbar user id, who connected, consent id, last sync) | `connections` | internal | Until disconnect sets it to revoked; row kept. Deleted with the academy. | same |
| OAuth access and refresh tokens | `connections.token_blob` | secret | Until disconnect, Footbar revocation or `invalid_grant`; then purged. | `AGENTS.md` (wearables), `purgeConnection` |
| PKCE verifier, OAuth state | `oauth_states` (global) | secret | 10 minutes (state stored as a SHA-256 hash only). | migration; `connect.ts` `STATE_TTL_MS` |
| Footbar user id to connection map | `footbar_users` (global) | internal | Deleted on disconnect. | `connect.ts` |
| Session metrics and title | `wearable_sessions` | pii (health-adjacent) | **No time limit.** On disconnect the family chooses "Keep imported stats" or "Delete imported stats". Deleted with the academy. | `connect.ts` `keepImported`; `erasure.ts` |
| EPTS aggregates (speed bands, accelerations, shots, game phases) | `epts_requests.summary` | pii (health-adjacent) | As sessions. Also holds the requesting staff member's name (`requested_by_name`). | migration |
| Card suggestion evidence (metric, value, sessions behind a suggestion) | development `card_suggestions.evidence` | aggregates | TO CONFIRM: not covered by the wearables disconnect choice. | `services/coaching/development/migrations/5_wearable_suggestion_evidence.up.sql` |
| Placements read model (athlete, team, sport, scope path) | `athlete_placements` | internal | Follows enrolments. | `readmodel.ts` |
| Webhook dedupe keys; weekly request meter | `webhook_deliveries`, `request_budget` (global) | no PII | TO CONFIRM: no purge found. | migration |
| Audit events (consented, disconnected) | audit log | ids only | Audit retention. | `connect.ts` `recordAudit` |

Names shown in the views (athlete, who connected, who consented, academy) are read at display time and never stored
in this service (`names.ts`), except `requested_by_name` above.

## 4. Processor and region

| Item | Answer | Source |
| --- | --- | --- |
| Our hosting | Google Cloud, Doha, Qatar (me-central1), backups in the same region; planned move to AWS UAE (me-central-1) with 14 days' notice. | DPA §8 |
| Footbar API | `https://api.footbar.com` (OAuth 2 with PKCE, then REST). One Academorix platform app serves every academy. | `packages/shared/integrations/footbar/src/pkce.ts`, `README.md` |
| Footbar's processing location | TO CONFIRM: where Footbar stores and processes data. Not stated in our DPA (CHANGES.md §10 item 16) or on the Trust page ("Not stated in our DPA"). | `apps/academorix/help/src/internal/policies/legal/v1.0/CHANGES.md`; `apps/academorix/landing/src/constants/marketing/content/docs/land/trust.constant.ts` |
| Footbar contract | TO CONFIRM: a signed processor agreement (DPA) with Footbar, its terms on children's data, sub-processors, deletion on request and breach notice. | — |
| What flows to Footbar from us | The OAuth authorise and token calls, and API reads naming the Footbar user id and session ids. We send no name, date of birth or academy record. The family signs in to Footbar on Footbar's page; their Footbar password never reaches the academy. | `connect.ts`, `footbar.ts`; catalog key `mobile.footbar.connect.password` |
| What flows from Footbar | Session data (section 2). Webhooks are unsigned "hints": the body is never trusted, the service re-fetches through the API. The webhook path carries a secret token. | `webhook.ts`, `AGENTS.md` (wearables) |
| Transfer | Data moves between Footbar's location and Doha. TO CONFIRM: the transfer basis under the UAE PDPL and the Saudi PDPL once Footbar's location is known. | DPA §8 |

## 5. Consent and withdrawal

| Step | What happens today | Source |
| --- | --- | --- |
| Who can connect | Holders of `wearables.connect`: a **guardian for their own children** (`own-children`), and the **owner and admin** roles, which hold every permission (`"*"`). No other role has it. An athlete, including an adult athlete, can view their own data but cannot connect. | `packages/figentra/iam/src/academorix/roles.ts` |
| The consent screen | Mobile "Share Footbar data": what is shared, a consent switch ("I agree to share {name}'s Footbar data", "Recorded with your name and today's date"), then "Continue to Footbar". The switch must be on. | `apps/academorix/mobile/src/app/footbar/connect/[athleteId].tsx`; keys `mobile.footbar.connect.*` |
| What is recorded | A `data_consents` row: athlete, provider, the user who granted it, when. An audit event `wearable_connection.consented`. | `connect.ts` |
| Footbar's own consent | The console says that the first time a player wears an academy tracker, **Footbar sends the player a push to consent** to sharing with the academy. TO CONFIRM: whether that push goes to a child's own Footbar account, and Footbar's age rules for accounts. | keys `console.development.footbar.settings.how2`, `.tab.notConnected`, `.tab.reconsent` |
| Withdraw | Disconnect (guardian, owner or admin): tokens purged, sync stopped, consent marked revoked, and the family chooses to keep or delete the imported stats. The person who connected it is notified. | `connect.ts` `disconnectFootbar`; `services/platform/notifications/wiring.ts` |
| Withdraw at Footbar | If Footbar stops accepting the link, the connection becomes "Reconnect needed" and no new sessions arrive. | key `console.development.footbar.tab.linkStopped` |
| Athlete leaves the academy | The placement becomes inactive. TO CONFIRM: the connection is not ended and the data is not deleted (no code found that does it). | `readmodel.ts` |
| Academy leaves | Tenant erasure hard-deletes every wearables table, tokens included. | `erasure.ts`, `apps/academorix/help/src/internal/policies/tenant-erasure.md` |

## 6. Who sees what

| Who | Sees | Source |
| --- | --- | --- |
| The athlete's guardians | Their child's sessions and connection; can connect and disconnect | `roles.ts` guardian: `wearables.view`, `wearables.connect` (`own-children`) |
| The athlete | Their own sessions | `roles.ts` athlete: `wearables.view` (`self`) |
| Head coach, coach | Sessions of athletes in their own teams; can fetch a paid EPTS timeline; approve card suggestions | `roles.ts`: `own-teams` |
| Branch manager | Sessions in their branches (`wearables.view` on the scope) | `roles.ts` branch_manager |
| Owner, admin | Everything in the academy, including connect and disconnect | `roles.ts` (`"*"`) |
| Other families | Nothing | `access.ts` (`not_found` for an athlete the caller may not see) |
| Analytics, notifications | No wearable values. A reconnect notice goes to the person who connected. | `AGENTS.md` (analytics row), `wiring.ts` |

## 7. Risks and controls

Likelihood and severity: low, medium, high. "Residual" is after the controls in the code, before the fixes in
section 8.

| # | Risk | Likelihood | Severity | Controls in the code | Residual |
| --- | --- | --- | --- | --- | --- |
| R1 | A child's performance data is shared without a valid guardian consent | Medium | High | Consent switch required; consent row and audit event; only guardians, owner and admin can connect | **Medium**: owner and admin can record the consent themselves (F2); Footbar's own push may reach the child (section 5) |
| R2 | The family is told something different from what the system does | Medium | Medium | One consent screen, translated | **Medium**: the mobile text says "{name}'s own tracker and the academy's fleet trackers"; the console and the scope say only academy trackers reach Academorix (F1) |
| R3 | Data kept longer than needed | High | Medium | Keep-or-delete choice on disconnect; tenant erasure | **Medium**: "keep" has no end date; leaving the academy deletes nothing (F3, F4) |
| R4 | Tokens leak and give access to a child's Footbar account | Low | High | AES-256-GCM at rest with a key id per row; never returned, logged or put in an event; purged on disconnect or `invalid_grant`; single-flight refresh under an advisory lock | Low |
| R5 | Another academy or family reads the data | Low | High | Row-level security ENABLE + FORCE on every tenant table; isolation test; access decided server-side per athlete and team | Low |
| R6 | Forged webhook injects data | Medium | Medium | Webhook body never trusted; re-fetch through the API; secret path token; dedupe | Low |
| R7 | Measured data changes a child's assessment unfairly | Medium | Medium | A suggestion applies only after a coach approves it (`applySuggestion`); the evidence is shown to the coach; families never see drafts | Low |
| R8 | Too much profile data from Footbar | Low | Medium | Date of birth, height, weight dropped on read; raw EPTS stream never stored | Low |
| R9 | Unexpected cost to the academy | Low | Low | Price quoted and confirmed before any EPTS fetch; confirmation token; cost posted once | Low |
| R10 | Footbar's own processing (location, retention, children) is unknown | Medium | High | Listed in Annex C; only reads the scope needed | **Medium** until the Footbar contract and location are confirmed (F7) |
| R11 | Store labels and privacy policy fall out of date when the module is turned on | High | Medium | Store files name the exact change to make | Medium until F6 is done |

## 8. Findings to fix before wearables are turned on

These are changes for the build lane, listed so the signer knows what the sign-off depends on.

| # | Finding | Proposed fix | Owner of the fix |
| --- | --- | --- | --- |
| F1 | Consent text contradicts the scope. `mobile.footbar.connect.pointTrackers` says "Sessions from {name}'s own tracker and from the academy's fleet trackers", and `mobile.wearables.footbar.intro` says "at training or on the weekend". The platform scope is `read_from_trackers` (academy fleet), and the console says "a player's own tracker stays private" (`console.development.footbar.settings.how3`). | Make the family text say only academy trackers, in every language. See the review sheet. Related: ACA-932. | Build lane |
| F2 | Owner and admin can connect and record the consent under their own name, because `"*"` includes `wearables.connect`. The PII table says "connect needs a recorded guardian consent". | Either make `wearables.connect` restricted (never reached by `"*"`) so only guardians (and later adult athletes) can consent, or require staff to attach the guardian's signed consent. Recommended: restricted. | Build lane, after the signer chooses |
| F3 | When an athlete leaves the academy, the connection keeps running and the data stays. | On the last active enrolment ending: stop the sync, purge the tokens, and apply a retention rule. | Build lane |
| F4 | "Keep imported stats" has no end date. | Add an academy retention setting with a ceiling. TO CONFIRM: the period (for example 24 months after the last session, or the end of the season after leaving). | Signer chooses; build lane builds |
| F5 | An adult athlete (18+) cannot connect their own Footbar. | Give the athlete role `wearables.connect` on `self` when the athlete is an adult, with their own consent. | Signer chooses; build lane builds |
| F6 | Store labels and privacy policy say no fitness data. | On the day the module is turned on: App Store "Health & Fitness → Fitness: Yes, Linked, App Functionality"; Play "Fitness info"; privacy policy line. | Owner, on the release |
| F7 | Footbar's processing location and our contract with Footbar are not on file. | Get Footbar's DPA, location, sub-processors, retention and deletion terms. Add the location to Annex C and the Trust page. | Owner with Footbar |
| F8 | `epts_requests.requested_by_name` stores a staff name, against the service rule "names never stored". | Store the user id only and read the name at display time. Low risk. | Build lane |
| F9 | Card suggestion evidence in development is not removed by "Delete imported stats". | Delete or keep it with the same choice. | Build lane |

## 9. Residual risk

With F1 to F4 and F7 fixed, the residual risk is **low to medium**, and acceptable for an opt-in feature that a
guardian turns on per child. Without F1, F2 and F7 the risk is **medium**: the consent may not be informed, may
not come from the guardian, and the processor's terms are unknown. Recommendation: do not turn wearables on for any
academy until F1, F2 and F7 are done and this note is signed.

## 10. Questions for counsel or the DPO

1. Is a guardian's consent the right lawful basis for a child's performance data under the UAE PDPL (Federal
   Decree-Law No. 45 of 2021) and the Saudi PDPL? At what age may the athlete consent alone?
2. Is movement and workload data "health data" (sensitive personal data) under either law? If yes, what changes
   (explicit consent, extra notice, registration)?
3. If Footbar asks the player (possibly a child) to consent in its own app, does that affect our consent record, or
   is it Footbar's own processing as a separate controller?
4. Is Footbar our sub-processor only, or also an independent controller for the data on the child's Footbar
   account? What must the notice to the family say about that?
5. What transfer basis covers data moving between Footbar's location and our hosting in Doha?
6. Is "keep until the family deletes it" acceptable, or must there be a fixed retention period? Which period?
7. May the academy keep the stats after the athlete leaves, for example for the season report?
8. Do PlayerCard suggestions from measured data count as profiling of a child? If yes, is coach approval enough?
9. Must the consent screen name Footbar's privacy policy and location?
10. Should owner and admin ever be able to record consent for a family (F2)?
11. Footbar sends its own 0–5 rating for a match, and we store it (`rating` in `WearableMetrics`,
    `packages/academorix/domain/src/wearables.ts`). The consent screen lists distance, sprints, top speed, shots,
    passes and splits, but not the rating. Must the family be told that a third party's rating of their child is
    imported? The wording review is in `cbc6fc6270:docs/history/reviews/footbar-consent/sheet-counsel.md`.

## 11. Owner decisions still open

1. F2: restricted connect permission (recommended), or staff with an attached signed consent.
2. F4: the retention period and its ceiling.
3. F5: let adult athletes connect themselves (recommended).
4. F7: the Footbar contract, and the date the production Footbar app is registered.

## 12. Sign-off

| Role | Decision (approve / approve with changes / reject) | Changes required | Date |
| --- | --- | --- | --- |
| Counsel or DPO | | | |
| Owner | | | |
