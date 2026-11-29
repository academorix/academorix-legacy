# infra/policies

Plan checks that run before an apply. Only what exists today is listed; new policy code is a separate change.

| Rule | Where it runs |
| --- | --- |
| Regions: data classes only in the allowed regions (me-central-1 for personal and special data) | `runway.yaml` `regions`, checked by `pnpm academorix check runway` |
| IAM conditions on roles and policies | `pnpm academorix check iam-conditions` |
| Production region guard in the workflows | `packages/academorix/cli/__tests__/ci/prod-region-guard.test.mjs` |
| Required tags and no public buckets | not yet enforced by code: written here so the next policy change starts from the rule |
