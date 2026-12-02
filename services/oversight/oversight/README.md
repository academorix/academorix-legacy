# oversight

The backend of Academorix Oversight, the authorities' command centre (ACA-845). Built to the CTO ruling
of 26 Nov: Oversight is its own product group, `services/oversight/`, with this service, `oversight`,
inside (not one of the seven shared groups). The overview and the wall read ONLY a precomputed counts
table, bounded to the official's authority and reach, cached 60 seconds, counts only (never a person).

An authority is a realm, not a tenant (ADR 0057): an official's session is an authority principal with
no tenant, grants or scope. Every table here carries `authority_id` (`aut_…`) under RLS ENABLE + FORCE
on the setting `app.authority_id`, set transaction-locally by `withAuthority` (authority-context.ts).
Nothing reads `app.tenant_id`.

| Endpoint | Method | Path | Auth | Notes |
| --- | --- | --- | --- | --- |
| `getOversightFigures` | GET | `/oversight/figures?scope=` | official (`authority`) | the counts of the overview and the wall, summed over the precomputed cells inside the caller's reach; `scope` (an office or area id) narrows, honoured only inside reach, else `oversight_not_found`; cached 60 s per authority and reach |
| `replaceAuthorityRegister` | POST | `/internal/oversight/register` | internal | the register import job and seeds replace an authority's register whole (at most 5 000 rows), then its figures are worked out at once; a bad row refuses the whole write (`invalid_input`) |
| `runOversightFiguresJob` | POST | `/internal/oversight/figures/run` | internal, cron `oversight-figures` (every hour) | works out every authority's figures, one authority per transaction; a failure is logged by authority id and the rest carry on |
| `listAuditEntries` | GET | `/oversight/audit/entries?q=&kind=&officialId=&academyId=&from=&to=&cursor=&limit=` | official (`authority`), the chairman (`can.viewAudit`; the auditor waits for a granted window) | the authority's audit log, newest first, 1 to 100 lines a page (25 by default), opaque cursor, `total`; lines about an academy outside reach are left out, and an academy filter outside reach answers `oversight_not_found`; reading is itself a `read` line; another role is `missing_permission` |
| `verifyAuthorityAudit` | POST | `/internal/oversight/audit/verify` | internal | walks one authority's chain and names the first break (`seq_gap`, `prev_hash_mismatch`, `hash_mismatch`, `other_authority`) |
| `getAnswerMediaSettings` | GET | `/oversight/answer-media/settings` | official (`authority`): chairman, head of licensing, inspector, technical director | whether video and voice-note answers are on (both off by default), the retention (12 months by default), the notice version and each kind's limits (30 s) |
| `setAnswerMediaSettings` | PUT | `/oversight/answer-media/settings` | official holding `oversight.answers.settings` (head of licensing only; ACA-878) | turns each kind on or off and sets the retention, 1 to 12 months; a shorter retention shortens what is kept; audited (`settings`: who, when, the after in `what`, the before in `detail`); the same values again is `oversight_nothing_changed` |
| `permitAnswerRecording` | POST | `/oversight/answer-media/permits` | official holding `oversight.answers.permit` (inspector only; ACA-878) | a recording permit, issued only after the notice; refused while the kind is off (`oversight_unsupported_type`), on a mystery visit (`oversight_wrong_kind`), without this notice version shown in the last 15 minutes and the people present told (`oversight_precondition_failed`), or for an academy outside reach or of another authority (`oversight_not_found`); audited (`answer`, with the new recording's id) |
| `runAnswerMediaPurge` | POST | `/internal/oversight/answer-media/purge` | internal, cron `oversight-answer-media-purge` (daily 03:15 UTC) | deletes every recording past its retention, one authority per transaction, with one system line per authority |
| `getInspectorDeviceKey` | GET | `/oversight/inspector/device/key` | official: inspector (`conductInspections`) | the key the caller's device seals its offline outbox with (the caller's own; nothing to ask for): `keyId`, `key` (32 bytes, base64url), `officialId` (the caller's user id), `issuedAt`, `expiresAt` (12 hours ahead at most, never past the rotation) and `previous` (the key the last rotation retired, for 14 days, or null). The first ask draws the key, the first ask after 30 days rotates it (each one audited, `granted`); `sensitive`, `Cache-Control: no-store` |
| `runDeviceKeyPurge` | POST | `/internal/oversight/device-keys/purge` | internal, cron `oversight-device-key-purge` (daily 03:45 UTC) | deletes every device key 14 days past its rotation, one authority per transaction, with one system line per authority |
| `getOversightMapTiles` | GET | `/oversight/map/tiles` | official: chairman, head of licensing, inspector, safeguarding lead, analyst (the `map` section) | whether the map has tiles, the provider the next style load will use, the two same-origin style addresses and the attribution to show; `available: false` when neither Esri nor the cell's tiles can serve |
| `getOversightMapTileStyle` | GET (raw) | `/oversight/map/tiles/style/:theme` | the map roles | the provider's style with every tile, sprite and glyph address rewritten to the routes below, no token; `X-Tile-Provider` names who served it |
| `getOversightMapTile` / `getOversightMapTileSprite` / `getOversightMapTileGlyphs` | GET (raw) | `/oversight/map/tiles/{tile,sprite,glyphs}/:provider/:theme/...` | the map roles | one proxied piece; the upstream address comes only from the provider's own style; 1 200 requests a minute per authority (`resource_exhausted` with Retry-After) |
| `listApprovalRules` | GET | `/oversight/access/approval-rules` | official: chairman, head of licensing (`viewAccess`); flag `oversightApprovals` | which action which chain governs: one rule per governed action with who proposes, who decides and in which order; `expiresAfterDays` (7) |
| `listApprovals` | GET | `/oversight/approvals?scope=&state=&subjectKind=&subjectId=&cursor=&limit=` | official with the `approvals` section (chairman, head of licensing, inspector, analyst); flag `oversightApprovals` | approvals newest first, 1 to 100 a page (25 by default), opaque cursor, `total` and the tabs' `counts`; `scope` `mine` (waiting for the caller: the default), `requested` or `all` (`viewAccess`, else `missing_permission`); only approvals the caller asked, may decide or (with `viewAccess`) may see, inside their reach |
| `getApproval` | GET | `/oversight/approvals/:approvalId` | the same | one approval with its steps, `revision` and `can { decide, withdraw }`; `oversight_not_found` for one the caller may not see (another authority's, outside reach, not their section) |
| `decideApproval` | POST | `/oversight/approvals/:approvalId/decision` | the same, and a step-up (a second factor in the last ten minutes) | approve or decline the current step: `not_your_step`, `same_approver`, `approval_closed`, `approval_expired`, `stale_revision`, a decline needs 20 to 500 characters, never a person; the last approval applies the original action once; a replay of the `Idempotency-Key` answers the first result |
| `withdrawApproval` | POST | `/oversight/approvals/:approvalId/withdrawal` | the same | the official who asked takes it back while pending: `not_requester`, `approval_closed`, `approval_expired`, `stale_revision`; nothing is applied |

## The figures (figures.ts)

- **Register** (`academy_register`): one row per academy the authority licenses or has licensed: its
  register reference, the offices that licence it, one root-first path per branch area
  (`uae/dubai/south`), its sports, the licence word of the contract (`licensed` · `conditions` ·
  `expiring` · `lapsed` · `paused` · `suspended` · `revoked` · `applicant`), the licence's end, how it
  reports (`academorix` · `portal` · `import`) and the day of its last nightly report.
- **Cells** (`authority_figure_cells`): the job groups academies by their reach signature (offices,
  area paths, sports), so every academy is in exactly one cell and a sum over the cells in reach counts
  it once, however many branches or sports it has.
- **Counts**: academies (all but applicants), licensed (licensed, with conditions or expiring), lapsed,
  paused or suspended, revoked, applicants, expiring within 30 days, reporting through Academorix, and
  late (reporting through Academorix with no report since the day before yesterday).
- **Reach** follows the contract (`@academorix/oversight-api/privacy`): the whole jurisdiction; or the
  offices' academies; or areas granted directly, each with everything under it; a sport list keeps the
  academies with one of those sports (an academy with no sport passes). A scope wider than the grant
  (an area above a granted one) is outside it.

## The audit log (audit.ts, audit-store.ts, audit-api.ts)

ADR 0065 decisions 1 and 3: the authority's own log, never the tenant chain of `services/platform/audit`.
`authority_audit_lines` (migration 2) is append-only and hash-chained per authority (`PRIMARY KEY
(authority_id, seq)`; `hash = sha256(prevHash ‖ canonical(line))` with `@academorix/audit`'s
`canonicalJson` and genesis hash), under RLS on `app.authority_id` with SELECT and INSERT policies only
and a trigger that refuses UPDATE, DELETE and TRUNCATE. A line is appended in the same transaction as
the action it records (`appendAuditLine`), serialised per authority by an advisory lock.

A line holds the actor (an official's user id and role, or the system), the kind (the contract's
`AuditKind`), a catalogue sentence (`oversight.audit.text.*`) with code-like parameters (no space
fits, so never a name or a typed reason), the academy (`one` with its register reference, `all`,
`hidden` with no reference) and a reference already masked. Names are joined by the reader. Lines
written today: reading the log (`read_audit_log`), a register import (`register_replaced`, system,
how many academies) and an inspector's device key drawn or rotated (`device_key_issued`,
`device_key_rotated`) or purged (`device_keys_purged`, system).

## The inspector's device key (device-key.ts, device-key-store.ts, device-key-api.ts; ACA-860)

Row IN-7: the inspector's offline outbox is encrypted at rest on the device (`@academorix/oversight-api`
`device-vault`, AES-256-GCM per entry) with a key this service gives the signed-in official. The device
imports it non-extractable and keeps it in memory only; storage holds ciphertext.

