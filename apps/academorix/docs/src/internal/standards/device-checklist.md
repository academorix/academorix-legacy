# Device checklist

Manual checks the Maestro suite cannot do (spec 050 groups M1-M6). **Not a release gate since
ACA-75** (CTO decision 26 Nov): the gate is the `e2e` workflow green plus a green `mobile-e2e` run
with suite `device-qa` on the same commit (runbook `apps/academorix/docs/src/internal/runbooks/mobile-release.md` §4d), which
covers the personas, the accessibility audits (XCUITest and Android ATF), the largest text size
with a screenshot diff, the Arabic restart check and simulated Face ID re-auth after 30 s. This
checklist is Qossai's acceptance QA on real devices: it does not block a release, and what it
finds is filed in Linear. Copy this file per release into `docs/releases/` when the pass is done
and fill the table columns; never record a password or token.

Columns for every row: **who** / **device** / **OS** / **build** / **result** (pass, fail + issue) / **date**.

## M1 Tablet layout (physical iPad)

Rows: full screen portrait and landscape; Split View 1/2 and 1/3 (tabs stay inside the app window);
Slide Over; rotate during an open sheet. For coach, family and athlete personas.

## M2 VoiceOver (iPhone + iPad)

Rows: sign-in, each tab, register, pay sheet, pickup code, settings. Every control has a label and a sensible order. A toast (saved, failed) and a screen that turns into an error are read aloud without moving focus; opening a sheet moves focus into it and announces its title.

## M3 Text size and contrast (iPhone)

Rows: largest accessibility text size, Bold Text, Increase Contrast. No clipped or overlapping text.

## M4 Languages

Rows: Arabic (mirrored layout, joined headings, no uppercase) and Russian read-through of every
baseline screenshot by a reader of the language; wording fixes filed.

## M5 Privacy and app lifecycle

Rows: app-switcher snapshot hides sensitive screens after backgrounding; Face ID unlock after 30 s in
background; push permission prompt and a test notification; deep links open the right screen.

## M6 Network

Rows: airplane mode and poor network (Network Link Conditioner): cached screens, queued writes, clear errors, recovery.

## Native modules (ported from the retired `.maestro/complete-qa.yaml`)

| Module | Route | Check |
| --- | --- | --- |
| Camera (QR) | Safety, Pickup gate, Scan QR | permission prompt, preview, scan; simulator falls back to manual code entry |
| Image picker | Safety, Pickup person, Add photo | permission prompt, gallery, camera option |
| Notifications | Settings, Push notifications | permission prompt, test notification fires, setting persists across restart |
| Calendar | Event, Add to calendar | permission prompt, event added and visible in Calendar |
| Face ID | Settings, Security | prompt on enable; app locks after 30 s in background; unlocks on foreground |

## Physical-only checks from `apps/academorix/docs/src/internal/runbooks/testing.md`

Run the physical-device items listed in `apps/academorix/docs/src/internal/runbooks/testing.md` and record them here with the same columns.

## Sign-off

| Row | Who | Device | OS | Build | Result | Date |
| --- | --- | --- | --- | --- | --- | --- |
| M1 | | | | | | |
| M2 | | | | | | |
| M3 | | | | | | |
| M4 | | | | | | |
| M5 | | | | | | |
| M6 | | | | | | |
| Native modules | | | | | | |
