# Hooks: the remaining domain conversions, prepared for the owner's yes (17 Nov 2026)

Status: prepared, nothing switched on. No hook file, no `hooks.config.json` and no `services/endpoints.json` entry was
changed for this document; it only reads them. Counts are of commit `2f814caa9` (lane `platform-foundations`). The earlier
plan, `docs/plans/hooks-domains-2026-11-16.md`, stays the record of what each converted domain did; this one is the
list to ask the owner from.

Front-end sweep piece 1 (report `frontend-sweep-2026-11-17.md`, section 12) says: convert the hand-written data hooks
domain by domain, 523 hand-written calls in 46 files, and the conversions need the owner's yes. Today the same count
is 392 calls in 44 files (247 in 23 files outside `custom/`, 145 in 21 files in `custom/`), see section 2.

## In one paragraph

Twenty-four hand files already moved to generated hooks, wholly or in part (section 1). Of the 504 hooks still written by hand in 31 files, 378 hooks
in 22 conversion rows could become generated (166 reads and 212 writes), 98 stay hand-written for a stated reason, and
28 are not candidates at all (8 kept on purpose in the leftover files, 20 state or runtime hooks). Almost all the saving is
in the reads: a read is about 8 lines by hand and 2 to 3 once generated, while 170 of the 212 writes are already one line
since another agent moved the per-domain write wrappers onto `useIdempotentWrite` today. ESTIMATE: about 1,070 hand
lines fewer in all, 880 from reads and 190 from the 42 writes that are still written out. The two domains recommended
now carry little of that (about 100 lines) because they are the low-risk ones; the large saving (commerce, safety, community)
sits in the HIGH RISK rows, which is why most rows below say later.

**To ask the owner now: A1 (competition, match, highlights), then D5 (enrollment).** Section 5.

## 1. What is already converted

Twenty-four hand files moved on 17 Nov, under the owner's earlier order to decide by recommendation. The brief calls
them 24 domains. The record (`git log --oneline --grep "hook" -- packages/academorix/api/src/react`, 158 lines in all)
shows them as nine commits, two or three domains each, not one commit per domain. The other 149 lines are not
conversions: 29 are the generator commits of 10 Nov (`(14.4)`), the rest are feature commits, the five `useIdempotentWrite`
commits below and one test commit.

| Commit      | Plan domains (docs/plans/hooks-domains-2026-11-16.md)     | Hand files                                                                                   |
| ----------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `c4a02b38e` | F15a: B1 held invites, B2 workflows                       | `held-invites`, `workflows`                                                                  |
| `2f0d0f6d2` | F15b: B3 files and avatars, B4 policies                   | `files`, `avatars`, `policies`                                                               |
| `564243920` | F15c: B5 video analysis, B6 stories and wearables         | `skills`, `trial-video`, `video`, `stories`, `wearables`                                     |
| `cd91f56e9` | F15d: B7 website, B8 reports, the wearables sessions read | `website`, `reports`, `wearables`                                                            |
| `53ff5c01a` | F15e: C1 development, C2 documents                        | `development`, `documents`                                                                   |
| `6aca63a44` | F15f: C3 facilities, C4 notifications, C5 marketing       | `facilities`, `notifications`, `marketing`                                                   |
| `f2f4dfa46` | F15g: C6 messaging, C7 staff, C8 studio                   | `messaging`, `staff`, `studio`                                                               |
| `c77c3b82a` | F15h: C9 support, C10 theming and onboarding              | `support`, `theming`, `onboarding`                                                           |
| `d259db46b` | F15j: A2 identity leftovers, A4 assistant                 | `assistant`, and the leftovers of `identity`, `trials`, `verification` (3 of the 8 A2 files) |

Reconciliation of the numbers. Twenty plan domains (B1 to B8, C1 to C10, A2, A4) are 27 hand-file changes in these nine
commits; 24 of them are whole files (all but the three A2 leftover files), which is the owner's 24. `hooks.config.json`
went from 32 to 50 domains, `generated/hooks` from 249 to 492 hooks, `services/endpoints.json` from 244 to 487 entries,
and the hand-written hooks from 937 to 723 (513 in 37 files outside `custom/`, 210 in 22 files in `custom/`; the
`custom/` hooks were left hand-written on purpose, each with its reason in the plan).

Not conversions but the same area, today, by another agent: `bc584a5e0` (one `useIdempotentWrite`), `e0a61e162` and
`b52f0ccb6` (two fixes to it), `7f13ff7ba` (eight per-domain write wrappers call it), `2f814caa9` (the optimistic
community and notification writes call it), and `db06b65d5` (two api package tests follow the generated parts).
That agent is still editing `packages/academorix/api/src/react/idempotent-write.ts`, `community.tsx` and
`custom/notifications.tsx`; this document does not touch them, and the community numbers below may move when that
lands.

The proof of every one of the nine is in the plan: `pnpm gen:hooks` then `pnpm gen:hooks:check` current, the api
typecheck clean (0 errors before and after), the same exported names before and after (also through
`src/react/index.tsx`), a strict type-identity listing of every export (negative control failed as expected, scratch
files deleted), `api-compat --base HEAD` zero wire differences, `endpoint-registry` ok.

## 2. How the numbers were made, and the rules behind "would become generated"

Commands (all read-only), run at `2f814caa9`:

- Hand hooks: `grep -cE '^export (function|const) use[A-Z]'` over the files of `packages/academorix/api/src/react`
  (not `generated/`, not tests): 513 in 37 files, plus 210 in the 22 files of `custom/`. 31 of the 37 are the
  candidate files below (504 hooks); the other six hold 9 runtime hooks (`api-context`, `dismissals`, `endpoint-hooks`,
  `idempotent-write`, `page-write`, `tours`).
- Hand calls: `grep -cE 'useQuery\(|useInfiniteQuery\(|useMutation\(|useQueries\('`: 247 in 23 files outside
  `custom/`, 145 in 21 files in `custom/` (the sweep's 523 in 46 files was before the nine commits).
- Generated: 492 hooks in `generated/hooks`; `services/endpoints.json` 487 entries; the action catalogue
  (`docs/api/actions.json`) 1,348 exposed endpoints, 487 with a resource (the plan of 16 Nov said 1,241; stale).
- Importers: a scan of 4,779 files under `apps/` and `packages/` (not `node_modules`, `generated`, dot folders or the
  api `react` folder) for each hook name as a token, tests left out. A file counts once per domain. `apps/sites`,
  `apps/web` and `apps/studio` import none of these hooks; only `console`, `mobile`, `operator` and `oversight` do.
- Classification: one script (kept in the lane's scratch folder, not committed, because this brief commits only
  this file) reads every hook's text, the client route table (`src/http/routes*.ts`, which says which endpoint a client
  method calls), the action catalogue (idempotency, resource, risk, sensitive) and the generated Encore client through
  the generator's own `parseEncoreClient` (the exact parameters of every endpoint). The counts are by these rules, not
  by reading each hook by hand; every domain is re-read when it is prepared for its diff.

A hook is counted **generated as it is (G)** when its signature is what the generator writes (no argument,
`(enabled = true)`, `(q?: Query, enabled = true)`, `(id: X | null | undefined)`, a write with the standard shape). It is
counted **behind a one-line wrapper (W)** when the endpoint is plain but the old argument is a loose id, an optional
positional value or `| null` only: the generated read exists and a wrapper keeps the old signature (as
`useAssistantThreads` did on 17 Nov). It **stays hand-written (H)** when any of these holds:

1. It is not one endpoint: state, a stream, a context, or a client call that fans out over several endpoints (the
   route table says `A + B`) or calls two.
2. The endpoint takes a tenant or scope parameter. The generator refuses `tenantId`, `scope`, `scopeId`, `scopePath`;
   names that only contain "scope" (`branchScopeId`, `organizationScopeId`) pass the validator, but wave E of the plan
   says to wait for the owner's scope rule, so they are held too.
3. A write has no idempotency key in the catalogue (the registry refuses it), a POST only reads, or a read endpoint is
   called as a mutation (runs on press).
4. The hook decides its refresh from the result, writes the answer into the cache, follows a job, or is optimistic
   (the generator only refreshes declared roots).
5. The write keeps `gcTime: 0` (the registry's `sensitive` flag changes reads only; on 17 Nov a write that needs it
   stayed hand-written).

What a domain move changes (the diff, the same shape every time): `services/endpoints.json` gains the listed entries
(`resource`, `invalidates`, `idempotent`, `sensitive`); `hooks.config.json` gains a domain block (names kept through
`name`, `call`, `key`, `gate`, `nullable`, `keepPrevious`, extra roots through `legacyInvalidates`); `pnpm gen:hooks`
writes `generated/hooks/<domain>.ts`, the fixtures and `query-keys.ts`; the hand file re-exports the generated hooks
under the old names (`useXMutation as useX`), keeps one-line wrappers for the W reads and, for the H hooks, becomes
`export * from "./custom/<file>"` with the hooks moved unchanged to `custom/`; `pnpm api:catalogue` fills `resource`
and `invalidates` in `docs/api/actions.json`; `check-query-keys --write` lowers the query-key baseline; one
`<domain>-hooks.test.ts` pins the roots. The literal diff is written when the owner says yes, because it edits the
files this brief must not touch. Behaviour changes to expect, as in the nine commits: a generated read's key is
`[root, name, input]` (still under the old root, so a refresh by root reaches it); a generated write refreshes on
settle, not on success, and refreshes its whole declared roots; a read marked `sensitive` gets `gcTime: 0` and is
never persisted.

