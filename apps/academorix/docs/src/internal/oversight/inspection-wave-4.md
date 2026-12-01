# Inspection spine, wave 4: the presence lock and the sixteen ways through (web)

Source: `OVERSIGHT-INSPECTION-IMPACT.md` section 7 (wave 4), `PRESENCE-AND-PROOF.md`, `INSPECTION-END-TO-END.md`, spec
`apps/academorix/docs/src/internal/specs/oversight-api.md` section 12.3. Branch `feat/oversight-beta-demo`. Wave 4 is the web side of wave 1's proof of
presence: the inspector's start, the "I can't start here" sheet, the office's exceptions inbox, the rules for visits, bound
devices, the exceptions in the reports and the stamps in the offline outbox. The contract grew by one read and a few additive
fields (section 3). Nothing was run: the tests are written for the final pass and the checks done are static (oxfmt, the app's
typecheck at 77 errors, all missing `@heroui-pro/react` knock-ons, the app's lint and its check scripts, the i18n check, the
package's typecheck and lint, `gen:spec` and `gen:spec:check`).

## 1. What was built

| Item | Where |
| --- | --- |
| The start with the lock on: "Check my place" (one reading, never watched, never kept), the place in words (at the place, close, off site, no signal and why), "Navigate", then "Start visit" which reads again, makes the stamp and starts only with `startAllowed`; with the lock off the plain start is unchanged | `components/presence/start-visit.tsx`, `place-line.tsx`, `use-presence.ts` (`useStamper`, `useStartWithStamp`, `useThisDevice`), `lib/device-place.ts`, `lib/presence.ts` |
| The device's proof behind ONE seam (simulated here with `demoAssertionOf`; no assertion is ever stored) | `lib/passkey.ts` |
| The same stamp step before each piece of evidence and at the close (online; location never blocks; a stamp that cannot be made is said) | `useProofStep` in `use-presence.ts`, `components/checklist/use-evidence.ts`, `CloseForm` in `components/field-kit.tsx` |
| "I can't start here": the sixteen cases in the document's order, each with its form or its explanation | `components/presence/cant-start-sheet.tsx`, `way-start-forms.tsx` (licence code, supervisor approval), `way-report-forms.tsx` (not here, nobody there, closed, refused), `way-leave-forms.tsx` (help, can't make it, conflict, reschedule), `safety-prompt.tsx`, `way-parts.tsx`, `lib/presence.ts` (`WAYS`) |
| The offline outbox: a stamp is an item of its own with its pre-issued challenge, device time and local sequence, sent before the call that names it; a failed stamp is kept with its word | `lib/outbox.ts` (`StampPayload`), `outbox-draft.ts` (`stampDraft`, `StampLink`), `outbox-send.ts` (`stampVisit`, `stampIdOf`), `outbox-errors.ts`, `outbox-words.ts`, `inspector-outbox.tsx`, `screens/inspector-outbox.tsx` |
| The exceptions inbox (a tab of Inspections for `can.reviewVisits`): cursor paged, open first, the decision a sheet named in the address; place proposals, a start approved with a reason and a step-up (the one-time code shown once in the shared secret dialog), closures, measures, acknowledgements | `screens/visit-exceptions.tsx`, `components/presence/decide-sheets.tsx`, `lib/visit-exceptions.ts`, `components/inspections-tabs.tsx`, route `/inspections/exceptions` |
| Settings, Visits: the presence lock switch and the numbers (margin, attempts before a notice, review share, visits in a row, report days, reveal days), administrators only (`can.manageSettings`), saved with the revision, "This changed while you were editing" on a stale one | `screens/settings-visit-rules.tsx`, `lib/visit-rules.ts`, `lib/settings-window.ts`, `components/settings/window.tsx` |
| Settings, Devices: bound devices (own, "This browser" marked), binding this browser (two step-up calls, a simulated key), asking to be bound again, and for a reviewer the rebinds waiting and the devices within reach | `components/presence/bound-devices.tsx`, `bind-device-sheet.tsx`, `lib/bound-devices.ts`, `screens/settings-devices.tsx` |
| Reports, "Visit exceptions": the exceptions counted by kind over a period and the starts off site | `components/presence/exception-counts.tsx`, `screens/reports.tsx` |
| Words in en and ar (the other 13 languages are deferred by the owner): about 450 keys under `oversight.presence.*`, `oversight.devices.bound.*`, `oversight.visitInbox.*`, `oversight.visitRules.*`, `oversight.reports.exceptions.*`, six outbox reasons | both `oversight.json` catalogues |
| Accessibility scan routes: the inbox, its "all" view, the exceptions report, Settings Visits and Devices | `tests/a11y/routes.json` |
| Pure tests (written, not run) | `lib/presence.test.ts`, `outbox-stamp.test.ts`, `device-place.test.ts`, `bound-devices.test.ts`, `visit-exceptions.test.ts`, `visit-rules.test.ts`, `settings-window.test.ts` (a section), `contract.presence-reach.test.ts` |

