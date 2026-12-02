# Oversight domain model (OV-P3)

Status: Accepted (owner go 2 Dec; CTO ruling ACA-1536). The agreed model for `services/oversight`, written 2 Dec 2026 on the owner's go ("yes all", 2 Dec, relayed by
the CTO; ACA-1536). ACA-1538 (OV-P5) and ACA-1539 (OV-P6) build on it. Work left over from those two (both Done in
Linear) is filed as new issues, never by reopening them.

Sources, in this order of authority:

1. The 174 boards of the Oversight design canvas ("FNL · Oversight", `hub/sources/design/command-canvas/project`,
   `canvas.json`, pictures under `hub/apps/worker/sites/design/command-canvas/b/`). Boards split in two halves
   (`…P1`, `…P2`) are one board drawn twice.
2. The contract package `@academorix/oversight-api` (`packages/oversight/api/src/contracts/*`), which already holds
   the request and response shapes of every board.
3. The service as it stands on development (`be0676ecb1`): `services/oversight/oversight` (migrations 1 to 5) and
   `services/oversight/handshake`.
4. The branches awaiting land that add migrations 6 to 12 (section 10).
5. `apps/academorix/docs/src/internal/oversight/backend-brief.md`, ADRs 0057, 0060 to 0066.

Nothing here is invented: every entity, word and rule names the board, the contract file or the migration it comes
from. Where two sources disagree, the disagreement is written down in section 11 and nothing is decided silently.

## How to read the tables

The "Code" column says where an entity stands:

| Word | Meaning |
| --- | --- |
| Landed | A table or route on development (`be0676ecb1`). |
| Built | On a branch awaiting land (the branch is named in section 10). |
| Contract | The shape exists in `@academorix/oversight-api` and the demo fixture answers it; no table, no route. |
| New | Drawn on a board; neither a table nor a contract shape yet. |

## 1. Row 21.7, settled

Row 21.7 of the old `REMAINING-TASKS.md` (section 21, now `docs/history/REMAINING-TASKS.md`) was "`services/oversight`
(decision pending: which of the seven service groups it joins, ADR 0010)", with the build list that followed: its own
database with RLS on a second dimension `app.authority_id`, the isolation test, coded errors, idempotency keyed by
authority and official, rate limits, `readOnly` / `humanOnly` guards, step-up, the figures job and its events, the
authority's audit, erasure of an official, files, exports and imports as jobs, the Assistant. ADR 0065 and ADR 0066
and the backend brief all point at it as "the owner's go, pending".

It is settled as follows.

