# Inspection spine, wave 1: contract and fixture (17 Nov 2026)

Source: `OVERSIGHT-INSPECTION-IMPACT.md` (impact), `PRESENCE-AND-PROOF.md` (P&P) and `INSPECTION-END-TO-END.md` (E2E), section 7 wave 1
of the impact document. Branch `feat/oversight-beta-demo`. Wave 1 is the contract, the route table, the fixture, the hooks, the
spec and the tests of the spine. **No screen changed** (waves 2 to 5), and every addition is additive: nothing that existed was
removed, and the older calls keep working.

The spec text is `docs/specs/oversight-api.md` section 12. The package guide is `packages/academorix/oversight-api/AGENTS.md`
rule 15. Nothing in this wave was run: the tests are written for the final pass; the checks done are static (oxfmt, both
typechecks, both lints, `gen:spec` and its check, the i18n check and the package shape).

## 1. What was built

| Item | Where |
| --- | --- |
| Nine kinds of visit with the notice rule of each; the kinds of checklist; the facts a pack is assembled from; the ten owner questions as `INSPECTION_ASSUMPTIONS` | `contracts/visit-kinds.ts` |
| `ItemAnswer` by type (17 types) with a derived outcome; item, module, pack, `ChecklistPackRef`, proposal, diff, frozen visit pack; evidence rules; samples; close preview; amendments | `contracts/checklist-packs.ts` |
| `ProofStamp` / `StampResult`, four assurance levels, the sixteen presence cases and their reasons, place check, exceptions inbox, device binding | `contracts/presence.ts` |
| Visit mode events, pause, help, timeline, time on site, pack timings, incidents, the rules for visits, the review of visits | `contracts/visit-mode.ts` |
| The handshake (inspector side, academy side, public page) and the receipt | `contracts/handshake.ts` |
| The restricted mystery visit | `contracts/mystery.ts` |
| Pure rules shared with the server: kinds, assembling a pack, answers, the stamp's verdict, the handshake code, time reading | `src/checklist/` (`@academorix/oversight-api/checklist`) |
| The fixture's platform-forms simulation (modules, packs, versions, academy facts) with shapes equal to the proposed platform shapes | `fixture/checklist-packs.ts` |
| Fixture calls and state | `fixture/{packs,presence,visit-mode,handshake,mystery,spine,spine-data}.ts` |
| 59 route rows (calls 294 to 353, writes 146 to 186; 307 owned by `oversight`, 44 by `identity`, 2 by `tenancy`), hooks for every call (`react/inspection-spine.ts`), parity inputs, 31 reasons (174 to 205 proposed error codes), text keys, three capabilities, four secrets withheld | route table, `react/`, `http-parity-inputs.ts`, `core/`, `contracts/` |
| Catalogue words in English and Arabic for the keys the server sends (8,187 to 8,227 keys each) | `packages/figentra/i18n/locales/{en,ar}/oversight.json` |
| Contract tests and pure-rule tests (written, not run) | `checklist.rules.test.ts`, `contract.inspection-packs.test.ts`, `contract.inspection-presence.test.ts` |

Names that differ from the impact document: `issuePresenceChallenge` (a write may not start with `get`; the registry test refuses it)
and `GetPresenceChallengeInput` is `IssuePresenceChallengeInput`. `decideVisitException` is one call for the decisions the document
lists as separate ones (closure, acknowledgement, the second person of an immediate measure); `decideVisitPlace` and
`approveVisitStart` stayed separate because they have their own step-up. Report cards (`off_site_starts`, `attempted_visits`,
`exceptions_by_inspector`, `time_on_site`) are wave 7, `getReport` is untouched.

## 2. The ten owner questions: assumed, owner to confirm

Built on the design lane's recommended answers, each as one constant or one fixture rule (`INSPECTION_ASSUMPTIONS`):

