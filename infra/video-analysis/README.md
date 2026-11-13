# infra/video-analysis

AWS CDK app for the video analysis GPU worker (ADR 0045; owner steps in
`docs/runbooks/video-worker.md`).

| Stack | What | Deployed by |
| --- | --- | --- |
| `AcademorixVideoCi` (`-c stack=ci`, context from `scripts/ci-context.sh ci <stages>`) | the roles `academorix-video-ci-<stage>` for the listed stages only, trusting `video-worker.yml` on `main` (immutable OIDC subject + `job_workflow_ref`); they assume only the CDK deploy and file-publishing roles of the GPU region. Takes the account's GitHub OIDC provider from the platform stack (creates one natively only if none exists) | the owner, once per account |
| `AcademorixVideoWorker-<stage>` | VPC (public subnets, no NAT, S3 gateway endpoint), AWS Batch (spot then on-demand, 0 → `maxVcpus` each), job definition, ECR repository, weights bucket (SecureBucket + access-log bucket), log group (30 days), submit role for the Encore service | `.github/workflows/video-worker.yml` (production after the shared `approve-production` gate) |

No budget stack: the platform's `AcademorixBudgets` (us-east-1) holds the video worker's budget as the
component `video-worker` (`PLATFORM_BUDGET` in `src/config.ts`; the platform adds `"video-worker"` to
`COMPONENTS` and `"video-worker": 150` to `DEFAULT_COMPONENT_BUDGET_USD`, ADR 0045 §8). No Bedrock
identity either: the platform's `AcademorixBedrockAccess` owns `academorix-bedrock`.

## Same standard as infra/platform (ADR 0044)

- `cdk.json`: the platform's feature flags and the permissions boundary `academorix-cdk-boundary`,
  exactly (a test compares them). The account is bootstrapped by `infra/platform`
  (`docs/runbooks/infra-platform.md` §2), not a plain `cdk bootstrap`: every role carries the
  boundary, is named `Academorix*` / `academorix-*`, and uses inline policies only.
- Same pins: aws-cdk-lib 2.274.0, constructs 10.8.1, aws-cdk 2.1146.1.
- `src/app.ts` builds the app like the platform's `buildApp`: every stack pinned to account
  393764321955 (`-c account=`) and its region, fixed AZ names (synth needs no AWS credentials),
  termination protection.
- Shared building blocks, mirrored (copied, not imported: the platform package isn't a dependency of
  this app and each app deploys on its own): `src/constructs/common.ts` (`tagAll`: `app`,
  `component`, `env`, `managed-by`) and `src/constructs/secure-bucket.ts` (`SecureBucket`,
  `LogBucket`). Keep them in step with the platform's.
- `scripts/ci-context.sh` prints the CDK context one argument per line (`mapfile -t CTX`), as the
  platform's does; `scripts/oidc-subject.sh` (the platform's) prints a job's OIDC claims before every
  role assumption.

## Parameters (`-c name=value`)

| Name | Default | Notes |
| --- | --- | --- |
| `stage` | `staging` | `staging` or `production`; names match `services/coaching/video-analysis/batch-config.ts` |
| `account` | `393764321955` | the KS account every stack is pinned to |
| `region` | `me-central-1` | the GPU region; `eu-west-1` is the fallback (update the service's `VIDEO_GPU_REGION` too) |
| `encoreServiceRoleArn` | required | the IAM role Encore runs video-analysis under (same account) |
| `imageTag` | required | the image tag CI pushed (git sha) |
| `maxVcpus` | `16` | per compute environment (two of them) |
| `instanceTypes` | `g6.xlarge,g6.2xlarge,g5.xlarge` | one GPU each |
| `weightsKey` / `weightsSha256` | the football model | the worker refuses weights with another digest |

## Commands

```bash
pnpm --filter @academorix/infra-video-analysis typecheck
pnpm --filter @academorix/infra-video-analysis test      # template + script tests, no AWS access
pnpm --filter @academorix/infra-video-analysis exec cdk synth AcademorixVideoWorker-staging \
  -c imageTag=dev -c encoreServiceRoleArn=arn:aws:iam::000000000000:role/placeholder
```

`cdk deploy` runs in CI (staging on `main`, production after `approve-production`) or by the owner
for the one-time CI stack. Agents never deploy.

## Dependencies

| Package | Licence |
| --- | --- |
| aws-cdk-lib 2.274.0 | Apache-2.0 |
| constructs 10.8.1 | Apache-2.0 |
| aws-cdk 2.1146.1 (CLI, dev) | Apache-2.0 |
