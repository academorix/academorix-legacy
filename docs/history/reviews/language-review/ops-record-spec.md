# Ops record: who read which language, and when (ACA-1385, LANG-L10)

Draft for review. Prepared by an agent for the CTO. This is a spec for the build lane. No screen, table or endpoint
is built by this draft.

| | |
| --- | --- |
| **Who reviews** | The CTO (design), then the privacy reviewer for the one new personal field (the reader's name). The owner approves the lift rule. |
| **What we need back** | Yes or no on the three decisions at the end. Then the build lane builds it. |
| **By when** | TO SET. ACA-1385 is decided for after the pilot starts and waits on the owner (issue text). |

## The problem

A language is "Beta" until a native reader has read it (ADR 0068, owner 16 Nov). Today that fact is a `beta: true`
line copied into six lists. Nothing records **who** read the language, **when**, **what** they read, or **whether
their corrections were applied**. A lift is a code edit with no trail.

## What the owner asked for

"The Ops screen that records the reader's name and date per language, so Beta can be lifted per language."
Medical, safeguarding, consent and payment wording is read first (issue text).

## Where it goes

Ops > Website. The website service already owns the fifteen site languages and their Beta flags, and its tables are
global, code-enforced and written through the roster capability `website` (`services/platform/website/AGENTS.md`).
A new tab "Languages" sits beside Pages, Structure and Redirects. No new service.

Facts this rests on:

- The fifteen languages: `WEBSITE_LOCALES` (`packages/academorix/api/src/website.ts`), mirrored in
  `services/platform/website/locales.ts` and `apps/operator/src/lib/website/site-languages.ts`. Ops already shows a
  "Beta: a native reader has not read this language yet" note (`apps/operator/src/lib/website/content-parts-strings.ts`).
- Write rules of that service: roster capability `website`, an `Idempotency-Key`, a fresh second factor (step-up),
  and an append-only `website_changes` row holding ids and field names only, never wording.
- The next migration number is 8 (`services/platform/website/migrations/` ends at 7).
- Ops strings for the Website section live in typed per-screen bundles in English and Arabic
  (`apps/operator/src/lib/website/*-strings.ts`), with Russian reading English (ADR 0070 decision 6).

## The record

One row = one reader finished one pack for one language. Append-only: a mistake is corrected by a new row that
points at the old one, never by an edit.

Table `website_language_reads` (global, no tenant, no RLS, like the other `website_*` tables):

| Column | Type | Rules |
| --- | --- | --- |
| id | uuid | UUIDv7 from the service (`newPublicId`) |
| language | text | one of the fifteen ids; not `en` |
| scope | text[] | which wording was read: `app`, `emails`, `deck`, `landing`, `brand-kit`, `films` |
| tiers | int[] | the risk tiers of the sheets they marked (1 = medical, safeguarding, consent; 2 = payment, privacy, security, legal; 3 family; 4 console and help) |
| rows_total | int | rows in the sheets given |
| rows_ok | int | rows marked OK |
| rows_fixed | int | rows marked Fix |
| rows_open | int | Fix rows not yet applied (0 once the corrections PR is merged) |
| sheet_digest | text | SHA-256 of the returned sheet files, so the record points at exactly what was read |
| reader_name | text | 2 to 120 characters. The reader's name. See "Personal data". |
| reader_kind | text | `staff` or `outside` |
| read_on | date | the day the reader finished (the reader's word, not the day it was entered) |
| corrections_ref | text NULL | the PR or commit that applied the fixes |
| note | text NULL | up to 500 characters. No wording from the sheets. |
| supersedes | uuid NULL | the row this one corrects |
| recorded_by | uuid | operator user id |
| recorded_at | timestamptz | server time |

`apply.mjs` prints the numbers for this row (rows, OK, Fix, open, whether every row was marked) so nobody types
counts by hand: `node docs/history/reviews/language-review/apply.mjs <lang> <sheets> --reader "<name>" --date <date>`.

## The screen

Ops > Website > Languages. A list of the fourteen non-English languages in the landing's order (Arabic and Russian first,
then Hindi and Urdu, then the rest), each row showing:

| Column | Content |
| --- | --- |
| Language | its own script and English name |
| State | the word **Read** or **Not read yet** (a word, not colour alone) |
| Read by, on | the reader's name and date of the latest record, else a dash |
| Covers | the tiers and surfaces, for example "Tiers 1 and 2: app, emails" |
| Open fixes | `rows_open` |
| Action | "Record a read" (needs `website`); "Show history" |

"Record a read" is a form: language, scope, tiers, the counts (filled from the printed record), reader name, reader
kind, date, corrections reference, note. Submit asks the operator's second factor. The screen shows the history of
a language below its row: every record, newest first, with superseded ones struck through (and the word "Replaced").
No wording from any sheet is shown or stored here.

Empty state: "No language has been recorded as read yet." with a link to `docs/history/reviews/language-review/README.md`
(TO CONFIRM: where the runbook lives for an operator; Ops links go through the runbook index).

## Endpoints (service `website`)

| Endpoint | Who | Does |
| --- | --- | --- |
| `GET /website/operator/language-reads` | every operator | the list above, with each language's latest record and history |
| `POST /website/operator/language-reads` | `website` capability, `Idempotency-Key`, step-up | adds one record; checks the language id, the date is not in the future, counts add up (`rows_ok + rows_fixed <= rows_total`), `rows_open <= rows_fixed` |
| `POST /website/operator/language-reads/:id/correct` | same | adds a new record with `supersedes = :id` |

Audit: each write adds a `website_changes` row (action `language_read_recorded`) with the language id, the record id and
the counts. Never the reader's name, never wording (rule of the service). It also adds the usual operator-trail line.

Errors: unknown language `website_language_unknown`; `en` or a language that is not in the list the same; a record
for a language without `website` capability answers `website_not_found` (no existence leak).

## How the record lifts Beta

Two phases, so the first can ship without touching the public site.

**Phase 1 (recommended first).** The record only documents. A lift stays one PR that flips `beta` in the lists named in
`README.md` ("Lift Beta"), citing the record. The parity tests keep the lists equal.
A test cannot read Ops data, so the pull request that lifts a language must quote the record id in its description.

**Phase 2 (later).** `beta` is derived: a language is Beta unless its latest non-superseded record covers tiers 1 and 2,
has `rows_open = 0` and every row marked. The public endpoint `GET /website/public/status` (or a new
`/website/public/languages`) answers the flags, and the six code lists become seeds and fallbacks, as the price book did
(ADR 0070 decision 4). This changes what visitors see, so it needs a second operator to approve each lift, like
promotions and prices (`website_second_operator_needed`).

Proposed lift rule (owner decides): a language leaves Beta when its latest record covers tiers 1 and 2, every row is marked,
no Fix is open, and a second operator approves.

## Personal data

- The reader's name is a personal field. It is stored only here, by operators with the capability `website`, and shown
  to every operator who can open Ops > Website (read access is open to every operator in this service).
  **TO CONFIRM (privacy reviewer):** whether the read list should show the name or only "Read on <date> by an outside reader",
  with the name behind the capability.
- When this is built, add a row to the PII table in `AGENTS.md`: "Language-read records (reader name, kind, date, sheet
  digest) | `services/platform/website` `website_language_reads` | operators; name entered with the reader's agreement; kept for as long as the language
  is live; never in analytics or notifications".
