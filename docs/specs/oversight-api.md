# Oversight API (contract for `services/oversight`)

Status: contract and demo adapter exist; the backend does not. This file is the backend's brief. It
grows with each milestone of the Oversight beta demo (`apps/oversight`).

- Contract: `packages/academorix/oversight-api/src/contracts/*` (`OversightApi`).
- Demo adapter: `@academorix/oversight-api/fixture` (sample world, behaves like the server).
- HTTP adapter: `@academorix/oversight-api/http` (a stub: every call answers `unavailable`).
- Contract tests: `packages/academorix/oversight-api/src/contract.test.ts`, written against
  `OversightApi`. They run on the fixture adapter today; add the HTTP adapter to `ADAPTERS` when the
  service exists, pointed at an environment seeded with the same sample world.
- Screens use only the hooks of `@academorix/oversight-api/react`.

Product background: the design canvas "Academorix command centre" and its study files (concept,
privacy and law, model). Nothing here is legal advice; the lawyer questions of the study stand.

## 1. Rules that hold for every endpoint

1. **The authority, the official, their reach and what they may do come from the session, never from
   a request** (AGENTS.md rule 10). No request carries an authority id, a role or a permission. In
   production the host name selects the authority; the session selects the official.
2. **Outside reach is `not_found`.** An office, an area or a record outside the official's reach
   answers `not_found` with the same message as an id that does not exist (no existence leak).
   `scope` on a read is a view filter: an office id or an area id, honoured only when all of it is
   inside reach.
3. **Privacy is decided by the server.** Counts of children arrive as `Count`, rates as `Rate`,
   per-academy safety counts as `BandedCount`. A screen prints what arrives and never computes
   suppression. The floor and the rate base come from the authority's profile (section 3).
4. **Capabilities are answers, and the server enforces them.** `session.can.*` and per-row flags
   (`canOpen`, `restricted`) say what the official may do. A screen hides what is false and never
   derives it from the role name. Hiding is presentation: a call for a section the official's role
   does not include answers `permission_denied`, whatever the app shows.
5. **Writes are idempotent.** Every write carries `idempotencyKey`; a replay returns the first
   result and changes nothing. Writes are audited server-side.
6. **Errors** use the `@academorix/api` model (Encore codes): `unauthenticated`,
   `permission_denied`, `not_found`, `invalid_argument` (with field details), `failed_precondition`
   (with a stable `reason`), `aborted`, `resource_exhausted`, `unavailable`.
7. **Lists** are cursor pages: `{ items, nextCursor?, total }`, `limit` at most 100. Filtering and
   sorting happen on the server.
8. **No live query into an academy.** Every read is served from the authority's own store, fed by
   each academy's figures job in the same regional cell (study 03, section 11).

## 2. Privacy levels

| Level | What | Who |
| --- | --- | --- |
| A | Public register facts: academy name, licence number and status, sports, areas | anyone |
| B | Compliance status and the evidence an academy sent; adults (staff, officials) by name | officials by role |
| C | Aggregated counts and rates, suppressed at source | officials by role |
| D | One named record, only inside an approved request view | the requester, after a second approval |

Never at any level: safeguarding cases, medical data, messages, pickup people, photos of children.
No response of level A to C has a field that could hold a child's identity (tested).

Suppression (level C), applied before a figure leaves the academy's context:

| Type | Rule |
| --- | --- |
| `Count` | under the profile's `minCount`: `{ kind: "suppressed", reason: "floor" }`; when exactly one cell of a row or column is hidden, the next smallest is sent as `reason: "secondary"` |
| `Rate` | `{ kind: "tooFew" }` when the base is under the profile's `rateBase`, **and whenever the rate would give a hidden count back**: the part, or the rest of the base, is under the floor (0 and the whole base name nobody and are shown), or the cell the rate describes was hidden, by the floor or by secondary suppression |
| `BandedCount` | per-academy safety counts: a band around the authority's own floor (`none`, `under`, `atLeast`, with the `floor`) for everyone but the safeguarding role, who receives the exact count of alerts (never of cases) |