1. Web `/inspector` follows the presence lock with `web_passkey`, behind a flag (`VisitRules.presenceLock`, off by default).
2. Offline start: single-use challenges pre-issued with the pack (six).
3. Severity from the pack; the inspector can only raise it (`severity_below_pack`; enforced when `packVersionId` is named).
4. Immediate measure from an incident: the duty officer takes it for four hours; a second person (never the same) within 24 hours.
5. A licensing officer decides "appears permanently closed": capability `can.decideClosures`.
6. The licence code on site is a rotating display (30 seconds).
7. Nine kinds; renewal and first licence separate; thematic stays.
8. One clean visit in ten also reviewed; the same inspector at most twice in a row at one academy (a warning until `inARowEnforced`).
9. Hand-the-phone signing is the weakest, flagged form (`hand_phone`).
10. Time accounting kept 12 months in detail; the inspector is told in words.

## 3. The 32 conflicts of section 1 and how each was resolved

B = blocked a clean build, M = needed a change, N = note (the document's own scale).

| # | Sev | Resolution in wave 1 |
| --- | --- | --- |
| 1 | B | `startVisit` takes `stampId`; with `VisitRules.presenceLock` on it refuses without `startAllowed` (`place_not_confirmed`). The lock is off by default (question 1 as a flag), so "start without a place" still works until the boards are redrawn (design lane). `startBlocked` is unchanged; the lock is in `VisitChecklist.presence`. |
| 2 | B | A bound device key signs a one-time challenge (`issuePresenceChallenge`, `stampVisit`); the app's unlock is a different thing and stays. Face ID at sign-off moves to the start and close stamps. No biometric data is sent or stored. |
| 3 | M | One `ProofStamp` (time, place state, distance, accuracy, flags, assurance, device and server times). `startedAt` stays a `ClockTime`; the stamp is `VisitChecklist.presence` and `VisitTimeline.stamps`. |
| 4 | M | Stamp kinds `start`, `evidence`, `close`; the position is reduced to a distance and an accuracy and never kept as a trail. The DPIA row and the counsel point on "no trail" wording are open (section 5). |
| 5 | B | Refuse, not blur, kept for photos; video follows the same rule (a clip a person may be in is not kept). The contradictory sentences are in the two briefs (read-only here): the design lane corrects them. The fixture refuses video and voice answers (`unsupported_type`) until the files service has the purposes (A13). |
| 6 | M | `ItemAnswer` union, 17 types, always with a derived outcome (`ChecklistAnswer`); `submitItemAnswer` writes the outcome into the older answer too, so the four-valued screens, scoring and findings keep working. `answerChecklistItem` stays, deprecated for new clients. |
| 7 | M | Totals are derived by `assemblePack` from modules, academy facts and conditions (a pool item is not asked of an academy with no pool, instead of an N/A by tap). The older checklist keeps its constants (32 items, 18 on file; a follow-up of 15) and its pinned test totals: they are not re-based, because the screens still read them (wave 3 moves them to the pack). |
| 8 | M | `getVisitPackProposal` and `planInspection` (`visitKind`, `modules` with reasons, `pack`, `proposedPack`, `changedModules`). `can.planInspections` stays the supervisor right. The inspector never chooses. |
| 9 | M | `VisitKind` (nine) is the vocabulary; `InspectionKind` is kept, mapped by `visitKindOf` / `legacyKindOf`; "announced or not" is the kind's rule (`VISIT_KIND_RULES`). `InspectionRow.visitKind` and `VisitKindOption` are new; `kind` stays. |
| 10 | M | Severity and reply time are items of the pack; `recordFinding` defaults to them and can only raise (owner question 3, assumed). The older rule (the inspector chooses) holds when no `packVersionId` is sent. |
| 11 | M | `recordFinding`: `itemId` optional, `standardKey` or `other` (`needsPlacing`), a pin, `fixedWhileThere`, `academyTold`. One finding per item stays (not relaxed: see section 6). |
| 12 | M | The findings, incident and note calls exist (`recordFinding`, `reportIncident`, `saveQuickNote`); the one "+ Add" sheet and locking the note picker in visit mode are screens (wave 5). |
| 13 | B | `reportIncident` is structured (kind, action, roles, age band, group key, place, time); a note refuses a person; a worry about a child takes **no text** and stores the fact and time of the statutory report. The wording and the duty are counsel's (section 5). |
| 14 | M | `recordVisitEvents`, `pauseVisit`, `resumeVisit`, `requestHelp`, `VisitChecklist.mode`. Hiding the tab bar and the web `visibilitychange` events are screens. |
| 15 | M | Events with the device's sequence number and time and the server's time; `getVisitTimeline` (office only) and `getVisitTime` (on-site time only, with the retention in words); `getPackTimings` feeds the plan. |
| 16 | M | Every change of an answer is kept; a changed finding is withdrawn from the visit, the history keeps it; `amendVisit` after the close with reason and author (step-up `approval`, not held for a second person: section 6). |
| 17 | M | `reason` on a not seen or not applicable answer (`ItemAnswer`), evidence rules per item, `getVisitClosePreview`, `closeVisit` reasons `evidence_missing` and `reason_missing`. A visit answered through the older call keeps the older close (only an unanswered item blocks). |
| 18 | M | `closeVisit` `receipt` (`received`, `declined`, `refused`); `signReceived` on the academy's own screen; hand-the-phone is `handPhone` with assurance `hand_phone`, flagged (question 9). |
| 19 | M | `beginHandshake`, `lookupHandshake`, `confirmHandshake`, `refuseHandshake`, `skipHandshake`; `AcademyVisit.verify.phone` stays as the second channel. The academy-side "arrived, not confirmed yet" label is a screen (wave 6). |
| 20 | M | The official's approved photo is in `lookupHandshake` and the receipt (the academy's screen only); the inspector's phone shows initials. DPIA question 10 stays a blocker for the handshake (section 5). |
| 21 | N | `Representative { role, displayName }` comes from the confirmation, not from `VisitChecklist.contact`. |
| 22 | M | The close handshake is `beginHandshake` with `phase: close`; the academy's summary is `getVisitReceipt`; findings become corrective actions on send as before. |
| 23 | B | A restricted capability (`can.planMysteryVisits`) and a separate store: in no list of visits, route, calendar or academy page, never on the academy's side before the reveal, findings are not corrective actions until the reveal, the audit line names neither academy nor visit. |
| 24 | M | "Checklist pack" is a new word beside the standards pack; each item names its `standardKey`; wording is data (`LocalizedText`, `text`), `textKey` only for the sample world's core items. |
| 25 | B | Referenced, not designed: `ChecklistPackRef.formVersions` and `ChecklistModule.formKey` name the platform forms engine's versions; no import of the forms package; the authoring calls (draft, request, approve, diff publication) are deferred to the last wave (A1 to A8). |
| 26 | M | Wording per language is `LocalizedText` (the fixture holds `en` and `ar`); the locale-key rule for `fil`, `zh-Hans`, `pt-BR` is platform ask A10. |
| 27 | M | `PRESENCE_CASES` (sixteen) and `PRESENCE_CASE_CALLS` map each to its call; refusals are the typed `PRESENCE_REASONS`. |
| 28 | B | Offline start is built on the design lane's recommended answer to question 2: `VisitPack` carries the outline, the margin, the place kind and six pre-issued single-use challenges; the server decides again on sync. An unverified design, owner or platform decision. |
| 29 | N | The app's outbox kinds are not changed here; the calls it sends exist. Outbox ordering (stamp, answers, evidence, finding, close) is wave 4 and 5 and the mobile M1. |
| 30 | N | The web inspector follows the lock with `web_passkey`, behind the flag (question 1). |
| 31 | N | `count` and `stopwatch` answers (counts of adults and equipment only), `drawSample` picks the sample on the server (adults' files only). |
| 32 | N | `listVisitReviews` / `decideVisitReview`: flagged visits first and a share of clean ones (`random_sample`); `can.reviewVisits`; the flags never reach the academy. |

## 4. What is deprecated, and what still works

Nothing was deleted. Kept, and to be replaced screen by screen:

- `answerChecklistItem` (four outcomes) beside `submitItemAnswer`; `VisitChecklist.packVersion` (a string) beside `VisitChecklist.pack`.
- `closeVisit.signature` (`signed`, `declined`) beside `receipt`; `VisitReport.signature` is still filled.
- `startVisit` without a stamp, while the lock is off.
- `planInspection.kind` and `InspectionKind` (`planned`, `unannounced`, ...) beside `visitKind`; `InspectionPlanOptions.kinds` beside `visitKinds`.
- `recordFinding` with a required `itemId` and a chosen severity (no `packVersionId`).
- `saveQuickNote` is kept as the note of "+ Add".

## 5. Open owner and counsel items (section 8 of the impact document)

Owner: the ten questions of section 2 above (all assumed, to confirm). Design lane (unchanged): redraw the boards listed in section 6
of the impact document, initials against photo, the sixteen-case sheet and the safety prompt, mystery screens that do not look like
an inspection, the "+ Add" sheet, the module proposal and reason sheet, the pack builder, the wording "checklist pack", and the blur
against refuse contradiction in the two briefs.

Counsel: voice recording of another adult; hidden recording and the mystery limits; the reporting duty and its wording for a child at
risk; the notice and lawful basis for location and time monitoring of employees; the number of days for a report and for a mystery
reveal; whether a mystery finding alone may carry a penalty; whether blurred video is acceptable at all. DPIA rows to add
(`docs/policies/dpia-oversight.md`, not touched here): bound device key and attestation, per-event place stamps, the visit event log
and time accounting, video clips, voice notes, the handshake (code, photo shown, public page, one-time code delivery), mystery visits,
incident reports and the statutory-report fact, integrity declarations, review flags and sampling, answer history and amendments.
The package's PII table (`AGENTS.md`) has the rows for what the fixture keeps.

## 6. Gaps found, not papered over

- **A second approver** (the approvals engine) is not wired for `amendVisit`, `planMysteryVisit`, `approveVisitStart` and `approveRebind`:
  `GovernedMethod` is a closed list of four. They take the step-up `approval`; the second person is built where the document says it
  matters (an immediate measure's second person, `same_approver` for a start and a rebind).
- **Several findings on one item** are not allowed yet (one per item): relaxing it changes `VisitChecklist.findings`' use of the item id.
- **The alert an immediate danger raises** is an exceptions row for the duty officer, not a row of the alerts domain.
  Closed since (ACA-884): it is also a row of the alerts domain (signal `immediate_danger`, serious, pinned, live, given
  to the duty officer, holding the academy and a count only); the measure still waits in the exceptions inbox.
- **The academy's rotating licence display** has no call: the fixture derives the code (`licenceCodeOf`) so tests and the demo can read it.
- **Video and voice** files wait for the files service purposes (A13); the answer types exist.
- **Report cards** and `syncPull`, `getDayBrief` of the mobile plan are not in this wave. `syncPull` and `getDayBrief`
  were built since (`contracts/mobile.ts`, `contract.mobile.test.ts`).
- A finding outside the checklist has a made-up `itemId` (`extra_<n>`) and `outsideChecklist: true`; an "other" finding takes a placeholder
  standard until the supervisor places it (`needsPlacing`).
- The reply days of a severity are the pack's (`replyDays`, `replyHours`) but `VisitFinding.replyBy` is still worked out from the older table.
- Present in the repository before this wave: the catalogue lacks `oversight.audit.text.last_drill`, which `OVERSIGHT_TEXT_KEYS.auditText`
  lists (the app's `text-keys.test.ts` will say so).

## 7. Waiting on the platform (A1 to A14)

| Ask | Status after wave 1 |
| --- | --- |
| A1 an owner that is not a tenant (forms for an authority) | Open. The fixture holds packs itself; `formKey` and `formVersions` are the seam. |
| A2 a `kind` on a form definition (`checklist` first) | Open. `ChecklistKind` names the kinds; only `checklist`, `module` and `mystery` are served. |
| A3 field kinds and rules for checklist items (outcome, evidence, severity, gate, weight, types, conditions on academy facts) | Open. `ChecklistPackItem` is the proposed shape; the rules are `src/checklist/answers.ts`. |
| A4 modules and assembly | Open. `ChecklistModule`, `PackModuleSlot` and `assemblePack` are the proposed shape and rule. |
| A5 a frozen assembled snapshot with an id and a content hash | Open. `ChecklistPackRef` (a demonstration hash of 16 characters stands in for the real digest). |
| A6 four-eyes publish | Open, deferred: the authoring calls are the last wave. |
| A7 diff of two versions | Fixture only (`getChecklistDiff`). |
| A8 `checkAnswers` extended (outcome, evidence, derived finding) as pure rules | Done as the pure module `@academorix/oversight-api/checklist`; the engine imports it or replaces it. |
| A9 forms validates, Oversight stores answers and history | Assumed by the fixture. |
| A10 locale keys for `fil`, `zh-Hans`, `pt-BR` | Open. |
| A11 a `forms` route owner | Open: the pack reads are Oversight's own routes until then. |
| A12 presence proof as one platform piece (binding, challenge, place check, offline queue) | Open. The challenge and binding routes are marked `identity`; the handshake code is demonstration grade (an HMAC over the seed replaces it). Needs a decision record. |
| A13 file purposes `visit_video`, `visit_voice_note` | Open. |
| A14 notifications: the one-time code to the licence contact, the alert to the duty officer | Open. Nothing is sent in the demo. |

## 8. What the final pass should look at

Run the whole of `packages/academorix/oversight-api` (the three new suites, the parity suite, `contract.spec-drift`, `contract.registry`,
`core.reason-codes`, `react.withheld`, `contract.field`, `contract.quicknote`), the app's `text-keys.test.ts`, and the catalogue and
package checks. Then read the two readings the tests cannot make: the older field tests (`contract.field.test.ts`, the follow-up that
closes at 12 met, 1 not met, 2 not seen) against the new close rules, and the parity suite's walk through every new call as a
valid input (the inputs are in `http-parity-inputs.ts`, section "the inspection spine").

## Notes from the second check (17 Nov, on `2965af7`): decide before the backend is built

Fixed already: the supervisor start code (start only, random, kept hashed, five tries, consumed), the handshake lookup lock (checked first, per academy session, ten minutes), the incident group key (a published key), photos without EXIF or GPS (spec). The rest are decisions, not defects of the fixture:

1. **Mystery visits cannot always be revealed.** No cancel, decline or reassign call; a visit stamped but never left or never submitted cannot be revealed (`not_ready`, `not_submitted`, `not_waiting`), so the academy is never told; no overdue state or alert for `revealDueBy`; the audit line names neither academy nor visit and reads of `listMysteryVisits` are not audited; `contracts/mystery.ts` says `not_found` in one place and `permission_denied` in another (and the spec follows the latter); ordinary planners cannot see a hidden assignment and can double-book that inspector. Needs counsel and the owner (wave 8).
2. **Bound devices have no reach scoping.** `listBoundDevices({ scope: "authority" })` and `approveRebind` read and act across offices: a regional reviewer sees every office's officials' `lastUsedAt` and can end another office's inspector's key. Scope by reach before the backend.
3. **Offline challenges.** `getVisitPack` carries six single-use presence challenges but is a cached read (`issuePresenceChallenge` is withheld, `getVisitPack` is not); the pre-issued ones are purpose `start` only and carry no purpose field, so offline evidence and close stamps cannot be signed, which contradicts "the whole visit works with no signal"; purpose `handshake` has no consumer. Decide: a challenge per purpose in the pack, and withhold the pack read from the cache.
4. **Retention and monitoring.** Retention is not stated for stamps, the coordinates held in `proposeVisitPlace` and `requestHelp`, bound devices and rebinds; `requestHelp.place` has no response shape; employee monitoring (`app_left` events, kept 12 months) is not in the DPIA or in the root Oversight PII row; mark `checkPlace` bodies sensitive; the off-site `distanceM` is exact at any distance (consider a band).
5. **`refuseHandshake` with `cannot_verify` or `not_expected`** is recorded as obstruction: an academy that declines an unverified visitor at a children's venue is penalised. Make those reasons provisional until the authority confirms who the visitor was.
6. **`stampVisit.silent`** is sent by the client but the fixture derives the real value: drop it or document it as a hint only.
7. **The public handshake token** travels in a URL and is hashed only as a demo: specify random generation (128 bits) and hashed storage.
8. **Principal guards.** The authority and personal principal-guard tags are not visible in the route table (only `service` is): not verified; list them in the route table before the backend.
