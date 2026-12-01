# planner

Planner by Academorix: a plan for a new venue or a change to one, kept as a draft. A plan holds the plot (metres and
bearing), up to three layout options A / B / C, the academy's own assumptions (hours, prices and costs in minor units,
scenario rates) and its evidence of demand (counts only). The pure planning engine (fit checks, rule sets, economics,
demand, advice, pack, to-model) is `@academorix/venue-geometry` `planner/`; this service stores and guards the plans and answers,
on the server only, who may plan.

## Endpoints

| Method and path | What it does | Who |
| --- | --- | --- |
| `GET /planner/can-plan` | whether the caller may plan and may read plans | any signed-in member (answers `false, false` for everyone else) |
| `GET /planner/plans` | the academy's plans, newest first | `planning.view` |
| `GET /planner/plans/:id` | one plan with its options | `planning.view` |
| `POST /planner/plans` | creates a draft | `planning.plan` (owner, admin) |
| `PUT /planner/plans/:id` | changes a draft (optimistic `version`) | `planning.plan` |
| `POST /planner/plans/:id/archive` | archives a plan (idempotent, keeps the row) | `planning.plan` |

Writes carry an `Idempotency-Key`; a stale `version` answers `aborted`. Every output carries the concept line ("A planning
concept to scale. Have a licensed consultant check it before you build.").

## Layout

```
encore.service.ts
src/infra/            database re-export, cache keyspace
src/database/         database, orm, entities, migrations (append-only)
src/modules/planner/  actions/plans.action.ts, functions/ (access, plan-input, text-guard, venue-link, audit-publish,
                      support-recorder), listeners/erasure.listener.ts, __tests__/
src/__tests__/        isolation, migrations, planner, test world
```

## What it never holds

Never a child's name or a family's data. Every document is checked by `plan-input.function.ts` before it is stored and every
word the person writes goes through `text-guard.function.ts`. Audit records ids, versions, field names and counts only.
`AGENTS.md` has the PII table and the rules; tenant erasure deletes every plan and option (`erasure.listener.ts`).
