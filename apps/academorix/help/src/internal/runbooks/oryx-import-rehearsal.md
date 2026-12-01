# Oryx import: rehearsal result, gap list and the owner's run steps

**DRAFT for the owner's review (17 Nov 2026, dates and payments brought up to date 26 Nov).** The go or no-go day and
the import days are the ones in the pilot gate table kept by the Academorix Lead (set by the CTO); this page names no
fixed day, so it does not go stale when the gate table moves. The pilot takes fees **at the desk only** (owner decision
D2): no card payments, no Stripe onboarding, no payouts account. Written by the lane
`member-standard` from a rehearsal on **made-up data only**; no real export was opened and none is in the repository.
The source of the data on the day is **the owner's export (he knows where)**; this page never names a path.

## 1. What was rehearsed

`services/academorix/academy/people/src/__tests__/oryx-rehearsal.test.ts` (run it with `lane-test academy/people oryx-rehearsal`). It builds a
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
| 9 | Opening balances | amounts parse to whole minor units (450.00 → 45000, 1200.5 → 120050, −75.25 → −7525); 10.005 is refused (too many decimals); **before any family has accepted its invite no row can post: see G3** |
| 10 | Opening balances after the family has accepted | the row is valid (`valid: 1`): the balance falls back to the first guardian whose invite has been accepted (G3) |
| 11 | The whole path on one fresh academy in setup mode | staff 3, teams 6, athletes 8, a guardian linked by the athlete's full name; a membership (`startMembership`, the create flow's payer) makes the opening balance post (`valid: 1`); **Mark live is refused** until seven steps are done: company info (legal name, address, trade licence or VAT number), profile, verification, agreements, a safeguarding lead (the requirements gate, ACA-2165), payments and payouts (this academy has online payments on, the default; the pilot does not: see 12) |
| 12 | Mark live for an academy that does not take online payments (the pilot: fees at the desk, D2) | teams in the season, company info (a business entity with legal name, address and a CR or VAT number), a saved theme and the requirements (the agreements accepted in the app, the trade licence and the owner's ID sent and approved by Academorix, someone on the safeguarding lead rota: ACA-2165) leave no required step; `goLive` then flips the academy live (13 of 13). With online payments off the payments and payouts steps are not required, so there is no Stripe step on the day |

No personal data in logs: the rehearsal's whole captured log was searched for the made-up addresses and names:
0 hits. Analytics: the importers publish no analytics event (not asserted by a test).

## 2. Gap list

| # | Gap | What it means on the import day | Owner decision or work |
| --- | --- | --- | --- |
| G1 | The athletes file **requires gender** (male / female). The Oryx data has none. | Every athlete row is refused until a gender is filled in. | Owner: how to fill it (from the team name, from the families, a stand-in). Making it optional changes the athlete model: HIGH RISK, not done here. **Recommendation:** fill the column in the file from the team names where they say Boys or Girls, and from the families' answers for the rest; do not invent a value, and do not make the field optional before the pilot. |
| G2 | **First and last name** are both required; Oryx has one-word names. | Every row is refused ("Last name is required"). | Owner: which stand-in goes in the last name (the family name, the guardian's). **Recommendation:** use the family's name (the guardian's last name) so siblings and parents line up and the duplicate check keeps working; the real surname can be edited later on the athlete's page. |
| G3 | **Opening balances need a payer, and an imported athlete has none of its own.** The athletes import creates every athlete with no payer (`payerUserId: null`), on purpose: a file's guardian is an address staff typed, and a stored payer would lock that guardian's link against removal and could send money to someone nobody has verified. **Rehearsal step 9: before a family has accepted its invite every balance row answers `import.payer` ("This athlete has no payer yet"); step 10: once it has, the row is valid.** | **The opening balance takes the payer in this order: the membership's payer, the athlete's own payer, then the first guardian whose invite has been accepted** (people's active link, `claimedGuardianUserId`). So accept the invites (run step 7) BEFORE importing the balances; a row whose family has not accepted stays refused, and nothing posts to an unclaimed address. | Decided by the lead's verdict on the first cut (K13): the import sets no payer. Open for the owner: whether the balance import should also show the payer's name on each row before posting (not built: it changes the row wire). |
| G4 | **Upcoming sessions have no bulk importer.** `POST /schedule/sessions` creates sessions (one, or a repeating series per team) and refuses the past. The file importer `importSessionHistory` is for past sessions only. | The upcoming schedule is created in the console, team by team (repeating rules). | Scheduling owners to confirm the practical path; a bulk importer would be new work. |
| G5 | **Past matches with scores: no importer and no endpoint found.** | Not part of the import day unless one is built. | HIGH RISK / build-box note: competition service, new endpoint. |
| G6 | Medical details are confirmed by the families at first sign-in; nothing is imported. | None. | Decision P-2 stands. |
| G7 | Identity document numbers are not imported. | None. | Decision P-2 stands. |
| G8 | Past invoices stay in the legacy archive. | None. | Owner decision (recorded). |
| G9 | **Exactly one active season** must exist before the teams file, or the teams are created without a season and the athletes file cannot place anyone (PR 871 picks the season only when exactly one is active, or one upcoming). A season can also be named in the teams file's `season` column. | Create and activate the season first. | None (documented; the message already says it). |
| G10 | The rehearsal's test runtime does not deliver the events that people uses to learn the teams, and the worker subscription of the athlete import; the test calls the sync and the worker endpoint itself. | On a deployed environment those run by themselves (the 11 Nov staging rehearsal saw the teams arrive). | None; the first import on the UAE environment must be watched for it. |
| G11 | No bulk undo exists for an import. | A wrong import is corrected row by row (archive athletes and teams; archive is reversible). | Owner: do the first run on a practice academy (below). |

Records found before this rehearsal: on 11 Nov a staging rehearsal ("Oryx Rehearsal") found and fixed one defect
(PR 871, teams with no season); the four imports were never finished there. This rehearsal finishes them on made-up
data in the test runtime. It is not a substitute for a run on the UAE environment.

## 3. The owner's run steps (on the import day in the gate table, from his own Mac)

Before you start: you need the owner's export (you know where it is), the academy's owner account, and the made-up
rehearsal files are **not** used on the day. Never send the export to anyone, never put it in the repository.

1. **Practice first.** Sign in as owner. Create a practice academy (Settings, then Academies, then Add; name it
   "Practice"). Run steps 2 to 8 below there with the first 20 rows of your files. Look at what you see in step 9. Only then
   do the real academy. _The screen names below were checked against the console's code on 20 Nov (the rail in `nav.ts`, the routes in `router.tsx`, the English catalogue): Academy › Seasons, People › Staff › Import CSV, Teams › Import CSV, Athletes, Families, Finance › Invoices › Import balances, and the buttons "Activate season" and "Archive season". Still **to be confirmed on the live console before the import day** (not in the code as one label): the path to the Practice academy in this step. If a label differs from your screen, stop and ask: do not guess._
2. **Season.** In the real academy open **Academy, then Seasons**. There must be exactly one season marked **Active**
   (for example "2026/27"). If there is none, create it, open it and press **Activate season**. You should see one Active season.
3. **Staff.** Open **People, then Staff**, press **Import CSV**. Choose your staff file (columns:
   `email`, `name`, `role`; roles: coach, head_coach, front_desk, admin, branch_manager, finance, medical). Press
   **Check**. You should see "N valid, 0 invalid". Press **Import**. You should see "N invited".
4. **Teams.** Open **Teams**, press **Import CSV**. File columns: `name`, `branch`, `sport`, `age_group`, `level`, `capacity`,
   `season` (the last may stay empty: the Active season is used). Press **Check**, then **Import**. You should see the
   teams in the list, each in the Active season.
5. **Athletes.** Open **Athletes, then Import**. Columns: `first_name`, `last_name`, `date_of_birth`, `gender`,
   `guardian_first_name`, `guardian_last_name`, `guardian_email`, `guardian_phone`, `relationship`, `team`, `jersey`.
   Fill `gender` and `last_name` as decided for G1 and G2. A helper does the mechanical part on your own machine: `pnpm academorix deploy oryx-prepare-athletes --in <your export> --out <file for import>` fills a missing last name from the guardian's last name and a missing gender from "Boys" or "Girls" in the team name, and prints the line numbers of the rows that still need your answer (it prints no name or address and invents nothing). **Work inside your own Oryx folder, outside every git repository, and delete the output files after the import.** The helper protects your export: it refuses an output that is the export itself or that already exists (it never overwrites), refuses an output inside a git work tree, writes the output readable by you alone, and, if a row has more cells than the header, it stops, writes nothing and tells you how many cells would be lost and on which lines of the file. It also stops, writing nothing, when the header has no `last_name` or `gender` column (capital letters, spaces and hyphens in a header name do not matter, and Excel's byte-order mark is read) and when a quote is stray or left open (it names the file lines), so a report that says "none" always means every row was decided. Press **Check**: read every red row (the line and the field
   are named), fix the file, check again until it says "0 invalid". Press **Import**. A file above 25 rows runs in the
   background: you get a notification when it is finished (a few minutes). You should see the athletes and their teams.
6. **More guardians.** Open **Families, then Import guardians**. Columns: `athlete` (the athlete's ID shown in the
   list, ATH-…), `first_name`, `last_name`, `email`, `phone`, `relationship`, `primary`, `can_pick_up`. **Check**, then
   **Import**.
7. **Families sign in.** Each family receives its invite and accepts it. (The balances in step 8 are charged to the first guardian who has accepted: see G3. A family that has not accepted yet is skipped until it does.)
8. **Opening balances.** Open **Finance, then Invoices, then Import balances**. Columns: `athlete` (ATH-… ID),
   `amount` (two decimals; a minus sign is a credit for the family), `due_on`, `note`. **Check**: rows saying "no
   payer yet" are refused (G3: the family of that child has not accepted its invite yet; wait for it, or leave the row out and import it later). **Import**. You should see one unpaid
   "Opening balance" invoice per positive row, and wallet credit for each negative row.
9. **Look.** Open three families at random and compare with the old system: names, team, guardians, balance.
10. **Mark live.** The pilot takes fees at the desk only (D2), so the academy runs with online payments off
    (`tenants.flags.onlinePayments: false`; an academy made through self-serve sign-up has it off already). Before the
    academy can go live (Settings, then Go live) five steps must be done: company info, profile, and the three
    requirements steps (ACA-2165) verification, agreements and safeguarding lead. Until then Mark live answers
    "5 required steps left". The requirements steps link to `/settings/requirements`: accept the agreements there, send
    the trade licence and your ID for review (Academorix approves them, so send them days before the import), and give
    someone the safeguarding lead role. Where each step is done (the page links the console's own "Go live"
    checklist shows, taken from the server's readiness rules): company info at **Settings, then Invoicing**
    (`/settings/invoicing`: add the business entity with legal name, address, and a trade licence or VAT number);
    profile at **Settings, then Branding** (`/settings/branding`: add the logo and choose the sports); the plan step is
    done on its own for an academy we provisioned (otherwise **Settings, then Plan**, `/settings/plan`). The checklist
    needs at least one team (step 4) and no sample records. **If the checklist lists Payments or Payouts as required,
    stop and message the build box session: online payments are on for this academy by mistake. Do not start any
    payment onboarding.** When every required step shows done, press **Go live**; you should see the academy marked
    live. Held family invites go out when the academy goes live. The coach, athletes, families and domain steps are
    optional.
11. **Upcoming sessions** are created in **Schedule** per team (G4). Past matches are not imported (G5).

**If something is wrong:** stop, do not run a file twice with changes (a second run of the same file creates nothing
new: every row reads "already registered"). Wrong athletes are archived (Athletes, select, **Archive**; reversible).
Wrong teams are archived from the team page. A wrong balance is corrected on the invoice. There is no "undo
import" button (G11): that is why step 1 is a practice run. Write down what you saw and message the build box
session; nothing is deleted.