A filter that would isolate a suppressed group answers `failed_precondition` with reason
`suppressed_group`. Exports carry the same suppression. (Not yet in the demo adapter: no call of
milestone 1 takes such a filter. It arrives with the participation and map domains.)

Open for the DPO before the backend is built: safety counts that are not counts of children as
such (concerns raised, referrals, incidents, emergency alerts) are plain numbers today, and at a
single area they fall to 0, 1 or 2. Whether they need a floor or banding below a certain scope is
undecided.

## 3. Jurisdiction profile

Oversight runs for any jurisdiction. The contract names no country, kind of area, national identity
scheme, currency or emergency number; each authority brings them in `JurisdictionProfile`, sent in
`getSignInContext` (public) and in the session. Screens read wording and structure from it, the way
the academy product reads sport wording from `sport(key)`.

| Field | Meaning |
| --- | --- |
| `country` | ISO 3166-1 alpha-2 |
| `levels[]` | the levels of the jurisdiction's geography, widest first, each with its own label ("Emirate"; "Region", "District") |
| `areas[]` | every area: `{ id, level, parentId, name, centre }`. Maps, figures and suppression work on areas. Names are `LocalizedText`: a map keyed by language tag, English always present |
| `organisation` | the authority's word for a unit ("Office") and its offices `{ id, name, areaIds[] }`. Offices are organisation, not geography: an authority may reorganise them without the map changing |
| `terms` | which preset word the law uses: licence / registration / accreditation; inspection / audit / visit; case / enforcement; warning / formal notice; the band words (standards or compliance set) |
| `termOverrides?` | the authority's own word for a term when no preset fits; wins over the preset |
| `minCount`, `rateBase` | the suppression floor (never under 6) and the base a rate needs (default 20) |
| `emergencyNumbers[]` | number and label |
| `signInMethods[]` | `{ key, kind: national_id / saml / oidc / passkey, label }`, by key only |
| `languages[]`, `calendars[]`, `timeZone` | languages offered, calendars (`gregory`, optionally a second), the authority's clock |
| `fineCurrency` | ISO 4217, for fine references |
| `dataRegion` | where the authority's data is kept |
| `map` | default centre and zoom |
| `sports`, `ages` | the jurisdiction's sports and age range |

The words for each preset term live in the i18n catalogue (`oversight.term.<term>.<choice>.*`, with
their forms); the app fills them into every message.

Contract tests: the second sample authority differs from the first in country, levels, terms, floor,
emergency number and currency; its offices do not follow its area levels; and no file of the
contract or the fixture outside the two authority definitions holds a jurisdiction's word.

Reach: `{ all, officeIds[], areaIds[], sports }`. An office brings its areas; an area includes
everything under it.

## 4. Endpoints

Routes are proposals for `services/oversight`. "Who" lists the roles the sample world grants; the
real table is the authority's own.

### SESSION (`VITE_OVERSIGHT_DATA_SESSION`)

| Method | Route | Level | Who | Write | Notes |
| --- | --- | --- | --- | --- | --- |
| `getSignInContext()` | `GET /oversight/sign-in-context` | A | public | no | the host's authority (name, brand, hosts) and profile |
| `getSession()` | `GET /oversight/session` | B | signed-in official | no | authority, profile, official, reach, `can`, environment, server clock, open counts for the rail (`null` where the official may not see the queue) |
| `startSignIn({ method })` | `POST /oversight/sign-in/start` | - | public | yes | `method` must be one of the profile's; answers the identity provider's address. The demo adapter signs the sample official in and answers with none |
| `signOut()` | `POST /oversight/sign-out` | - | signed-in official | yes | |

Officials sign in on the authority's own directory (SAML or OIDC) or a national identity scheme,
with a second factor, on Oversight's own host and session; never the academy console's session.

The demo extension (`api.demo`: list sample authorities and officials, sign in as one, switch
authority, reset) exists only on the fixture adapter. It is not part of this contract and must
never exist on the server.

