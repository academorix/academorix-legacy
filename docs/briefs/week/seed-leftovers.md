# Brief: seed-leftovers

|             |                        |
| ----------- | ---------------------- |
| Agent       | `build`                |
| Spec / task | docs/plans/glm-week.md |
| Date        | week of 2026-10-05     |

## Goal

The demo seed fills the four tables still empty (`notifications.marketing_consents`, `notifications.provider_configs`, `notifications.provider_credentials`, `studio.board_documents`), the review-academy purge covers the six services it misses (support, marketing, onboarding, settings, presence, studio-sync), and the seed coverage test passes.

## Read first (absolute paths, in this order)

- {{WT}}/AGENTS.md
- {{WT}}/services/lib/seed/coverage.test.ts
- {{WT}}/services/platform/tenancy/demo-world-records.ts
- {{WT}}/services/platform/tenancy/demo-run.ts
- {{WT}}/services/money/commerce/demo-purge.ts
- {{WT}}/services/platform/notifications/sms-config.ts

## Files you may touch

- {{WT}}/services/platform/tenancy/demo-world-records.ts
- {{WT}}/services/platform/tenancy/demo-run.ts
- {{WT}}/services/platform/notifications/
- {{WT}}/services/coaching/studio/
- {{WT}}/services/coaching/studio-sync/
- {{WT}}/services/platform/support/
- {{WT}}/services/comms/marketing/
- {{WT}}/services/platform/onboarding/
- {{WT}}/services/platform/settings/
- {{WT}}/services/platform/presence/
- {{WT}}/services/lib/seed/

## Files you must not touch

- `package.json` dependencies, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/**`, `.agents/**` (except reading your brief), `.mcp.json`, `apps/web/next-env.d.ts`, `apps/mobile/uniwind-types.d.ts`, every file not listed above.

## Steps

1. Read how `services/money/commerce/demo-purge.ts` implements its demo purge and its `purgeReviewTenant` endpoint; implement the same two things (purge-demo + purge-review-tenant, explicit `tenant_id` predicates, slug assertion) in support, marketing, onboarding, settings, presence and studio-sync, and register them in the purge list the same way commerce is registered (find the list with `grep -rn purgeReviewTenant services/platform/tenancy`).
2. In `services/platform/tenancy/demo-world-records.ts`, through each owning service's existing write endpoints: record marketing consent for adult guardians (opt-in for email for 3 households, opt-out for 1); configure one BYO SMS provider config for the Elite academy with sentinel credentials `sentinel-sms-<hex>-never-printed` (it must go through the service's encrypting write path, never a raw insert); create one Studio board with a document for the U10 Boys team.
3. Run the coverage test locally (Verify) and fix until `coverage.empty` is `[]`.
4. Every new step is idempotent: a second run creates nothing new.

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from
`sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind
classes and theme tokens; no secrets in any file, test, log or comment; sentinel values
`sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or
`.secrets*`. One pnpm command at a time. Every tenant query has an explicit `tenant_id` predicate as well as
running inside `withTenant` (Encore's build database role bypasses RLS). No `TODO`, no placeholder text, no
skipped tests: finish every step or report exactly which step failed and why.

## Verify (one at a time, all must exit 0)

cd services && encore gen wrappers && npx tsc --noEmit -p .
open -a OrbStack && sleep 20 && cd services && sed -i '' -E 's/"id":[[:space:]]*"[^"]*"/"id": ""/' encore.app && SEED_COVERAGE=1 encore test ./lib/seed/... ; git checkout encore.app

## Report

Tables filled, services added to the purge list, coverage test output (tables / withRows / empty).
