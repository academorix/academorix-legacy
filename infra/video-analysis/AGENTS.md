# infra/video-analysis — agent notes

Read ADR 0045 and `docs/runbooks/video-worker.md` first.

- **Never deploy.** No `cdk deploy`, `cdk bootstrap` or AWS call from an agent; CI deploys staging on
  `main` and production after the shared `approve-production` gate. `cdk synth` / tests need no AWS.
- **No secrets, no keys.** No IAM user or access key in any stack (tests check it), and no Bedrock
  identity (the platform's `AcademorixBedrockAccess` owns it). Role ARNs come from CDK context at
  deploy time (`scripts/ci-context.sh`, Infisical `/ci`), never from a file.
- **Same standard as `infra/platform`** (ADR 0044): its `cdk.json` flags and CDK versions, stacks
  pinned to the account (`src/app.ts`), its `tagAll` / `SecureBucket` (mirrored in `src/constructs/`;
  keep them in step), its `ci-context.sh` / `oidc-subject.sh` conventions. No budget stack here: the
  platform's `AcademorixBudgets` holds the `video-worker` component (`PLATFORM_BUDGET`).
- **Names are a contract** with `services/coaching/video-analysis/batch-config.ts` (`names()` in
  `src/config.ts`): queue, job definition, submit role. Change both sides together.
- **No academy data here.** Nothing in this stack stores video, results or personal data; the worker
  uses presigned URLs to the app's UAE bucket. A change that adds storage of academy data needs a
  DPIA update first.
- **Platform account rules** (infra/platform bootstrap): keep `cdk.json`'s
  `"@aws-cdk/core:permissionsBoundary": { "name": "academorix-cdk-boundary" }` exactly; name every
  role `Academorix*` / `academorix-*`; inline policies only (no `ManagedPolicy`, IAM user or secret).
  CI roles assume only `cdk-hnb659fds-deploy-role-*` and `cdk-hnb659fds-file-publishing-role-*`, and
  trust only the immutable OIDC subject with `job_workflow_ref` = video-worker.yml on `main`.
- Keep the template tests in `test/stacks.test.ts` green: no NAT, scale to zero, spot then on-demand,
  encryption, public access blocked, 30-day logs, least-privilege submit, the platform standard;
  and `test/scripts.test.ts` for `ci-context.sh`.