## 2. How the pieces fit

- **The lock is the authority's** (`VisitRules.presenceLock`, off until an administrator turns it on: `INSPECTION_ASSUMPTIONS.presenceLockDefault`).
  The visit says which it is (`VisitChecklist.presence.lock`). Off: no stamp is taken and the start is the plain arrival.
- **Where the phone stands** is worked out twice with the same rule: the server's `checkPlace` online, the outline in the visit's
  pack offline (`lib/presence.ts` `localPlaceCheck`: inside the outline plus the margin is the place, three margins is "close", the
  rest off site). The server decides again on the stamp (`judgeStamp`).
- **Start with a connection:** read the place, `issuePresenceChallenge`, sign (`lib/passkey.ts`), `stampVisit`, and only if the answer says
  `startAllowed` write the start naming the stamp (`startVisit.stampId`). An answer that says no leaves the visit unstarted with the way
  through one press away.
- **Start with no signal:** a stamp item (the pack's pre-issued challenge of purpose `start`, the device id, the place or why there is none, the
  device time and local sequence) and the start, in the visit's lane, the stamp first. The start names the stamp's outcome when its turn
  comes. A stamp refused for good (challenge used or ran out, device not bound, proof not matching) is kept, says why in words and holds the
  lane; Retry is not offered for what cannot change; nothing is dropped.
- **Ways through** are live calls (section 4, item 3). The licence code and the supervisor's code each end in a stamp of their own method and a
  start that names it; the other ways report or leave and say what the office does next.
- **The assertion** is made when a stamp is made or sent, from the challenge and the device id, and is never stored (no field of the outbox,
  no storage key). The id of this browser's device (an id, nothing else) is the one thing kept, per official, in the browser's storage.

## 3. Contract changes (additive; spec 12.3, spec files regenerated, `gen:spec:check` clean)

| Change | Why a screen needed it |
| --- | --- |
| `listBoundDevices({ scope: "authority" })` lists only the officials whose reach meets the caller's; `approveRebind` of one outside it is `not_found` (`fixture/presence-reach.ts` `officialInReach`) | the brief: bound-device reads had no reach scoping |
| `getVisitExceptionCounts({ from?, to? })` (354 calls now, 186 writes) | the reports' "counted by kind" and the inbox's kinds; counting from nine paged lists would cost nine reads and need `can.reviewVisits` |
| `VisitException.detail.proposalId` | a place proposal has no decision call on the exception: `decideVisitPlace` takes the proposal |
| `VisitException.detail.reason` | the approver of a start must read why the inspector asks |
| `VISIT_RULES_LIMITS` (the range of every number of `VisitRules`) | the rules form marks a number outside its range before the press; the fixture reads the same constant |

Parity inputs, hooks (`useVisitExceptionCounts`), the route row and the contract tests (`contract.presence-reach.test.ts`) were added.

## 4. What is not built, and contract gaps (not papered over)

1. **Pre-issued challenges are for a start only.** `VisitPack.challenges` carries six challenges of purpose `start`; `stampVisit` refuses a
   challenge whose purpose is not the stamp's kind. So with no signal an evidence or a close stamp cannot be made: the picture and the
   close are kept without a stamp and the screen says so ("Kept without proof of place"). Needed: a challenge per purpose in the pack (or one
   whose kind is bound at the stamp), and a rule for how many of each. Not redesigned here.
2. **A real authenticator signs at the event.** With a passkey or the phone's secure chip the signature is made when the person confirms, so a
   stamp that waits for a connection must keep it (encrypted, in the secure store) until it is sent. The simulation signs when the stamp is
   sent, which is why nothing is stored; that is the one point the demo does not show, and it is behind `lib/passkey.ts` only.
3. **The ways through are live calls, not outbox items.** Proposing a place, an attempted visit, a closure or refusal report, "I can't make it",
   a conflict, asking for approval and a request for help need a connection; with none the write fails at once and says so (the app's rule for a
   write) and nothing is kept. Only the stamps of a start are queued. An attempted visit with no signal is the likeliest to be needed
   offline; its outbox kind (photo first, then the call) is the natural next step.
