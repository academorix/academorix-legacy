# Inspection spine, wave 3: answers by type, evidence, history, close preview, severity from the pack (web)

Source: `OVERSIGHT-INSPECTION-IMPACT.md` sections 1, 3, 4 and 7 (wave 3), `PRESENCE-AND-PROOF.md`, `INSPECTION-END-TO-END.md`.
Branch `feat/oversight-beta-demo`. Wave 3 is the web side of wave 1's contract: the inspector's phone app and the officials'
tablet checklist. The contract was not changed by this wave (wave 2's planning reads are another agent's). Nothing was run: the
tests are written for the final pass, and the checks done are static (oxfmt, the app's typecheck at 77 errors, all missing
`@heroui-pro/react` knock-ons, the app's lint and its check scripts, the i18n check). The ten owner answers stay assumed
(`INSPECTION_ASSUMPTIONS`); no screen says they are final.

## 1. What was built

| Item | Where |
| --- | --- |
| One control per answer family; 17 types, nine families, found by `FAMILY_OF`, never a switch | `components/checklist/{outcome,choice,measure,text,date,files,sample,record,signature}-answer.tsx`, `answer-control.tsx` |
| What an inspector types, what saves it, the outcome the pack's own rules derive (`checkItemAnswer`), evidence still needed, the finding a not met proposes | `lib/checklist-draft.ts` |
| The pack's items joined to the server's rows, the device's answers and the outbox; sections, progress, evidence status, close preview from the phone | `lib/checklist-items.ts` |
| The item card: words, guidance, "if not met" from the pack, evidence rule, control, summary, history, actions | `components/checklist/item-card.tsx`, `typed-sections.tsx`, `use-typed.ts` |
| Evidence rule per item, on the item and again in the sign-off sheet | `components/checklist/evidence-rule.tsx`, `lib/checklist-items.ts` |
| History of an item (who, when, what changed, amendments) | `lib/answer-ledger.ts`, `lib/visit-ledger.ts`, `components/checklist/answer-history.tsx` |
| Amendment after the close (`amendVisit`) | `components/checklist/amend-sheet.tsx` |
| Close preview in the sign-off sheet, and the integrity line | `components/checklist/close-preview.tsx`, `integrity-line.tsx`, `lib/integrity-line.ts`, `VisitCloseForm` in `components/field-kit.tsx` |
| Severity from the pack, raise only, with a reason | `components/checklist/severity-pick.tsx`, `FindingForm` in `field-kit.tsx` |
| Offline: typed answers, evidence, findings with the pack's snapshot, the sign-off with its integrity line, all through the outbox; photos before the item they belong to; the pack kept on the phone | `lib/outbox.ts`, `outbox-draft.ts`, `outbox-send.ts`, `outbox-words.ts`, `visit-overlay.ts`, `inspector-outbox.tsx`, `inspector-sync.ts`, `outbox-store.ts` |
| Screens | `screens/visit-checklist.tsx` (tablet), `screens/inspector-visit.tsx` (phone), `screens/inspector-outbox.tsx` |
| Words (en and ar; the other 13 languages are deferred by the owner): 180 keys `oversight.checklist.*`, six outbox reasons, one outbox line | both `oversight.json` catalogues |
| Accessibility scan routes: the phone's visit, sign-off, finding and evidence pages | `tests/a11y/routes.json` |
| Pure tests (written, not run) | `lib/checklist-draft.test.ts`, `checklist-items.test.ts`, `answer-ledger.test.ts`, `visit-ledger.test.ts`, `integrity-line.test.ts`, `outbox-typed.test.ts`, `inspector-sync-pack.test.ts` |

How the pieces fit: the pack (`getVisitPack`) says WHAT is asked; the older checklist (`getVisitChecklist`, with the outbox laid over it)
says what the server holds; the device's ledger says what this phone answered and when. A typed answer is an outbox item of kind
`typed` (`submitItemAnswer`: `packVersionId`, the device's `seq` and time). A picture answer holds no files: its photos are the
item's children, uploaded first, and the sender names them with their SHA-256. A picture put on an item later is kind `evidence`
(`attachEvidence`). A newer answer already on the server and a picture answer with no picture left fail with their own word
(`older_than_stored`, `evidence_required`) and are never lost.

## 2. What is not built, and contract gaps (not papered over)

1. **No read of an item's answers or their history.** `VisitChecklist` carries only the outcome; the typed value, every change of
   an answer and the amendments are kept by the server (`StoredAnswerChange`, `VisitAmendment`) but no call returns them (only
   `getVisitTimeline`, which is event times for reviewers). Workaround: the device keeps its own record (`lib/answer-ledger.ts`) and
   draws the history from it; changes from another device are not shown, and the list says so. Needed: `getItemAnswers({ inspectionId })`
   (typed value, changes with time, device and author, evidence ids, amendments).
2. **Items only the pack has** (a sport or facility module's items) are not in `VisitChecklist.sections`: their answers can be
   read back only from this device's record. After a reinstall or on another device such an item shows unanswered although the
   server has an answer. Same call as item 1 closes it.
3. **A raise's reason has no field.** `RecordFindingInput` has no `severityReason`. The reason (10 to 120 characters) is written
   under the finding's own words ("Raised because: ..."), in the language of the screen. Needed: `severityReason` on the finding
   and `VisitFinding` so a reviewer reads it as data.
4. **No revision token on `amendVisit`**, so `stale_revision` cannot be handled as the shared guard does; a concurrent change
   shows as a refusal notice ("the visit changed, look again").
5. **Video and voice answers are not accepted** (the fixture answers `unsupported_type` until the files service has the
   purposes, A13): the controls exist and say so; an item of these types cannot be answered.
6. **A scan's outcome is the register's.** The phone cannot read the register offline: its outcome is provisional ("not seen") and
   the server's reading replaces it when the answer is sent (the ledger and the item are updated from the answer).
7. **The sample's draw needs a connection** (`drawSample` is a write the server decides; never queued). Offline, the sample item says so.
8. **Camera scanning of a code** is the mobile app's: the web takes the code typed or pasted.
9. **The close handshake** is shown as a state line only (`VisitClosePreview.handshake`); the handshake screens are wave 6, the
   "Received" signature wave 7. `closeVisit` still sends `signature: signed | declined` from this form.
10. **`closePreviewOf`** is the fixture's (server) function; the screens read `getVisitClosePreview` and, while answers wait on the
    phone or offline, work the same three lists out locally (`localClosePreview`). The two can differ for a moment; the server's
    stands when nothing waits.
11. A finding **outside the checklist**, the "+ Add" sheet, pause and help are wave 5; presence and the start lock wave 4.
12. The web outbox's `seq` is the device's local sequence number across all visits (monotonic, never reused), which satisfies the
    server's "older than stored" rule per item.

## 3. What the final pass should look at

- Run the new suites (`lib/*.test.ts` listed above) and the older outbox suites (`outbox-send`, `outbox-draft`, `outbox-words`,
  `visit-overlay`, `inspector-sync`, `outbox-engine`), which the changes to the shared payloads and the sender touch.
- In the browser, on the tablet (`/inspections/ins_today_3/checklist`) and the phone (`/inspector/visits/ins_today_3`): each answer
  family's control (the stopwatch, the sample draw, the picture answer's no-person box, the on-file confirm and dispute), a tap on a
  choice saving at once, "Change the answer", the evidence line turning to "Evidence still needed" and back, the history list
  after two changes, the sign-off sheet with the preview before and after answering the missing items, the links in the preview
  jumping to the item, the integrity line's required choice, the finding form's raise and its reason (and that only a raise is sent),
  a closed visit's "Amend with a reason" and the step-up, the same pages offline (the outbox lines and reasons) and in Arabic (RTL).
- That `localStorage`/IndexedDB holds no name of a child: the ledger holds answers, counts of adults or equipment and masked
  references only.
- That the pack's absence (an official who may not read it, a failed read) shows the older four-answer rows and not an empty page.
