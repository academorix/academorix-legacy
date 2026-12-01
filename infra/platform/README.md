# @academorix/infra-platform

AWS CDK app for everything Academorix runs on AWS outside Encore (ADR 0044). Owner runbook:
`apps/academorix/help/src/internal/runbooks/infra-platform.md`. Pipeline: `.github/workflows/infra-platform.yml`.

| Stack | Region | Contents |
| --- | --- | --- |
| `AcademorixInfraCi` | me-central-1 | GitHub OIDC roles (plan, deploy-staging, deploy-production) |
| `AcademorixSecurity` | me-central-1 | alerts topic, CloudTrail, Access Analyzer, GuardDuty, AWS Config |
| `AcademorixUploadScan-<stage>` | me-central-1 | scan-staging bucket, GuardDuty Malware Protection on it and on Encore's upload buckets, scan user |
| `AcademorixOpsData-<stage>` | me-central-1 | VPC, RDS PostgreSQL, ElastiCache Valkey, attachment buckets, secrets, AWS Backup |
| `AcademorixOpsApps-<stage>` | me-central-1 | Chatwoot, Twenty, GlitchTip, cloudflared on Fargate |
| `AcademorixRegistry` | me-central-1 | ECR pull-through cache for Docker Hub |
| `AcademorixBedrockAccess` | me-central-1 | IAM user `academorix-bedrock` (no key) |
| `AcademorixCiCache` | me-central-1 | Turborepo remote cache (read-only + read-write servers) |
| `AcademorixStatus` | eu-west-1 | Gatus status page (`config/gatus.yaml`) |
| `AcademorixBudgets` | us-east-1 | AWS Budgets |

```bash
pnpm --filter @academorix/infra-platform typecheck
pnpm --filter @academorix/infra-platform test
pnpm --filter @academorix/infra-platform exec cdk synth -c alertEmail=alerts@example.invalid
```

Context (`-c name=value`, all in `src/config.ts`): `alertEmail` (required), `profile` (`lean`, the default, or
`enterprise`), `uploadBuckets.<stage>`, `ops.<stage>.run|multiAz|cacheNodes|glitchtipAllInOne|workerSize|
tunnelReplicas|containerInsights|natGateways|rdsInstanceType|rdsAllocatedGb|cacheNodeType`, `status.run`,
`status.slack`, `ciCache.run`, `registry.rule`, `registry.ready`, `security.awsConfig|guardDutyDetector|cloudTrail|accessAnalyzer`,
`budget.<name>`, `githubSubPrefix`, `githubOidcProviderArn`. In CI they come from `scripts/ci-context.sh`.

Scripts: `bootstrap.sh` (owner, once; creates `bootstrap/cdk-execution-policy.json` and the permissions
boundary `bootstrap/permissions-boundary.json`, which `cdk.json` puts on every role and user), `sync-secrets.sh` (owner,
Infisical → Secrets Manager), `ci-context.sh`, `discover-encore-buckets.sh`, `secrets-ready.sh`,
`deploy-stacks.sh`, `oidc-subject.sh` (CI).