- **Drawn here, at random**: 32 bytes from `randomBytes` on the first ask, one key per official of an
  authority (`inspector_device_keys`, migration 4, RLS on `authority_id`). Never worked out from the
  official, the device or anything else.
- **Sealed at rest**: AES-256-GCM under the keyring `OversightDeviceKeyEncryptionKey` (`<kid>:<base64 32
  bytes>[,…]`, the first entry seals), with the authority, the official and the key id as additional data,
  so a sealed key moved to another row does not open. A key that will not open (changed, or its keyring
  entry removed) is deleted and a new one drawn: what was sealed under it is lost with it, never opened
  some other way. Local runs, tests and previews use the development key; elsewhere an unset secret refuses
  (the inspector app then keeps its outbox in memory only and says so).
- **Rotation**: the same key is answered for 30 days (`rotateAt`). The first ask after that draws a new key
  and hands the old one beside it as `previous` until 14 days after its `rotateAt` (the device vault's own
  limit for anything sealed), so the device re-seals what it still holds instead of losing an unsent visit.
  A key asked for only after those 14 days is replaced with no `previous`. Serialised per official by an
  advisory lock: two tabs asking at once get one key.
- **Ending access**: the device never stores the key, so ending the official's sessions (sign-out
  everywhere, removal from the authority, a revoked device's session) leaves only ciphertext behind; the
  next key goes only to a signed-in official.
