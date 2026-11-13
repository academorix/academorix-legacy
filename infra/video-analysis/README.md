# infra/video-analysis

AWS CDK app for the video analysis GPU worker (ADR 0043; owner steps in
`docs/runbooks/video-worker.md`).

| Stack | What | Deployed by |
| --- | --- | --- |
| `AcademorixVideoCi` (`-c stack=ci -c stages=<stage>[,<stage>] -c githubOidcProviderArn=<arn>`) | the roles `academorix-video-ci-<stage>` for the listed stages only, trusting `video-worker.yml` on `main` (immutable OIDC subject + `job_workflow_ref`); they assume only the CDK deploy and file-publishing roles. Takes the account's GitHub OIDC provider from the platform stack (creates one natively only if none exists) | the owner, once per account |
| `AcademorixVideoWorker-<stage>` | VPC (public subnets, no NAT, S3 gateway endpoint), AWS Batch (spot then on-demand, 0 → `maxVcpus`), job definition, ECR repository, weights bucket, log group (30 days), submit role for the Encore service | `.github/workflows/video-worker.yml` |
| `AcademorixVideoBudget-<stage>` | the AWS Budget (alerts at 50 / 80 / 100%), in us-east-1 because `AWS::Budgets::Budget` isn't in me-central-1's CloudFormation | `.github/workflows/video-worker.yml`, with the worker stack |

## Account rules (platform bootstrap)

The account is bootstrapped by `infra/platform` (PR #887, `docs/runbooks/infra-platform.md` §2), not by
a plain `cdk bootstrap`. Every role must carry the permissions boundary `academorix-cdk-boundary`
(`cdk.json` → `@aws-cdk/core:permissionsBoundary`), be named `Academorix*` / `academorix-*`, and use
inline policies only (no customer-managed policy, IAM user or secret). `test/stacks.test.ts` checks all
three on every stack.

## Parameters (`-c name=value`)

| Name | Default | Notes |
| --- | --- | --- |
| `stage` | `staging` | `staging` or `production`; names match `services/coaching/video-analysis/batch-config.ts` |
| `region` | `me-central-1` | the GPU region; `eu-west-1` is the fallback (update the service's `VIDEO_GPU_REGION` too) |
| `encoreServiceRoleArn` | required | the IAM role Encore runs video-analysis under (same account) |
| `imageTag` | required | the image tag CI pushed (git sha) |
| `budgetEmail` | required | never committed; CI passes `BUDGET_ALERT_EMAIL` |
| `budgetUsd` | `150` | monthly alert amount |
| `maxVcpus` | `16` | per compute environment |
| `instanceTypes` | `g6.xlarge,g6.2xlarge,g5.xlarge` | one GPU each |
| `weightsKey` / `weightsSha256` | the football model | the worker refuses weights with another digest |

## Commands

```bash
pnpm --filter @academorix/infra-video-analysis typecheck
pnpm --filter @academorix/infra-video-analysis test      # template assertions, no AWS access
pnpm --filter @academorix/infra-video-analysis exec cdk synth AcademorixVideoWorker-staging \
  -c imageTag=dev -c encoreServiceRoleArn=arn:aws:iam::000000000000:role/placeholder \
  -c budgetEmail=alerts@example.invalid
```

`cdk deploy` runs in CI (staging on `main`, production behind the GitHub Environment approval) or by
the owner for the one-time CI stack. Agents never deploy.

## Dependencies

| Package | Licence |
| --- | --- |
| aws-cdk-lib 2.274.0 | Apache-2.0 |
| constructs 10.8.1 | Apache-2.0 |
| aws-cdk 2.1146.1 (CLI, dev) | Apache-2.0 |