Going live: the real session and the real data arrive together.
A fixture domain answers for the fixture's own sample official, so it cannot sit behind a real
session; `composeOversightApi` refuses `session=http` unless every other domain is `http` too.
Until then each other domain can move to the real API by itself, with the session on the fixture,
which is how a domain is tried out as its endpoint ships.

### OVERVIEW (`VITE_OVERSIGHT_DATA_OVERVIEW`)

| Method | Route | Level | Who | Write | Notes |
| --- | --- | --- | --- | --- | --- |
| `getWall({ scope? })` | `GET /oversight/wall` | A, B, C | officials with the `wall` section | no | live counters (5-minute tick), licence counts, staff verified, sessions within ratio (`Rate`), one cluster per smallest area with its band mix, emergency markers, the top alerts, today's inspections, bands, findings, cases, safeguarding counts and times |
| `getOverview({ period?, scope? })` | `GET /oversight/overview` | A, B, C | officials with the `overview` section | no | nightly figures: KPIs, bands, licences expiring, scores by office, participation by sport, age and gender (`Count`, `Rate`), safety as numbers, inspections, cases, median trend; the Assistant's brief or `null` |

Details the server must honour:

- `connection: "stale"` on the wall when the live counters could not be refreshed; `asOf.at` is then
  the time of the figures shown. The wall never shows a stale number as live.
- Late academies keep their last figures in the totals; `late` and `asOf.lateAcademies` say how
  many, counted inside the official's reach and the view only. `late.first` names one when the
  view holds a named one, else `null`.
- A safeguarding alert in the feed is `restricted` for everyone but the safeguarding role:
  `academy: null`, `canOpen: false`. Only the safeguarding role learns which academy.
- `brief` is `null` when the official may not use the Assistant or the authority has not agreed in
  writing to AI processing (off by default for authority data).
- Places on the map are area centres and academy branches, never a person's place.

### MAP (`VITE_OVERSIGHT_DATA_MAP`)

Places and aggregates, never a person (design canvas, board CcGisRules):

- A pin is a branch or a venue an academy published. Never a home, a guardian's address, a pickup
  point or a live location.
- A heat map is drawn from cells the server aggregated and suppressed. The grid is fixed and never
  gets finer, however far the map is zoomed in. Athletes are counted where they train (the branch).
  "Children living here" is the statistics office's estimate, a public figure.
- One figures layer at a time (`metric`), so two layers cannot be laid over each other to work out
  a small number.
- Each month is suppressed by itself; a change between two months is sent only when both are shown.
- Safety layers are by area only and run behind the calendar: incidents join the map after the
  month ends and academies have signed them off; safeguarding concerns are counts per area, banded
  for everyone but the safeguarding role.
- No level D record is ever a map layer. Photos never sit on a map.

| Method | Route | Level | Who | Write | Notes |
| --- | --- | --- | --- | --- | --- |
| `getMapAcademies({ scope?, sport?, reportsThrough? })` | `GET /oversight/map/academies` | A, B, C | `map` section | no | one cluster per smallest area (academies, athletes as `Count`, band mix, licence states, alerts, inspections due, open findings, corrective actions overdue, open cases), the same grouped by office for a wide view, branch pins, today's inspections |
| `listMapAreaAcademies({ areaId, sport?, reportsThrough?, cursor?, limit? })` | `GET /oversight/map/areas/:areaId/academies` | A, B | `map` section | no | `Page<MapAcademyRow>`, lowest band first; rows carry `canOpen` and `canPlanInspection` |
| `getHeatmap({ metric, showAs?, month?, sport?, scope? })` | `GET /oversight/map/heat` | C (A for `children`) | `map` section | no | cells with outline, `state` (`value`, `suppressed`, `secondary`, `noBase`), value and legend bin only when shown, and the parts behind a participation cell as `Count`; or rows by area |
| `getCoverage({ sport, minutes, scope? })` | `GET /oversight/map/coverage` | A | `map` section | no | licensed venues, the outline within the drive time of each, children within and outside (estimates), the places outside ranked by children, the saved licence plan, `canPlan` |
| `getCoverageArea({ sport, minutes, gapIds })` | `POST /oversight/map/coverage/area` | A, C | `map` section | no | what the chosen places hold together; athletes as `Count` |
| `saveLicencePlan({ sport, gapIds })` | `PUT /oversight/map/coverage/plan` | B | `can.planLicences` | yes | the authority's own plan; nothing is sent to an academy; audited |