- **Retention**: the daily `oversight-device-key-purge` deletes every key 14 days past its `rotateAt`,
  current or previous (one system line per authority, `device_keys_purged`), so no key lives longer than
  44 days.
- **Audit**: a first key (`device_key_issued`) and a rotation (`device_key_rotated`, with the replaced key
  id) are `granted` lines in the same transaction; answering the same key again writes nothing. Lines carry
  key ids only, never a key.

## Guards and the inspection spine's rules (route-guards.ts, presence-rules.ts; ACA-883)

The second check of the inspection spine (`apps/academorix/docs/src/internal/oversight/inspection-wave-1.md`, "Notes from the second
check", items 2 to 8) left seven backend decisions; the CTO settled them protectively on 26 Nov. The
first mystery-visit item needs counsel and the owner and is not one of them.

| Decision | Rule | Where |
| --- | --- | --- |
| Bound devices | reach never widens: another official's device only when that official's offices, areas and sports all lie inside the caller's (whole jurisdiction sees all; an official with no recorded reach is seen by whole-jurisdiction callers only); nobody decides their own rebind | `deviceInReach`, `devicesInReach`, `mayDecideRebind` |
| Offline challenges | a visit pack carries one to five (five by default) single-use challenges per offline purpose (`start`, `evidence`, `close`); `handshake` is online only; each lives at most a day, is stored as a SHA-256 only and the pack is never cached | `offlineChallengePlan`, `newChallengeBytes`, `challengeDigest`, `VISIT_PACK_CACHEABLE` |
| Retention | coordinates in stamps, proposed places and help requests are kept 12 calendar months, then purged | `COORDINATE_RETENTION_MONTHS`, `coordinatesPurgeBefore`, `coordinatesExpired` |
| Refusal codes | one code per family: every unusable challenge is `challenge_used` (unknown, used, expired, wrong purpose, visit or device); every unusable handshake code is `not_found` `handshake_not_found` | `challengeRefusal`, `HANDSHAKE_CODE_REFUSAL` |
| Handshake refusals | every reason is recorded `provisional` (never obstruction on arrival); the authority settles it once, `obstruction` or `cleared`, as an audited decision | `provisionalRefusal`, `settleRefusal`, `refusalAudit` |
| `stampVisit.silent` | false by default; true only when the server's own visit is a mystery visit; the client's value is a hint and never raises it; a silent stamp, or a hint the server ignored, is an audit line naming no academy | `resolveStampSilent`, `silentStampAudit` |
| Public handshake tokens | 256 random bits (base64url, 43 characters); stored only as HMAC-SHA256 under a server-held key, bound to the handshake; compared in constant time | `newPublicHandshakeToken`, `publicTokenDigest`, `publicTokenMatches` |
| Principal guards | default deny: `principalGuard`, then `authorityCaller()`, then the route table (`OVERSIGHT_ROUTE_ROLES`): an unlisted route refuses everyone (`oversight_not_found`), an unlisted role is `missing_permission`; the figures serve the roles with the overview or the wall, the audit log the chairman | `officialFor`, `routeRefusal` |

The presence, handshake and device endpoints themselves are not in this service yet; they call these
rules when they move in (the key for the token HMAC is declared with them).

## Video and voice-note answers (answer-media*.ts; ACA-878, row IN-14)

Built to the CTO decision of 26 Nov, protectively, while counsel's view on recording another adult is
awaited:

| Rule | How | Where |
| --- | --- | --- |
| Off by default until counsel replies | a per-authority setting, `video_answers` and `voice_answers` false until an official holding `oversight.answers.settings` turns one on; no row means the defaults | `authority_answer_media_settings`, `DEFAULT_ANSWER_MEDIA_SETTINGS` |
| A notice before recording | the recorder shows the notice (`oversight.answerMedia.notice.video` / `.voice`, version `ANSWER_MEDIA_NOTICE_VERSION`) and confirms the people present were told; the server issues a permit only after it, shown no more than 15 minutes before; the permit row is the record that the notice came first (`told_present` is true by a CHECK) | `permitRefusal`, `visit_answer_recordings` |
| No hidden recording | never on a mystery visit: the phone's `mystery` hint can only refuse, never allow (once visits live here the server's own kind decides, like `resolveStampSilent`) | `permitRefusal` |
| Private storage | the files service's purposes `visit_video` / `visit_voice_note` (A13, `services/platform/files/src/modules/files/actions/visit-answer-purpose.ts`): never public, never a variant, never `downloadUrl`, scanned; 30 seconds each, the same limits here (a test compares them) | `ANSWER_MEDIA_LIMITS` |
| 12-month default retention | `retentionMonths` 1 to 12 (12 by default, never longer); each permit carries `retain_until`; a shorter setting shortens what is kept; the daily job deletes what is past its time | `retainUntil`, `runAnswerMediaPurge` |