| Part of row 21.7 | Settled how |
| --- | --- |
| The go | Given by the owner on 2 Dec 2026 ("yes all", ACA-1536). |
| Placement | An eighth service group `services/oversight/`, as ADR 0066 decision 7 recommended. It exists on development with two services: `oversight` (the authority's store) and `handshake` (the inspection handshake). ADR 0010 decision 1 still lists seven groups: the amendment ADR 0066 asks for is a docs change of its own (section 11, question 1). |
| Second RLS dimension | Landed. Every authority table carries `authority_id` (`aut_…`) under RLS ENABLE + FORCE on `app.authority_id`, set only by `withAuthority` (`authority-context.ts`). Nothing reads `app.tenant_id`. |
| Isolation test | Landed for what exists: `isolation.test.ts`, `approvals-isolation.test.ts`, `route-guards.test.ts` (default deny, ACA-883). Each new module adds its own (section 10). |
| Figures job | Landed in part: `runOversightFiguresJob` works counts of academies out of `academy_register` into `authority_figure_cells`. The feed of children's figures from academies (level C) is not built (section 8). |
| Audit | Landed: the authority's own append-only, hash-chained log `authority_audit_lines` (ADR 0065). The mirror lines into the academy's audit and the family's access log are new. |
| Approvals, step-up | Landed: the approvals engine (migration 5, flag `oversightApprovals`, off in production). |
| Officials and authorities | Built: carved out of identity and tenancy into this service (migrations 6, 7 and 11), each behind its carve flag, off everywhere. |
| Named records (level D) | Built: migration 12, flag `oversightNamedRecords`, off in production. |
| Rate limits, exports and imports as jobs, erasure of an official, the Assistant | Not built. Listed as new in sections 9 and 10. |

So row 21.7 is closed as a decision. What remains is build work, tracked by the migrations and modules below.

## 2. The parties and the four levels

Three parties, four levels of data, one direction of travel (CcMapP1, CcPrivacy, Main):

| Party | Who | Works from | Holds |
| --- | --- | --- | --- |
| The authority | A ministry, council or federation and its officials (sample: NYSA with three offices) | `oversight.<authority host>`, dark, its own session | Its own store only, in its own cell |
| The academy | An academy the authority licenses | Its Academorix console, or the free portal, or other software through the import API | Its own tenant; it sees exactly what the authority sees about it |
| The public and families | Anyone | The public register (`register.<authority host>`), the academy's badge | Nothing; reads words, never numbers about children |

| Level | What crosses | How | Who at the authority |
| --- | --- | --- | --- |
| A | Public register facts: licence and valid-to date, band word, last inspection date and result | Published by the authority from its own decisions | Everyone, and the public |
| B | Status and evidence sent: documents, requirement states, the coach register (adults named, a credential status and the last four of a reference) | Sent once by the academy from its Requirements page, with "Asked by" | Licensing, inspectors, the federation for its sport; analysts see status only |
| C | Counts, suppressed at source | Worked out inside the academy's region and tenant, pushed nightly at 02:00, wall counters every 5 minutes | Every role, by role |
| D | One named record | A request one official asks and a second approves; read only, up to 7 days, watermarked | The asker and the approver |

Rules that hold at every level (CcMapP1 "Never, at any level", CcPrivacy, backend brief decision 9):

- Everything arrives pushed, never pulled. Officials have no academy membership and never query an academy.
- Never a safeguarding case, a medical detail, a message, pickup people, consent text, a family's access log, a
  document number, bank details or payslips. Never a photo of a child: inspectors photograph empty facilities and a photo
  with a person in it is refused, not blurred.
- Never another country's academies: jurisdiction is checked against the academy's region and country.
- Suppression: a floor of 6 ("Fewer than 6"), secondary suppression, rates need a base of 20, safety counts banded per
  academy (0, 1 to 5, 6 or more) for anyone outside the safeguarding role, no drilling in, exports carry the same marks.
  An authority may raise the floor, never lower it. The rules live once in `@academorix/oversight-api/privacy`.

## 3. Ids and references

| Thing | Form | Where it is defined |
| --- | --- | --- |
| Authority | `aut_…` public id; a UUIDv7 in tenancy's and this service's `authorities` | migrations 1 (text `aut_…`) and 11 (`uuid`) |
| Official | the Identity user id `usr_…`; never a name in a table | every migration |
| Academy on the register | `academy_ref`, the register's own reference (`[A-Za-z0-9][A-Za-z0-9._/-]{0,63}`); the licence number shown to people is a separate field (sample `SP-DXB-2023-0412`) | migration 1; CcScoreMapP1 |
| Office, area | `office_ids`, `area_paths` (root first, `uae/dubai/south`) | migration 1 |
| Sport | sport keys from `@academorix/domain` | migration 1 |
| Approval | `apr_` + 32 hex | migration 5 |
| Approval rule | `rule_…` | migration 5 |
| Records request | `REQ-YYYY-NNNN` (sample `REQ-2026-0113`) | migration 12; CcPrivacy |
| Case | `CC-YYYY-NNN` (sample `CC-2026-027`) | CcCase (contract `cases.ts`) |
| Visit (inspection) | `visit_ref`, the contract's `inspectionId` | migrations 3, 8, 10 |
| Checklist item | `item_key` | migrations 3, 8, 10 |
| Athlete in a shared record | a masked reference (`ATH-•••• 7731`), never a name unless identity was asked for and approved | CcPrivacy |
| Inspector device key | `dk-` + 24 hex | migration 4 |
| Invitation | `aiv_…` | migration 6 |
| File | `fil_…` (platform files) | migration 12 |

## 4. Entities

### 4.1 The authority and its shape

| Entity | Fields that matter | Relations | Code |
| --- | --- | --- | --- |
| Authority | slug, short name, localized name, status (`active`, `suspended`, `closed`), environment (`beta`, `staging`, `production`), brand, languages | has offices, areas, hosts, a sign-in profile, officials | Built (migration 11, `authorities`); today served by tenancy |
| Sign-in profile | policy (single sign-on required or passkey, second factor, step-up window 10 min), branding, revision | one per authority | Built (migration 11, `authority_sign_in_profiles`) |
| Host | `oversight.`, `register.`, `portal.` hosts and the `<slug>.academorix.com` address; verified by a DNS record | many per authority | Stays in tenancy (`realm_hosts`): one host namespace with organizations and academies (migration 11 note) |
| Office | name, the areas it covers (sample: Abu Dhabi, Dubai, Northern) | has areas; officials and academies are reached through it | Contract (`office` entity); New as a table: today only ids inside `academy_register.office_ids` |
| Area and boundaries | an area tree; imported GeoJSON or shapefile boundaries (CcGisImport) | under an office | Contract (`boundary-import.ts`); New as a table |
| Authority profile | appeal windows (`warning` 14, `fine` 14, `measure` 30 days in the sample), the small-number floor, notice days per kind of visit, maximum measures, second-approver rules | one per authority | Contract (fixture profile); New as a table |
| Plan and quote | a band by number of academies, set-up, hosting choice (`shared`, `dedicated`) | one per authority | Contract (`onboarding.ts`, CcPricing); New. The amounts are the owner's to confirm (Main decision B) |
| Connections | one card per outside registry (business registry, permit register, coach register, background checks, fines, federation, import API), state | many per authority | Contract (`settings.ts`, `customconnections.ts`); New |

### 4.2 Officials and access

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Official (authority member) | user id, role (one of eight: `chairman`, `head_of_licensing`, `inspector`, `safeguarding_lead`, `analyst`, `technical_director`, `call_centre`, `auditor`), `is_admin`, reach (`all_reach`, `office_ids`, `area_ids`, `sports`, null = every sport), status (`active`, `suspended`), source (`invite`, `sso`, `scim`, `ops`), who set the status | Built (migration 6, `authority_members`); today served by identity |
| Extra roles | `reviewer` (reviews evidence), `approver` (approves fines, measures and requests of others); a person may hold a main role and extra roles (CcRolesP1, CcApprovalChain) | Contract (`access.ts` `ExtraRole`); New as data: `authority_members` holds one role |
| Invitation | token and address as SHA-256 only, role, reach, single use, expiry (7 days on CcRolesP1; 3, 7 or 14 on OpsAuthority) | Built (migration 6, `authority_invitations`) |
| Delegation and covering | who acts, for whom, what (`fine_small`, `warning`, `measure`), from and to (at most 30 days), reason; safeguarding duties never delegated to a role | Contract (`access.ts` `DelegationScope`); New |
| Device credential | a device key bound for one purpose (`oversight`, `workforce`), public key and attestation result, counter, revoked | Built (migration 7, `device_credentials`, `device_binding_challenges`) |
| Inspector device key | 32 random bytes sealed under `OversightDeviceKeyEncryptionKey`, two slots (`current`, `previous`), rotated every 30 days, retired key kept 14 days | Landed (migration 4) |
| Official photo | state (`none`, `pending`, `approved`, `refused`); shown to the academy at the handshake | Contract (`official-photo.ts`); New |

### 4.3 Academies on the register

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Register row | `academy_ref`, offices, area paths, sports, licence status, licence expiry, reports through (`academorix`, `portal`, `import`), last reported | Landed (migration 1, `academy_register`) |
| Link | the academy's acceptance that lets its figures job run: `linked`, `waiting`, `stopped`, `declined`; kind `authority` or `federation` | Contract (`academy-side.ts` `LinkState`); New |
| Requirement | what the authority asks, grouped (`authority`, `federation`, `payments`, `safety`, `law`); the academy's state `needs_you`, `in_review`, `approved`, `coming`; a due rule | Contract (`academy-side.ts`, `academies.ts`); New |
| Evidence item | a document the academy sent, its kind, the file, `returned_unread`, received at | Built (migration 12, `evidence_items`); the review decision is Contract only |
| Academy document | trade licence, insurance, premises approval, policies, emergency plan; version, file, sent at | Built (migration 12, `academy_documents`); status words Contract (`academy-record.ts`) |
| Staff credential (level B) | an adult's credential (`background_check`, `coaching_licence`, `first_aid`, `safeguarding_training`), status, last four of a reference | Contract (`academies.ts`); New. Fed from the academy's `care/safety` credentials |
| Facility and premises | facility kind per branch, premises status (`approved`, `in_review`, `missing`) | Contract; New |
| Application | an applicant's first licence: `received`, `in_review`, `needs_information`, `approved`, `declined`, with its events | Contract (`applications.ts`); New |
| Shared figure | the figures an academy sends (staff verified, credentials expiring, training coverage, sessions within ratio, athletes by cell, incidents by kind, concerns raised, sessions now) | Contract (`academy-record.ts` `SharedFigureKey`); New as a store |
| Badge | the public badge on the academy's site: place and case (`shown_meets`, `shown_improving`, `provisional`, `below`, `paused`, `lapsed`) | Contract (`academy-side.ts`); New |

### 4.4 Standards and the scorecard

From CcScoreMapP1/P2, CcStandards, CcStandard, CcPackPublish, CcRulebook.

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Standards pack | a version (sample v3, in force since 1 Sep 2026), status (`in_force`, `draft`, `awaiting_approval`, `published`, `foreign`), effective date, pillars and weights adding to 100 | Contract (`standards.ts`); New |
| Pillar | seven in the sample (licensing and governance 15, people 20, safeguarding 20, health and safety 15, facilities 10, financial conduct 10, family feedback 10) | Contract; New |
| Standard | key `<pillar>.<name>`, weight, gate (yes or no), source (`system`, `document`, `inspection`, `survey`, `declaration`, `registry`), renewal, verifiers, floor and target for a rate, which academies it applies to | Contract; New |
| Rule (rulebook) | a rule, its versions (`in_force`, `draft`, `upcoming`) and the academies it applies to | Contract; New |
| Scorecard | per academy: score 0 to 100 (or none), band (`meets` 70+, `improving` 50 to 69, `below` under 50 or any failed gate, `provisional` under 90 days of data), per-standard status (`met`, `partly`, `not_met`, `self_declared`, `in_review`, `not_applicable`) and points | Contract (`academies.ts`, `score-guide.ts`); New |
| Score snapshot | monthly, kept for the life of the link; a change within 30 days of a new pack is labelled as caused by the pack | New |
| Development indicators | athletes, new this term, girls, still training: beside the score, never in it (Main decision H) | Contract; New |

Rules: nobody types a score; it moves only when evidence moves. Self-declared counts half until verified. A failed gate
sets Below standard whatever the score. A pillar without enough data is left out and its weight spread. Officials see the
score after 90 days of data and a verified licence; the academy sees it live; the public sees the band word only, after
one full cycle with review and appeals (Main decision C).

### 4.5 Figures

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Figure cell | counts of academies per reach signature (offices, areas, sports): academies, licensed, lapsed, paused or suspended, revoked, applicants, expiring in 30 days, reporting through Academorix, late last night | Landed (migration 1, `authority_figure_cells`) |
| Figure run | when the authority's figures were last worked out, from how many rows | Landed (migration 1, `authority_figure_runs`) |
| Children's figures (level C) | participation by sport, age band (`u8`, `8_11`, `12_15`, `16_17`), gender and area; attendance and retention rates; incidents by kind; safeguarding counts and times; values as `Count`, `Rate`, `BandedCount` | Contract (`common.ts`, `participation.ts`, `safeguarding.ts`, `map.ts`); New |
| Hexagon and coverage cells | a fixed grid per jurisdiction, athletes counted at the branch, suppression per month; drive-time coverage (CcCoverage) | Contract (`map.ts`, `coverage-draw.ts`); New |
| Portal submission | a quarterly form or CSV of counts, documents, declarations; refused whole if a field could hold a person | Contract (`portal.ts`); New |

### 4.6 Inspections

The chain has fourteen steps (InspMap): standards and packs, plan, assign, travel, arrive, inspect, close, review,
report, the academy answers, verify, outcome, enforcement and appeal, learn.

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Kind of visit | nine: `routine`, `first_licence`, `renewal`, `follow_up` (announced), `complaint`, `measure_in_force`, `closure_day`, `mystery` (unannounced by rule), `thematic` (announced); notice days; whether a handshake happens; who may plan it (`mystery` needs a restricted right) | Contract (`visit-kinds.ts` `VISIT_KINDS`); used by migrations 8 and 10 |
| Checklist pack | kind (`checklist`, `module`, `mystery`, `self_assessment`, `workforce`), the kind of visit it serves, title, version, status (`published`, `superseded`), the standards pack version its items test, an ordered list of module versions; frozen when published, with a content hash | Contract (`checklist-packs.ts`); New |
| Checklist module | source (`core`, `sport`, `facility`, `kind`), versioned | Contract; New |
| Checklist item | the question per locale, answer type (outcome, yes or no, choice, number, text, note, date, photo, video up to 30 s, voice, count, stopwatch, sample, on file, scan, signature), evidence rule, severity (`critical`, `major`, `minor`) and reply days, gate, weight, the standard it tests, a condition on the academy's facts | Contract (`checklist-packs.ts` `ItemAnswer`, `visit-kinds.ts` `ItemCondition`); New |
| Visit | academy, kind, the pack version pinned at plan time (with the reason for every module added or removed), inspector, day, status (`planned`, `next`, `on_site`, `done`, `cancelled`), the stop's state on the route | Contract (`common.ts` `InspectionStatus`, `field.ts` `RouteStopState`); New. Only references (`visit_ref`) exist in tables today |
| Assignment | who was assigned and who was excluded with the reason (leave, clash, conflict of interest, turn limit) | Contract (`inspections.ts` `PlanWarning`); New |
| Presence stamp | kind (`start`, `evidence`, `close`), method, place state, flags, time, device proof | Contract (`presence.ts`); New as a table. The device keys are Built (migration 7) |
| Visit exception | sixteen ways through the lock: a place proposal, an attempted visit, appears permanently closed, entry refused, start approval, cannot make it, conflict, help requested, incident measure; each with a reason, evidence and a second person's decision (`confirm`, `dismiss`, `acknowledge`, `lift`) | Contract (`presence.ts`); New |
| Handshake | the academy's confirmation at start and close: the inspector shows a code that changes every 30 seconds, an academy person with the right to confirm scans it; a one-time code to the licence contact for an academy off Academorix; the receipt (`waiting`, `received`, `declined`, `refused`) | Landed (`services/oversight/handshake`: `inspection_handshakes`, `licence_contacts`, `handshake_contact_codes`) |
| Answer | per item: the answer, when, each change with old and new value, each piece of evidence with its place and file fingerprint | Contract (`field.ts` `ChecklistAnswer`, `visit-mode.ts`); New |
| Answer recording | a permit for a video or voice answer, after the notice was shown and the people present told; kept at most 12 months | Landed (migration 3) |
| Finding | item, severity, reply days, words for the academy, photos of facilities | Contract (`field.ts`, `academy-side.ts` `AcademyFindingState`); New |
| Incident on a visit | kind (`injury`, `fight`, `immediate_danger`, `child_safety_worry`, `threat_to_inspector`), place, roles involved (never a name), actions taken | Contract (`visit-mode.ts`); New |
| Corrective action | the academy's answer to a finding (fixed with evidence, a plan with a date, a dispute with reasons) and its status (`waiting`, `replied`, `overdue`, `accepted`) | Contract (`field.ts` `CorrectiveStatus`); New |
| Visit review | flags (`off_site_start`, `fast_answers`, `evidence_missing`, `tamper_signal`, `long_out_of_app`, `random_sample`), state (`waiting`, `decided`), decision (`accepted`, `needs_follow_up`, `escalated`); flags are never shown to the academy | Contract (`visit-mode.ts`); New |
| Mystery visit | state (`planned`, `on_site`, `checklist_due`, `submitted`, `window_closed`, `revealed`); checklist within 30 minutes of leaving; revealed within 14 days | Contract (`mystery.ts`); New |
| Self-assessment | per academy and announced visit: items answered `met`, `not_met`, `not_applicable` until the due day; the authority's `last_verified` and `always_check` never sent to the academy; a random spot check | Built (migration 8) |
| Facts on file | per academy and fact key: shared or not; the value (`in_date`, `expiring`, `missing`, checked on, reported at) held only while shared | Built (migration 9) |
| Integrity plan, sample frame, sample draw, calibration | per visit: planner, inspector and calibrator are three different people; the server draws each sample once from the academy's reported frame; two officials record outcomes blind | Built (migration 10) |
| Pack builder learnings | which items fail most, time per pack, how far inspectors differ (counts and averages) | Contract (InspLearn); New |

### 4.7 Cases and enforcement

From CcEnforcementMap, CcCases, CcCase, CcAppeal, CcCasesAr.

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Case | `CC-YYYY-NNN`, academy, origin (`finding`, `alert`, `requirement`, `complaint`), owner, current step, deadlines (`notice_ends`, `corrective_ends`, `reply_due`, `report_due`, `fine_due`, `measure_ends`, `appeal_decision`) | Contract (`cases.ts`); New |
| Case entry (timeline) | kind (`finding`, `opened`, `notice`, `warning`, `fine_reference`, `measure`, `recheck`, `deadline`, `appeal`, `evidence`, `committee`, `inspection`, `closed`), actor (official, academy, system), time; append-only, a correction is a new entry | Contract; New |
| Fine reference | the reference in the government fines system, amount (integer minor units), status (`unpaid`, `paid`, `contested`); the fine itself lives in that system | Contract (`cases.ts`); New |
| Measure | new members paused (up to 6 months), activities suspended (up to 6 months), licence revoked, ban on reapplying (up to 2 years); end date; effect on the register | Contract (`appeals.ts` `LadderRowKey`); New |
| Appeal | against a warning or a measure; committee of 3 named officials, none of whom issued, approved or inspected in the case; status, outcome (`uphold`, `vary`, `set_aside`), documents | Contract (`appeals.ts`); New |

A case never holds a child's name or record, medical detail, a safeguarding case, the fine itself, or anything about an
academy outside the jurisdiction.

### 4.8 Named record requests (level D)

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Records request | `REQ-…`, academy, record kind (`incident_report`, `session_register`, `staff_credential`, `complaint_file`), scope (one record or one date), legal basis, reason (20 to 500 characters, never audited), days (1 to 7), include identity, asker and approver (different people), status, the shared record held only while readable | Built (migration 12, `records_requests`) |
| Request opening | each opening by an official (`view`, `openings`); also written to the academy's log and the family's access log | Built (migration 12, `records_request_openings`); the mirror lines are New |
| Document opening | an opening of an evidence item or an academy document; signed link of at most 5 minutes | Built (migration 12, `document_openings`; files migration 18 `authority_files`) |

Medical and safeguarding records are never a record kind.

### 4.9 Approvals

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Approval chain rule | which action it governs, the ordered steps (roles), "different people" | Landed (`BUILT_IN_CHAINS`, `listApprovalRules`); per-authority chains (CcApprovalChain, `customchains.ts`) are Contract only |
| Approval | the held action (`issue_case_step`, `close_case`, `approve_request`, `change_standard`, `publish_pack`), the subject, the payload (ids and codes), requester, state, how it was applied | Landed (migration 5, `authority_approvals`) |
| Approval step | the role that fills it, state, who decided and when, the reason | Landed (migration 5, `authority_approval_steps`) |

### 4.10 Alerts, safeguarding, participation, reports, exports, calls, the Assistant

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Alert | signal (`appeal_decision_due`, `licence_expiring`, `licence_lapsed`, `report_late`, `weather_alert`, `sessions_below_ratio`, `corrective_overdue`, `credential_expired`, `safeguarding_alert`, `evidence_overdue`, `complaint_logged`, `unlicensed_operator`), level (`serious`, `warning`, `info`), academy, dismissal with reason and a return rule | Contract (`overview.ts`, `alerts.ts`); New |
| Alert rule | threshold per signal (percent or days) | Contract (`alertrules.ts`); New |
| Safeguarding figures | concerns raised (a count of `concern_raised` alerts), triage timeliness (needs a triage event and the DPO's sign-off, Main decision I), referrals and their timeliness, training coverage, academies with no named lead | Contract (`safeguarding.ts`); New |
| Participation and pathway | by sport, age band, gender, region; pathway stages (`academy`, `academy_squad`, `regional_squad`, `national_squad`); a nominated athlete's name only with guardian consent | Contract (`participation.ts`); New |
| Report | catalogue, schedule (monthly or weekly), recipients, runs, deliveries; the minister's monthly report (two A4 pages) | Contract (`reports.ts`, `deliveries.ts`); New |
| Export | state (`queued`, `running`, `ready`, `failed`, `cancelled`, `expired` after 24 hours); every export recorded; never unsuppressed | Contract (`exports.ts`); New |
| Call and complaint | the call desk: call state, outcome, caller relation, complaint topic; the caller's number masked at the edge, never stored | Contract (`calls.ts`); telephony port Landed (`modules/telephony`); the desk New |
| Assistant run | runs, answers with sources, refusals (`child_name`, `outside_reach`, `outside_role`, `enforcement_decision`, …), drafts only; off unless the authority agrees in writing (Main decision K) | Contract (`assistant.ts`); New |
| Live counters | the wall's counters and change feed (`alert.created`, `approval.requested`, `request.updated`, `case.updated`, `count.changed`) | Contract (`live.ts`); New |

### 4.11 Audit

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Audit line | sequence per authority, time, actor (official user id and role, or system), kind (`opening`, `export`, `request`, `inspection`, `sign_in`, `system`, `settings`, `decision`, `enforcement`, `answer`, `read`, `refused`, `granted`), a catalogue key and code-like parameters, the academy (`one`, `all`, `hidden`), a masked reference, the hash chain | Landed (migration 2) |
| Mirror line | the same opening written into the academy's audit and, for a record about a child, the family's access log | New (ADR 0065) |
| Auditor window | the internal auditor's read-only, time-boxed access, every read logged (CcAuditor) | New |

### 4.12 Public register, portal and the import API

| Entity | Fields that matter | Code |
| --- | --- | --- |
| Public register entry | licence status word and valid-to date, band word (after the first full cycle), last inspection date and result word (`no_findings`, `minor_findings`, `minor_findings_put_right`, `findings_being_put_right`, `serious_finding`), a shown measure with "appeal in progress" | Contract (`register.ts`); New |
| Portal account | an academy not on Academorix: owner or admin, its own sign-in door | Contract (`portal.ts`, `auth.ts` `PortalSignInStep`); New |
| API key | scope (`import_reports`, `map_exchange`), state (`active`, `revoked`, `expired`); accepted by the academy | Contract (`api-keys.ts`); New |

## 5. States and transitions

Only the lifecycles that drive behaviour. Every transition that names "two people" is held by the approvals engine
(section 4.9) unless the row says otherwise.

| Lifecycle | States | Transitions and who | Source |
| --- | --- | --- | --- |
| Licence | `applicant`, `licensed`, `conditions`, `expiring`, `lapsed`, `paused`, `suspended`, `revoked` | `applicant` to `licensed` when an application is approved (after a first licence visit); `licensed` to `expiring` inside the renewal window; to `lapsed` when the date passes; to `paused` / `suspended` / `revoked` by an approved measure; back when a measure ends or an appeal sets it aside | migration 1; CcEnforcementMap |
| Application | `received`, `in_review`, `needs_information`, `approved`, `declined` | licensing officials | `applications.ts` |
| Link | `waiting`, `linked`, `declined`, `stopped` | the academy's owner accepts or declines; a voluntary link can be stopped from What we share | `academy-side.ts`; AcLinkAccept, AcWhatWeShare |
| Requirement (academy's view) | `coming`, `needs_you`, `in_review`, `approved` | the academy sends, a reviewer decides | `academy-side.ts` |
| Evidence review | `waiting`, `escalated`, `approved`, `asked_again`, `rejected`, `returned_unread` | a reviewer decides `approve`, `ask_again`, `reject` or `escalate`; a document can be returned unread | `evidence.ts`; CcEvidenceReview |
| Standards pack | `draft`, `awaiting_approval`, `published`, `in_force`; another authority's is `foreign` | an editor drafts; publication is a governed action (`publish_pack`: analyst, head of licensing, chairman, three different people); published takes effect on its date | `standards.ts`; CcPackPublish, CcApprovalChain |
| Checklist pack version | draft, then `published`, then `superseded` by the next | four eyes on publish (InspPackPublish); a published version is frozen with its content hash | `checklist-packs.ts`; InspPackPublishP2 |
| Visit | `planned`, `next`, `on_site`, `done`, `cancelled`; the inspector's stop `not_today`, `locked`, `ready`, `started`, `paused`, `closed`, `reassigned` | a supervisor plans and assigns; start is locked until the place is confirmed on the bound phone; after close only an amendment with a reason and its author | `common.ts`, `field.ts`; InspMap |
| Handshake receipt | `waiting`, `received`, `declined`, `refused` | the academy's person with the right to confirm; without it the visit still starts and the record says "not confirmed by the academy"; a late confirmation is recorded with its time | `handshake.ts`; InspShakeStates, InspAcademyStates |
| Mystery visit | `planned`, `on_site`, `checklist_due`, `submitted`, `window_closed`, `revealed` | only a holder of the restricted right plans it; revealed within 14 days | `mystery.ts`; InspMysteryPlan |
| Visit review | `waiting`, `decided` (`accepted`, `needs_follow_up`, `escalated`) | a supervisor; flagged visits first, plus a share of clean ones | `visit-mode.ts`; InspReviewQueue |
| Self-assessment | opened, answered, submitted (rounds counted), closed at the due time | an official opens it for an announced visit; the academy answers | migration 8 |
| Finding (academy's view) | `needs_reply`, `overdue`, `reply_sent`, `closed` | the academy answers; the office verifies on the desk or at a follow-up | `academy-side.ts` |
| Corrective action | `waiting`, `replied`, `overdue`, `accepted` | as above | `field.ts` |
| Case | `opened`, then any ladder step (`notice`, `warning`, `fine_reference`, `measure`), `appeal`, `closed` | steps need not run in order; a safety finding can go straight to a measure; warnings, fine references and measures are governed; a duty officer's immediate measure needs a second person within 24 hours | `cases.ts`; CcEnforcementMap, InspMap |
| Appeal | `late_waiting`, `in_progress`, `decision_proposed`, `decided`, `declined_late` | filed by the academy; a late one is accepted or declined by the committee chair; two of three members decide | `appeals.ts`; CcAppeal |
| Records request | `awaiting_approval`, `awaiting_academy`, `shared`, `refused`, `declined`, `ended`, `closed` | the asker asks; a different official approves (or declines: the academy is told nothing); the academy shares, asks a question or refuses with a reason; reading time ends | migration 12; CcRequests, CcRequestNew, AcRequest |
| Approval | `pending`, `approved`, `declined`, `withdrawn`, `expired` (7 days); steps `waiting`, `approved`, `declined`; applied once (`applied`, `not_applied` with a reason) | different officials per step; the asker decides no step | migration 5 |
| Official | `active`, `suspended`; the access screen also shows `waiting_approval` and `removal_waiting` | an administrator; new officials and removals need the chairman's approval on CcRolesP1; the last holder of a needed role cannot be removed | migration 6; `access.ts` |
| Alert | open, dismissed (reason `handled_in_case`, `figures_wrong`, `not_a_risk` or `other`; return rule `next_week` or `only_if_worse`) | officials in reach | `alerts.ts`; CcAlerts |
| Export | `queued`, `running`, `ready`, `failed`, `cancelled`, `expired` | a job; every export audited | `exports.ts` |
| Call | `ringing`, `open`, `wrapping`, `ended`, `missed` | the call centre | `calls.ts` |
| Official photo | `none`, `pending`, `approved`, `refused` | | `official-photo.ts` |
| Boundary import | `reading`, `ready`, `needs_you`, `failed`, `applied`, `discarded` | | `boundary-import.ts` |
| API key | `active`, `revoked`, `expired` | the academy accepts a vendor's key and can stop it | `api-keys.ts`; ImportApiKeys |

## 6. Who can see and do what

Eight main roles, two extra roles (Reviewer, Approver), an administrator flag. Reach (all, offices, areas, sports)
narrows every role. The matrix below is the one CcRolesP1 draws, as the contract's fixture holds it
(`packages/oversight/api/src/core/fixture/access.ts`, abilities from `access.ts` `AccessAbility`). In the service the
source of truth is code: the route roles in `OVERSIGHT_ROUTE_ROLES` and `OVERSIGHT_ROUTE_PERMISSIONS` (`route-guards.ts`,
default deny) and `@academorix/iam`'s `AUTHORITY_ROLE_PERMISSIONS` (an `oversight.*` key is never held by an academy role).

"Limited" cells carry the board's limit word. An empty cell is no.

| Ability | Chairman | Head of licensing | Inspector | Safeguarding lead | Analyst | Federation director | Call centre | Auditor | Reviewer | Approver |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| See the wall and the overview | yes | yes | own office | yes | yes | own sport | | yes | | |
| Open an academy's page (levels A to C) | yes | yes | own office | yes | status only | own sport | public facts | yes | | |
| Review evidence | | | | | | | | | yes | |
| Plan inspections | | yes | own office | | | | | | | |
| Record findings on site | | | yes | | | | | | | |
| Open a case and issue steps | | yes | open only | | | | | | | |
| Approve fines and measures (never the official who issued it) | yes | | | | | | | | | yes |
| Ask for a record | | yes | own office | | | | | | | |
| Approve a request (never one's own) | yes | | | | | | | | | yes |
| Approve a child's identity in a request (senior approver) | yes | | | | | | | | | |
| Safeguarding counts by academy (counts and times, never a case) | | | | yes | | | | | | |
| Export suppressed tables | yes | yes | | | yes | own sport | | | | |
| Log a complaint | | yes | | | | | yes | | | |
| Read the audit log | yes | | | | | | | yes | | |
| Invite officials and change roles | approves | yes | | | | | | | | |

The fixture's reach for two roles is fixed: the call centre reads public facts only, the auditor reads everything
read only.

Rules that no role overrides:

- No role, now or later, reads a child's record outside an approved request, a safeguarding case or a medical record
  (CcRolesP1 last row).
- Four eyes: the approver of a step holds the approver role, is inside the reach, and is never the official who asked.
  No official decides two steps of one approval (migration 5, CcApprovalChain).
- Video and voice answers: the setting needs `oversight.answers.settings` (head of licensing only); a permit needs
  `oversight.answers.permit` (inspector only).
- The academy's side: only its owner or a manager confirms a handshake; the academy's owner or admin answers requests
  and findings (`academy-side.ts` `AcademyViewerRole`).
- Safeguarding duties are covered only by another named safeguarding lead, never delegated to a role.

## 7. Scoping: tenant, authority or global

An authority is a realm, not a tenant (ADR 0057). Three kinds of table live under `services/oversight`:

| Scope | Tables | How it is enforced |
| --- | --- | --- |
| Authority (RLS on `app.authority_id`) | `academy_register`, `authority_figure_cells`, `authority_figure_runs`, `authority_audit_lines`, `authority_answer_media_settings`, `visit_answer_recordings`, `inspector_device_keys`, `authority_approvals`, `authority_approval_steps`, and (built) `academy_self_assessments`, `academy_self_assessment_items`, `academy_facts_on_file`, `academy_sample_frames`, `integrity_plans`, `integrity_plan_items`, `integrity_sample_draws`, `records_requests`, `records_request_openings`, `evidence_items`, `academy_documents`, `document_openings` | RLS ENABLE + FORCE; every statement inside `withAuthority`; jobs list authorities under their own SELECT-only setting (`app.oversight_figures_job`, `app.oversight_answer_media_purge`, `app.oversight_device_key_purge`) |
| Global by design, code-enforced | `authority_members`, `authority_invitations`, `identity_carve_copies`, `device_credentials`, `device_binding_challenges` (migrations 6, 7); `authorities`, `authority_sign_in_profiles`, `tenancy_carve_copies` (migration 11); the handshake service's tables | the auth handler reads one person's row per request; a person reads their own rows; administrators change their own authority's rows through an authority principal; every handshake statement names the caller's authority, the caller's active academy or a token's SHA-256 |
| Tenant | none in this group | the academy's own data stays in its tenant (care, people, scheduling); the authority receives only what the academy pushes |

Reach: an official's reach (all, offices, areas, sports) narrows every read. A scope or id outside reach answers
`oversight_not_found`, the same as one that does not exist. A sum of figure cells inside a reach counts each academy
once (migration 1). An academy in two offices is linked once, counted once in national totals; regional figures follow
the branch where the athlete trains; each office's inspector visits its own branch; the scorecard stays one (CcMapP1).

Jurisdiction and cells: everything for an authority lives in its academies' cell (UAE cell, `me-central-1` in the sample,
ADR 0066). An organization in two countries is seen piece by piece: only the academy in the jurisdiction is linked; the
other is not even counted.

## 8. Events

| Direction | Event | From, to | Code |
| --- | --- | --- | --- |
| In | The academy's versioned figures (credential, requirement, session, register, incident, safety alert, enrolment, emergency, and "case triaged", which is new and waits for the DPO) | each academy's figures job, suppressed at source, then the authority's ingest; outbox shape: authority, academy, figure keys, values, period, pack version | New (CcMapP1, backend brief section 7) |
| In | Portal and import API submissions | the free portal and other software, same schema, same suppression on receipt | New |
| In | `oversight-account-erased` | identity's account erase removes a person's device keys | Built (migration 7 note) |
| In | Records shared by the academy | `answerRecordsRequestInternal` | Built (2880 branch) |
| Out | Mirror lines of every opening | to the academy's audit and the family's access log | New (ADR 0065) |
| Out | Live changes | `alert.created`, `approval.requested`, `request.updated`, `case.updated`, `count.changed` to the wall and the officials' screens | Contract (`live.ts`); New |
| Out | Notifications | a one-time code to the licence contact (handshake), the duty officer's alert, report deliveries; pushes never say "inspection" for a mystery visit | Handshake code Landed; the rest New |
| Internal | Audit lines | every action of an official, in its own transaction | Landed |
| Internal | Approval applied | the applier of the domain runs once in the decision's transaction | Landed |

## 9. Read models each board needs

| Board group (boards) | Read model | Built from | Code |
| --- | --- | --- | --- |
| Command centre (CcWall, CcWallLaptop, CcOverview, CcNational, CcNationalAr, CcFirstRun) | counts of academies by licence state; children's figures; open alerts; today's inspections; late academies with their time | `authority_figure_cells` and `authority_figure_runs` only, cached 60 s (CTO ruling 26 Nov); children's cells New | Landed for academies; New for children, alerts, inspections |
| Map (CcMapAcademies, CcMapExplore, CcMapLayers, CcHeatmap, CcCoverage, CcGisRules, CcGisImport) | academies by band, hexagon cells, coverage, layers by level | register, hexagon job, tiles through the service's tile route | Tiles Landed; the rest New |
| Academies (CcRegister, CcCompare, CcAcademy, CcAcademyPeople, CcAcademyLicence, CcAcademyShared, CcScorecardP1/P2, CcScoreMapP1/P2, CcEntityDrawersP1/P2) | the register with figure filters; one academy's page and tabs; scorecard with "why this number" | register, scorecards, documents, credentials, links | Register Landed; the rest New |
| Standards and evidence (CcStandards, CcStandard, CcPackPublish, CcRulebook, CcEvidenceQueue, CcEvidenceReview) | packs and versions, one standard with a gate's effect before saving, the evidence queue | standards tables, evidence decisions | Evidence items Built; the rest New |
| Inspections, officials (CcInspections, CcInspectionRoute, CcInspectionPlan, CcCorrective, InspPlan*, InspPack*, InspReview*, InspSamplesIntegrity, InspMysteryPlan, InspPracticeAcademy, InspExceptions, InspLearn) | calendar with risk list, a day's route, plan and assign, pack builder, review queue, integrity, learnings | visits, assignments, packs, reviews | Integrity Built; the rest New |
| Inspections, phone and tablet (Oversight inspector boards, Insp* on page mobile, CcTablet*, CcInspector*) | today, the visit pack offline, answers, findings, outbox, close | visit pack per visit (`getVisitChecklist`), device key | Device key Landed; the rest New |
| Cases (CcEnforcementMap, CcCases, CcCase, CcAppeal, CcCasesAr) | cases by step with counts equal to the overview's; one case's timeline | cases, entries, appeals | New |
| Safeguarding, participation, reports (CcSafeguarding, CcSafeguardingModes, CcReferralFlow, CcParticipation, CcPathway, CcReports, CcMinisterReportP1/P2, CcCallCentre) | counts and times only; participation suppressed; scheduled reports; the call desk lookup | children's figures, reports, calls | New |
| Access and requests (CcRequests, CcRequestNew, CcRequestView, CcRolesP1/P2, CcAudit, CcAuditor, CcApprovalChain, CcConnections, CcSsoSetup, CcSignIn, CcBrand*, CcPricing, CcBeta*, CcPilot*) | requests and openings; officials and roles; approvals; audit; sign-in and brand settings | migrations 2, 5, 6, 11, 12 | Audit and approvals Landed; requests, officials Built; settings New |
| The academy's side (AcRequirements, AcWhatWeShare, AcInspectionVisit, AcFinding, AcRequest, AcBadge, AcLinkAccept, AcSelfAssessment, InspAcademy*, ImportApiKeys) | what the authority sees about it, its visits, findings, requests, the badge, the handshake | served to the academy's console (backend brief question 4) | Handshake, self-assessment Built or Landed; the rest New |
| Public and portal (PubRegister, PubRegisterFirst, PubAcademy, PubPhoneArP1/P2, PortalHome, PortalSubmit, PortalApi, VenueOversight) | public register entries; the portal's quarterly report; the import API | register publication, portal submissions | New |
| Ops (OpsAuthorities, OpsAuthority) | authorities, hosts, sign-in profile, members, audit | migrations 6 and 11, tenancy's hosts | Built behind the carve flags |
| Start, brand, parts, landing, emails (Main, CcMapP1/P2, CcPrivacy, CcWorldP1/P2, InspMap, CcBrand*, LandOversight*, CcKit, rails) | none of their own: rules, sample world, brand and kit | | n/a |

## 10. Code against new, and the migrations

Migration numbers follow the CTO order of 2 Dec. Encore skips a migration whose number is at or below the last one
applied, so they land in this order and no number is reused.

| No. | Name | Holds | Branch | Issue | Flag (off in production) | State |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `figures` | register, figure cells and runs | development | ACA-845 | none (counts of academies only) | Landed |
| 2 | `audit` | authority audit lines | development | ACA-845 | none | Landed |
| 3 | `answer_media` | video and voice answer setting, recording permits | development | ACA-878 | per authority setting, off by default | Landed |
| 4 | `inspector_device_keys` | sealed device keys | development | ACA-860 | none | Landed |
| 5 | `approvals` | approvals and steps | development | ACA-1539 | `oversightApprovals` | Landed |
| 6 | `officials` | members, invitations, carve bookkeeping | `feat/aca-2798-identity-oversight-merge-2026-12-01`, `feat/aca-2799-tenancy-realms-carve-2026-12-01` | ACA-2798 | `carve.identity_oversight.enabled` | Built |
| 7 | `device_proof` | device credentials, binding challenges | as 6 | ACA-2798 | `carve.identity_oversight.enabled` | Built |
| 8 | `self_assessments` | self-assessments and items | `feat/aca-1538-oversight-domain-model-service-2026-12-01` (tip `24b098fbd0`) | ACA-1538 | `oversightInspectionServer` | Built |
| 9 | `facts_on_file` | facts on file | as 8 | ACA-1538 | `oversightInspectionServer` | Built |
| 10 | `integrity_samples_calibration` | sample frames, integrity plans and items, draws | as 8 | ACA-1538 | `oversightInspectionServer` | Built |
| 11 | `authorities` | authorities, sign-in profiles, carve bookkeeping | `feat/aca-2799-tenancy-realms-carve-2026-12-01` | ACA-2799 | `carve.tenancy_realms.enabled` | Built |
| 12 | `named_records` | records requests, openings, evidence items, academy documents, document openings | `feat/aca-2880-named-records-wb-2026-12-02` (with files migration 18 `authority_files`) | ACA-2880 | `oversightNamedRecords` | Built |

What the domain still needs, as new tables. The numbers are not assigned here: each takes the next free number in land
order, given by the CTO. The order is the backend brief's phases (reads first, then writes) and the dependencies between
them. Every one carries `authority_id` under RLS ENABLE + FORCE on `app.authority_id`, ids and codes only, and its own
isolation test. Each is HIGH where it touches tenant isolation, a named record, safeguarding or money, and ships behind
a flag that is off in production.

| Order | Tables (proposed names) | For | Depends on |
| --- | --- | --- | --- |
| A | `authority_offices`, `authority_areas`, `authority_profile` | offices and areas as rows (today only ids in the register); appeal windows, floor, notice days, maximums | 11 |
| B | `official_extra_roles`, `official_delegations` | Reviewer and Approver as extra roles; dated covering and delegation | 6 |
| C | `academy_links`, `academy_requirements`, `evidence_decisions` | levels A and B: links, requirements, the review of evidence | 12 |
| D | `standards_packs`, `standards`, `rulebook_rules`, `academy_scorecards`, `academy_score_snapshots` | the scorecard | A, C |
| E | `figure_cells_children` (or an extension of the figure cells), `portal_submissions` | level C figures, suppressed at source and again at read | the academies' figures job (section 8) |
| F | `checklist_modules`, `checklist_packs`, `checklist_pack_items`, `checklist_pack_versions` | the pack builder and four-eyes publish (ACA-1539's remainder) | D, and the forms-engine asks A1 to A9 of the backend brief |
| G | `visits`, `visit_assignments`, `visit_stamps`, `visit_exceptions`, `visit_answers`, `visit_findings`, `visit_incidents`, `visit_reviews`, `mystery_visits`, `corrective_actions` | the inspection spine | F, 7, the handshake service |
| H | `cases`, `case_entries`, `case_measures`, `fine_references`, `appeals` | enforcement | G, 5 |
| I | `alerts`, `alert_rules` | alerts and the nightly engine | E, G, H |
| J | `report_definitions`, `report_schedules`, `report_runs`, `deliveries`, `exports` | reports and exports as jobs (ACA-1539's remainder) | E |
| K | `calls`, `complaints` | the call desk | the telephony port (landed) |
| L | `register_publications`, `api_keys` | the public register and the import API | D, H |
| M | `assistant_runs` | the Assistant, through `platform/ai` | the authority's written agreement |
| N | a retention migration for `authority_audit_lines` and `authority_approvals` (7 years proposed) | ADR 0065 open question 2 | the owner's answer |

## 11. Open questions

Disagreements between sources, and decisions this model does not take.

1. **ADR 0010 amendment.** `services/oversight/` exists as an eighth group, but ADR 0010 decision 1 still names seven.
   ADR 0066 decision 7 asks for the amendment. Proposed: a docs change accepting ADR 0066 decision 7.
2. **Kinds of visit, old and new.** `common.ts` keeps `InspectionKind` (`planned`, `unannounced`, `follow_up`, `renewal`,
   `thematic`) beside the nine `VISIT_KINDS` of `visit-kinds.ts`, mapped by `visitKindOf` / `legacyKindOf`. Proposed: the
   nine are the model's words; the five stay only for the screens that still read them.
3. **Computed types at the wire.** `VisitKind` and `RouteStopState` are `(typeof X)[number]`. Any type that reaches an
   Encore request or response must be a written-out union checked with `satisfies` (rule of 1 Dec). The service writes
   them out on its side.
4. **Extra roles have no column.** CcRolesP1 and CcApprovalChain give one person a main role plus Reviewer and Approver;
   `authority_members` holds one `role` and `is_admin`. Approval steps already name `reviewer`, `approver`,
   `appeals_committee` and `second_approver`. Proposed: table B in section 10.
5. **Two boards disagree on officials.** OpsAuthority lists Mona Habib as Approver and Nadia Fares as Reviewer for
   Sharjah; CcRolesP1 and CcWorld list them as internal auditor and federation technical director (swimming only). The
   model follows CcRolesP1 (the authority's own screen). The Ops board needs redrawing or a reason.
6. **Who approves a warning.** CcApprovalChain: proposed by an inspector, approved by the head of licensing.
   CcEnforcementMap: a second official with the approver role. Chains are per authority, so both can be true; the built-in
   chain (`BUILT_IN_CHAINS`) needs one default.
7. **Is a fine reference appealable here.** Main decision N and the sample profile (`appealWindowDays.fine` 14) say a fine
   reference can be appealed within 14 days; CcEnforcementMap says it is contested in the government fines system, not
   here; `AppealAgainst` allows only `warning` and `measure`. Needs one answer.
8. **Authority id type.** Migrations 6 and 11 key the authority by `uuid`; every other table by the public text id
   `aut_…`. The mapping between them must be one function, tested.
9. **Names in audit.** AGENTS rule 6 keeps names out of audit lines; CcEnforcementMap and CcAudit show names. Model: lines
   hold user ids; the name is read at display time. Whether a name stays after an official's erasure is ADR 0065's open
   question 7.
10. **Figures store.** Reuse `tenancy.academy_rollups` (ADR 0030) for children's figures, or a store of this service's
    own (backend brief question 6). Proposed: this service's own, because RLS on `app.authority_id` and the read-time
    suppression need the whole table here.
11. **Triage timeliness.** Approved for the demo only; built with the pilot and after the DPO's sign-off (Main decision
    I). Until then only "concerns raised" exists.
12. **How the academy's console reaches the academy-side calls** (backend brief question 4): the same routes with the
    academy session, or a peer API. The handshake service already serves the academy through `tenantCaller()`.
13. **Prices.** CcPricing's plan amounts and the fine thresholds on CcApprovalChain and CcEnforcementMap are sample
    values. Our prices need the owner's yes; an authority's fine thresholds are that authority's settings, held in
    integer minor units.
14. **DPO answers** (backend brief question 8): banding of small safety counts, legal basis per authority, retention, AI
    wording, map tiles, the call desk. No real official or figure before the DPIA is signed.


### CTO rulings on the open questions (2 Dec 2026)

The CTO ruled on all 14 questions on 2 Dec 2026. Each ruling is binding for ACA-1538 and ACA-1539.

1. **Accepted.** A docs change to ADR 0010 accepts ADR 0066 decision 7: eight service groups, `services/oversight/` included.
2. **Accepted.** The nine `VISIT_KINDS` are the model's words. The old five `InspectionKind` values remain only for the screens
   that still read them, through `visitKindOf` / `legacyKindOf`.
3. **Accepted.** Every type that reaches the wire is a written-out union checked with `satisfies`, on the service side.
4. **Accepted.** Table B: extra roles per member (`reviewer`, `approver`, `appeals_committee`, `second_approver`).
5. **Follow CcRolesP1**, the authority's own screen. The OpsAuthority board is redrawn to match (design issue filed).
6. **Default chain:** an inspector proposes, and a *different* official with the approver role approves. It is never the same
   person. "Head of licensing" is how an authority fills that role, not the rule. An authority may tighten the chain in its own
   settings.
7. **Fines are not appealable in Academorix.** The model records the fine reference and points to the government fines system.
   `AppealAgainst` stays `warning | measure`, and `appealWindowDays.fine` is dropped from the sample profile.
8. **Accepted.** One tested mapping function between the `uuid` and `aut_…` authority ids.
9. **Accepted.** Audit lines hold user ids, and the name is read at display time. After an official's erasure the display shows
   "former official". ADR 0065 open question 7 stays open for counsel.
10. **Accepted.** This service keeps its own figures store, with RLS on `app.authority_id` and suppression applied at read time.
11. **Confirmed.** Only "concerns raised" exists until the pilot and the DPO's sign-off.
12. **The same routes with the academy session**, through `tenantCaller()`. There is no peer API, and the tenant always comes from
    the session.
13. **Accepted.** Our prices need the owner's yes. Fine thresholds are each authority's own settings, held in integer minor units.
14. **To the owner and the DPO.** This goes on the owner checklist, in the counsel group. No real official or figure is used
    before the DPIA is signed.
