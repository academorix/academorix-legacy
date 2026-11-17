<!--
Academorix file contract:
Purpose: what the onboarding module of platform/onboarding is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# onboarding

A member's or academy's setup journey runs (personal, academy, arrival) with their drafts, resume position and funnel counts, plus the background 'start with sample data' loads; it records progress only and never writes another service's data.

## What it holds

- actions: 5 files
- queries: 3 files
- events: 1 file
- services: 2 files

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `completeOnboardingStep` | action | `PUT /onboarding/runs/:runId/steps/:stepId/complete` | `member` |
| `finishOnboardingLater` | action | `PUT /onboarding/runs/:runId/finish-later` | `member` |
| `saveOnboardingDraft` | action | `PATCH /onboarding/runs/:runId/draft` | `member` |
| `saveOnboardingPosition` | action | `PUT /onboarding/runs/:runId/position` | `member` |
| `skipOnboardingStep` | action | `PUT /onboarding/runs/:runId/steps/:stepId/skip` | `member` |
| `onboardingAnalytics` | query | `GET /onboarding/analytics` | `member` |
| `onboardingRun` | query | `GET /onboarding/runs/:runId` | `member` |
| `onboardingSample` | query | `GET /onboarding/sample` | `member` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Member's user id                         | `journey_runs` | internal | personal runs are read by their user only                                |

| Step answers (locale, mode, preset, quiet hours, toggles; academy: names of branches / teams, invitee names and emails while a draft) | `journey_runs` | personal | invitee emails sit in the staff step's answers until the step completes; never logged, audited or sent in events |

| Sample load (size, counts, who loaded)   | `sample_loads` | internal | counts only; the sample people are fictional and live in their owners    |