`metric`: `participation` (athletes per 1,000 children, cells or areas), `children` (the estimate,
cells), `incidents` (per 1,000 athletes, areas, a month behind), `safeguarding` (concern alerts,
areas, a month behind, `BandedCount`). A hidden cell carries no value, no bin, no change and no
visible part. A gap id outside reach answers `not_found`.

Exchange with an authority's own GIS (GeoJSON, CSV, WMS / WFS links, imports of boundary layers) is
on the canvas and not in this contract yet.

### ENTITIES (`VITE_OVERSIGHT_DATA_ENTITIES`)

What a side drawer shows when an official presses a point on the map, a row, an alert or a chip.
The app keeps the open drawers in the address (`?drawer=academy:<id>,area:<id>`, up to three), so a
drawer can be shared and closed with Back.

| Method | Route | Level | Who | Write | Notes |
| --- | --- | --- | --- | --- | --- |
| `getEntity({ kind, id })` | `GET /oversight/entities/:kind/:id` | A, B, C | any signed-in official | no | a summary of one thing with its own can-flags and the things it relates to |

Kinds today: `academy` (licence, band, score and the seven pillars, staff verified, open findings,
cases and requests, incidents in 12 months as a `BandedCount`, last and next inspection, branches),
`area` and `office` (figures, band mix, open work, safety counts, participation per 1,000 children,
its academies), `alert`, `inspection` (every visit of the calendar, with its number, checklist and
whether the academy is told), `case` (where it stands, its last three entries, the steps the ladder
allows next, `can.issueStep`). Kinds to come with their domains: `request`, `finding`, `incident`
(counts only, never a child).

- **Outside reach or role is `not_found`, never `permission_denied`**: a drawer address can be
  shared, so the existence of a thing must not leak. An alert is `not_found` for a role without the
  alerts section, and a safeguarding alert is `not_found` for everyone but the safeguarding role.
- No entity carries a child's name. An academy's safety figures are banded.
- `related` lists only things the caller may open: an academy lists its cases only for a role with
  the cases section, and its visits only as far as the caller may know of them.
- A `case` is `not_found` outside reach and for a role without the cases section. An unannounced
  `inspection` still to come is `not_found` for anyone without `can.planInspections`.

### ACADEMIES (`VITE_OVERSIGHT_DATA_ACADEMIES`)

The register, one academy's page, its scorecard and its people. An academy is inside reach when
its main branch or any of its branches is in an area the official sees; outside it every call
answers `not_found`, the same as an unknown id. Athletes are a `Count`, never a list.

