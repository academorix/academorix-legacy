# @academorix/infra-platform

AWS CDK app for everything Academorix runs on AWS outside Encore (ADR 0044). Owner runbook:
`docs/runbooks/infra-platform.md`. Pipeline: `.github/workflows/infra-platform.yml`.

| Stack | Region | Contents |
| --- | --- | --- |
| `AcademorixInfraCi` | me-central-1 | GitHub OIDC roles (plan, deploy-staging, deploy-production) |
| `AcademorixSecurity` | me-central-1 | alerts topic, CloudTrail, Access Analyzer, GuardDuty, AWS Config |
| `AcademorixUploadScan-<stage>` | me-central-1 | scan-staging bucket, GuardDuty Malware Protection on it and on Encore's upload buckets, scan user |
| `AcademorixOpsData-<stage>` | me-central-1 | VPC, RDS PostgreSQL, ElastiCache Valkey, attachment buckets, secrets, AWS Backup |
| `AcademorixOpsApps-<stage>` | me-central-1 | Chatwoot, Twenty, GlitchTip, cloudflared on Fargate |
| `AcademorixBedrockAccess` | me-central-1 | IAM user `academorix-bedrock` (no key) |
| `AcademorixCiCache` | me-central-1 | Turborepo remote cache |
| `AcademorixStatus` | eu-west-1 | Gatus status page (`config/gatus.yaml`) |
| `AcademorixBudgets` | us-east-1 | AWS Budgets |

```bash
pnpm --filter @academorix/infra-platform typecheck
pnpm --filter @academorix/infra-platform test
pnpm --filter @academorix/infra-platform exec cdk synth -c alertEmail=alerts@example.invalid
```

Context (`-c name=value`, all in `src/config.ts`): `alertEmail` (required), `uploadBuckets.<stage>`,
`ops.<stage>.run|multiAz|natGateways|rdsInstanceType|rdsAllocatedGb|cacheNodeType`, `status.run`,
`status.slack`, `ciCache.run`, `security.awsConfig`, `security.guardDutyDetector`, `budget.<name>`,
`githubOidcProviderArn`. In CI they come from `scripts/ci-context.sh`.

Scripts: `bootstrap.sh` (owner, once), `sync-secrets.sh` (owner, Infisical → Secrets Manager),
`ci-context.sh`, `discover-encore-buckets.sh`, `secrets-ready.sh` (CI, read-only).
