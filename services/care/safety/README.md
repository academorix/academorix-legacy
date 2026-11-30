# safety

Guardian safety & compliance, ported from `packages/academorix/api/src/fixtures/safety.ts` onto Postgres,
plus the **care read model** (athletes, guardians, teams, staff, directory, DSL rota) that
medical, messaging and documents read through `careContext` / `relations`.

| Area         | Endpoints (method path)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Access                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Family       | `familySafety` GET `/safety/family` · `pickupOverview` GET `/safety/pickup-overview/:athleteId` · `savePickupPerson` POST `/safety/pickup-people` · `revokePickupPerson` PUT `/safety/pickup-people/:id/revoke` · `issuePickupCode` POST `/safety/pickup-codes` · `cancelPickupCode` PUT `/safety/pickup-codes/cancel` · `sessionTracker` GET `/safety/tracker/:athleteId` · `consentCenter` GET / `setConsent` PUT `/safety/consents/:athleteId` · `accessLog` GET `/safety/access-log/:athleteId` · `incidents` GET `/safety/incidents` · `incident` GET `/safety/incidents/:id` · `signOffIncident` PUT `/safety/incidents/:incidentId/sign-off` · `myEmergencyAlerts` GET `/safety/alerts/mine` · `acknowledgeEmergency` PUT `/safety/alerts/:broadcastId/ack` | guardian of the child (else `not_found`); the athlete for their own tracker / incidents                      |
| Coach / desk | `sessionSafety` GET `/safety/sessions/:eventId` · `advanceSession` POST `/safety/sessions/:eventId/stage` · `verifyPickup` POST `/safety/pickup-verify` · `reportIncident` POST `/safety/incidents` · `advanceRtp` PUT `/safety/incidents/:incidentId/rtp` · `raiseConcern` POST `/safety/concerns` · `emergencyBroadcast` GET `/safety/emergency-broadcasts/:id`                                                                                                                                                                                                                                                                                                                                                                                                  | a coach of the session's team (own-teams), a coach assigned to the session (its `coachStaffIds`, any team; ACA-2202) or `reception.checkin` on its node; on duty for the medical card means assigned; the desk records arrivals only |
| Console      | `safeguardingCases` GET `/safety/safeguarding/cases` · `safeguardingCase` GET `…/:id` · `updateSafeguardingCase` PATCH `…/:caseId` · `credentialBoard` GET / `saveCredential` POST `/safety/credentials` · `safetySettings` GET `/safety/settings` · `saveRatioRules` / `savePickupPolicy` / `saveAutonomyPolicy` PUT `/safety/settings/{ratio,pickup,autonomy}` · `adminPickupEvents` · `consentReport` · `adminAccessLog` · `adminIncidents` GET `/safety/admin/*` · `recordRtpClearance` PUT `/safety/incidents/:incidentId/clearance` · `emergencyCandidates` GET `/safety/emergency-candidates` · `emergencyBroadcasts` GET / `sendEmergencyBroadcast` POST `/safety/emergency-broadcasts` · `closeEmergencyBroadcast` PUT `…/:id/close`                      | console; `safety.manage` for writes; safeguarding: the DSL rota only                                         |
| Internal     | `syncAthlete` · `syncStaff` · `syncPerson` · `syncDslRota` · `careContext` · `relations` · `ratioCheck` · `staffClearance` · `staffCover` · `runCredentialExpiry`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `expose: false`, caller's AuthData                                                                           |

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
- **DSL rota delivery monitor** (ACA-2933, `dsl-rota-delivery.ts`): the `safety-dsl-rota`
  subscription (retry policy 10 s doubling to 5 min, 16 retries: the last attempt about an hour
  after the first) records failed attempts, late arrivals and dead letters (message ids, times and
  a count, in the cache). The internal read `GET /internal/safety/dsl-rota-delivery/health`
  (tenant-free, counts only) tells config's Pub/Sub canary whether routing is healthy; the canary
  pings its Better Stack heartbeat only when it is, so a delay, a retrying message or a dead letter
  pages within about 15 minutes. After a replay, an operator clears the count with
  `POST /internal/safety/dsl-rota-delivery/dead-letters/clear`. The
  `safety-dsl-rota-delivery-check` cron (every minute) logs `safety.dsl_rota_routing_delayed` once
  per episode for diagnosis (`docs/runbooks/incident.md` §5b). Fixed words and counts only: no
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