| Method | Route | Level | Who | Write | Notes |
| --- | --- | --- | --- | --- | --- |
| `listAcademies({ q?, scope?, sport?, band?, licenceStatus?, reportsThrough?, cursor?, limit? })` | `GET /oversight/academies` | A, B, C | `academies` section | no | `Page<RegisterRow>`, lowest band first, then lowest score. A row: academy, initials, area, office, sports, athletes (`Count` or `null`), licence `{ number, status, validTo?, date? }`, band, score, `gateFailed`, last inspection `{ date, findings }` or `null`, open findings (and by severity), corrective actions overdue, `reportsThrough`, `selfDeclared` (and how many items), `figuresFrom?`, `canOpen`, `canPlanInspection`. `total` counts every academy the filters keep. `licenceStatus` is one status or a group: `any_licensed` (licensed, with conditions or expiring), `paused_or_suspended` |
| `getRegisterSummary({ scope? })` | `GET /oversight/academies/summary` | A | `academies` section | no | the figures of the register's head (total, licensed and with conditions, expiring within 30 days, below standard and by a gate, paused or suspended, lapsed, applicants, academies per reporting route), and the same as `figures[]`, each with the `filter` to pass to `listAcademies` |
| `getAcademy({ academyId })` | `GET /oversight/academies/:academyId` | A, B, C | `academies` section | no | identity and areas; licence with conditions, a measure in force, who issued it and the history of renewals; requirements (approved, needs the academy, in review, not yet; the open ones with their standard); staff summary and the staff whose credential needs something; branches with premises approval, athletes (`Count`), last and next visit; six months of scores; pillars; last and next inspection; tab counts; a timeline of system events; `can { planInspection, requestRecords, openCase }` |
| `getScorecard({ academyId })` | `GET /oversight/academies/:academyId/scorecard` | B, C | `academies` section | no | score, band, the pack in force, score by month with the month a pack came into force, the move since last month; seven pillars with points and weight; per pillar its standards and a "why this number" block. A provisional academy answers `provisional { daysOfData, scoreOn, linkedOn, pillars[] }` and `pillars: null`. A failed gate answers `failedGate` and its pillar first |
| `listAcademyStaff({ academyId })` | `GET /oversight/academies/:academyId/staff` | B (adults only) | `academies` section | no | the staff the academy named for the coach register: name, role, branch, four credentials each with status, date and the last four characters of a reference, coach register status; a summary (total, fully verified, expiring, not verified, coaches, on the register, in grace, share verified as a `Rate`) |

Details the server must honour:

- **The scorecard adds up.** Standards' points add up to their pillar's, pillars' to the score,
  pillar weights to 100 (tested). A failed gate standard has 0 points and sets the lowest band
  whatever the score; `failedGate.ifResolved` says what the score and band would be without it.
- **A standard** carries `key` (`<pillar>.<standard>`, also the catalogue key of its title),
  `value`, `source` (`system`, `document`, `inspection`, `survey`, `declaration`, `registry`),
  `verifiedOn`, `selfDeclared`, `gate`, `gateFailed`, `points`, `weight` and, under full points,
  `whatWouldRaise { textKey, points, params? }`. `value` is `of` (met of how many adults, teams,
  branches, reports or answers: never children), `rate` (a `Rate` about sessions or incidents,
  `tooFew` under the rate base), `status`, or `per100`.
- **Safeguarding on a scorecard is counts and times only.** The concerns behind "triaged on time"
  are a `SafetyCount`: a band for everyone, the exact count for the safeguarding role; the rate is
  `tooFew` at one academy. `why.askOfficial` names the official who may see more.
- **Staff are adults named for the coach register** (level B). A credential is a status, dates and
  `maskedReference` (four characters); the result of a background check never leaves the academy.
  `verifiedShare` is `tooFew` under the rate base (adults, so no floor).
- **Words are keys.** Where a row says something in a sentence (a condition, a note, a reason, what
  would raise a standard) it sends a `TextRef { key, params? }`, never wording. Every key a server
  may send is in `OVERSIGHT_TEXT_KEYS` (`contracts/text-keys.ts`), by the field that carries it; the
  contract suite refuses a key that is not listed.
- A role without the cases section learns no case from an academy: `counts.cases` is `null` and a
  measure carries no `caseId`.

### INSPECTIONS (`VITE_OVERSIGHT_DATA_INSPECTIONS`)

A visit is at a branch an academy published, and belongs to that branch's area and office.

