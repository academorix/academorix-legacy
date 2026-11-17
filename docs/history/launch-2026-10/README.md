# Launch history: October 2026 (v1.0)

Records from the v1.0 launch push, kept as versioned history. They are snapshots: the status
columns show where each item stood when the file was last written, not today. For current work see
`REMAINING-TASKS.md` and Linear.

## Files

- [launch-feedback-2026-10-23.md](launch-feedback-2026-10-23.md): the owner's staging walkthrough
  on 2026-10-23, one row per item (65 items, severity blocker / major / minor). Last edited
  2026-10-24.
- [copy-audit-2026-10-23.md](copy-audit-2026-10-23.md): the console copy audit linked from launch
  feedback #36 (duplicated settings, one term per concept, UK spelling, dead copy).

## Timeline

| Date (UTC) | PR   | Merge      | What landed                                                                                                                                 |
| ---------- | ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-10-23 | #737 | `6d332728` | Integration landing: 24 open PRs through one integration branch (money, tenancy / IAM and more).                                            |
| 2026-10-23 | #741 | `f165367d` | Launch feedback fixes from the 2026-10-23 walkthrough, plus Track B (`build/next`, every `bn/*` branch).                                    |
| 2026-10-24 | #744 | `06fcd0f7` | Finish: remaining feedback, Track B leftovers, e2e fixes (PostHog URL scrubbing, Stripe Connect OAuth return from any academy host).        |
| 2026-10-24 | #749 | `3090e6be` | Main green: tenancy regions test race in `encore test`.                                                                                     |
| 2026-10-24 | #747 | `5d79716b` | Board clear: the remaining Linear issues (batches b1–b8), console bundle budgets back under the limit.                                      |
| 2026-10-24 | #751 | `95b07b07` | Round 3: App Store review seed split into resumable steps, academy-branded emails, in-progress issues.                                      |
| 2026-10-24 | #753 | `4d7517a5` | Deflaked the documents live-publish and files EICAR scan tests (main red after #751).                                                       |
| 2026-10-25 | #755 | `8eac7fbc` | Mobile: blank screens after sign-in on Android (tracking variables, oklch SVG fill, onboarding `SafeAreaView`).                             |
| 2026-10-25 | #756 | open       | Round 4: review seed fits the 512 MiB production instance, plus the last agent-owned in-progress issues (ACA-220, 312, 390, 391, 392, 505). |

Related docs merged in the same window: #750 (AWS hosting runbook) and #752 (hosting region UAE
`me-central-1`).

## What shipped

- Production runs release commit `64301afa` (backend and frontends, deployed 2026-10-24); staging
  ran `f165367d`. Rollout and Worker ids, the rollback plan and the release-day order are in the
  release record.
- The `v1.0.0` tag was not pushed at the time of writing; it waits for the owner's go / no-go.
- Store submission (screenshots, App Store Connect, Play listing, review account) is tracked as
  owner steps in the owner checklist.

## Links

- Release notes and release record: [docs/releases/v1.0.0.md](../../releases/v1.0.0.md)
- Owner checklist after the launch-day sweep: [docs/runbooks/owner-checklist-2026-10-24.md](../../runbooks/owner-checklist-2026-10-24.md)
- AWS hosting (`staging-aws` trial, then prod cutover): the runbook was removed on 2026-11-11 (commit 7a6b1f7e7, #854; recover with `git show 7a6b1f7e7^:docs/runbooks/aws-migration.md`). The decision (UAE `me-central-1`, 2026-10-24) is recorded in `docs/runbooks/owner-decisions-2026-10-18.md` and `REMAINING-TASKS.md` row 6.1