4. **A start approval cannot be declined.** `decideVisitException` refuses a start approval (`wrong_kind`) and the only call is
   `approveVisitStart`; an approval not given stays open. The sheet offers approve only.
5. **The reviewer cannot see the sign photo or the proposed place.** A place proposal shows its distance from the licence address, not the
   photo of the new sign and not a pin (no read of a visit's files for the office, no place on `PlaceProposal`). The office decides on the
   distance and the inspector's finding.
6. **No revision token on exceptions**, so there is no `stale_revision` to handle: a row decided meanwhile is `already_decided`, said in words,
   and the list asks again.
7. **A browser cannot tell a gallery picture from the camera's**, nor a simulated position: `fromGallery`, `mockLocation` and the attestation
   are never sent (the attestation says `unavailable`); the server flags what it can. The phone app sends them.
8. **With the lock off no stamp is taken**, so a start off site while the lock is off is not flagged and `offSiteStarts` stays at the stamps
   taken with it on. The brief asks for the stamp step with the lock on only.
9. **The sample world has one reviewer** (head of licensing, whole reach), so reach scoping of devices is exercised end to end only for that
   case; the rule itself (`officialInReach`) is tested on its own, for an official with an office and one without.
10. **`getVisitExceptionCounts` is by kind and the starts off site only.** The document also names exceptions per inspector and per academy
    and the time on site; they are not in this read.
11. **Interrupted visits are moved, not paused.** "The visit was interrupted" opens `rescheduleVisit`; `pauseVisit` and `resumeVisit` are wave 5.
12. **The demo has no real position unless the browser gives one.** The place is the browser's own; a tester uses the browser's location
    override. No screen pretends a place.
13. `INSPECTION_ASSUMPTIONS` answers used: 1 (the web inspector follows the lock with a passkey of lower assurance, behind a flag) and 2
    (pre-issued challenges travel with the pack, six). No screen says they are final.

## 5. What the final pass should look at

- Run the new suites (`lib/presence.test.ts`, `outbox-stamp.test.ts`, `device-place.test.ts`, `bound-devices.test.ts`,
  `visit-exceptions.test.ts`, `visit-rules.test.ts`, `settings-window.test.ts`) and the older outbox suites the shared payloads and sender touch
  (`outbox-send`, `outbox-draft`, `outbox-words`, `outbox-typed`, `visit-overlay`, `inspector-sync`, `outbox-engine`), then
  `contract.presence-reach.test.ts`, `contract.inspection-presence.test.ts`, `http.parity.test.ts` and `contract.registry.test.ts` (one call more).
- In the browser as the head of licensing: Settings, Visits: turn the lock on, Save, change a number, Save, reload; save from a second window
  first to see "This changed while you were editing". Settings, Devices: the bound devices, "Ask to bind again" on an inspector's device,
  approve and decline as the manager (the step-up), the devices within reach.
- As the inspector (sample inspector two, `/inspector/visits/ins_today_4`, or the tablet's `/inspections/ins_today_4/checklist`) with the lock on:
  "Check my place" with the browser's location overridden to the place, near it and far away, and with location refused; Start at the place;
  Start off site (the way through is offered); "I can't start here" with each of the ten forms and the six explanations; the safety prompt (the
  authority's own numbers, "I need help now" with and without sharing the place); the licence code (the fixture's `licenceCodeOf` derives it for the branch), the
  supervisor's code (ask as the inspector, approve as the head, enter the code once and again); "I can't make it" and a conflict (the
  confirmation first).
- Offline (the browser's network off) with the lock on: the place check from the pack's outline, Start saves the stamp and the start on the
  phone (Outbox: two lines, the stamp first), they are sent in that order when the network returns; a stamp whose challenge ran out or was used
  stays in the Outbox as failed with its word and holds the visit's lane; no Retry for it.
- As the head of licensing: Inspections, Exceptions (the tab count, the kinds filter, Open, Decided, All, "Load more"), decide each kind, the
  one-time code shown once and not again after Done, a closure as a licensing officer; Reports, Visit exceptions with a period.
- RTL and a narrow phone for every new sheet and the inbox; focus and Escape in each sheet; no text under 12 px.
- That no storage key or log holds an assertion, a supervisor's code, a licence code, a position trail or a name of a child (the outbox keeps a
  stamp's place only until it is sent).