| Method | Route | Level | Who | Write | Notes |
| --- | --- | --- | --- | --- | --- |
| `listInspections({ from, to, scope?, inspectorId?, kind? })` | `GET /oversight/inspections` | A, B | `inspections` section | no | the visits of a period, oldest first: id, number, academy, branch, office, kind, date, time, inspector, status, findings by severity, `noticeToAcademy`, who planned it, a `problem` to sort out; `summary { total, done, today, unannounced }` over the period and scope (before the inspector and kind filters); `problems[]` (a clash, an inspector on leave, a branch closed that day); each inspector's load and leave; `canPlan` |
| `getInspectionPlanOptions({ academyId })` | `GET /oversight/academies/:academyId/inspection-options` | A, B | `can.planInspections` | no | the academy's standing (band, score, licence status, a measure in force with its case, an appeal decision date, why it is on the risk list), its branches (last inspected, a visit already planned, closure days), the kinds of visit with the notice each gives, the inspectors who cover it with their visits from today on and their leave, open findings a follow-up would re-check, the checklist of the pack in force (items, answered by evidence on file, to see on site), the length of a visit |
| `planInspection({ academyId, branchId, kind, date, time, inspectorId })` | `POST /oversight/inspections` | B | `can.planInspections` | yes | answers the new visit, `noticeToAcademy`, `academyToldOn?`, `measureInForce`, `addedToCaseId?`, `branchClosed`. Audited |
| `getRiskList({ scope? })` | `GET /oversight/inspections/due` | B | `inspections` section | no | "due by risk": academies in reach, the riskiest first, each with its level, reasons (`TextRef`), last inspected, the next visit the caller may know of, `canPlan` |

Details the server must honour:

- **An unannounced visit is not told to the academy** (`noticeToAcademy: false`), and until the
  day it is known only to officials with `can.planInspections`: for everyone else it is in no
  list, no academy page, no `related`, and its drawer is `not_found`. It is still counted.
- `planInspection` answers, in this order: `permission_denied` without the capability;
  `not_found` for an academy outside reach; `invalid_argument` (field details) for a branch of
  another academy, an unknown kind, a date or time in the past, an inspector who does not cover the
  branch; `failed_precondition` with reason `no_licence_yet` (an applicant is visited through its
  application), `inspector_on_leave` or `inspector_busy` (another visit of theirs within the
  length of a visit).
- Planning for an academy with a measure in force is allowed and flagged; the visit is added to
  the measure's case. A closure day does not refuse: the answer says `branchClosed`.
- A planned visit shows at once in the calendar, the overview's and the map's counts for its
  month, the academy's page and drawer as the next visit, and the risk list.
- The tablet copy of a checklist holds facilities, staff statuses and documents. Nothing about
  children.

### CASES (`VITE_OVERSIGHT_DATA_CASES`)

Every suspected breach from the first notice to closure. A case belongs to the area of its
academy's main branch.

| Method | Route | Level | Who | Write | Notes |
| --- | --- | --- | --- | --- | --- |
| `listCases({ scope?, step?, ownerId?, cursor?, limit? })` | `GET /oversight/cases` | B | `cases` section | no | `Page<CaseRow>` in the order opened, with `summary { open, byStep, appeals, measuresInForce, closedThisYear }` and `canIssueSteps`. A row: case number (also its id), title key, academy, area, office, standard key and whether it is a gate, origin, opened, `step`, `ladderStep`, a measure, an appeal, the next deadline (`passed` when behind the clock), a note, the owner. No `step`: open cases; a ladder step: open cases standing there; `appeal`; `closed` (this year) |
| `getCase({ caseId })` | `GET /oversight/cases/:caseId` | B | `cases` section | no | the head, every deadline, the standard and its pillar, the legal reference in the authority's own words, the timeline oldest first, what the public register shows because of the case, the steps the ladder allows next, which of them need a second approver, who may be it, `can { issueStep, approve }` |
| `issueCaseStep({ caseId, kind, reason, correctivePeriodDays?, secondApproverId?, fineReference?, measure? })` | `POST /oversight/cases/:caseId/steps` | B | `can.issueCaseSteps` | yes | `kind`: `notice`, `warning`, `fine_reference`, `measure`, `close`. Answers the case as it stands after the step. Audited; the academy sees the step the moment it is issued |

Details the server must honour:

