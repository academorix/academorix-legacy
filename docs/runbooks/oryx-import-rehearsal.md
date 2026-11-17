# Oryx import: rehearsal result, gap list and the owner's run steps

**DRAFT for the owner's review (17 Nov 2026).** Go or no-go Mon 23 Nov, import Thu 26 Nov. Written by the lane
`member-standard` from a rehearsal on **made-up data only**; no real export was opened and none is in the repository.
The source of the data on the day is **the owner's export (he knows where)**; this page never names a path.

## 1. What was rehearsed

`services/academy/people/oryx-rehearsal.test.ts` (run it with `lane-test academy/people oryx-rehearsal`). It builds a
fresh fake academy and drives the real importers in the order of the day with Oryx-shaped data: 40 players in 28
families (12 sibling pairs), 60 guardians (28 first, 28 second, 4 third), 6 teams, 3 coaches, one-word names, no
gender column, `example.test` addresses, amounts in two decimals.

| Step | Importer | Proved |
| --- | --- | --- |
| 1 | Staff invites (`iam`) | dry run reports; 3 coaches invited; the same key replays, nothing twice |
| 2 | Teams (`tenancy`) | 6 teams land in the one active season; the same file again creates nothing (all duplicates); the same key replays |
| 2b | Teams when the academy has no season | teams are created, but the athletes file then says: _No team called "…" in a season. If the team exists, give it a season first_ (the PR 871 case, message pinned) |
| 3 | Athletes, Oryx shape as it is | a row with no gender (and no last name) is refused with the field named |
| 4 | Athletes + first guardian | 40 valid rows import (a file above 25 rows is a background job); 28 guardians, 40 links; the same key replays; the same file again is all duplicates |
| 5 | Guardians | 44 rows link 32 more people: 60 guardians in all; the same file again is all duplicates |
| 6 | One bad row | 2 good rows import, the bad row is reported by line 3 and field `guardian_email`, nothing is lost |
| 7 | Photos and consent | no imported child has a photo and no guardian link has photo consent |
| 8 | Tenant isolation | another academy sees no athlete and no guardian; its guardian import is refused (`permission_denied`) |
| 9 | Opening balances | amounts parse to whole minor units (450.00 → 45000, 1200.5 → 120050, −75.25 → −7525); 10.005 is refused (too many decimals); **no row can post: see G3** |
| 10 | Opening balances after the family has accepted | the row still answers `import.payer`: accepting an invite does not make a payer (G3) |
| 11 | The whole path on one fresh academy in setup mode | staff 3, teams 6, athletes 8, a guardian linked by the athlete's full name; a membership (`startMembership`, the create flow's payer) makes the opening balance post (`valid: 1`); **Mark live is refused** until four settings steps are done: company info (legal name, address, trade licence or VAT number), profile, payments (Stripe) and payouts |

No personal data in logs: the rehearsal's whole captured log was searched for the made-up addresses and names:
0 hits. Analytics: the importers publish no analytics event (not asserted by a test).

## 2. Gap list

