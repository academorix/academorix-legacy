> Archived 2026-11-17. Snapshot of Linear team ACA on 2026-10-19; replaced by `REMAINING-TASKS.md` and Linear.

# Worklist — v1.1 (2026-10-19)

Verified live in Linear (team ACA, project v1.1): In Review 2 · In Progress 2 · Backlog 4 · Done 7 (15 issues total; the 2026-10-18 sync said In Review 1 — live is 2, ACA-456's PR #577 merged but the issue is still In Review).

Ordered: In Review first, then In Progress, then Backlog; dependencies before dependents.

| # | Issue | Title | State | PR/branch | Owner-only | Size | Depends on |
|---|-------|-------|-------|-----------|------------|------|------------|
| 1 | ACA-482 | 2.37 (follow-up) Re-run api-e2e on main, fix red findings with regression test | In Review | #641 open, ready (+3−8, `test/2-37-attendance-isolation-notfound`) | no | S | none (2.37 Done) |
| 2 | ACA-456 | Mobile app publishing blueprint (reusable Expo store guide) | In Review | #577 merged (+770−0, `docs/mobile-publishing-blueprint`) — issue should move to Done | no | M | none |
| 3 | ACA-211 | 15.12 Mobile staff mode: decisions, push, Check-in Pass, store | In Progress | #261 merged (+282−13, `bl/15-12`); remainder on `run/15.12`, no open PR | yes — `owner: you`: OD-8/OD-11 decisions, App Store Connect demo staff, physical-device checks, `CheckInPassKey` secret value | L est. (needs slicing) | 15.10 (Done); OD-8/OD-11 |
| 4 | ACA-388 | 15.50 Spec 054 wave 2 — desk and money | In Progress | #484, #295 merged (`bl/15-50`); remainder on `run/15.50`, no open PR | no — build work is Claude's; `owner: you` covers the OD-3/OD-5/OD-7 decisions only (recorded 2026-10-18) | L est. (needs slicing) | 15.10 (Done); OD-3/5/7 |
| 5 | ACA-447 | 15.10 (remaining slices) wave-1 screens: Today, Athletes, Incidents, Inbox, Staff Me | Backlog | #293, #525 merged; remainder unlinked | no | M est. | 15.10 (Done) |
| 6 | ACA-217 | 15.18 Spec 058 Phase 1c — apps, notifications, gate | Backlog | none (`run/15.18`) | no | L est. (E.23–E.33; needs slicing) | 15.16, 15.17 (both Done) |
| 7 | ACA-488 | 3.18 (follow-up) Staging smoke per module before turn-on; marketing stays off | Backlog | none | yes — `owner: you`: staging/prod flag flips and smoke runs | M est. (20 modules) | 3.18 slice (Done); 20.19 for usage counts |
| 8 | ACA-489 | 4.31 (follow-up) Set EAS preview Maestro secrets; confirm EAS run on iPad | Backlog | none | yes — `owner: you`: EAS secret values, paid EAS run | S est. (5 secrets + 1 run) | 4.31 (Done, 336058b2) |

Size key: S < 300 changed lines · M < 2,000 · L larger (slice it). "est." = estimated from the REMAINING-TASKS.md row text, no PR to measure. Data verified against live Linear on 2026-10-19 by the coordinator's read-only inspector.
