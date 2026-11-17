<!--
Academorix file contract:
Purpose: what the ai module of coaching/studio is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# ai

Studio AI: board change proposals and session drafts asked of Academorix AI, with the consent-aware facts sent to the model and the checks on what comes back; nothing is stored.

## What it holds

- functions: 2 files

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Studio AI prompt: element ids, kinds, roles, positions, token labels + the coach's instruction | memory only (`ai.ts` → `ai.generate`) | pii | redacted and metered by platform/ai, never stored; no notes, athlete ids or medical status are sent; the proposal is a preview — nothing is saved until the coach applies and saves |

| Session draft prompt: sport, age group, athlete count, consented athletes' goal titles, last three plans' block titles + minutes, the coach's focus | memory only (`session-draft.ts` → `ai.generate`) | pii | AI-consented athletes only; no names, ids, notes, medical or safeguarding words; nothing stored, the drafts live in the coach's editor until kept |