| # | Gap | What it means for Thursday | Owner decision or work |
| --- | --- | --- | --- |
| G1 | The athletes file **requires gender** (male / female). The Oryx data has none. | Every athlete row is refused until a gender is filled in. | Owner: how to fill it (from the team name, from the families, a stand-in). Making it optional changes the athlete model: HIGH RISK, not done here. |
| G2 | **First and last name** are both required; Oryx has one-word names. | Every row is refused ("Last name is required"). | Owner: which stand-in goes in the last name (the family name, the guardian's). |
| G3 | **Opening balances need a payer, and an imported athlete never has one.** The athletes import creates every athlete with no payer (`payerUserId: null`); a payer is set only when a membership with a plan is created. **Proved in the rehearsal (step 10): even after the family has accepted its invite, every balance row still answers `import.payer` ("This athlete has no payer yet").** The amounts themselves parse correctly. | **An imported athlete gets a payer only from a membership** (rehearsal step 11: after `startMembership` the balance posts). A membership issues its first invoice, so this is a billing decision, not a workaround to use blindly. | HIGH RISK, build-box / lead decision (billing semantics, not changed here): either the athletes import sets the primary guardian as payer, or the balance import falls back to the primary guardian, or the payer is set another way before the balances. Needs the owner's word before the import on Thu 26 Nov. |
| G4 | **Upcoming sessions have no bulk importer.** `POST /schedule/sessions` creates sessions (one, or a repeating series per team) and refuses the past. The file importer `importSessionHistory` is for past sessions only. | The upcoming schedule is created in the console, team by team (repeating rules). | Scheduling owners to confirm the practical path; a bulk importer would be new work. |
| G5 | **Past matches with scores: no importer and no endpoint found.** | Not part of Thursday unless one is built. | HIGH RISK / build-box note: competition service, new endpoint. |
| G6 | Medical details are confirmed by the families at first sign-in; nothing is imported. | None. | Decision P-2 stands. |
| G7 | Identity document numbers are not imported. | None. | Decision P-2 stands. |
| G8 | Past invoices stay in the legacy archive. | None. | Owner decision (recorded). |
| G9 | **Exactly one active season** must exist before the teams file, or the teams are created without a season and the athletes file cannot place anyone (PR 871 picks the season only when exactly one is active, or one upcoming). A season can also be named in the teams file's `season` column. | Create and activate the season first. | None (documented; the message already says it). |
| G10 | The rehearsal's test runtime does not deliver the events that people uses to learn the teams, and the worker subscription of the athlete import; the test calls the sync and the worker endpoint itself. | On a deployed environment those run by themselves (the 11 Nov staging rehearsal saw the teams arrive). | None; the first import on the UAE environment must be watched for it. |
| G11 | No bulk undo exists for an import. | A wrong import is corrected row by row (archive athletes and teams; archive is reversible). | Owner: do the first run on a practice academy (below). |

Records found before this rehearsal: on 11 Nov a staging rehearsal ("Oryx Rehearsal") found and fixed one defect
(PR 871, teams with no season); the four imports were never finished there. This rehearsal finishes them on made-up
data in the test runtime. It is not a substitute for a run on the UAE environment.

## 3. The owner's run steps (Thursday 26 Nov, from his own Mac)

Before you start: you need the owner's export (you know where it is), the academy's owner account, and the made-up
rehearsal files are **not** used on the day. Never send the export to anyone, never put it in the repository.

1. **Practice first.** Sign in as owner. Create a practice academy (Settings, then Academies, then Add; name it
   "Practice"). Run steps 2 to 8 below there with the first 20 rows of your files. Look at what you see in step 9. Only then
   do the real academy. _The screen names below are taken from the code where it names them (Teams, Families, Finance › Invoices › Import balances); the others (Settings › Team › Invite, the Seasons page, the Archive button) are **to be confirmed against the console before Thursday**. If a label differs from your screen, stop and ask: do not guess._
2. **Season.** In the real academy open **Teams, then Seasons**. There must be exactly one season marked **Active**
   (for example "2026/27"). If there is none, create it and press **Activate**. You should see one Active season.
3. **Staff.** Open **Settings, then Team, then Invite, then Import file**. Choose your staff file (columns:
   `email`, `name`, `role`; roles: coach, head_coach, front_desk, admin, branch_manager, finance, medical). Press
   **Check**. You should see "N valid, 0 invalid". Press **Import**. You should see "N invited".
4. **Teams.** Open **Teams, then Import**. File columns: `name`, `branch`, `sport`, `age_group`, `level`, `capacity`,
   `season` (the last may stay empty: the Active season is used). Press **Check**, then **Import**. You should see the
   teams in the list, each in the Active season.
5. **Athletes.** Open **Athletes, then Import**. Columns: `first_name`, `last_name`, `date_of_birth`, `gender`,
   `guardian_first_name`, `guardian_last_name`, `guardian_email`, `guardian_phone`, `relationship`, `team`, `jersey`.
   Fill `gender` and `last_name` as decided for G1 and G2. Press **Check**: read every red row (the line and the field
   are named), fix the file, check again until it says "0 invalid". Press **Import**. A file above 25 rows runs in the
   background: you get a notification when it is finished (a few minutes). You should see the athletes and their teams.
6. **More guardians.** Open **Families, then Import guardians**. Columns: `athlete` (the athlete's ID shown in the
   list, ATH-…), `first_name`, `last_name`, `email`, `phone`, `relationship`, `primary`, `can_pick_up`. **Check**, then
   **Import**.
7. **Families sign in.** Each family receives its invite and accepts it. (This does not make anyone a payer: see G3.)
8. **Opening balances.** Open **Finance, then Invoices, then Import balances**. Columns: `athlete` (ATH-… ID),
   `amount` (two decimals; a minus sign is a credit for the family), `due_on`, `note`. **Check**: rows saying "no
   payer yet" are refused (G3: this is expected until the payer question is decided; do not import yet). **Import**. You should see one unpaid
   "Opening balance" invoice per positive row, and wallet credit for each negative row.
9. **Look.** Open three families at random and compare with the old system: names, team, guardians, balance.
10. **Mark live.** Before the academy can go live (Settings, then Go live) four settings steps must be done: company info (legal name, address, trade licence or VAT number), profile, payments (Stripe) and payouts. Until then Mark live answers "4 required steps left". Held family invites go out when the academy goes live.
11. **Upcoming sessions** are created in **Schedule** per team (G4). Past matches are not imported (G5).

**If something is wrong:** stop, do not run a file twice with changes (a second run of the same file creates nothing
new: every row reads "already registered"). Wrong athletes are archived (Athletes, select, **Archive**; reversible).
Wrong teams are archived from the team page. A wrong balance is corrected on the invoice. There is no "undo
import" button (G11): that is why step 1 is a practice run. Write down what you saw and message the build box
session; nothing is deleted.
