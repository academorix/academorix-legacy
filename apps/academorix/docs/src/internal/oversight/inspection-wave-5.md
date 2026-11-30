# Inspection spine, wave 5: visit mode, time, "+ Add", incidents (web)

Source: `INSPECTION-END-TO-END.md`, spec `apps/academorix/docs/src/internal/specs/oversight-api.md` section 12.4. Branch `feat/oversight-beta-demo`. Wave 5 is
the web side of wave 1's visit-mode contract: where a visit stands from Start to Close, the time on site, a finding outside the
checklist, the structured incident, and what the office reads. Its contract half (visit-mode reads and writes, the time
accounting) and its outbox half (events, pauses, resumes, additions and incidents as outbox items) were committed first; the
five pieces below are the screens. Nothing was run: the tests are written for the final pass and the checks done are static
(oxfmt, both typechecks, both lints, the i18n check, `gen:spec:check`).

## 1. What was built

| Piece | What | Where |
| --- | --- | --- |
| 1. Mode bar | On the phone's visit and the tablet's checklist: a chip (on site or paused), the time on site worked out ON THE PHONE from the server's count and the pauses waiting in the outbox (a press stops or starts the clock at once, with no signal too), Pause with its reason (an incident, a break, a call from the office, something else) or Resume, and a plain line on what is kept: the time the app is open on the visit, never where the inspector is | `components/visit-mode/mode-bar.tsx`, `lib/visit-mode.ts` (`liveModeOf`) |
| 2. "+ Add" | A finding outside the checklist: the standard it belongs to (the visit's own, or "something else", which a supervisor places), the inspector's severity, two ticks (fixed while there, academy told) and photos; written through the outbox `addition` item | `FindingForm` `outside` mode in `components/field-kit.tsx`, buttons on the phone and the tablet |
| 3. Incident | A structured report: a kind, what was done at once, who was involved by role, an age band only with an athlete, a published group key (`u10`, `mixed`, `adult`), when and where, and a note that never names a person. A worry about a child's safety shows ONE question (was the report the law asks for made) and takes no description, name or place | `components/visit-mode/incident-sheet.tsx`, `lib/incident-form.ts` (pure), `IncidentFields` union in `lib/outbox.ts` |
| 4. Supervisor's timeline | For officials with `can.reviewVisits`, on the visit page: events, pauses, the app out of sight, proofs of place, incidents, amendments, oldest first, with the time on site and what the answers look like | `components/visit-mode/visit-timeline.tsx` |
| 5. Time on site | A tab under Inspections (`/inspections/time`): by inspector (visits, time on site, the packs' usual time, against usual, how many far from usual) and visit by visit, cursor paged, filtered to shorter or longer than usual; the page states how long the detail is kept | `screens/visit-times.tsx`, `lib/visit-times.ts` |

Words in en and ar for all five; the routes are in the accessibility scan; pure tests: `lib/visit-mode.test.ts`,
`lib/incident-form.test.ts`, `lib/visit-times.test.ts` (written, not run, each expectation traced by hand).

## 2. Assumed answers used (owner, still to confirm)

- Answer 10: time accounting is kept 12 months in detail and the inspector is told in words (the mode bar's last line and the page
  of the office's review say so). No server retention logic exists.
- Answer 4: an immediate danger tells the duty officer as soon as it is sent (the sheet says so); the measure and the second person
  are the exceptions inbox's (wave 4).

## 3. Rules that held

- No child's name can reach any field: the incident's roles, age band and group key are lists, the note is screened with the
  shared person check on the phone and by the server, and the worry has no field but the fact.
- A press timed ahead of the server clock is taken at its arrival (a phone that runs fast must not stop the close); one more than a
  day old is refused.
- The contract's `ReportIncidentInput` stays one flat type (a union input has no field list in the generated spec); the guard that a
  worry takes no detail is the app's two-arm `IncidentFields` and the server's refusal (`detail_not_accepted`).

## 4. Open items

1. `awayStep` (the app leaving and coming back as events) is written and tested as a rule but not mounted: nothing writes the
   app-left and app-returned events yet.
2. The pause reasons and the incident's time use the phone's clock; an untouched incident time is the time the sheet was opened.
3. `detail_not_accepted` is registered (`core/reason-codes.ts`) with its row in `apps/academorix/docs/src/internal/specs/oversight-error-codes.md`; the proposed codes are 206.
4. No component tests for the new screens; their pure rules are tested, the screens are for the browser pass.

## 5. What the final pass looks at

In en and ar, light and dark, phone and tablet: the mode bar through a pause and a resume with no signal (the clock stops at the press);
the "+ Add" sheet with and without the pack's standards; the incident sheet for each kind, the worry showing one question, the note
refusing a person; the supervisor's timeline on a visit with pauses, an absence and an incident; the time review with both filters
and its empty state; RTL of every new string; keyboard and Escape in every sheet.
