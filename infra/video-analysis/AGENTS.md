# infra/video-analysis — agent notes

Read ADR 0045 and `docs/runbooks/video-worker.md` first.

- **Never deploy.** No `cdk deploy`, `cdk bootstrap` or AWS call from an agent; CI deploys staging on
  `main` and production behind the `production` GitHub Environment. `cdk synth` / tests need no AWS.
- **No secrets, no keys.** No IAM user or access key in any stack (tests check it). The budget email
  and role ARNs come from CDK context at deploy time (Infisical `/ci`), never from a file.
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
  encryption, public access blocked, 30-day logs, budget with three alerts, least-privilege submit.
