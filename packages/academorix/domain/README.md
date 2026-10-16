# @academorix/domain

The pure business rules shared by the apps and the backend: ids, sports, tenancy and scope types (the
Academorix scope preset), people, schedule and seasons, athletes and drafts, belts, billing and
commerce (amounts, ledger, memberships, refunds, tax), competitions and standings, development (goals,
norms, pathways, performance tests), enrollment, front desk, finance, facilities, documents, messaging,
medical, safety, marketing, onboarding, reports, the identity-verification (KYC + KYB) contract and the
player card. It has no I/O and no database
access, so each rule can be tested without a service running.

## Public surface

The root `@academorix/domain` re-exports every module. Each group is a folder under `src/`:

| Group                                         | Examples                                                       |
| --------------------------------------------- | -------------------------------------------------------------- |
| Core                                          | `ids`, `sports`, `tenancy`, `scopes`, `global-id`              |
| People and structure                          | `people`, `athletes`, `athlete-drafts`, `structure`, `seasons` |
| Operations                                    | `schedule`, `scheduling`, `enrollment`, `front-desk`, `facilities` |
| Commerce                                      | `billing`, `commerce/*`, `finance`, `academy-plans`            |
| Development and competition                   | `development/*`, `competition/*`, `belts`, `card-*`, `player-card` |
| Care and communication                        | `medical`, `safety`, `messaging`, `documents`, `notifications` |
| Product                                       | `marketing`, `onboarding`, `walkthroughs`, `assistant`, `reports` |
| Trust                                         | `identity-verification` (KYC + KYB contract, ADR 0014)         |

## Test

```bash
pnpm --filter @academorix/domain test
```

`boundary.test.ts` checks that the domain stays free of service and app imports.