- **A case never names a child** and never holds a record about one: those are reached only
  through a named record request (level D). A document of a case is a name and a reference;
  opening it is the evidence domain's signed link.
- **The timeline is append-only.** Nothing is edited or deleted; a correction is a new entry.
  An entry: kind, time, who (an official, the academy or the system), `text` (a `TextRef`) or the
  official's own `reason`, `issuedAt` and `approvedBy` / `approvedAt` where a second official
  approved, the appeal committee's members, documents, a note, and where they apply a fine, a
  measure, a corrective date, a branch, an inspection.
- **Four eyes.** A fine reference and a measure always need a second approver; an authority may
  ask for one on warnings too (`approverNeededFor`). The approver holds `can.approveMeasures`, has
  the case inside reach, and is never the official who issues the step.
- `issueCaseStep` answers, in this order: `permission_denied` without the capability; `not_found`
  outside reach; `invalid_argument` with field details (`reason` 20 to 500 characters;
  `correctivePeriodDays` 7, 14 or 30; `fineReference.reference`, `fineReference.amountMinor` a
  whole amount above 0; `measure.kind`, `measure.until` after today); `failed_precondition` with
  reason `case_closed`, `step_not_allowed` (the ladder never runs back), `approver_required`,
  `same_approver` or `approver_not_allowed`.
- **A fine lives in the government's fines system.** A case keeps its reference, amount and status:
  `amountMinor` is integer minor units in the profile's `fineCurrency`. Never shown on the public
  register, like the notice, the finding's words and the score.
- A step moves the case's `ladderStep` and next deadline (a notice or a warning: the corrective
  period; a fine: its due date; a measure: its end) and the counts everywhere they are shown: the
  rail's badge (`session.counts.cases`), the wall, the overview, an office's or an area's drawer,
  the map. A closed case leaves "open" and joins "closed this year".
- The legal reference and the reference prefixes (case, inspection, fine, measure decision) are
  the authority's own configuration.

### Small safety counts

Counts that are not counts of children as such (concerns raised, referrals, incidents, emergency
alerts) are `SafetyCount` (a `BandedCount`): exact at the level of an office or the whole
jurisdiction, and banded around the authority's floor below that (a single area, one academy),
because a 1 in a small place can point at a family. **DPO to confirm** the level at which banding
starts and whether incident counts need it.

## 5. What the demo adapter fakes, and what the backend must add