Why the writes matter less than they did: the writes of every remaining domain are now one line each
(`useIdempotentWrite(method, { roots })` behind `useCommerceWrite`, `useSafetyWrite`, `useDeskWrite` and the others).
A converted write costs the same one line; what it gains is that its refresh list, key and risk live in the registry
and the catalogue instead of in a hand file.

## 3. The proof, the same for every domain

Run at the end of the workflow by the check lane (the box rule keeps full suites out of the build step); the first two
are light and are written down as each domain is prepared.

1. **Identical names and signatures.** Before the change copy the hand file; after it, a scratch file compares every
   export with a strict type-equality (`Eq<typeof old.x, typeof new.x>`, `<T>() => T extends A ? 1 : 2`), each also
   through `src/react/index.tsx`; a negative control (two different hooks compared) must fail; the scratch files are
   deleted. The exported names are listed before and after and must be the same set. (The other agent's `.eq.ts` and
   `.src-before/` scratch files in the api package today are the same method.)
2. `pnpm gen:hooks` then `pnpm gen:hooks:check`: current.
3. `pnpm --filter @academorix/api typecheck` (0 errors before and after) and `pnpm --filter @academorix/api test`,
   including the new `<domain>-hooks.test.ts` and the existing tests that import the domain's keys
   (`record-ref-loader`, `live`, `community-stream`, `invoice-pdf`, `signup-status`).
4. **Zero wire differences:** `pnpm api:compat --base <commit before> --strict`. It compares the wire inventory
   (`tests/e2e/api/inventory.json`) and `docs/api/actions.json` at the base with the working tree. A hooks
   conversion changes neither a service nor the Encore client, so it must report no finding; the only way to get one
   is a service change made to unlock a hook, and no row below proposes one. Also `pnpm api:registry:check`, then
   `pnpm api:catalogue` and `pnpm api:catalogue:check`.
5. `node ci/scripts/check-query-keys.mjs` with the baseline lowered in the same commit.
6. **The consumers' typechecks:** `pnpm --filter @academorix/console typecheck`, `@academorix/mobile`,
   `@academorix/operator`, `@academorix/oversight`, whichever the row's importer column names.
7. A screens list for the check lane (each row says which), as the plan did for every domain.

## 4. The remaining domains, one row each

