<!--
Academorix file contract:
Purpose: what the data_lifecycle module of comms/community is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# data_lifecycle

What happens without a member asking: the athlete-facts copy and its ordering, photo and Consent Centre consent withdrawal holds, leavers, switch-off purge, stale-live endings, hourly purges (stories, removed media, retention, replays), account erasure, the 15-minute reconcile jobs, and the demo-data endpoints that count and wipe this service's rows.

## What it holds

- actions: 3 files
- functions: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `data-lifecycle` | action |  |  |
| `demo-data` | action |  |  |
| `demo-purge` | action |  |  |

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Athlete facts (name, date of birth, node, team enrolments, photo consent, own login, Consent Centre photo / video / marketing answers) | `athlete_facts` | pii | from `people.athlete-updated` and `safety.consent-changed` (backfill `people.athleteFacts` + `safety.mediaConsents`; both re-read every 15 minutes); the strictest answer wins (`communityMediaConsent`); names shown to staff tagging and to the child's own family only; copied only while the community is on and deleted when the academy's flag is switched off |
