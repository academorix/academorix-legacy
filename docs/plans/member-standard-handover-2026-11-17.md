QUEUE: 4 ready steps

## READY QUEUE (owner's working rule: keep busy, never wait for a check; a check's findings become item 1, a BLOCK is fixed first; at most three steps without a check answer, then own tests / type and lint errors / boundary crossings of the map in my area / documentation)
1. **Check findings** (the request filed at `286e51a0b` is in the queue after video-day1, mobile-revamp, oversight, venue-build, sites-revamp, encore-gen): fix a BLOCK first, anything else in order.
2. DONE (see the section "Boundary crossings of the proposed product map in my area" below).
3. `box-heavy -- pnpm --filter @academorix/backend typecheck > file 2>&1` after the eight splits and the key renames: expect only the five known base errors, none in a moved service.
4. Refresh `docs/plans/member-standard-inventory-2026-11.md` tables (`pnpm units:inventory --doc`) and its "what the reading changed" list with what the moves taught (client namespace rule, test-helper names, per-action files); keep the audit section.
5. Maps for the 13 services without one (people, scheduling, safety, development, assistant, commerce, ai, audit, identity, notifications, settings, tenancy, and the unmapped rest): try the map workflow (proposer + reviewer, 4 to 6 at a time); where no second agent is available, draft with `pnpm units:propose-map` and review as the lane lead, labelled in `reviewed`. Not before encore-gen converts them; useful now only to have them ready.
DONE since the check was filed (4 steps, then own tests): unit check root-clean/migrations (`6739f753f`), root `AGENTS.md` rules (`28a2ca966` area), tools page `docs/plans/member-standard-tools.md`, KEY_FIXES taken (`e4bc6e2aa`) and the five keys renamed in webhooks and wearables (`cabcfb810`), own tests: 49 pass, lint and format clean on every file I own.
BLOCKED (not counted): the next kit wave from encore-gen (never the fourteen carve-out services); `academy/facilities` (platform-foundations' kit conversion first); maps for the 13 services without one (need two agents each); the product move window (lead announces).

## CURRENT STATE (resumed 17 Nov ~11:40; the freeze was a misreading, see `PRODUCT-RESTRUCTURE-PLAN.md` line 157 onward: the lanes run until the product code moves are scheduled, then park for that window only)
**Branch** `feat/member-standard-2026-11-17`, nothing pushed, tree clean at the time of writing. **UPDATE (later the same day): ALL TWELVE kit services on this branch are moved** (the nine below plus attendance `e1559d463`, documents `498ef82ef`, front-desk `5042a87c0`); the backend typecheck over ALL TWELVE (re-run after the last three) shows only the 5 known errors, none in a moved service. Unit check: services 303/507 (60%, was 45% at the start), each moved service 9/12 (the rest is `root-clean`, `headers`, `tsdoc`: files that must stay at the root because they declare signature types or are generated, and headers/docs only on moved files). **Maps for attendance, documents and front-desk were reviewed by the lane lead alone** (no second agent was available for those three; defaulted, the `reviewed` field says so). **Maps for further services need two agents each (proposer and reviewer); until agents run again, review them as the lane lead and let the wave tool's proofs be the gate.** encore-gen's branch has two generator commits I have NOT taken (`5946fbd5a` foundations meta, `ac3213bb3` generator reads meta) and no new service conversions; take them when it announces the next wave. **Nine services moved, one proved reversible commit each:** structure `a2dcb2ce2`, wallet `e07f1b78a`, forms `405840399`, onboarding `c533890ee`, webhooks `2869ef111`,
wearables `55786e90a`, verification `4a9b603d1`, ocr `1a0f99f1f`, person-registry `6a03ee004`. Three tool fixes came from running them: moved test helpers keep the names the services lint rule exempts (`ded9880ff`); the wave finds UNEXPORTED request interfaces that Encore namespaces by
directory (`7bca7899b`); never run a wave through a pipe. **Kit services left to move:** attendance (no map), documents and front-desk (stale maps): a map workflow was started for these three; when it finishes run `pnpm units:maps`, commit the maps, then `node tools/scripts/move-wave.mjs <service> > log 2>&1` for each (clean tracked tree needed).
After that: academy/facilities (needs platform-foundations' kit conversion and venue-build's commits first), then every further kit service encore-gen announces (cherry-pick its commits first), then the 13 services without kit or map. A backend typecheck over the nine moves was started (`box-heavy -- pnpm --filter @academorix/backend typecheck > file`): expect only the 5 known errors.
The product restructure (lane `product-boundaries`, branch `chore/product-boundaries-2026-11-17`) will move `services/` into product folders by script later: its dry-run plan exists; I told it what tools and maps I have. Rebase once onto its structure when it lands.

## Boundary crossings of the proposed product map in my area (read from `tools/scripts/data/product-map.json` on `chore/product-boundaries-2026-11-17` at `0f0c33126`; status "proposed, the owner has not answered the final product list")
**Product assigned to each service I moved:** academorix: structure, wallet, onboarding, wearables, attendance; platform: forms, webhooks, verification, ocr; id: person-registry; care: documents; desk: front-desk.
**Crossings that touch them: 48 of 933** (5 split edges). Most are Encore client calls (the wire: file moves do not affect them): tenancy -> documents (5), tenancy -> front-desk (4), front-desk -> commerce / scheduling / people / safety (2 + 2 + 1 + 1), attendance -> people / scheduling (1 + 1), person-registry -> people (2), tenancy -> person-registry (2).
**The ones a file move or a product move can affect:** (a) `care/documents -> academy/people` is a RELATIVE import across services (care to academorix): my engine rewrites such importers, but a product move that puts them in different product folders turns it into a cross-product relative import: replace it by the wire or a contract; (b) `academy/front-desk -> lib` (2 relative imports into `services/lib`): `lib` is the kernel; stays valid if `services/lib` stays; (c) `platform/ocr` and `academy/structure -> packages/academorix/domain` (4 + 2 package imports from the platform and academorix products into the academorix domain package: a product-map decision, not a file-move one); (d) front-desk imports the domain package for desk, care and venue (4 package imports). None of these is mine to change before the move window; the product move script (`product-move.mjs`, dry-run only so far) and its owner decide.

## PER-ACTION SPLIT (encore-gen's M1 taken, M2 done by this lane on top of the moves; 17 Nov)
Taken from encore-gen: `5946fbd5a`, `dbd7d5ed1`, `ac3213bb3`, `45f63d0d1` (M1: reader, printer, codemod). Agreed with encore-gen: it does NOT commit M2 for the eight services I had already moved; I run its codemod on my branch with `--layout modules` (`pnpm units:split <service> > log 2>&1`: gates are `gen-service --check`, `--surface` equal, typed client byte-identical, `guard-queries`; one commit per service).
**Split and committed (per-action files under `src/modules/<module>/actions|queries`):** wallet `174da25bb`, forms `566778d7b`, onboarding `7426bd4f3`, verification `2333fb430`, ocr `36009c118`, person-registry `fbeadd0e6`. **Also split: webhooks `7456efc79` and wearables `92cc95105` (both run before encore-gen's KEY_FIXES commit arrived). ALL EIGHT DONE.** Exact next steps: (1) when encore-gen sends the KEY_FIXES commit id, cherry-pick it, then rename in the already-split action files the keys it corrects (`endpoint.list`, `delivery.list`, `catalog.list`, `wearable_session.list`, `team_load.list`; keys are not hashed, so `gen-service --check` stays 0) as ONE small commit and run `gen-service --all --check`; (2) send encore-gen the eight split ids (wallet `174da25bb`, forms `566778d7b`, onboarding `7426bd4f3`, verification `2333fb430`, ocr `36009c118`, person-registry `fbeadd0e6`, webhooks `7456efc79`, wearables `92cc95105`); (3) the check queue holds my request from 05:45 against the OLD commit `d43e83a33`: when the plan is as complete as it can be, run `lane check-request member-standard` again so the check grades the current tip; (4) nothing else is movable until encore-gen announces more kit services (never the fourteen carve-out services), or the product move window opens.

## WAVE 3 RELEASED (lead's message, 17 Nov): rules for this lane until the product move window
You may run on your own branch; nothing lands on GitHub while the base is red (green-base is fixing it); **no file moves for the product restructure until the lead announces a move window.** **Do NOT convert or edit these fourteen services (the product move splits or carves them):**
`platform/tenancy`, `platform/identity`, `platform/ai`, `platform/notifications`, `money/commerce`, `money/finance`, `comms/marketing`, `academy/attendance`, `academy/front-desk`, `academy/scheduling`, `academy/structure`, `coaching/development`, `coaching/video-analysis`, `care/documents`.
(attendance, front-desk, structure and documents were already moved by this lane before the limit; touch nothing more in them.) Every other service is taken as before: **only after the encore-gen kit reached it.** At release time encore-gen's branch had converted the same twelve kit services as on this branch
(no new conversions; two newer commits of its own, `ac3213bb3` generator meta and `3ff057f58` docs, not needed yet), so nothing is movable until it announces the next wave; facilities still needs platform-foundations' conversion and venue-build's commits.

## (superseded, kept for the record) PARKED block of the first freeze
**Branch:** `feat/member-standard-2026-11-17` (cut from `launch/merged-2026-11-16` at `0eb0f4854`; nothing pushed, nothing deleted). **Last commit before this block:** `2869ef111` (refactor(webhooks): move to src/modules). The tree is clean.
**Finished and committed:** steps 1 to 3 (inventory, unit check, root files for apps and worker); the silent-guard fixes; the whole tool chain (`units:check`, `units:propose-map`, `units:maps`, `units:move`, `units:wave`, `wave-snapshot`);
**four services moved, one reversible commit each, every one proved (gen-service --check, generated surface equal, typed client byte-identical, guard-queries green, backend typecheck shows only the 5 known errors, none in a moved service):**
structure (`a2dcb2ce2`), wallet (`e07f1b78a`), forms (`405840399`), onboarding (`c533890ee`), webhooks (`2869ef111`); 32 reviewed module maps in `docs/plans/member-standard-maps/` (27 ready now, the rest stale because their services moved or the kit rewrote them).
Twelve kit services are on this branch (cherry-picked from encore-gen's branch, tip `c59c623b9` at the time).
**Half-done (nothing in the tree, state is recorded here):** (a) the wave for `coaching/wearables` was interrupted when I stopped its parent shell for the freeze: its output pipe closed, node died before committing, I reset the tree (`git reset --hard`, only that half-move);
the map is committed and unchanged, re-run the wave. (b) the waves for `platform/ocr` and `platform/person-registry` failed cleanly and were reset: the typed client changed and the tool could not find a moved file declaring the types that changed
namespace (`SubmitJobRequest`, `RequestLinkRequest`); those types are probably declared inline in a hand-written endpoint file or via a type alias the declaring-file search misses (`declaringFiles` in `move-wave.mjs` only matches `export interface|type|enum|const NAME`).
(c) `platform/verification` was not started. (d) maps still to write: attendance (kit, never mapped), documents and front-desk (kit, stale), and 13 services without a kit or a map (people, scheduling, safety, development, assistant, commerce, ai, audit, identity, notifications, settings, tenancy, calendar-sync / activity / facilities belong to platform-foundations).
**Rule learned:** never run a wave through a pipe or kill its parent shell: run `node tools/scripts/move-wave.mjs <service>` with its output to a FILE (`> log 2>&1`) so a closed pipe cannot kill it mid-move; if a wave dies, `git status` shows a half-move: reset only that unit's changes after checking every changed path belongs to it.
**Exact next step when the lane resumes:** (1) `git status` must be clean; take any new `encore-gen` commits first (cherry-pick all in order, generator before services; its declaration-format migration M1/M2 changes the declaration files: extend `DECLARATION_PATHS` in `move-engine.mjs` if needed and re-map the converted services). (2) `pnpm units:maps`.
(3) `node tools/scripts/move-wave.mjs coaching/wearables > /tmp/w.log 2>&1` then `platform/verification`; investigate ocr and person-registry by reading what declares `SubmitJobRequest` / `RequestLinkRequest` (extend `declaringFiles` to alias and inline cases, or keep the file at the root by hand in the map). (4) Map and wave the remaining kit services, then
`academy/facilities` after taking venue-build's facilities commits. (5) `box-heavy -- pnpm --filter @academorix/backend typecheck > file` must show only the 5 known errors. (6) Switch the unit check on in `pnpm verify`, then ONE `lane check-request member-standard`. Never push, merge, deploy or delete a branch.
The out-of-git copy under `.claude/worktrees/handover/` is outside this branch and was not touched (it is reset by something outside this lane); this file is the hand-over.

# Hand-over: member-standard (kept in git because `.claude/worktrees/handover/member-standard.md` is reset by something outside this lane)

The file under `.claude/worktrees/handover/` was overwritten with its 04:32 content twice on 17 Nov (about 06:32 and 07:21 UTC; my edits vanished, the folder's
modified time changed at the same moments). Nobody in this lane knows what does it, so this file, committed on `feat/member-standard-2026-11-17`, is the hand-over
that counts. Brief: `.claude/worktrees/MEMBER-STANDARD.md` (original) and `docs/plans/member-standard-2026-11.md` (version 2, this branch).

## START HERE (safe point at 98% of the 5-hour window, 17 Nov; tree clean, branch `feat/member-standard-2026-11-17`, nothing pushed)
**Exact next step:** run `node tools/scripts/move-wave.mjs platform/wallet --dry`, then without `--dry` (about 4 minutes, clean tree required, it resets only its own move and commits one proved commit); then `platform/forms`.
Their maps are ready. Then (re)write the maps of the nine kit services that have none or a stale one (section 9, "Wave 2a"), run the map workflow with 4 to 6 agents at a time (script file in the session directory,
args `{"services":[...]}`), and run their waves. **Do not run a wave for a service without `service.declaration.ts`** (it moves only after the kit reached it). Take every new `encore-gen` commit first (cherry-pick all, in order,
generator before services); after its declaration-format migration (M1, M2) re-map the converted services. At the end: `node tools/scripts/unit-check.mjs` into `pnpm verify`, then ONE `lane check-request member-standard`. Never push, merge or delete a branch.
Before moving `academy/facilities`: take venue-build's facilities commits first (section 9). After each wave: `box-heavy -- pnpm --filter @academorix/backend typecheck` must show only the 5 errors listed in section 4.

## 3. Done and proven (branch `feat/member-standard-2026-11-17`, cut from `launch/merged-2026-11-16` at `0eb0f4854`; nothing pushed)
- **Step 1.** `docs/plans/member-standard-inventory-2026-11.md`, written by `tools/scripts/unit-inventory.mjs` (`pnpm units:inventory`): 45 services, 1970
  endpoints (equals the compiler-based `api:inventory`), 121 topics, 260 subscriptions, 87 cron jobs, 41 databases, 817 test files none in `__tests__`, 783
  cross-service import statements a move must rewrite. Version 2 of the standard: `docs/plans/member-standard-2026-11.md`.
- **Step 2.** `pnpm units:check` (`tools/scripts/unit-check.mjs`, test `pnpm units:check:test`, 5 pass), report-only. Baseline on `0eb0f4854`: services 225/495
  (45%), apps 43/106 (41%), worker 3/7 (43%). It lists `apps/console` as owned by console-revamp and counts `runway.yaml` / `figentra.yaml` without ever editing them.
- **Step 3.** 54 `CHANGELOG.md`; apps' `tsconfig.json` extend one role preset of `tools/typescript-config/` (`tsc --showConfig` byte-identical before and after, re-run
  by me for the 7 apps); `turbo.jsonc` with `tier:*` tags; `AGENTS.md` with `## PII` for docs, mobile, pitch, sites, studio and the worker (rows verbatim from the root
  table); root `AGENTS.md` "Declared differences". After: services 270/495 (55%), apps 77/106 (73%), worker 6/7 (86%).
- **Audit of the tools that read the service layout** (inventory section "Tools that read the service layout"): 61 items, 25 safe, 21 partly break, 15 break. Several
  guards would pass silently after a move (guard-queries finds files by `api*.ts`, field-classes by root `entities.ts`, rls-audit and restore-check by root `db.ts`,
  event-catalogue needs a sibling `domain.ts`, the CI test selection pairs `x.test.ts` with `x.ts`). I verified those claims in the source; the other verdicts are the
  agents' reading.

- **Tools (17 Nov, after the owner's "keep implementing" instruction), commits `a435e482d`, `f9967bf0b`, `c344d5cac`:** the unowned silent guards are content-driven with
  a pinned floor (`guard-queries`: covers `*.action.ts`/`*.query.ts`, floor 63 files, `--report-uncovered` shows it covers only 63 of 483 endpoint-declaring files and 23
  unmarked `orm.em` uses sit in the rest; `rls-audit`, `restore-check`, `structure-inventory`: databases by `new SQLDatabase("name"`, floor 41); the move script
  (`pnpm units:move <domain>/<service>`, whole-file engine, import / re-export / `import()` / `vi.mock` rewriting, headers, stubs, proof that no wire name changed; 18 tests);
  the map proposer (`pnpm units:propose-map`; drafts for all 45 services validate). `platform-foundations` fixed its own tools (commits `b1ac47658`, `c27a80540`, `c77740066`,
  `3ecbbddef`; `anyOf` sorting is left to the build lane).

## 4. In progress (SAFE POINT written at 91% of the 5-hour window, 17 Nov; nothing is running, the tree is clean)
**Owner's decisions of 17 Nov that govern this lane:** keep implementing, never wait for the check lane (queue ONE `lane check-request member-standard` when the whole plan is implemented); every open
decision defaults to my recommendation (section 9); everything is day 1 (go/no-go 20 Nov, Oryx import 23 Nov); encore-gen's option B is chosen and **my service waves are released, in step with
encore-gen: a service moves only after the kit reached it, one reversible commit per service**.
**Kit commits cherry-picked onto this branch (from `feat/encore-gen-pilot-2026-11-16`, as encore-gen asked):** `cded20cfa`, `f83c54210`, `9ef442c1f`, `9150236ca`, `49917b74e`, `7530160a7`. So `academy/structure`,
`platform/wallet`, `platform/forms` carry the kit here. More waves: encore-gen messages me the commit ids; cherry-pick them ALL in order, then run the wave.
**Wave 1 done: `academy/structure`, commit `a2dcb2ce2`** (12 files moved; `gen-service --check` exit 0, generated surface equal, typed client byte-identical, guard-queries green, every import resolves, wire facts identical).
**KEY FINDING (told to encore-gen, who accepted):** `encore gen client` names a type by the DIRECTORY that declares it. A type used in an endpoint signature that leaves the service root changes the typed
client (`types.X`, `services.X` namespaces appear, and a shared name like `actions` could collide across services). So **a file that declares a type used in an endpoint signature stays in the service's
root directory, and so does `entities.ts` (the generator reads `./entities.ts` there) and everything generated.** For structure that kept `entities.ts`, `custom-attributes.ts`, `wire.ts`. The wave tool finds
such files by their effect on the client and retries. Consequence for the whole standard: endpoint-declaring files with inline request/response types cannot move into `actions/` without changing the client, so
for services without the kit the unit standard can move models, events, listeners, services, functions, tests, seeders and headers, NOT the api files; `pnpm units:check` will keep `src-modules` partly red there.
**VERIFIED after wave 1:** `box-heavy -- pnpm --filter @academorix/backend typecheck` (2m48s) reports 5 errors in total, NONE in `academy/structure` and none in a file the wave touched: two in the `encore.dev` package
(`node_http.ts`), one each in `platform/iam/custom-roles.ts`, `platform/support/ops-platform.ts`, `platform/support/operator-console.ts` (untouched files, so they belong to the base's dependency upgrade; not yet compared against
a base run). tsc resolved every import the engine rewrote. Re-run it after each wave and expect the same 5; any error in a service you moved means `git revert` that service's commit.
**Tools done and committed (all lint-clean, 33 small tests pass):** `pnpm units:inventory`, `units:check`, `units:propose-map`, `units:maps`, `units:move` (whole-file engine, specifiers / re-exports / `import()` / `vi.mock` / encore declaration
strings, stubs, string paths, weights, folder-reader warning, wire-facts proof), `units:wave` (kit service only: surface + client proof, adapts the map, commits), `wave-snapshot.mjs`; unowned silent guards content-driven with a floor
(`guard-queries`, `rls-audit`, `restore-check`, `structure-inventory`). platform-foundations fixed its own tools (`b1ac47658`, `c27a80540`, `c77740066`, `3ecbbddef`; `anyOf` sort is the build lane's).
**Module maps: 31 of 32 ready** in `docs/plans/member-standard-maps/` (the 32nd is structure's, stale because it moved). 13 services have no map yet: attendance, people, scheduling, safety, development, assistant, commerce, ai, audit, identity,
notifications, settings, tenancy. The six biggest (commerce, tenancy, assistant, identity, notifications, people) need maps split by sub-folder. Only the 3 kit services can move now.

## 5. Queue, in order (exact next steps)
0. **Taken from encore-gen 17 Nov (later):** `e015fd163` (generator, taken first) then `0f32c2679` onboarding, `de4abd48b` verification, `3db2c6c93` ocr, `743e49ca3` person-registry: cherry-picked cleanly (tip `7b22ef74f`),
`gen-service --all --check` exit 0. **Seven services now carry the kit:** structure (moved, wave 1), wallet, forms, onboarding, verification, ocr, person-registry. Their maps for onboarding, verification, ocr and person-registry are STALE
(the kit rewrote their files: `pnpm units:maps` refuses them); re-run the map workflow for those four, with the kit's rule that generated files, `service.declaration.ts`, `entities.ts`, `wire.ts` and every file declaring a type used in
an endpoint signature stay at the root and hand-written endpoint files named in the declaration (`handWritten`) move whole. encore-gen's next batch, in progress now: platform/webhooks, coaching/wearables, academy/attendance, care/documents,
academy/front-desk (folder `frontdesk`); NOT theirs (platform-foundations): academy/facilities, academy/calendar-sync, platform/activity. New generated root files to keep: `subscriptions.ts`, `cron.ts`, `topics.ts`.
Then run the waves: wallet, forms (maps ready), then the four re-mapped ones.
1. `node tools/scripts/move-wave.mjs platform/wallet` then `platform/forms` (each ~4 minutes, clean tree
required, `--dry` first). The tool needs no flags; if it stops, read its message: it resets only its own move. The first run on structure needed 3 rounds. 2. Ask encore-gen for the next wave's commit ids (it said it would tell me);
cherry-pick all in order; then for each service in that wave: its map exists? (`pnpm units:maps`) else run the map workflow for it (script file in the session dir, args `{"services":[...]}`; proposer + independent reviewer agents,
Sonnet 5.5 high, 4 to 6 at a time) then `move-wave.mjs`. 3. After each wave, tell the lanes in section 9 (venue-build for `academy/facilities`; encore-gen for each service moved; repo-tidy for the files it should now find
at the new paths). 4. When encore-gen has converted every service: regenerate `tests/e2e/api/inventory.json`, then the catalogues, in that order, compare each with `source` stripped. 5. Switch the unit check on in `pnpm verify`
(step 7), declare in the root `AGENTS.md` that api files stay at the service root, then ONE `lane check-request member-standard`. 6. Apps and packages only when their lanes release them.

## 7. What was running when you stopped
Nothing outside this session's own workflows.

## 9. Other lanes, and decisions DEFAULTED to my recommendation (owner's instruction of 17 Nov: never sit blocked; the owner may override any)
**Defaulted:** (1) silent guards fixed first, the unowned ones by this lane, the owned ones not touched but sent the exact fix, and until then every move is proved with this
lane's own content-driven counts; (2) Encore resource files (`db.ts`, `cache.ts`, `orm.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`) stay at the service root,
not `src/config`; (3) no service moves before the generator decision lands; (4) `academy/structure`, `platform/wallet` and `platform/forms` are `encore-gen`'s kit services:
do not move or pick them. Everything else is free, including `platform/onboarding`, `academy/calendar-sync` and `platform/verification`.
**Other lanes:**
- `encore-gen` (session `encore-gen-13`): pilot committed on `feat/encore-gen-pilot-2026-11-16` (HEAD `5619edd60`); kit services `academy/structure` (done), `platform/wallet`,
  `platform/forms`. The kit is plain functions; generated files (GENERATED header, from `service.declaration.ts`, `node tools/scripts/gen-service.mjs <service>`) sit at the
  service root; Encore refuses a non-literal `SQLDatabase` name (tested on 1.58.8). Message it before any other service moves.
- `repo-tidy` (`chore/repo-tidy-2026-11-17`): removes a service's dead files before that service's wave and hands me the list; will not touch console, migrations,
  docs/policies or my root files. Its inputs (`docs/plans/repo-tidy-2026-11-17.md` sections 3 and 7): `academy/structure/wire.api.ts` unused (encore-gen's service), five
  unused `services/package.json` dependencies, stale references in `services/lib/env-config.ts:24`, `env-config.test.ts:32`, `services/lib/seed/portraits.ts:6`, wrong
  fixture paths in the READMEs of people, safety, attendance, scheduling, two diverged copies of the README. Its branch removes `ci/scripts/pre-push.mjs`, which the root
  `AGENTS.md` "Verify" text names (whoever lands it updates that sentence).
- `venue-build` (`feat/venue-build-2026-11-17`, wave A tip `85ce2407b`): the `academy/facilities` venue files are free to move into a `venues` module; it will not edit them until I
  tell it the move landed. **Tell it when `academy/facilities` moved.**
- `console-revamp`: owns `apps/console`; it should take section 4 of the standard and the `vite-app` preset. `kiosk-station.test.mjs` and `settings-module-gate.test.mjs`
  read front-desk and community files by path: those paths stay (or a thin re-export stays) until it moves them.
- `deploy-units`: never edited; `apps/mobile` and `apps/sites` have no `figentra.yaml` yet, shown as `pending`.
- `platform-foundations` and the build lane: owed the exact fixes for the silent guards they own (event-catalogue webhook lookup, field-classes and measure and addon-facts
  discovery, `ci/scripts/encore-affected.mjs` test pairing and its always-run lists, `.github/workflows/infra-platform.yml` path filter, `services/scripts/test-weights.json` keys).
**Owner decisions of 17 Nov, later (no change to my work, recorded so the next session knows):** (1) the declaration surface stays `defineX` (`defineAction`, `defineQuery`, `defineService`) with Stackra file kinds and
field shapes (one action per `<name>.action.ts`, same option names as Stackra `Action({ key, ... })`), so a later move to `extends Action(...)` is a mechanical codemod: that is encore-gen's surface, I only move files. When generated
`<name>.action.ts` files land under `src/modules/*/actions/`, the client rule still holds for the TYPES in their signatures (declared at the service root, or inline), not for where the `api()` wrapper sits; confirm with a
`units:wave` run, which compares the client byte for byte. (2) **Branches are deleted only AFTER the check run has passed** (the owner's "branches OK" is given for that moment); nothing is deleted before it and `repo-tidy` only lists branches.
This lane deletes no branch, tag or worktree.
**encore-gen, 17 Nov (declaration split coming):** the single `service.declaration.ts` will be replaced by one `<name>.action.ts` / `<name>.query.ts` per endpoint plus a service-level file (a spec is being written; it only holds
literals, so by the client rule those files may move). **Until its migration commit exists keep moving converted services with `service.declaration.ts` as it is; after it, my maps apply to the new files** and the generator's own codemod,
not my engine, updates the handler / wire references. When it lands: (a) take the commit(s) first; (b) my engine's declaration support (`from:` / `file:` strings inside a `defineService(` file, `move-engine.mjs` `DECLARATION_PATHS`)
may not match the new files, so extend it or leave those files to the codemod; (c) re-run `pnpm units:maps` and re-map the converted services. The commit id and exact paths are promised by encore-gen.
**Defaulted (build-box update 17 Nov, owner away): the licensed-UI postinstall was NOT run.** The instruction says to run `box-secrets -- mise exec -- pnpm -r --if-present run postinstall` only if the branch pins uniwind 1.7.0. This branch
pins `uniwind-pro@1.9.2` (`pnpm-workspace.yaml` line 199, inherited from `launch/merged-2026-11-16`), and a recursive postinstall also runs `apps/mobile`'s Uniwind installer, which could download another version after the licence quota is used up.
This lane's work (tools, services, docs) needs no licensed UI package, so skipping costs nothing. Whoever lands this branch onto the integration branch (which pins 1.7.0) gets the pin from there.
**encore-gen spec received (17 Nov, `docs/plans/encore-declaration-format-2026-11.md` on its branch, commit `3ff057f58`, sections 1.4, 1.5, 5.2):** per endpoint `actions/<name>.action.ts` / `queries/<name>.query.ts` at the SERVICE ROOT (literals only) plus the
unchanged `service.declaration.ts`; their refs (`handler.file`, `prepare.file`, `typeImports[].from`) are relative to the declaring file. DONE here: my engine rewrites those strings in any file containing `defineService(`, `defineAction(` or
`defineQuery(` (test added). STILL TO DO after their migration commits (M1 reader + codemod, M2 conversion of all converted services; ids promised): take them first; treat `actions/` and `queries/` whole as movable under `src/modules/<m>/`
(map change: move those folders' files, keep wire.ts and any file declaring a signature type at the root); re-map the converted services; run the wave with the same client / surface gate. Until M2 keep moving as before.
**venue-build (17 Nov, later):** it made one more edit to `services/academy/facilities/venues.ts` (the commit after `1a9b9ff13` on `feat/venue-build-2026-11-17`: audit reason helper, the venues list reads live versions only) and will not touch the facilities
venue files again; they are mine to move into the `venues` module. **Before moving `academy/facilities`:** cherry-pick venue-build's facilities commits (up to that one) so the move starts from its latest `venues.ts`, then run `pnpm units:maps` (the
reviewed facilities map may be stale if files were added) and tell venue-build the moment the move lands. Facilities' kit conversion is platform-foundations' (encore-gen said so): wait for it before running the wave.
**Wave 2a of the kit taken (17 Nov):** `54e819d5b` (generator, first) then webhooks `152576123`, wearables `3944c0379`, attendance `a8d99ade7`, documents `5b7422f2f` (also edits `services/lib/contracts.test.ts` to import `../care/documents/wire`), front-desk `346438e14`:
cherry-picked cleanly, branch tip `c59c623b9`, `gen-service --all --check` exit 0. **Twelve services carry the kit:** structure (MOVED), wallet, forms (maps ready), onboarding, verification, ocr, person-registry, webhooks, wearables, attendance, documents,
front-desk. **Maps to (re)write before their waves:** STALE: onboarding, verification, ocr, person-registry, webhooks, wearables, documents, front-desk; NEVER MAPPED: attendance. Wire types stay in `wire.ts` at each root; new generated root files
`cron.ts` / `subscriptions.ts` where declared stay at the root. Not encore-gen's (platform-foundations): facilities, calendar-sync, activity. encore-gen is at its usage limit and does the declaration-format migration (per-action files) next.
**Owed to the owner or another lane (found in step 3):** the root PII row "Support chat transcripts" says Chatwoot but `apps/mobile` wires Intercom (owner decided "Intercom out"
on 15 Nov); no root PII row for apps/web's pay page, certificate pages and form email; `pnpm catalog:check` already fails on the base (`services/package.json`
`encore.dev = ^1.58.8`); `apps/pitch` `typecheck` is only `node --check`.