- The reader's name never goes into the repo, a sheet or a log. `apply.mjs` prints it to the screen only.

## Tests to build with it

- Isolation: an owner or admin (not an operator) gets `not_found` (`isolation.test.ts` pattern).
- Write needs `website`, an idempotency key and a step-up; a replay with the same key returns the same record.
- Append-only: update and delete of `website_language_reads` raise (the trigger pattern of `website_changes`).
- Counts: `rows_ok + rows_fixed > rows_total` is refused; a future date is refused; `en` is refused.
- Audit row holds ids and counts, never the name.
- Screen: the state word is present with the colour removed; the screen renders in English and Arabic; keyboard reaches the form.
- Parity: the language list here equals `WEBSITE_LOCALES` (the existing `locales.test.ts` pattern).

## Build list (for the build lane; no file here is changed by this draft)

1. `services/platform/website/migrations/8_language_reads.up.sql`: the table, an append-only trigger, an index on (language, recorded_at desc).
2. `services/platform/website/language-reads.ts` (+ rule file and tests), entities and wire types, endpoints added to the operator surface.
3. `packages/academorix/api`: the generated client picks the endpoints up (hooks `useLanguageReads`, `useRecordLanguageRead`).
4. `apps/operator/src/screens/website/languages.tsx`, strings in `apps/operator/src/lib/website/languages-strings.ts` (en and ar; Russian reads English), nav entry.
5. `AGENTS.md` PII row, `services/platform/website/AGENTS.md` and `README.md` notes, runbook line in `docs/runbooks/website-control.md`.

## Decisions needed

1. Is Phase 1 (record only, flags flipped by PR) enough for the first lift? **Recommended: yes.**
2. The lift rule: tiers 1 and 2 fully marked, no open Fix, second operator. **Recommended: yes.**
3. Does the list show the reader's name to every operator, or only to those with `website`? **Recommended: only with `website`.**
