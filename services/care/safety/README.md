# safety

Guardian safety & compliance, ported from `packages/academorix/api/src/fixtures/safety.ts` onto Postgres,
plus the **care read model** (athletes, guardians, teams, staff, directory, DSL rota) that
medical, messaging and documents read through `careContext` / `relations`.

| Area         | Endpoints (method path)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Access                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Family       | `familySafety` GET `/safety/family` · `pickupOverview` GET `/safety/pickup-overview/:athleteId` · `savePickupPerson` POST `/safety/pickup-people` · `revokePickupPerson` PUT `/safety/pickup-people/:id/revoke` · `issuePickupCode` POST `/safety/pickup-codes` · `cancelPickupCode` PUT `/safety/pickup-codes/cancel` · `sessionTracker` GET `/safety/tracker/:athleteId` · `consentCenter` GET / `setConsent` PUT `/safety/consents/:athleteId` · `accessLog` GET `/safety/access-log/:athleteId` · `incidents` GET `/safety/incidents` · `incident` GET `/safety/incidents/:id` · `signOffIncident` PUT `/safety/incidents/:incidentId/sign-off` · `myEmergencyAlerts` GET `/safety/alerts/mine` · `acknowledgeEmergency` PUT `/safety/alerts/:broadcastId/ack` | guardian of the child (else `not_found`); the athlete for their own tracker / incidents                      |
| Coach / desk | `sessionSafety` GET `/safety/sessions/:eventId` · `advanceSession` POST `/safety/sessions/:eventId/stage` · `verifyPickup` POST `/safety/pickup-verify` · `reportIncident` POST `/safety/incidents` · `advanceRtp` PUT `/safety/incidents/:incidentId/rtp` · `raiseConcern` POST `/safety/concerns` · `emergencyBroadcast` GET `/safety/emergency-broadcasts/:id`                                                                                                                                                                                                                                                                                                                                                                                                  | a coach of the session's team (own-teams), a coach assigned to the session (its `coachStaffIds`, any team; ACA-2202) or `reception.checkin` on its node; on duty for the medical card means assigned; the desk records arrivals only |
| Console      | `safeguardingCases` GET `/safety/safeguarding/cases` · `safeguardingCase` GET `…/:id` · `updateSafeguardingCase` PATCH `…/:caseId` · `credentialBoard` GET / `saveCredential` POST `/safety/credentials` · `safetySettings` GET `/safety/settings` · `saveRatioRules` / `savePickupPolicy` / `saveAutonomyPolicy` PUT `/safety/settings/{ratio,pickup,autonomy}` · `adminPickupEvents` · `consentReport` · `adminAccessLog` · `adminIncidents` GET `/safety/admin/*` · `recordRtpClearance` PUT `/safety/incidents/:incidentId/clearance` · `emergencyCandidates` GET `/safety/emergency-candidates` · `emergencyBroadcasts` GET / `sendEmergencyBroadcast` POST `/safety/emergency-broadcasts` · `closeEmergencyBroadcast` PUT `…/:id/close`                      | console; `safety.manage` for writes; safeguarding: the DSL rota only                                         |
| Internal     | `syncAthlete` · `syncStaff` · `syncPerson` · `careContext` · `relations` · `ratioCheck` · `staffClearance` · `staffCover` · `runCredentialExpiry`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `expose: false`, caller's AuthData                                                                           |

Rules worth knowing:

- **Pickup codes are never stored**: only an HMAC-SHA-256 (keyed by the `PickupCodePepper`
  secret; a fixed development key in local / test) and the last two digits. The digits are
  returned once, on `issuePickupCode`. A code is single-use and expires (`codeTtlMinutes`).
  Unknown person / bad code ⇒ blocked, a `pickup_events` row, `safety-alert` (`pickup_blocked`)
  and mandatory notifications to the pickup lead (or DSL rota) and guardians.
- **Safeguarding cases** have their own table behind a RESTRICTIVE RLS policy
  (`app.safeguarding = 'on'`, set only after the rota check), so no join, report or ad-hoc
  query can read them. Owner / admin never hold `safeguarding.cases.read`; a DSL may assign or
  add a reader to one case. Safeguarding reads never show in the family's access log.
- **Credentials cron** `safety-credential-expiry` (04:00 daily): reminders at 30 / 14 / 7 / 0
  days (once each) and `assignment_blocked` + `safety-alert` when a required credential lapses;
  a blocked coach can't record session stages; `staffClearance` answers scheduling.
- **The DSL rota has one source** (ACA-3090): iam's `dsl` grants (`iam.grant-changed`, the
  15-minute rota check, and a lead's own call). No endpoint takes a list of members; the former
  `syncDslRota` is gone, and tests seed the rota through the test-only `seedDslRota`
  (`src/__tests__/dsl-rota-seed.ts`). `dsl-rota-write-surface.test.ts` fails on any new writer.