Reading the table. "Hand hooks" is `export const use...` in the hand file(s). "Would become generated" is G plus W
(reads / writes). "Stay" is H. "Importing files" is the number of app and package files that mention at least one hook
of the row, tests excluded (console, mobile, operator, oversight). "New registry entries" is the endpoints of the
generated hooks that have no entry in `services/endpoints.json` yet (the registry holds none of these rows' hooks today).
"Lines fewer" is an ESTIMATE: reads (hand lines minus 3 for the config and re-export cost) plus the writes still written
out. Risk: HIGH RISK means money, special-category data, sign-in, consent or permissions.

| #   | Domain (hand file)                                                                                                    | Hand hooks | Would become generated (reads / writes) | Stay | Importing files (c / m / o / ov) | New registry entries | Lines fewer (ESTIMATE) | Risk                                                          | Recommend                                 |
| --- | --------------------------------------------------------------------------------------------------------------------- | ---------: | --------------------------------------: | ---: | -------------------------------- | -------------------: | ---------------------: | ------------------------------------------------------------- | ----------------------------------------- |
| A1  | Competition, match, highlights (`competition`, `match`, `highlights`)                                                 |         28 |                             27 (8 / 19) |    1 | 4 / 8 / 0 / 0                    |                   27 |                     52 | MEDIUM                                                        | **YES, first**                            |
| A2  | Leftovers of eight files (`medical`, `person-links`, `player-card`, `policies`, `search`, `security`, `verification`) |          8 |                                       0 |    8 | 8 / 5 / 0 / 0                    |                    0 |                      0 | HIGH RISK (medical, identity)                                 | NO (decided 17 Nov)                       |
| A3  | Tenancy and scheduling leftovers (`tenancy`, `scheduling`)                                                            |          6 |                                       0 |    6 | 5 / 1 / 0 / 0                    |                    0 |                      0 | HIGH RISK (permissions: scope structure)                      | NO                                        |
| D1  | Finance (`finance`)                                                                                                   |         30 |                            23 (10 / 13) |    7 | 5 / 2 / 0 / 0                    |                   23 |                    107 | HIGH RISK (money, payroll)                                    | LATER, reads first                        |
| D2a | Commerce: invoices, tax, desk payments (`commerce`)                                                                   |         31 |                            26 (11 / 15) |    5 | 23 / 3 / 0 / 0                   |                   26 |                     42 | HIGH RISK (money, ZATCA)                                      | LATER                                     |
| D2b | Commerce: orders, refunds, returns, disputes, cases                                                                   |         29 |                            27 (12 / 15) |    2 | 13 / 9 / 0 / 1                   |                   27 |                     43 | HIGH RISK (money)                                             | LATER                                     |
| D2c | Commerce: wallets, saved methods, plans, discounts                                                                    |         22 |                            22 (10 / 12) |    0 | 5 / 8 / 0 / 0                    |                   22 |                     25 | HIGH RISK (money)                                             | LATER                                     |
| D2d | Commerce: packs, entitlements, pricing, credit rules, session bookings                                                |         37 |                            35 (18 / 17) |    2 | 5 / 6 / 0 / 0                    |                   35 |                     78 | HIGH RISK (money, price versions)                             | LATER                                     |
| D3  | Safety (`safety`)                                                                                                     |         50 |                            49 (25 / 24) |    1 | 11 / 28 / 0 / 0                  |                   49 |                    144 | HIGH RISK (special-category, consent)                         | LATER, safeguarding owner present         |
| D4  | Front desk (`front-desk`)                                                                                             |         29 |                            23 (10 / 13) |    6 | 12 / 11 / 0 / 1                  |                   23 |                     54 | HIGH RISK (money: till, day passes; child pickup)             | LATER                                     |
| D5  | Enrollment (`enrollment`)                                                                                             |         26 |                             24 (9 / 15) |    2 | 6 / 5 / 0 / 0                    |                   24 |                     44 | MEDIUM (child and guardian data; offers can raise an invoice) | **YES, second**                           |
| D6a | Academy admin (`academy-admin`)                                                                                       |         17 |                              14 (5 / 9) |    3 | 10 / 1 / 0 / 0                   |                   14 |                     94 | HIGH RISK (permissions: API keys, domains, reply-to)          | LATER                                     |
| D6b | Sign-up, plan and billing (`signup`)                                                                                  |         20 |                              10 (7 / 3) |   10 | 21 / 3 / 2 / 0                   |                   10 |                     56 | HIGH RISK (sign-in, money)                                    | NO                                        |
| D7  | Community (`community`)                                                                                               |         35 |                            26 (15 / 11) |    9 | 12 / 24 / 0 / 0                  |                   26 |                    168 | HIGH RISK (children's content, moderation, consent)           | LATER, after the other agent's edit lands |
| D8  | Activity (`activity`)                                                                                                 |         14 |                               4 (4 / 0) |   10 | 10 / 1 / 0 / 0                   |                    4 |                     37 | MEDIUM (comments may name a child)                            | NO                                        |
| E1  | Access (`access`)                                                                                                     |          8 |                               4 (1 / 3) |    4 | 3 / 0 / 0 / 0                    |                    4 |                     12 | HIGH RISK (permissions)                                       | NO, waits for the scope rule              |
| E2  | Audit (`audit`)                                                                                                       |          6 |                               3 (2 / 1) |    3 | 7 / 0 / 0 / 0                    |                    3 |                     17 | HIGH RISK (permissions: audit trail)                          | NO, waits for the scope rule              |
| E3  | Settings framework (`settings-fw`)                                                                                    |          5 |                               1 (1 / 0) |    4 | 15 / 10 / 0 / 0                  |                    1 |                      2 | HIGH RISK (permissions: scope-keyed settings)                 | NO                                        |
| E4a | Shared index: sign-in context, tenant, announcements                                                                  |          6 |                               3 (3 / 0) |    3 | 17 / 6 / 0 / 0                   |                    3 |                     13 | HIGH RISK (sign-in: `useMe`, `useTenantContext`)              | NO                                        |
| E4b | Shared index: events, RSVP, teams, attendance                                                                         |         20 |                              10 (3 / 7) |   10 | 24 / 32 / 0 / 0                  |                   10 |                     34 | MEDIUM (live attendance marks)                                | LATER                                     |
| E4c | Shared index: invoices and memberships                                                                                |          5 |                               5 (3 / 2) |    0 | 3 / 4 / 0 / 0                    |                    5 |                     11 | HIGH RISK (money)                                             | LATER, with D2a                           |
| E4d | Shared index: structure, seasons, admin overview                                                                      |         16 |                              11 (6 / 5) |    5 | 17 / 0 / 0 / 0                   |                   11 |                     18 | MEDIUM (structure; scope)                                     | LATER, delete 9 unused first              |
| E4e | Shared index: athletes, guardians, documents, placement, transfers                                                    |         23 |                             21 (2 / 19) |    2 | 11 / 5 / 0 / 0                   |                   21 |                     11 | HIGH RISK (consent, guardian links, ID documents)             | NO                                        |
| X1  | Ops console leftovers (`ops-console`)                                                                                 |          7 |                               4 (1 / 3) |    3 | 0 / 0 / 3 / 0                    |                    4 |                     11 | HIGH RISK (permissions: operator roster, factor reset)        | NO                                        |
| X2  | History import and bulk team edits (`history-import`)                                                                 |          6 |                               6 (0 / 6) |    0 | 4 / 0 / 0 / 0                    |                    6 |                      0 | HIGH RISK for one hook (`useStartAthleteMembership`, money)   | NO                                        |
| N   | Not candidates (`collaboration`, `config`, `live`, `tours-device`)                                                    |         20 |                                       0 |   20 | 37 / 34 / 0 / 0                  |                    0 |                      0 | n/a                                                           | NO (state and runtime)                    |

Totals of the 22 conversion rows (everything but A2 and N): 476 hooks, 378 would become generated (298 as they are,
80 behind a wrapper; 166 reads, 212 writes), 98 stay, 378 registry entries, about 1,070 lines fewer (ESTIMATE). 34 of
those hooks have no importer in `apps` or `packages` (listed in the appendix): delete them in the dead-code piece
rather than convert them.

### A1 Competition, match, highlights (`competition.tsx` 12, `match.tsx` 9, `highlights.tsx` 7)

- Would become generated: 27. Reads 8 (`useLadders`, `useLadder`, `useHighlightQueue` as they are; `useHighlightReview`,
  `useFixtureHighlights`, `useMatchEventLog`, `useMatchLive`, `useMatchReports` behind a one-line wrapper, they take a
  loose id or `undefined`). Writes 19: ten ladder writes, three match-log writes, three report writes, three highlight
  writes.
- Stays: `usePlayHighlight` (the play endpoint takes no idempotency key).
- Registry (27 new): 12 `competition.*` ladder entries in the existing resource `competition`; 5 match-log entries
  (`matchEventLog`, `matchLive`, `syncMatchEvents`, `voidMatchEvent`, `confirmFullTime`) in a new resource `matchLog`,
  invalidating `matchLog`, `matchLive` and `competition` as the hand spec already does; 4 match-report entries of the
  assistant service in a new resource `matchReports`; 6 video-analysis highlight entries in a new resource
  `highlights`. Config: the ladder and match entries join the `competition` domain (its `legacyInvalidates` is already
  the ladder writes' list: events, event, admin, coachToday, family, development, schedule); `highlights` is a new domain.
- One check before the diff: the plan of 16 Nov said `syncMatchEvents` and `voidMatchEvent` have no key; the catalogue now
  says the key is optional. The registry marks them `idempotent` as it did the wearables writes; the hook only adds the
  header, so the wire is unchanged either way.
- Risk: MEDIUM. Scores reach families, so a wrong refresh shows a stale score; match notes are `pii` and stay server side.
  No money, no special-category data.
- Proof extras: console and mobile typechecks; screens: fixtures and results, the match log and live view, ladders, the
  match report review, highlight reels (console 4 files, mobile 8). Keys: `competitionKeys` stays in the hand file.
- Recommend: **YES, first.** Reason: the registry already has the `competition` resource and no money or child data is
  involved; it is the cheapest domain to prove.

### A2 Leftovers (`medical`, `person-links`, `player-card`, `policies`, `search`, `security`, `verification`)

- 8 hooks, all stay, each decided and explained on 17 Nov (F15j in the plan): `useMedicalProfile` (takes an athlete and an
  `{ eventId, reason }` pair, `sensitive`), `useLookupAcademorixId` (rate limited, no key on purpose),
  `useCardPortrait`, `useAthleteAvatarUrl`, `useEntitySearch`, `useRefreshMySecurity` (compositions),
  `useVerifiedBadge` (display only), `useDiscardPolicyDraft` (no key). The classifier flags two of them; both were
  already read and kept.
- Recommend: NO. Reason: decided; nothing new to ask.

### A3 Tenancy and scheduling leftovers (`tenancy.tsx` 2, `scheduling.tsx` 4)

- All six stay: `useSwitchTenant` (resets every academy read, tenant id in the request; the config says so),
  `useSetScopeLevels` (refreshes only when the change was applied, a dry run changes nothing), `useMoveSession` and
  `useCancelSession` (a `scope` of this one or the series), the two previews (POST that only reads, one without a key).
- Risk: HIGH RISK (permissions: the scope structure decides who sees what).
- Recommend: NO. Reason: nothing here can move before the owner's scope rule (wave E).

### D1 Finance (`finance.tsx`, 30 hooks)

- Would become generated: 23. Reads 10 (`useFinanceSetup`, `useExpenses`, `useRecurringExpenses`, `usePayProfiles`,
  `usePayRuns`, `usePayRun`, `useFinanceOverview`, `useStaffFile`, plus `usePayrollPreview` and `useBudgets` behind a
  wrapper); writes 13 (expenses decide and pay, vendors, categories, pay runs prepare, approve and mark paid, pay
  adjustments, staff file entries).
- Stays: `useSaveBudget`, `useSubmitExpense`, `useSaveRecurringExpense`, `useSavePayProfile` (a `branchScopeId` in the input),
  `useRemovePayAdjustment` (the client call fans out), `useExportPayRun` and `useExportLedgerJournal` (follow a job, a read
  called as a mutation).
- Registry (23 new): resource `finance`; every write also refreshes `commerce` (the hand helper does: the wallet page's ledger
  summary reads the same ledger), so `legacyInvalidates: ["commerce"]`. 10 of the endpoints are L3 and 4 are L4 (pay profile,
  paid, export, staff documents and benefits).
- Proof extras: pay run screens end to end (prepare, adjust, approve, export, mark paid) with the money shown in integer
  minor units unchanged; the wallet ledger summary refreshes after an expense is paid; console 5 files, mobile 2.
- Recommend: LATER, reads first. Reason: it moves money and payroll data; the plan says after the family billing engine
  settles. A reads-only pass (10 reads, 49 lines) touches no balance logic.

### D2 Commerce (`commerce.tsx`, 119 hooks, four pull requests)

`commerce.tsx` is the largest file. The plan asks for at least four pull requests; this is the split used above.

- D2a invoices, tax, desk payments (31 hooks): 26 become generated (11 reads, 15 writes), 5 stay (`useInvoicePdf` and
  `useCreditNotePdf` are reads called as mutations, `useCreateMyInvoicePayLink` keeps `gcTime: 0` because its answer is a
  bearer link, `useUpdateZatcaProfile` fans out over two endpoints, `useZatcaSandboxCheck` has no key). 26 new entries, 21
  of them L3. Console 23 files, mobile 3.
- D2b orders, refunds, returns, disputes, cases (29): 27 generated (12 / 15), 2 stay (`useOrderQuote` is a POST that only
  reads, `useCreateOrder` carries a `scopeId`). 27 new entries. Console 13, mobile 9, oversight 1.
- D2c wallets, saved methods, plans, discounts (22): all 22 generated (10 / 12). 22 new entries. Console 5, mobile 8.
  `useAddPaymentMethod`, `useFreezeMembership` and `useAdminWallet` have no importer.
- D2d packs, entitlements, pricing, credit rules, session bookings (37): 35 generated (18 / 17), 2 stay
  (`useGiveExtraAuthorization` carries a `scope`, `useDecideExtras` fans out over two endpoints). 35 new entries; the
  session-booking hooks sit on scheduling endpoints, so their resource is the existing `schedule` or a new
  `sessionBookings` (they refresh the commerce money roots today, which `legacyInvalidates` keeps).
  Console 5, mobile 6.
- Registry for all four: resource `commerce` (money roots as the hand `MONEY_ROOTS` list), `legacyInvalidates` the same
  list; 60 of the endpoints are L3 (21 + 12 + 12 + 15).
- Risk: HIGH RISK (money). A missing refresh shows a wrong balance, price or invoice state; integer minor units and the
  server-side computation do not change (a hook never does arithmetic).
- Proof extras (each of the four): the family wallet and pay screens on mobile, the console invoices, orders, refunds
  and disputes screens, ZATCA preview and onboarding for D2a; the strict type-equality listing is the main guard here
  because 51 of the reads take an id, an optional status or an `opts` bag.
- Recommend: LATER, all four. Reason: money, and the billing day-1 engine is still moving; the reads (51, about 190
  lines) can go first and alone. If the owner says yes: D2d, D2b, D2c, then D2a last (tax law).

### D3 Safety (`safety.tsx`, 50 hooks)

- Would become generated: 49. Reads 25 (15 behind a one-line wrapper, they take `athleteId | null`, an id or a pair of ids),
  writes 24 (pickup people and codes, consent, medical card, incidents, safeguarding cases, credentials, ratio and pickup
  policies, return to play, emergency broadcasts).
- Stays: `useAdminPickupEvents` (a `scopePath` filter).
- Registry (49 new): resource `safety`, except four endpoints of the `medical` service (`medicalCard`, `medicalCardPrompts`,
  `updateMedicalCard`, `postponeMedicalCardPrompt`) that go in the existing resource `medical`; 10 are L3, 2 are L4. Eight of the reads keep `gcTime: 0` by hand
  today and would be marked `sensitive` (`gcTime: 0`, never persisted), ten poll (`refetchInterval`).
- Risk: HIGH RISK (special-category data: medical card, incidents, safeguarding; consent: `useSetConsent`; pickup
  verification). Child safety is never locked by a lapsed plan; no hook may add caching.
- Proof extras: console and mobile screens for the family safety page, the consent centre, pickup people and codes,
  the medical card, incident report and sign-off, safeguarding cases, emergency broadcast (send, acknowledge, close,
  resend), the session tracker and return to play; the console script test `apps/console/scripts/emergency-view.test.mjs`
  reads source text and must stay green; `sensitive` must be set on exactly the endpoints that carry `gcTime: 0` today.
  Console 11 files, mobile 28.
- Recommend: LATER, with the safeguarding owner present. Reason: the `sensitive` flag would make the no-persistence rule one
  flag, which is the best case for converting, but a mistake here hurts a child, so it needs the owner's own yes.

### D4 Front desk (`front-desk.tsx`, 29 hooks)

- Would become generated: 23 (reads 10, writes 13: check-in, visitors, day passes, the till, approvals).
- Stays: `useReceptionBoard` (`branchScopeId`), `useDeskBranch` and `useKioskAutoSignOutMinutes` (state),
  `useStationLookup` (a POST that only reads), `useStationCheckIn` and `useDeskVerifyPickup` (the write keeps `gcTime: 0`
  because its answer names a child and the collector; the generated flag only changes reads).
- Registry (23 new): resource `frontDesk`; writes also refresh `safety`, `coachToday`, `event`, `attendance`, and the money
  roots for day passes and till payments (`admin`, `commerce`, `invoices`, `invoice`, `finance`), through `legacyInvalidates`
  per write. 8 are L3 (the till).
- Risk: HIGH RISK (money: till, day-pass sales, payments; child pickup). Check-in crosses seven services.
- Proof extras: the kiosk and station screens, till open, movement, payment and close, day-pass sale and redeem,
  approvals; `apps/console/scripts/kiosk-station.test.mjs` reads source text and must stay green; `frontDeskKeys` is
  built by two console files (`approvals-view`, `visitors-view`) and stays exported. Console 12, mobile 11, oversight 1.
- Recommend: LATER. Reason: money and pickup in one domain; 6 hooks stay anyway.

### D5 Enrollment (`enrollment.tsx`, 26 hooks)

- Would become generated: 24. Reads 9 (`useAdminLeads`, `useAdminRegistrations`, `useAdminOffers`, `useTrialSessions`,
  `useFamilyEnrollment`, `useRegistrationOptions` as they are; `useAdminLead`, `useAdminRegistration`, `useAdminWaitlist` behind
  a wrapper); writes 15 (leads, trials, registration decisions, waitlist, offers: send, run, withdraw, extend, respond).
  Three reads poll every minute for the offer countdown (`refetchInterval` is supported).
- Stays: `useCreateLead` (`branchScopeId` in the input), `useSubmitPublicRegistration` (the tenant id is in the path of a
  public endpoint with no session; no app imports it, nor `useJoinWaitlist`).
- Registry (24 new, all service `people`): one new resource `enrollment` (or `leads`, `registrations`, `offers`; the hand
  keys all sit under `enrollment`). The writes refresh the ten roots of the hand `ROOTS` list
  (`enrollment`, `admin`, `athlete`, `team`, `myTeams`, `family`, `invoices`, `invoice`, `commerce`, `audit`), so the extra
  nine go through `legacyInvalidates`; an accepted offer can raise an invoice, which is why the money roots are in the list,
  and no money is computed in the hook. 0 are L3 or L4.
- Risk: MEDIUM. Child and guardian personal data (names, dates of birth, contact copies); no money logic; the registration
  path matters to a new academy's families, so a stale offer is visible.
- Proof extras: console screens for the lead board, trials, registrations review (approve, reject), waitlist and
  offers; mobile family enrollment (join waitlist, respond to an offer, registration options); `enrollmentKeys` stays
  exported (no app builds it). Console 6 files, mobile 5.
- Recommend: **YES, second.** Reason: no money logic and no special-category data, the most reads of the safe rows
  (9) and a single service.

### D6a Academy admin (`academy-admin.tsx`, 17 hooks)

- Would become generated: 14 (5 reads, 9 writes: sandbox, API keys revoke and rotate, custom domains, workspace slug,
  the athlete data export).
- Stays: `useCreateApiKey` (a `scopePath`), `useSendReplyToCode` and `useConfirmReplyTo` (write the answer into the cache).
- Registry (14 new): resources `sandbox`, `apiKeys`, `customDomains`, `replyTo`; the key endpoints are `sensitive` (the
  answer holds a secret) and L3.
- Risk: HIGH RISK (permissions: API keys; the sandbox copy to live overwrites settings).
- Recommend: LATER. Reason: secrets and domains; 66 of the 94 lines saved come from writes still written out in full,
  the least valuable part to move.

### D6b Sign-up, plan and billing (`signup.tsx`, 20 hooks)

- Would become generated: 10 (7 reads: availability, slug, regions, plan, billing, readiness; 3 writes); 10 stay
  (`useRegisterAccount`, `useResendVerification`, `useRequestPasswordReset`, `useResetPassword`, `useAcademyBillingPortal`
  have no key, `useSignupStatus` is a POST that only reads, `useVerifyAccount` is Better Auth's link, `useGoLive`,
  `useChooseAcademyPlan`, `useSubscribeAcademyPlan` write the answer into the cache).
- Risk: HIGH RISK (sign-in: these calls run before a session exists; money: plan and top-ups).
- Recommend: NO. Reason: the plan already says it probably stays hand-written; a broken hook blocks new academies.

### D7 Community (`community.tsx`, 35 hooks)

- Would become generated: 26. Reads 15 (three behind a wrapper), writes 11 (post update and delete, clip upload request,
  comments, block, report, moderation decisions, rules acceptance, end live session, external publish).
- Stays: `useCommunityStream` and `useSetReaction` (state, optimistic), `useCommunityFeed`, `useCommunityTaggable`,
  `useCreatePost`, `useSetFollow`, `useStartLiveSession` (a `scopePath`), `useViewStory` and `useLivePreflight` (no key).
- Registry (26 new): resource `community`; 4 reads keep `gcTime: 0` by hand (moderation queue, external check, oversight
  reads) and would be `sensitive`; 4 poll; 2 endpoints are L4.
- Risk: HIGH RISK. Children use it; posts, live streams and child-safety takedowns; `useAcceptCommunityRules` is
  consent. The service's own rule: never put a person's or child's name in a list, and never log or audit one.
- Proof extras: community screens on mobile (feed, clips, comments, live) and the console moderation queue; the api
  test `community-stream.test.ts`; `communityKeys` is built by one mobile file (`clip-player.tsx`) and stays exported.
  Console 12 files, mobile 24.
- Recommend: LATER. Reason: the other agent is changing `community.tsx` right now (`2f814caa9` and what follows); redo these
  counts after it lands, and do it with the child-safety owner present.

### D8 Activity (`activity.tsx`, 14 hooks)

- Would become generated: 4 reads behind a wrapper (`useRecordByDisplayId`, `useRecordQrTokens`, `useRecordActivity`
  (the infinite thread), `useActivityMentionable`); 10 stay: the six writes decide their refresh from the result (the thread of the
  record they changed), `useRecordRef`, `useLoadRecordRefs`, `useActivityMentionable`, `useResolveRecord`
  and `useAppActivityPing` are state or composition.
- Risk: MEDIUM (a comment body may name a child or a parent; record QR tokens are bearer links).
- Recommend: NO. Reason: four reads for a domain whose writes cannot move; not worth a yes.

### E1 to E4 Waiting for the scope rule (`access`, `audit`, `settings-fw`, `index`)

These are wave E of the plan ("do not start"). The rows show what would move once the rule exists; none is
recommended now.

- E1 Access (8): 4 generated (`useCustomRoles`, `useCreateCustomRole`, `useUpdateCustomRole`, `useChangeAccessGrant`);
  `useAccessGrants` and `useGiveAccessGrant` carry a scope, `useRevokeAccessGrant` and `useDeleteCustomRole` have no key.
  HIGH RISK (permissions). Console 3 files.
- E2 Audit (6): 3 generated (`useAuditSummary`, `useRecordHistory`, `useRevealAuditEvent`); `useAuditLog` and
  `useAuditLogPages` carry a `scopePath`, `useVerifyAuditChain` has no key. Console 7.
- E3 Settings framework (5): 1 generated (`useSettingsScopes`); four are scope-keyed. Console 15, mobile 10.
- E4 The shared index (70 hooks, five mixed domains; console 58 files and mobile 42 by the plan's count): E4a sign-in
  context (3 of 6: `useMe`, `useTenantContext`, `useAnnouncements`; every screen depends on them), E4b events, RSVP,
  teams, attendance (10 of 20; seven stay because the client call fans out over several endpoints), E4c invoices and
  memberships (all 5; belongs with D2a), E4d structure and seasons (11 of 16; the write hooks that take a scope stay,
  and 9 of the 16 have no importer: delete them first), E4e athletes, guardians, documents, placement, transfers (21 of
  23, but 19 are one-line writes and only 2 are reads; HIGH RISK: `useSetConsents`, guardian links, ID documents).
  `queryKeys` of the index is built by four app files and stays exported.
- Recommend: NO for E1, E2, E3, E4a, E4e (permissions, sign-in or consent, and little saved). LATER for E4b, E4c (with
  D2a) and E4d (after the unused hooks are deleted and the scope rule exists).

### X1 Ops console leftovers (`ops-console.tsx`, 7 hooks) and X2 History import (`history-import.tsx`, 6 hooks)

- X1: 4 would become generated (`useInviteOperator`, `useResetOperatorFactor`, `useMarkAcademyLive`,
  `useOperatorAcademyInvites`); `useIssueAcademyInvite`, `useRevokeAcademyInvite` and `useReleaseFoundingOfferPlace` have no key.
  Operator app only (3 files); two of the four have no importer. HIGH RISK (operator roster, second-factor reset).
  Recommend NO: nothing to gain, and it is the sign-in of the Ops console.
- X2: 6 writes through `usePageWrite`, each already one line. HIGH RISK for `useStartAthleteMembership` (starts a membership
  and can raise the first invoice). Recommend NO: it saves no lines, and the money hook belongs with commerce.

## 5. The short list to send the owner

Ask in this order. Each is its own commit, proved as in section 3, with no service change.

1. **A1 Competition, match, highlights: yes?** 27 hooks (8 reads, 19 writes), 27 registry entries, console 4 and mobile
   8 files, MEDIUM risk, about 50 lines fewer. Cheapest to prove; the registry already has the `competition` resource.
2. **D5 Enrollment: yes?** 24 hooks (9 reads, 15 writes), 24 registry entries, console 6 and mobile 5 files, MEDIUM risk
   (child and guardian data, no money logic), about 45 lines fewer.

Not now, each with the condition under which the owner could say yes later:

- D3 Safety and D7 Community (the two biggest line savings, about 310 together): HIGH RISK, with the safeguarding and
  child-safety owner present; D7 only after the other agent's `community.tsx` change has landed.
- D1 Finance and D2 Commerce (about 300 lines): HIGH RISK money; after the family billing engine settles, reads first,
  one commerce pull request at a time in the order D2d, D2b, D2c, D2a.
- D4 Front desk, D6a Academy admin, E4b, E4d: later, one at a time.
- Say no to, or leave alone: A2, A3, D6b, D8, E1, E2, E3, E4a, E4e, X1, X2 and the not-candidates (sign-in, permissions,
  consent, or too little saved).

## 6. What this document does not claim

- The counts are by rule (section 2), not by reading all 504 hooks; a domain's own diff recounts it. The importer counts
  are by name: a hook with a common name in an app that is not this hook would be counted.
- The line savings are an ESTIMATE (8 lines by hand against 3 after, per read).
- "Zero wire differences" is by construction (no service or client change proposed); it is proved by the `api:compat` run
  at the end, not by anything run here. Nothing was run here except reads: no test, no typecheck, no generator, no
  `oxfmt` write other than formatting this file.
- Another agent's uncommitted work was not read or changed: `idempotent-write.ts`, `community.tsx`,
  `custom/notifications.tsx`.
- The owner's "24 domains, each its own commit" is 24 hand files in nine commits (section 1).

## Appendix: the hooks of each row

For each row: the hooks generated as they are, the hooks that need a one-line wrapper, the hooks that stay (with the reason),
the registry entries it would add (`service.exportName`, as in `services/endpoints.json`), and the hooks nothing imports.
This is the list from which each domain's diff is written.

**A1 Competition, match and highlights**

- Generated as they are (22): `useLadders`, `useLadder`, `useCreateLadder`, `useUpdateLadder`, `useArchiveLadder`, `useAddLadderPlayer`, `useRemoveLadderPlayer`, `useReorderLadder`, `useChallengeLadderPlayer`, `useEnterLadderResult`, `useForfeitLadderChallenge`, `useWithdrawLadderChallenge`, `useHighlightQueue`, `useCutMatchHighlights`, `useApproveHighlight`, `useRejectHighlight`, `useSyncMatchEvents`, `useVoidMatchEvent`, `useConfirmFullTime`, `useGenerateMatchReports`, `useApproveMatchReport`, `useDiscardMatchReport`
- Behind a one-line wrapper (5): `useHighlightReview`, `useFixtureHighlights`, `useMatchEventLog`, `useMatchLive`, `useMatchReports`
- Stay hand-written (1): `usePlayHighlight` (no idempotency key on the server)
- Registry entries (27): `competition.ladders`, `competition.ladder`, `competition.createLadder`, `competition.updateLadder`, `competition.archiveLadder`, `competition.addLadderPlayer`, `competition.removeLadderPlayer`, `competition.reorderLadder`, `competition.challengeLadderPlayer`, `competition.enterLadderResult`, `competition.forfeitLadderChallenge`, `competition.withdrawLadderChallenge`, `video-analysis.highlightQueue`, `video-analysis.highlightReview`, `video-analysis.fixtureHighlightReels`, `video-analysis.cutMatchHighlights`, `video-analysis.approveHighlight`, `video-analysis.rejectHighlight`, `competition.matchEventLog`, `competition.matchLive`, `competition.syncMatchEvents`, `competition.voidMatchEvent`, `competition.confirmFullTime`, `assistant.matchReports`, `assistant.generateMatchReports`, `assistant.approveMatchReport`, `assistant.discardMatchReport`
- No importer in apps or packages (3): `useUpdateLadder`, `useReorderLadder`, `useCutMatchHighlights`

**A2 leftovers (kept)** (8 hooks, all stay): `useMedicalProfile`, `useLookupAcademorixId`, `useCardPortrait`, `useAthleteAvatarUrl`, `useDiscardPolicyDraft`, `useEntitySearch`, `useRefreshMySecurity`, `useVerifiedBadge`

**A3 Tenancy and scheduling leftovers**

- Generated as they are (0): none
- Behind a one-line wrapper (0): none
- Stay hand-written (6): `useSessionMovePreview` (a POST that only reads), `useSessionDraftPreview` (a POST that only reads), `useMoveSession` (a tenant or scope id in the input, which the session decides), `useCancelSession` (a tenant or scope id in the input, which the session decides), `useSwitchTenant` (a tenant or scope id in the input, which the session decides), `useSetScopeLevels` (the hook decides the refresh from the result or input)
- Registry entries (0): none
- No importer in apps or packages (4): `useSessionMovePreview`, `useSessionDraftPreview`, `useMoveSession`, `useCancelSession`

**D1 Finance**

- Generated as they are (21): `useFinanceSetup`, `useExpenses`, `useRecurringExpenses`, `usePayProfiles`, `usePayRuns`, `usePayRun`, `useFinanceOverview`, `useDecideExpenses`, `usePayExpenses`, `useSaveVendor`, `useSaveExpenseCategory`, `usePreparePayRun`, `useAddPayAdjustment`, `useApprovePayRun`, `useMarkPayRunPaid`, `useStaffFile`, `useSaveStaffDocument`, `useSaveStaffExperience`, `useSaveStaffBenefit`, `useSaveStaffAchievement`, `useArchiveStaffFileEntry`
- Behind a one-line wrapper (2): `usePayrollPreview`, `useBudgets`
- Stay hand-written (7): `useSaveBudget` (a tenant or scope id in the input, which the session decides), `useExportLedgerJournal` (a read called as a mutation, run on press), `useSubmitExpense` (a tenant or scope id in the input, which the session decides), `useSaveRecurringExpense` (a tenant or scope id in the input, which the session decides), `useSavePayProfile` (a tenant or scope id in the input, which the session decides), `useRemovePayAdjustment` (the client call fans out over several endpoints), `useExportPayRun` (puts the answer into the cache or follows a job)
- Registry entries (23): `finance.financeSetup`, `finance.expenses`, `finance.recurringExpenses`, `finance.payProfiles`, `finance.payrollPreview`, `finance.payRuns`, `finance.payRun`, `finance.financeOverview`, `finance.budgets`, `finance.decideExpenses`, `finance.payExpenses`, `finance.saveVendor`, `finance.saveCategory`, `finance.preparePayRun`, `finance.adjustPayRun`, `finance.approvePayRun`, `finance.markPayRunPaid`, `finance.staffFile`, `finance.saveStaffDocument`, `finance.saveStaffExperience`, `finance.saveStaffBenefit`, `finance.saveStaffAchievement`, `finance.archiveStaffFileEntry`
- No importer in apps or packages (1): `useBudgets`

**D2a Invoices, tax and desk payments**

- Generated as they are (19): `useAdminLedgerSummary`, `useCommerceSettings`, `useCreditForecast`, `useInvoicingSettings`, `useIssueInvoice`, `useImportOpeningBalances`, `useRecordInvoicePayment`, `useVoidInvoices`, `useRemindInvoices`, `useRecordDeskPayment`, `useCreateInvoicePaymentLink`, `useSetEntityVatStatus`, `useResolveFinanceAlert`, `useReverseInvoicePayment`, `useCreditInvoiceBalance`, `useExportTaxDocuments`, `useUpdateCommerceSettings`, `useSetFxRate`, `useOnboardZatca`
- Behind a one-line wrapper (7): `useFxRates`, `useZatcaPreview`, `useVatStatus`, `useFinanceAlerts`, `useInvoicePayments`, `useDeferredRevenue`, `useZatcaSubmissions`
- Stay hand-written (5): `useInvoicePdf` (a read called as a mutation, run on press), `useCreditNotePdf` (a read called as a mutation, run on press), `useCreateMyInvoicePayLink` (the write keeps gcTime 0), `useUpdateZatcaProfile` (the client call fans out over several endpoints), `useZatcaSandboxCheck` (no idempotency key on the server)
- Registry entries (26): `commerce.adminLedgerSummary`, `commerce.commerceSettings`, `commerce.creditForecast`, `commerce.fxRates`, `commerce.invoicingSettings`, `commerce.zatcaPreview`, `commerce.vatStatus`, `commerce.financeAlerts`, `commerce.invoicePaymentsList`, `commerce.issueOneOffInvoice`, `commerce.importOpeningBalances`, `commerce.recordInvoicePayment`, `commerce.voidInvoices`, `commerce.remindInvoices`, `frontdesk.takeTillPayment`, `commerce.createInvoicePaymentLink`, `tenancy.setEntityVatStatus`, `commerce.resolveFinanceAlert`, `commerce.reverseInvoicePayment`, `commerce.creditInvoiceBalanceEndpoint`, `commerce.exportTaxDocuments`, `commerce.updateCommerceSettings`, `commerce.setFxRate`, `commerce.deferredRevenueSummary`, `commerce.onboardZatca`, `commerce.zatcaSubmissions`
- No importer in apps or packages (1): `useZatcaSubmissions`

**D2b Orders, refunds, returns, disputes and cases**

- Generated as they are (22): `useMyCases`, `useRequestRefund`, `useRequestReturn`, `useOpenCase`, `useReplyToCase`, `useAdminOrders`, `useAdminProducts`, `useAdminPayers`, `useAdminDisputes`, `useAdminCases`, `useAdminAssignees`, `useTransitionOrders`, `useIssueRefund`, `useMarkRefundPaidOut`, `useDecideRefunds`, `useAdvanceReturns`, `useAddDisputeEvidence`, `useSubmitDisputeEvidence`, `useAcceptDisputes`, `useCreateCase`, `useUpdateCase`, `useAssignCases`
- Behind a one-line wrapper (5): `useMyOrders`, `useOrder`, `useResolutionCase`, `useAdminRefunds`, `useAdminReturns`
- Stay hand-written (2): `useOrderQuote` (a POST that only reads), `useCreateOrder` (a tenant or scope id in the input, which the session decides)
- Registry entries (27): `commerce.myOrders`, `commerce.order`, `commerce.myCases`, `commerce.resolutionCase`, `commerce.requestRefund`, `commerce.requestReturn`, `commerce.openCase`, `commerce.replyToCase`, `commerce.adminOrders`, `commerce.adminProducts`, `commerce.adminPayers`, `commerce.adminRefunds`, `commerce.adminReturns`, `commerce.adminDisputes`, `commerce.adminCases`, `commerce.adminAssignees`, `commerce.transitionOrders`, `commerce.issueRefund`, `commerce.markRefundPaidOutEndpoint`, `commerce.decideRefunds`, `commerce.advanceReturns`, `commerce.addDisputeEvidence`, `commerce.submitDisputeEvidence`, `commerce.acceptDisputes`, `commerce.createCase`, `commerce.updateCase`, `commerce.assignCases`
- No importer in apps or packages (0): none

**D2c Wallets, saved methods, plans and discounts**

- Generated as they are (18): `useWallet`, `useSavedPaymentMethods`, `useAddPaymentMethod`, `useSetDefaultPaymentMethod`, `useSetAutopay`, `useRemovePaymentMethod`, `usePayWithSplit`, `useCreateCardSetup`, `useFreezeMembership`, `useAdminWallets`, `useAdminDiscounts`, `useAdminPaymentPlans`, `useAdminDunning`, `useAdjustWallet`, `useUpsertDiscount`, `useSetDiscountsActive`, `useCreatePaymentPlan`, `useCancelPaymentPlans`
- Behind a one-line wrapper (4): `useAdminWalletActivity`, `useAdminWallet`, `useMembershipPauseSuggestion`, `useMembershipRecommendation`
- Stay hand-written (0): none
- Registry entries (22): `commerce.wallet`, `commerce.savedPaymentMethods`, `commerce.addPaymentMethod`, `commerce.setDefaultPaymentMethod`, `commerce.setAutopay`, `commerce.removePaymentMethod`, `commerce.payWithSplit`, `commerce.createCardSetup`, `commerce.freezeMembership`, `commerce.adminWallets`, `commerce.adminWalletActivity`, `commerce.adminWallet`, `commerce.adminDiscounts`, `commerce.adminPaymentPlans`, `commerce.adminDunning`, `commerce.membershipPauseSuggestion`, `commerce.membershipRecommendation`, `commerce.adjustWallet`, `commerce.upsertDiscount`, `commerce.setDiscountsActive`, `commerce.createPaymentPlan`, `commerce.cancelPaymentPlans`
- No importer in apps or packages (3): `useAddPaymentMethod`, `useFreezeMembership`, `useAdminWallet`

**D2d Packs, entitlements, pricing, credit rules and session bookings**

- Generated as they are (23): `useMyEntitlements`, `useSessionFillForecast`, `useBookSession`, `useCancelSessionBooking`, `useJoinSessionWaitlist`, `useLeaveSessionWaitlist`, `usePackCatalogue`, `useMyExtras`, `useBuyPack`, `useRevokeExtraAuthorization`, `usePublishPriceVersion`, `useArchivePriceVersion`, `useCreatePaygRate`, `useArchivePaygRate`, `usePublishCreditRule`, `useArchiveCreditRule`, `usePublishPolicyVersion`, `useArchivePolicyVersion`, `useEntitlementPlayers`, `useAdjustEntitlement`, `useGrantEntitlementException`, `useStaffExtras`, `useResolveEntitlementExceptions`
- Behind a one-line wrapper (12): `usePaymentQuote`, `useSessionBookings`, `useSessionBookingQuote`, `useSessionWaitlist`, `useSessionReport`, `useExtraAuthorizations`, `usePricingOffers`, `usePriceVersions`, `useCreditRules`, `useBookingPolicyVersions`, `usePlayerEntitlements`, `useEntitlementExceptions`
- Stay hand-written (2): `useGiveExtraAuthorization` (a tenant or scope id in the input, which the session decides), `useDecideExtras` (the client call fans out over several endpoints)
- Registry entries (35): `commerce.myEntitlements`, `commerce.paymentQuote`, `scheduling.sessionBookings`, `scheduling.sessionBookingQuote`, `scheduling.sessionWaitlist`, `commerce.sessionReport`, `scheduling.sessionFillForecast`, `scheduling.bookSession`, `scheduling.cancelSessionBooking`, `scheduling.joinSessionWaitlist`, `scheduling.leaveSessionWaitlist`, `commerce.packCatalogue`, `commerce.myExtras`, `commerce.listExtraAuthorizations`, `commerce.buyPack`, `commerce.revokeExtraAuthorization`, `commerce.listPricingOffers`, `commerce.listPriceVersions`, `commerce.listCreditRules`, `commerce.listPolicyVersions`, `commerce.publishPriceVersion`, `commerce.archivePriceVersion`, `commerce.createPaygRate`, `commerce.archivePaygRate`, `commerce.publishCreditRule`, `commerce.archiveCreditRule`, `commerce.publishPolicyVersion`, `commerce.archivePolicyVersion`, `commerce.listEntitlementPlayers`, `commerce.playerEntitlements`, `commerce.adjustEntitlement`, `commerce.grantException`, `commerce.listExtras`, `commerce.listEntitlementExceptions`, `commerce.resolveEntitlementExceptions`
- No importer in apps or packages (1): `useRevokeExtraAuthorization`

**D3 Safety**

- Generated as they are (34): `useFamilySafety`, `useMyEmergencyAlerts`, `useSafeguardingCases`, `useCredentialBoard`, `useSafetySettings`, `useConsentReport`, `useAdminAccessLog`, `useAdminIncidents`, `useEmergencyCandidates`, `useEmergencyBroadcasts`, `useSavePickupPerson`, `useRevokePickupPerson`, `useIssuePickupCode`, `useCancelPickupCode`, `useSetConsent`, `useUpdateMedicalCard`, `usePostponeMedicalCardPrompt`, `useSignOffIncident`, `useAcknowledgeEmergency`, `useAdvanceSession`, `useVerifyPickup`, `useReportIncident`, `useAdvanceRtp`, `useRaiseConcern`, `useUpdateSafeguardingCase`, `useSaveCredential`, `useSaveRatioRules`, `useSavePickupPolicy`, `useSaveAutonomyPolicy`, `useRecordRtpClearance`, `useSendEmergencyBroadcast`, `useCloseEmergencyBroadcast`, `useResendEmergencyBroadcast`, `useDiscardEmergencyBroadcast`
- Behind a one-line wrapper (15): `usePickupOverview`, `useSessionTracker`, `useConsentCenter`, `useAccessLog`, `useMedicalCard`, `useMedicalCardPrompts`, `usePickupPersonPhoto`, `useIncidents`, `useIncident`, `useIncidentAttachmentUrl`, `useSessionSafety`, `useSafetyAthleteName`, `useEmergencyBroadcast`, `useSafeguardingCase`, `useCaseEvidenceUrl`
- Stay hand-written (1): `useAdminPickupEvents` (a tenant or scope id in the input, which the session decides)
- Registry entries (49): `safety.familySafety`, `safety.pickupOverview`, `safety.sessionTracker`, `safety.consentCenter`, `safety.accessLog`, `medical.medicalCard`, `medical.medicalCardPrompts`, `safety.pickupPersonPhoto`, `safety.incidents`, `safety.incident`, `safety.incidentAttachmentUrl`, `safety.myEmergencyAlerts`, `safety.sessionSafety`, `safety.safetyAthleteName`, `safety.emergencyBroadcast`, `safety.safeguardingCases`, `safety.safeguardingCase`, `safety.caseEvidenceUrl`, `safety.credentialBoard`, `safety.safetySettings`, `safety.consentReport`, `safety.adminAccessLog`, `safety.adminIncidents`, `safety.emergencyCandidates`, `safety.emergencyBroadcasts`, `safety.savePickupPerson`, `safety.revokePickupPerson`, `safety.issuePickupCode`, `safety.cancelPickupCode`, `safety.setConsent`, `medical.updateMedicalCard`, `medical.postponeMedicalCardPrompt`, `safety.signOffIncident`, `safety.acknowledgeEmergency`, `safety.advanceSession`, `safety.verifyPickup`, `safety.reportIncident`, `safety.advanceRtp`, `safety.raiseConcern`, `safety.updateSafeguardingCase`, `safety.saveCredential`, `safety.saveRatioRules`, `safety.savePickupPolicy`, `safety.saveAutonomyPolicy`, `safety.recordRtpClearance`, `safety.sendEmergencyBroadcast`, `safety.closeEmergencyBroadcast`, `safety.resendEmergencyBroadcast`, `safety.discardEmergencyBroadcast`
- No importer in apps or packages (0): none

**D4 Front desk**

- Generated as they are (16): `useStationBoard`, `useTillState`, `useCheckInGates`, `useDeskCheckIn`, `useGateCheckIn`, `useCheckInVisitor`, `useCheckOutVisitor`, `useAssignVisitorEscort`, `useSellDayPass`, `useRedeemDayPass`, `useOpenTill`, `useRecordTillMovement`, `useTakeTillPayment`, `useCloseTill`, `useReviewTill`, `useDecideApprovals`
- Behind a one-line wrapper (7): `useWalkInLookup`, `useVisitorLog`, `useDayPassVenues`, `useDayPasses`, `useApprovals`, `useTillDay`, `useTillReceipt`
- Stay hand-written (6): `useReceptionBoard` (a tenant or scope id in the input, which the session decides), `useDeskBranch` (state, stream or composition, not one endpoint), `useKioskAutoSignOutMinutes` (state, stream or composition, not one endpoint), `useStationLookup` (a POST that only reads), `useStationCheckIn` (the write keeps gcTime 0), `useDeskVerifyPickup` (the write keeps gcTime 0)
- Registry entries (23): `frontdesk.walkInLookupEndpoint`, `frontdesk.stationBoard`, `frontdesk.visitorLog`, `frontdesk.dayPassVenues`, `frontdesk.dayPasses`, `frontdesk.approvals`, `frontdesk.tillState`, `frontdesk.tillDay`, `frontdesk.tillReceipt`, `attendance.listGates`, `frontdesk.deskCheckIn`, `attendance.checkIn`, `frontdesk.checkInVisitor`, `frontdesk.checkOutVisitor`, `frontdesk.assignVisitorEscort`, `frontdesk.sellDayPass`, `frontdesk.redeemDayPass`, `frontdesk.openTill`, `frontdesk.recordTillMovement`, `frontdesk.takeTillPayment`, `frontdesk.closeTill`, `frontdesk.reviewTill`, `frontdesk.decideApprovals`
- No importer in apps or packages (0): none

**D5 Enrollment**

- Generated as they are (21): `useAdminLeads`, `useTrialSessions`, `useAdminRegistrations`, `useAdminOffers`, `useFamilyEnrollment`, `useRegistrationOptions`, `useUpdateLead`, `useMoveLead`, `useLogLeadActivity`, `useMessageLeads`, `useBookTrial`, `useRecordTrial`, `useSubmitRegistration`, `useDecideRegistration`, `useJoinWaitlist`, `useRemoveFromWaitlist`, `useSendOffer`, `useRunWaitlist`, `useWithdrawOffer`, `useExtendOffer`, `useRespondOffer`
- Behind a one-line wrapper (3): `useAdminLead`, `useAdminRegistration`, `useAdminWaitlist`
- Stay hand-written (2): `useCreateLead` (a tenant or scope id in the input, which the session decides), `useSubmitPublicRegistration` (a tenant or scope id in the input, which the session decides)
- Registry entries (24): `people.leadBoard`, `people.getLead`, `people.trialSessions`, `people.listRegistrations`, `people.getRegistration`, `people.waitlistBoard`, `people.listOffers`, `people.familyEnrollment`, `people.registrationOptions`, `people.updateLead`, `people.moveLead`, `people.logLeadActivity`, `people.messageLeads`, `people.bookTrial`, `people.recordTrial`, `people.submitRegistration`, `people.decideRegistration`, `people.joinWaitlist`, `people.removeFromWaitlist`, `people.sendOffer`, `people.runWaitlist`, `people.withdrawOffer`, `people.extendOffer`, `people.respondOffer`
- No importer in apps or packages (2): `useSubmitPublicRegistration`, `useJoinWaitlist`

**D6a Academy admin**

- Generated as they are (12): `useSandbox`, `useCreateSandbox`, `useCopySandboxToLive`, `useApiKeys`, `useRevokeApiKey`, `useRotateApiKey`, `useCustomDomains`, `useAddCustomDomain`, `useVerifyCustomDomain`, `useRemoveCustomDomain`, `useChangeWorkspaceSlug`, `useAthleteDataExport`
- Behind a one-line wrapper (2): `useDomainConnectOffer`, `useReplyToVerification`
- Stay hand-written (3): `useCreateApiKey` (a tenant or scope id in the input, which the session decides), `useSendReplyToCode` (puts the answer into the cache or follows a job), `useConfirmReplyTo` (puts the answer into the cache or follows a job)
- Registry entries (14): `tenancy.sandboxStatus`, `tenancy.createSandbox`, `tenancy.copySandboxToLive`, `identity.listApiKeys`, `identity.revokeApiKey`, `identity.rotateApiKey`, `tenancy.customDomains`, `tenancy.domainConnectOffer`, `tenancy.addCustomDomain`, `tenancy.verifyCustomDomain`, `tenancy.removeCustomDomain`, `tenancy.replyToVerification`, `tenancy.changeWorkspaceSlug`, `people.athleteDataExport`
- No importer in apps or packages (0): none

**D6b Sign-up, plan and billing**

- Generated as they are (8): `useSignupAvailability`, `useSignupDataRegions`, `useCreateAcademy`, `useAcademyPlan`, `useReadiness`, `useAcademyBilling`, `useBuyAiTopUp`, `useBuyVideoTopUp`
- Behind a one-line wrapper (2): `useSignupOutbox`, `useWorkspaceSlugAvailability`
- Stay hand-written (10): `useRegisterAccount` (no idempotency key on the server), `useResendVerification` (no idempotency key on the server), `useRequestPasswordReset` (no idempotency key on the server), `useResetPassword` (no idempotency key on the server), `useSignupStatus` (a POST that only reads), `useVerifyAccount` (the client call fans out over several endpoints), `useGoLive` (puts the answer into the cache or follows a job), `useChooseAcademyPlan` (puts the answer into the cache or follows a job), `useSubscribeAcademyPlan` (puts the answer into the cache or follows a job), `useAcademyBillingPortal` (no idempotency key on the server)
- Registry entries (10): `identity.signupAvailability`, `identity.signupOutbox`, `tenancy.workspaceSlugAvailability`, `tenancy.signupDataRegions`, `tenancy.createAcademy`, `tenancy.academyPlan`, `tenancy.getReadiness`, `tenancy.academyBilling`, `tenancy.buyAiTopUp`, `tenancy.buyVideoTopUp`
- No importer in apps or packages (1): `useVerifyAccount`

**D7 Community**

- Generated as they are (23): `useCommunityHome`, `useCommunityReadiness`, `useCommunityPost`, `useCommunityStories`, `useCommunityFollows`, `useCommunityBlocks`, `useModerationQueue`, `useCommunityExternalStatus`, `useCommunityExternalPublications`, `usePublishPostExternal`, `useCommunityOversightPost`, `useLiveSessions`, `useLiveSession`, `useUpdatePost`, `useDeletePost`, `useRequestClipUpload`, `useAddComment`, `useDeleteComment`, `useSetBlock`, `useAcceptCommunityRules`, `useReportContent`, `useDecideModeration`, `useEndLiveSession`
- Behind a one-line wrapper (3): `useCommunityComments`, `useCommunityExternalCheck`, `useCommunityOversight`
- Stay hand-written (9): `useCommunityStream` (state, stream or composition, not one endpoint), `useCommunityFeed` (a tenant or scope id in the input, which the session decides), `useCommunityTaggable` (a tenant or scope id in the input, which the session decides), `useCreatePost` (a tenant or scope id in the input, which the session decides), `useSetReaction` (state, stream or composition, not one endpoint), `useSetFollow` (a tenant or scope id in the input, which the session decides), `useStartLiveSession` (a tenant or scope id in the input, which the session decides), `useViewStory` (no idempotency key on the server), `useLivePreflight` (no idempotency key on the server)
- Registry entries (26): `community.communityHome`, `community.communityReadiness`, `community.communityPost`, `community.communityStories`, `community.communityComments`, `community.communityFollows`, `community.communityBlocks`, `community.moderationQueue`, `community.communityExternalStatus`, `community.communityExternalCheck`, `community.communityExternalPublications`, `community.publishPostExternal`, `community.communityOversight`, `community.communityOversightPost`, `community.liveSessions`, `community.liveSession`, `community.updatePost`, `community.deletePost`, `community.requestClipUpload`, `community.addComment`, `community.deleteComment`, `community.setBlock`, `community.acceptRules`, `community.reportContent`, `community.decideModeration`, `community.endLiveSession`
- No importer in apps or packages (2): `useCommunityStream`, `useRequestClipUpload`

**D8 Activity**

- Generated as they are (0): none
- Behind a one-line wrapper (4): `useRecordByDisplayId`, `useRecordQrTokens`, `useRecordActivity`, `useActivityMentionable`
- Stay hand-written (10): `useRecordRef` (state, stream or composition, not one endpoint), `useLoadRecordRefs` (state, stream or composition, not one endpoint), `useResolveRecord` (calls two endpoints), `useIssueRecordQr` (the hook decides the refresh from the result or input), `useRevokeRecordQr` (the hook decides the refresh from the result or input), `useAddActivityComment` (the hook decides the refresh from the result or input), `useEditActivityComment` (the hook decides the refresh from the result or input), `useSetActivityCommentState` (the hook decides the refresh from the result or input), `useSetActivityReaction` (the hook decides the refresh from the result or input), `useAppActivityPing` (no idempotency key on the server)
- Registry entries (4): `activity.resolveRecordRef`, `activity.recordQrTokens`, `activity.recordActivity`, `activity.mentionable`
- No importer in apps or packages (0): none

**E1 Access**

- Generated as they are (4): `useChangeAccessGrant`, `useCustomRoles`, `useCreateCustomRole`, `useUpdateCustomRole`
- Behind a one-line wrapper (0): none
- Stay hand-written (4): `useAccessGrants` (a tenant or scope id in the input, which the session decides), `useGiveAccessGrant` (a tenant or scope id in the input, which the session decides), `useRevokeAccessGrant` (no idempotency key on the server), `useDeleteCustomRole` (no idempotency key on the server)
- Registry entries (4): `iam.updateGrant`, `iam.listCustomRoles`, `iam.createCustomRole`, `iam.updateCustomRole`
- No importer in apps or packages (0): none

**E2 Audit**

- Generated as they are (2): `useAuditSummary`, `useRevealAuditEvent`
- Behind a one-line wrapper (1): `useRecordHistory`
- Stay hand-written (3): `useAuditLog` (a tenant or scope id in the input, which the session decides), `useAuditLogPages` (a tenant or scope id in the input, which the session decides), `useVerifyAuditChain` (no idempotency key on the server)
- Registry entries (3): `audit.auditSummary`, `audit.recordHistory`, `audit.revealAuditEvent`
- No importer in apps or packages (0): none

**E3 Settings framework**

- Generated as they are (1): `useSettingsScopes`
- Behind a one-line wrapper (0): none
- Stay hand-written (4): `useEffectiveSettings` (a tenant or scope id in the input, which the session decides), `useSettingHistory` (a tenant or scope id in the input, which the session decides), `useSaveSetting` (a tenant or scope id in the input, which the session decides), `useResetSetting` (a tenant or scope id in the input, which the session decides)
- Registry entries (1): `settings.scopes`
- No importer in apps or packages (0): none

**E4a Sign-in context, tenant and announcements**

- Generated as they are (3): `useMe`, `useTenantContext`, `useAnnouncements`
- Behind a one-line wrapper (0): none
- Stay hand-written (3): `useDemoAccounts` (no single endpoint behind it), `useMarkAnnouncementRead` (no idempotency key on the server), `useReportAnnouncementsSeen` (state, stream or composition, not one endpoint)
- Registry entries (3): `identity.me`, `tenancy.tenantContext`, `notifications.announcements`
- No importer in apps or packages (1): `useMarkAnnouncementRead`

**E4b Events, RSVP, teams and attendance**

- Generated as they are (7): `useRespondRsvp`, `useChaseRsvps`, `useSaveAttendance`, `useRejectAttendance`, `useLockAttendance`, `useCorrectAttendanceMark`, `useMarkAttendance`
- Behind a one-line wrapper (3): `useEvents`, `useAttendance`, `useAdminRolloverPreview`
- Stay hand-written (10): `useEvent` (the client call fans out over several endpoints), `useCoachToday` (the client call fans out over several endpoints), `useMyTeams` (the client call fans out over several endpoints), `useTeam` (the client call fans out over several endpoints), `useFamily` (the client call fans out over several endpoints), `useCancelEvent` (the client call fans out over several endpoints), `useUpdateAttributes` (state, stream or composition, not one endpoint), `useAdminTeams` (the client call fans out over several endpoints), `useAdminEvents` (no single endpoint behind it), `useAdminEligibilityPreview` (a POST that only reads)
- Registry entries (10): `scheduling.events`, `attendance.attendance`, `scheduling.respondRsvp`, `scheduling.chaseRsvps`, `attendance.saveAttendance`, `attendance.rejectAttendance`, `attendance.lockAttendance`, `attendance.correctMark`, `attendance.markAthlete`, `tenancy.adminRolloverPreview`
- No importer in apps or packages (1): `useAdminRolloverPreview`

**E4c Invoices and memberships (money)**

- Generated as they are (2): `usePayInvoice`, `useUpdateMembership`
- Behind a one-line wrapper (3): `useInvoices`, `useInvoice`, `useAdminInvoices`
- Stay hand-written (0): none
- Registry entries (5): `commerce.familyInvoices`, `commerce.familyInvoice`, `commerce.payWithSplit`, `commerce.payerUpdateMembership`, `commerce.adminInvoices`
- No importer in apps or packages (1): `usePayInvoice`

**E4d Structure, seasons and admin overview**

- Generated as they are (10): `useAdminStaff`, `useAdminStructure`, `useAdminSeasons`, `useAdminSports`, `useUpdateSeasonStatus`, `useUpsertAgeRule`, `useRolloverSeason`, `useSetSportEnabled`, `useSetSportTerminology`, `useAdminPlans`
- Behind a one-line wrapper (1): `useAdminSeason`
- Stay hand-written (5): `useAdminOverview` (no single endpoint behind it), `useCreateSeason` (a tenant or scope id in the input, which the session decides), `useUpsertRegistrationWindow` (a tenant or scope id in the input, which the session decides), `useUpsertBranch` (a tenant or scope id in the input, which the session decides), `useApplyOnboardingStructure` (a tenant or scope id in the input, which the session decides)
- Registry entries (11): `tenancy.adminStaff`, `tenancy.adminStructure`, `tenancy.adminSeasons`, `tenancy.adminSeason`, `tenancy.adminSports`, `tenancy.updateSeasonStatus`, `tenancy.upsertAgeRule`, `tenancy.rolloverSeason`, `tenancy.setSportEnabled`, `tenancy.setSportTerminology`, `commerce.membershipPlans`
- No importer in apps or packages (9): `useAdminOverview`, `useAdminSeason`, `useCreateSeason`, `useUpdateSeasonStatus`, `useUpsertRegistrationWindow`, `useUpsertAgeRule`, `useRolloverSeason`, `useSetSportTerminology`, `useUpsertBranch`

**E4e Athletes, guardians, documents, placement, transfers**

- Generated as they are (20): `useAdminTransfers`, `useSaveAthleteAvatar`, `useImportGuardians`, `useUpsertGuardianLink`, `useSuspendGuardianLink`, `useReactivateGuardianLink`, `useRemoveGuardianLink`, `useSetConsents`, `useSetGuardianPreferences`, `useAddDocument`, `useUpdateDocument`, `useVerifyDocument`, `useArchiveDocument`, `useDeleteDocument`, `useEnrollAthlete`, `useSetEnrollmentCustomAttributes`, `useEndEnrollment`, `useRequestTransfer`, `useDecideTransfer`, `useCompleteTransfer`
- Behind a one-line wrapper (1): `useAdminTransferPreview`
- Stay hand-written (2): `useAdminAthleteInfinite` (a tenant or scope id in the input, which the session decides), `useAdminHouseholds` (a tenant or scope id in the input, which the session decides)
- Registry entries (21): `people.listTransfers`, `people.transferPreview`, `people.saveAthleteAvatar`, `people.importGuardians`, `people.upsertGuardianLink`, `people.suspendGuardianLink`, `people.reactivateGuardianLink`, `people.removeGuardianLink`, `people.setConsents`, `people.setGuardianPreferences`, `people.addDocument`, `people.updateDocument`, `people.verifyDocument`, `people.archiveDocument`, `people.deleteDocument`, `people.enrollAthlete`, `people.setEnrollmentCustomAttributes`, `people.endEnrollment`, `people.requestTransfer`, `people.decideTransfer`, `people.completeTransfer`
- No importer in apps or packages (1): `useAdminTransfers`

**N Not candidates** (20 hooks, all stay): `useRealtime`, `useLiveBoardsEnabled`, `usePresenceRoom`, `useAgentPresence`, `useLiveDoc`, `useSiteCoeditEnabled`, `useSiteLiveDoc`, `useConfigEnv`, `useBootstrapConfig`, `useMyConfig`, `useRefreshMemberConfig`, `useLoadedMemberConfig`, `usePriceDisplay`, `useFlag`, `useConfigForeground`, `useLiveInvalidation`, `useDeviceTours`, `useMarkStorySeen`, `useResetTours`, `useSetToursAutoplay`

**X1 Ops console leftovers**

- Generated as they are (4): `useInviteOperator`, `useResetOperatorFactor`, `useOperatorAcademyInvites`, `useMarkAcademyLive`
- Behind a one-line wrapper (0): none
- Stay hand-written (3): `useIssueAcademyInvite` (no idempotency key on the server), `useRevokeAcademyInvite` (no idempotency key on the server), `useReleaseFoundingOfferPlace` (no idempotency key on the server)
- Registry entries (4): `support.inviteOperator`, `support.resetOperatorFactor`, `support.operatorAcademyInvites`, `support.markAcademyLive`
- No importer in apps or packages (2): `useInviteOperator`, `useResetOperatorFactor`

**X2 History import and bulk team edits**

- Generated as they are (6): `useImportSessionHistory`, `useImportAttendanceHistory`, `useSendHeldFamilyInvites`, `useSetTeamsSeason`, `useBulkEditTeams`, `useStartAthleteMembership`
- Behind a one-line wrapper (0): none
- Stay hand-written (0): none
- Registry entries (6): `scheduling.importSessionHistory`, `attendance.importAttendanceHistory`, `people.sendHeldFamilyInvites`, `tenancy.setTeamsSeason`, `tenancy.bulkEditTeams`, `commerce.startAthleteMembership`
- No importer in apps or packages (1): `useStartAthleteMembership`