| The demo shows | The backend needs |
| --- | --- |
| Authority, officials, reach, capabilities | `services/oversight/authorities`: the Authority account kind, officials, roles, reach; host-only session; SSO per authority |
| Jurisdiction profile | the profile as authority configuration, with validation (`minCount` at least 6) |
| National and per-office figures | the academy-side figures job and outbox per owner service, suppression in the academy's context, the authority's aggregates store |
| Live counters every 5 minutes | the near-live counter feed from academies that report sessions |
| "Triaged on time" rate | **a new event at triage (severity and on time, ids only). It needs the DPO sign-off of open decision I before it goes live.** Until then only "concerns raised" (a count of `concern_raised` alerts) exists |
| Incidents by kind, signed off in time | new aggregate use of incident data; needs a legal basis (study 02, section 7) |
| Scores, bands, median trend | the standards pack and scorecard computation |
| Alerts feed | the rules engine over events and figures |
| Assistant brief | the authority's written agreement, then the assistant service on authority data |
| Per-office split of the sample figures | sample only: the board gives the split for academies, athletes and median score; the rest is the fixture's own |
| Hexagon cells | the hexagon aggregation job (a fixed grid per jurisdiction, athletes counted at the branch, suppression per month) and the statistics office's population estimates as an imported layer. The demo lays cells out around each area's centre and invents their figures |
| Coverage | a routing engine on self-hosted road data in the authority's region; the demo draws a circle of 0.75 km per minute around each venue, places venues around each area's centre, and uses the board's gap figures for every sport |
| Map tiles | self-hosted tiles in the authority's data region (the demo uses a public tile service as a placeholder) |
| Entity drawers | each kind composed from its own domain's store |
| Register totals under a filter | a real query. The demo names twelve academies and answers a filter's `total` from the figures of each area; two filters together are an estimate (each one's share of the area, multiplied), and a search (`q`) finds named academies only |
| Scorecards down to the standard | the standards pack as configuration (standards, weights, gates, floor and target of each rate) and the scorecard computation with its monthly snapshots. The demo holds points per pillar and shares them out over the standards |
| Staff and credentials | the coach register and each academy's credential statuses, sent as status, dates and four characters of a reference. The demo names up to five staff per academy (fourteen for the first) |
| Licence history, requirements, activity | the licence record with its renewals, the requirement status per standard, an event log per academy. Officials' notes ("a note for the authority's officials") are on the canvas and not in this contract yet |
| Inspections calendar, leave, closure days | the inspections store, the inspectors' calendar (leave), closure days an academy marks per branch, and a rule for working days per jurisdiction (the demo counts Monday to Friday) |
| `planInspection` | the write, its audit entry, the notice to the academy on the right day, and the hiding of unannounced visits from the academy's side |
| "Due by risk" | the risk model over findings, cases, late reports, evidence verified and time since the last visit. The demo's list is fixed |
| Cases, steps and four eyes | the cases store with its append-only timeline, **a pending state between "issued" and "approved"** (the demo records the approver and applies the step at once; `can.approve` is the capability only), the academy-side notification of each step, the link to the fines system (reference, amount, status), appeals and their committee |
| Public register effect of a measure | publishing a safety measure at once and others after the appeal window. In the demo a measure issued on a case shows in that case's `publicRegister` only; the academy's licence status elsewhere does not move |

Sample numbers that are the fixture's own, not the canvas's (milestone 3): the per-office split of
the month's inspections (4 / 15 / 4 visits, following the visits listed) and of cases closed this
year (9 / 12 / 10 of 31); every visit of the month but the four of today, the planned one of
18 Nov and the one of 10 Nov, and each visit's number; the visits before November but the ones the
boards date; the cases numbered 036 (a warning about pool checks) and 009 (closed), and every
timeline but the first; the weights of the standards inside a pillar (the boards give them for two
pillars) and each academy's points per standard but the first's two pillars and the failed gate's;
score history of every academy but the first; requirements of every academy but two; staff names,
roles and credentials but the eight the board draws; masked reference endings; licence first-issue
dates and application numbers but the first's; the risk list after its first three rows; branch
athletes of the second two-branch academy. (The inspector's leave and the closure day are the
boards'.) Where two boards disagree the fixture follows the academy's own board: the pillar points
of the paused academy (9 of 20 for people, as its scorecard, not 6 as the case board), and "last
inspected" follows the listed visits, so the portal football school shows 4 Nov, not 2 Apr.

Sample numbers that are the fixture's own, not the canvas's: the per-office split above; two
unnamed late academies beside the named one; the academy the sample safeguarding alert names (for
the safeguarding lead only); each named academy's staff, open findings, cases, requests, incidents
in 12 months and last inspection; the pillar points of every scored academy but the first (each
adds up to the academy's score); the Arabic names of academies and officials; every figure of the
heat map cells; the places and figures the second sample authority shows.

## 6. Later milestones

Domains still to be specified here as their screens are built: SAFEGUARDING, REPORTS, REQUESTS
(named record requests, level D), EVIDENCE (the queue, documents an academy sent and their signed
links), STANDARDS (the pack and its versions), ALERTS, REGISTER (public), PORTAL, ASSISTANT; and
the entity kinds that come with them.

Not yet in ACADEMIES, INSPECTIONS and CASES: an academy's documents and facilities detail
(board "licence and documents"), officials' notes, comparing academies, exports, moving or
cancelling a visit, routes of the day, corrective actions as rows, the inspector's tablet,
opening a case, appeals as their own flow (committee, hearing, decision), and corrections to a
timeline entry.