- **DSL rota delivery monitor** (ACA-2933, `dsl-rota-delivery.ts`): the `safety-dsl-rota`
  subscription (retry policy 10 s doubling to 5 min, 16 retries: the last attempt about an hour
  after the first) records failed attempts, late arrivals and dead letters (message ids, times and
  a count, in the cache). The internal read `GET /internal/safety/dsl-rota-delivery/health`
  (tenant-free, counts only) tells config's Pub/Sub canary whether routing is healthy; the canary
  pings its Better Stack heartbeat only when it is, so a delay, a retrying message or a dead letter
  pages within about 15 minutes. After a replay, an operator clears the count with
  `POST /internal/safety/dsl-rota-delivery/dead-letters/clear`. The
  `safety-dsl-rota-delivery-check` cron (every minute) logs `safety.dsl_rota_routing_delayed` once
  per episode for diagnosis (`apps/academorix/docs/src/internal/runbooks/incident.md` §5b). Fixed words and counts only: no
  academy, person, grant or case.
- **Ratio rules** are saved here and pushed to scheduling (`syncRatioRules`); `ratioCheck` is
  the internal check. A session below ratio can't start.
- Notifications go through `notifications.emitIntents` (best effort).

Events: publishes `safety-alert` v1 and `consent-changed` v1 (a Consent Centre answer changed: athlete id, kind, granted; community follows it); subscribes `people.athlete-registered`,
`people.guardian-linked`, `people.enrollment-changed`, `medical.medical-status-changed` (the alert
flag only), `medical.medical-accessed` (the family's access log).
Ordering: delivery is at-least-once and unordered, so `athlete-registered` only ever *adds* guardians
(a pending guardian is absent from it until the claim); guardians are removed solely by
`guardian-linked` kind `unlinked`. `syncAthlete` stays authoritative (replaces the set).

Tests: `safety.test.ts` (14), `isolation.test.ts` (4), `migrations.test.ts` (4) — `encore test safety/`.

Login help (ACA-2776): `recordLoginHelp` (`login-help-access.ts`, internal) writes one access-log
line when a guardian helps their minor back into the minor's own login (people
`own-login-help.ts`): the guardian is the caller (never a request field), a caller who is not a
guardian of the athlete here writes nothing; the line names no address or number.

## Consent owner at 18 (ACA-2584, ACA-2775, ACA-3017)

From 18 the athlete decides every consent; a guardian's new decision is refused
(`safety_adult_decides_consent`, `safety_adult_decides_ai` for Academorix AI). Safety judges the age
from its own copy of the birth date, which trails a staff correction in people by a moment (the
`athlete-updated` event). Behind the platform flag `care.consentDataMinimum` (on in development and
staging, OFF in production until its staging run), a guardian's decision for an athlete the copy still
shows as a child is checked against people's birth date first (`peopleSaysAdult`,
`people.anyAthleteUnder18`, core.service.ts), so a correction to 18 or over refuses at once; people
not answering refuses (fails closed); an athlete people does not know counts as a child (nothing is
refused on that). Reads are never checked. Off, nothing is asked. The same flag makes people clear the
old guest-visit desk ticks after the Consent Centre hand-over (people `guest-visit-minimise.ts`).
Removal: once the flag has been on in production through a release, delete the flag and its two reads
and keep the behaviour on.

## Incident kinds and the safeguarding minimum

ACA-2708 (carried from ACA-1938), behind the platform flag `care.safeguardingTypeMinimum` (on in
development and staging, OFF in production until its staging run).

- `incidents.hiddenKinds` (./settings-definitions.ts): the incident kinds an academy does not use.
  Ops sets the platform default for every academy without its own value; an academy sets its own.
  Only behaviour and near miss can be switched off: injury, illness and other are the safeguarding
  minimum, refused on write at every scope and ignored if a stored value names them
  (`hiddenIncidentKindsFrom` in @academorix/domain).
- With the flag on, `reportIncident` refuses a new report of a switched-off kind with
  `safety_incident_kind_off` (./incident-kind-gate.ts). Reports already on file keep their kind.
  An unreadable flag reads as off; an unreadable Settings Service serves the last set, then the
  default (nothing switched off).
- The same flag keeps the medical form, the photo consent and "Other document" out of people's
  `documents.hiddenTypes` and makes people refuse a new document of a hidden type
  (`people_document_type_off`, services/academorix/people/src/modules/athletes/actions/document-type-gate.ts).
- Removal: once the flag has been on in production through a release, delete the flag and its reads
  in both gates and in the console and mobile hooks, keeping the behaviour on.
