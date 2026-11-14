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

## 6. Later milestones

Domains still to be specified here as their screens are built: MAP (layers, hexagon heat map,
coverage), ACADEMIES (register, academy page, scorecard), INSPECTIONS, CASES, SAFEGUARDING, REPORTS,
REQUESTS (named record requests, level D), REGISTER (public), PORTAL, ASSISTANT.