The bytes themselves: the files service stores tenant files only (RLS on `app.tenant_id`) and an authority
is not a tenant, so the clip is uploaded once files takes an owner that is not a tenant (the A1 pattern)
or the authority gets its own classified bucket (`infra/platform` `ENCORE_UPLOAD_BUCKETS`). The permit,
the setting, the notice and the retention are in place for it.

## Map tiles and telephony (map-tiles*.ts, telephony*.ts; ACA-890, row 21.12b)

Built to the CTO decision of 26 Nov. Public tiles (the demo's CARTO style) are a placeholder only and are
never served from here.

| Decision | How | Where |
| --- | --- | --- |
| Map tiles via Esri through our own tile route (the ACA-1914 pattern) | the official's browser loads style, tiles, sprites and glyphs from its authority host's same-origin `/api/oversight/map/tiles/...`; this service fetches Esri with the key added server-side, so no provider sees an official's address or viewport and the key never reaches a browser; answers are kept no longer than the upstream's Cache-Control / Expires (at most 24 h) | `map-tiles.ts` (rules), `map-tiles-proxy.ts` (one request), `map-tiles-api.ts` (wire) |
| Self-hosted in-region tiles as the fallback | chosen when the Esri key is unset or Esri's circuit is open (5 failures in a row, 5 minutes), and only when the cell's tile server is configured (`SELF_HOSTED_TILES` per environment, empty until it is stood up); a public tile host is refused as a fallback (`PUBLIC_TILE_HOSTS`) | `pickTileProvider`, `TileCircuit`, `selfHostedHost` |
| Telephony vendor Unifonic, Twilio the second adapter, behind a neutral port | the call desk speaks only `ProviderCallEvent` / `CallInstruction`; Unifonic Flow Studio (Bearer or HMAC-SHA256 webhook) and Twilio (`X-Twilio-Signature`, TwiML) are adapters; adding a vendor is one adapter in `telephony-adapters.ts` | `telephony.ts`, `telephony-unifonic.ts`, `telephony-twilio.ts` |
| The owner opens the account only when real calls go live | a vendor is chosen only once its webhook credential is set (Unifonic first); with none the provider is `down` in a cloud environment, never a silent fake; the fake adapter serves local runs and tests only | `pickTelephonyVendor`, `providerStatusOf`, `telephony-fake.ts` |
| A caller's number never kept | masked at the edge (`+971 50 ••• 0047`); the number as received is never stored, logged or returned | `maskCallerNumber` |

The Esri key is the Encore secret `EsriApiKey` (shared with the venue maps), read only through
`readAppSecret`. The Unifonic and Twilio webhook credentials become secrets when the call desk's webhook
is wired and the owner opens the account; no value lives in this repo.

## The approvals engine (approvals*.ts; ACA-1539, OV-P6; HIGH, flag `oversightApprovals`)

The contract's `ApprovalsEngineApi` (spec 9) on the real store. A governed write (a case step, a request's
approval, a change to a standard, the publication of a standards pack) is not applied when it is asked for:
the domain that owns it calls `holdForApproval` (approvals-engine.ts) inside its own transaction, after its
own checks, and answers `pending_approval`; the approval waits for the steps of the chain that governs it
(`rulesOf`, approvals.ts), decided one at a time by different officials. When the last step approves, the
original action is applied once by the applier its domain registered (`registerApplier`), in the same
transaction as the decision and its audit lines.

- **Tables** (migration 5): `authority_approvals` and `authority_approval_steps`, `authority_id` under RLS
  ENABLE + FORCE on `app.authority_id`; SELECT, INSERT and UPDATE policies only (never DELETE); a partial
  unique index holds one pending approval per record (`approval_pending`).
- **The rules** are the state machine of `@academorix/oversight-api/approvals`, copied into approvals.ts
  (services do not import that package) and held to it by approvals.test.ts: the asker decides no step, no
  official decides two steps of one approval, an approval waits seven days and then is `expired` (a write
  closes it; a read works the state out from the clock), the action is applied once.
- **The chains** are the built-in ones (warning, fine, measure, suspension, standards pack), read strictly
  until the authority's own are stored: every fine takes the large chain (the small one needs the fine
  threshold of the authority's profile, OV-P3) and a warning needs a second person. The extra roles
  `reviewer` and `approver` are not on the principal, so no official fills them; no built-in chain counts
  on one in its deciding half. A named approver (a case's second approver) waits for the members port.
- **Who sees what**: the asker and anyone who decided a step; otherwise an official in the section the
  record lives in (`cases`, `requests`, `standards`) and inside their reach, whose role fills a step, or who
  holds `viewAccess` (chairman, head of licensing). The auditor is refused until the granted-window store
  exists (as in the audit log). Never reach-free except the asker's own request.
- **Words**: a decline needs 20 to 500 characters, an approval or a withdrawal up to 500; every word is
  screened for a person (`holdsAPerson`, text-guard.ts, a copy held to the package's) and refused with
  `oversight_person_in_text`. A withdrawal's words are screened and dropped (the line carries codes only).
- **Idempotency and revision**: every decision stores a hash of the official and the `Idempotency-Key` on
  its step (a withdrawal on the approval): a replay by the same official answers the first result and
  applies nothing again; `revision` is sent back with the write, a stale one is `stale_revision`; the row is
  locked (`FOR UPDATE`) while it is decided.
- **Audit**: `approval_requested`, `approval_step_approved`, `approval_declined`, `approval_withdrawn`,
  `approval_applied`, `approval_not_applied` and (a system line) `approval_expired`, kind `decision`, the
  governed word as the only parameter, the approval's id as the reference; the catalogue keys exist in
  en, ar and ru.
- **Wire**: official references are `{ officialId, role }` (names are joined by the reader, as for the audit
  entries); the payload and the key hashes never leave the service.
- **Flag**: `oversightApprovals` (services/platform/service-kit/env-config.ts): on locally, in tests and in staging, always off in
  production, where the five routes answer `oversight_not_found` and nothing is held (a governed write
  applies at once, as before).

## Not built yet (ACA-845 follow-ups)

The live counters (sessions now, athletes now) and the figures fed by the academies' own figures jobs
(versioned events, suppression at source and at read; BACKEND-BRIEF section 7) wait on the feed
decision; the wall's mood word; the register import job and the register / academies calls of the
contract; the audit log's options, export and the auditor's access window (`getAuditOptions`,
`recordAuditExport`, `setAuditAccessEnd`, the workspace), the mirror lines into the academy's audit and
the family's access log (ADR 0065 point 5), retention, files, exports and the Assistant (checklist
rows 6 to 18). The parked M1 (visit rules, `land/oversight/hr-13` / `hr-14`) moves onto `withAuthority` here.

OV-P6 (ACA-1539) is built in part: the approvals engine above. Still to build on the real service: the
pack builder (standards packs and checklist packs, `requestPackPublication` and its applier), the reports
(schedules, runs, deliveries), the Ops screens' calls, `getApprovals`, `listApprovalChains` and
`addApprovalChain` (the authority's own chains and the fine threshold), `listMyApprovals` (the phone's
inbox, the phone app stays NOW), and the domains that call `holdForApproval` (cases, requests, standards).
