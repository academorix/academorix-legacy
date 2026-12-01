# 0045 — Video worker deployment: AWS Batch on GPU spot in me-central-1, presigned URLs only, keyless submit

> **Superseded by [ADR 0073](0073-video-analysis-cpu-doha.md) (27 Nov 2026).** Children's footage is
> stored in GCP me-central1 (Doha). It is processed there on a CPU Cloud Run job with the generic
> RF-DETR Small weights, or, with the owner's assessments, on the EU GPU job (europe-west4) per
> ADR 0073's EU GPU addendum; the stored video stays in Doha. The AWS regions below (me-central-1
> and the eu-west-1 fallback) are not used. This record is kept as history; the signed-callback design of decision 3 carries over.

- Status: Superseded by ADR 0073 (2026-11-27); was Proposed. AWS GPU stack retired 27 Nov 2026; Vision runs on GCP
  (`infra/gcp-vision`). `infra/video-analysis` was removed (last tree: `18f4e7162d508ce687de79767ec025afab94588a`); the
  owner's clean-up is in `apps/academorix/docs/src/internal/runbooks/video-worker.md`.
- Date: 2026-11-12 (revised 2026-11-13: safety review fixes, aligned with the platform app; renumbered
  from 0043, which `backlog/ai-phase4` uses for AI model routing, after the platform's 0044)
- Deciders: the owner (pending); drafted by Claude
- Builds on: ADR 0041 (video analysis pipeline), ADR 0042 (detector licence), ADR 0004 / 0024 (AWS
  calls over SigV4 `fetch`, no SDK), owner decisions 2026-11-12 (every AI feature on from day 1; AI
  processing may run in the EU or the US; storage stays in the UAE), AI-OWNER-DECISIONS item 4 (GPU
  budget US$150) and item 7 (Video Analytics allowance), ADR 0044 (platform infrastructure: the
  account bootstrap, the shared CDK conventions, the budgets stack and the production approval gate)
- Runbook: `apps/academorix/docs/src/internal/runbooks/video-worker.md`

## Context

- ADR 0041 decided one Python GPU worker as batch jobs, not a web service. The job API, the worker
  skeleton and the runner flag (`video.analysis.runner`, default `"fake"`) exist; the real detector
  (RF-DETR, ByteTrack, PaddleOCR) is being built in its own lane.
- The repo has no infrastructure-as-code for AWS resources outside Encore. Existing AWS pieces
  (malware-scan buckets, the Textract user) were made by hand with long-lived keys in Encore
  secrets; the owner's plan named a small CDK app for the video stack.
- Children's video is the most sensitive data in the product. Storage must stay in the UAE; GPU
  processing may run outside it only as a recorded exception.

## Decision

1. **Region: me-central-1 (UAE), a stack parameter; eu-west-1 is the fallback.** NVIDIA GPU
   instances are offered there: G6 (L4) since 25 Aug 2025
   ([AWS What's New](https://aws.amazon.com/about-aws/whats-new/2025/08/amazon-ec2-g6-now-available-middle-east-uae-region/)),
   G6e (L40S) since 5 Feb 2026
   ([AWS What's New](https://aws.amazon.com/about-aws/whats-new/2026/02/amazon-ec2-g6e-instances-uae-region)),
   G5 (A10G) per the price list checked in `cbc6fc6270:docs/plans/video-phase-research-2026-11-12.md` §6; there
   is no G4dn. AWS Batch has endpoints in me-central-1
   ([AWS Batch endpoints](https://docs.aws.amazon.com/general/latest/gr/batch.html)). On-demand
   `g6.xlarge` (1× L4, 4 vCPU, 16 GiB) is US$0.988 an hour there (EC2 price list for me-central-1,
   research doc §6; specs from [EC2 G6](https://aws.amazon.com/ec2/instance-types/g6/)). Processing
   in the UAE removes the cross-border question entirely for the default setup.
2. **No academy data stored in the GPU stack.** The worker never holds bucket credentials. It asks
   the Encore service, with signed calls, for presigned GET URLs of the video's parts (1 hour) at job
   start and presigned PUT URLs for its outputs (15 minutes) at the end, all minted by
   `platform/files` on the app's private `care-files` bucket. It streams the video to an encrypted
   volume, analyses it, uploads the result, deletes its temporary directory and keeps nothing. The
   service reads the result back, validates it against the shared schema and deletes it.
   - **Temporary files go also when Batch stops the container** (an attempt timeout, a
     `TerminateJob` from the poll or a deleted match, a spot reclaim): the image runs under `tini`,
     which hands Batch's SIGTERM to the worker; its handler stops the analysis and leaves through the
     same cleanup before the SIGKILL 30 s later, and a second signal can't interrupt it. Should the
     worker be killed outright, the launch template tells the ECS agent to remove the stopped
     container (its writable layer) after 1 minute instead of 3 hours.
   - **Outputs never outlive the job** (safety review 2026-11-13). Objects a job writes under
     `<tenant>/video-jobs/<job>/` have no `files` row, so the job's whole prefix is removed whenever
     it settles (succeeded, failed, timed out, cancelled); the poll's sweep removes it again once the
     job's last PUT URL has expired (a late upload) and records `outputs_cleared_at`; deleting a match
     removes every job's outputs first; tenant erasure (`platform/files` `erasure.ts`) removes the
     academy's whole `video-jobs/` prefix. Only `result.json` may be written: clip names are refused
     until the clips lane brings its own retention and consent-withdrawal deletion.
3. **Signed callbacks, a poll as the fallback.** The worker calls one endpoint,
   `POST /video/worker/callback` (`start`, `outputs`, `complete`). The secret itself never leaves
   Encore, and no key that can read video sits in the Batch job's environment, which DescribeJobs,
   the ECS console, task metadata and CloudTrail all show (safety review 2026-11-13). Two keys per
   job, both HMAC-SHA256 of `VideoWorkerCallbackSecret`: the **enrol token** (academy id + job id) is
   the only one in the environment (`VIDEO_ENROL_TOKEN`) and signs `start` and nothing else; `start`
   is accepted **once per AWS Batch attempt**, only while Batch itself reports that attempt starting
   or running (the service asks DescribeJobs, atomically records the attempt number, refuses a second
   start in the same attempt), and answers the **attempt key** (academy id + job id + attempt) in its
   HTTPS reply only; that key signs `outputs` and `complete` for that attempt, lives only in the
   worker's memory, and a spot retry's next start retires it. Calls carry a timestamp (±5 minutes) and a single-use nonce
   (kept on the no-eviction cache); a replay is refused, a retried `complete` on a settled job answers
   the settled state (idempotent). A cron (`video-batch-poll`, every 10 minutes) asks Batch about open
   jobs: past the deadline it terminates the Batch job and fails ours (`timeout`), a Batch failure
   fails ours, a Batch success whose callback was lost loads the stored result.
4. **AWS Batch on EC2 GPUs.** Two managed compute environments from 0 vCPU (scale to zero) to a
   bounded `maxVcpus` (16): spot first (`SPOT_CAPACITY_OPTIMIZED`), on-demand second, both on the ECS
   AL2023 NVIDIA AMI with `g6.xlarge`, `g6.2xlarge` and `g5.xlarge`. One job definition: 1 GPU, 3
   vCPU, 14 GiB, the image by immutable git-sha tag from ECR in the same region (scan on push,
   lifecycle: untagged after 7 days, last 20 kept); a 6-hour default attempt, set per job to about 3x
   the video's length (at least 15 minutes); 2 retries, only when a spot host is reclaimed
   (`Host EC2*`). Our deadline is the queue allowance (2 hours) plus two attempts. Model weights live
   in a private, versioned S3 bucket in the GPU region (the platform's `SecureBucket`, with server
   access logs); the job role may read `models/*` only, only through the VPC's S3 endpoint; the worker
   checks the sha256 from the job definition (`884bb351…c600` for the current football model) before
   it reads any video. `maxVcpus` is per compute environment, so the stack's hard ceiling is
   2 × `maxVcpus` (32 vCPU, eight single-GPU `g6.xlarge` at once, by default).
5. **Keyless submit.** The Encore service takes its own runtime role's credentials (ECS task
   credentials, EKS Pod Identity or IRSA, whichever the platform gives) and assumes the stack's
   submit role (`academorix-video-submit-<env>`) with STS. That role's trust policy names exactly the
   video-analysis service's role ARN; its only permissions are `batch:SubmitJob` on this queue and
   job definition, `batch:DescribeJobs` (no resource-level permissions exist for it) and
   `batch:TerminateJob` on jobs. Encore generates and owns its service roles' policies, so nothing is
   attached to them: inside one account a trust policy naming the principal's ARN is enough for
   `sts:AssumeRole`, with no identity policy on the caller. **This requires the GPU stack in the same
   AWS account as the Encore environment.** Fallback if that proves impossible (another account, a
   permissions boundary or SCP on Encore's role, or no workload identity on the platform): a
   dedicated IAM user with exactly the three permissions, keys in Infisical `/services/backend`
   (PascalCase names), rotated every 90 days — a small follow-up change, not built now.
6. **Network: public subnets, no NAT, an S3 gateway endpoint.** Instances get a public address for
   outbound HTTPS only (ECR, ECS, CloudWatch, the presigned URLs, the Encore callback); the security
   group has no inbound rule; IMDSv2 with hop limit 1 keeps containers off the instance role.

   | Option | Idle cost (me-central-1) | Notes |
   | --- | --- | --- |
   | **Public subnets + S3 gateway endpoint (chosen)** | **US$0** (gateway endpoints are free; public IPv4 is billed only while an instance runs, US$0.005/h) | nothing can connect in; the callback to Encore needs the internet anyway |
   | Private subnets + interface endpoints | about US$110–125 a month (ECR api, ECR dkr, ECS, ECS agent, ECS telemetry, CloudWatch Logs, STS: 7 endpoints × 2 AZs × ~US$0.011/h) | still needs a NAT gateway (~US$35 a month each) or PrivateLink to reach the Encore callback |
   | Private subnets + NAT gateway | about US$35 a month per NAT, plus data processing per GB | rejected by the brief |

7. **Security.** CI uses GitHub OIDC. `cdk deploy AcademorixVideoCi -c stages=<stage>` (once per
   account, by the owner) creates `academorix-video-ci-<stage>` for the listed stages only, so an
   account that runs only production never holds a staging role. Each role trusts exactly one subject:
   the repository's immutable OIDC subject, the GitHub Environment and `job_workflow_ref` =
   `video-worker.yml` on `main` (no other workflow, branch or fork). It may assume only the CDK
   `deploy-role` and `file-publishing-role` of the GPU region (never `cdk-hnb659fds-*`: not the
   lookup role, which is ReadOnlyAccess on the account, nor the image-publishing role), reads its own
   stage's worker stack for `cdk diff`, and pushes the worker image straight to its own ECR
   repository (production reads staging's to promote the same digest). **Account rules (platform
   bootstrap, `infra/platform`, ADR 0044):** the account is bootstrapped with a bounded CloudFormation
   execution policy and the permissions boundary `academorix-cdk-boundary`, not the default
   AdministratorAccess (safety review 2026-11-13: under the default bootstrap each CI role was
   effectively account admin). This app sets `@aws-cdk/core:permissionsBoundary` to that boundary in
   `cdk.json`, so every role it creates carries it; its roles are named `Academorix*` /
   `academorix-*`; its policies are inline (no customer-managed policy, IAM user or secret). The
   account has one GitHub OIDC provider: the platform stack creates it and this stack takes its ARN
   (`githubOidcProviderArn`, found by `scripts/ci-context.sh ci`). The submit role may stop only jobs
   tagged `component=video-worker`. No IAM user or access key exists in any stack, and nothing here
   creates a Bedrock user or role (the platform's `AcademorixBedrockAccess` owns `academorix-bedrock`);
   tested. Buckets: SSE-S3, all public access blocked, TLS only. Logs: CloudWatch, 30 days; the worker
   logs step names and error codes only. **Production approval:** `video-worker.yml`'s production
   deploy `needs:` the shared gate `approve-production.yml` exactly as `infra-platform.yml` does (an
   issue answered `/approve` by a listed admin; `/deny` or 24 h of silence is a no), because GitHub
   Environment required reviewers need GitHub Enterprise on this private repository.
   **Same standard as the platform app (ADR 0044):** the same `cdk.json` feature flags and boundary,
   the same aws-cdk-lib 2.274.0 / constructs 10.8.1 / aws-cdk 2.1146.1, every stack pinned to the KS
   account and its region with fixed AZ names (synth needs no AWS) and termination protection, the
   platform's tags (`tagAll`) and `SecureBucket` (mirrored in `src/constructs/`, not imported: the
   platform package isn't a dependency of this app and each app deploys on its own), and the CDK
   context printed by `scripts/ci-context.sh` (one argument per line, as the platform's) with
   `scripts/oidc-subject.sh` before every role assumption.
8. **Cost guard.** The video worker's AWS Budget lives in the platform's `AcademorixBudgets` stack
   (us-east-1, ADR 0044 §8), not in this app: one budgets stack per account, one budget per
   `component` tag, alerts at 50 / 80 / 100% of actual spend and 100% of the forecast to the
   platform's alert email, and the custom resource that activates the cost allocation tags. (This
   app's earlier `AcademorixVideoBudget-<stage>` filtered on the component tag only, so with both
   stages in one account each budget counted both, and it needed its own email value.) The platform
   registers the component with one entry in `infra/platform/src/config.ts`:
   `"video-worker"` appended to `COMPONENTS` and `"video-worker": 150` in
   `DEFAULT_COMPONENT_BUDGET_USD` (budget `academorix-video-worker`, US$150 a month, `-c
   budget.video-worker=` to change it); this app exports the same pair as `PLATFORM_BUDGET`. Every
   resource is tagged (`app`, `component`, `env`, `managed-by`). A budget only alerts; spending is
   stopped on the service side (9) and `maxVcpus` is the hard ceiling.
9. **Encore side.** `video.analysis.runner` accepts `"batch"` where the environment has its GPU
   stack (`batch-config.ts`: region, queue, definition and role names per environment, matching the
   CDK names), `VideoWorkerCallbackSecret` and a runtime identity; otherwise "batch" is refused
   before a job is created. A batch job is `queued` until the worker's `start`, stores the AWS job id,
   its deadline, the spec the worker asks for, and the squad's athlete ids and shirt numbers for
   identity suggestions (cleared when the job settles; consent re-checked at ingest). The callback
   and the poll act for the coach who started the job through a server-built caller with no grants
   (tenant from our own row). The Video Analytics allowance is reserved before the job exists,
   settled when the result loads, released on failure, timeout or deletion, through a seam
   (`allowance.ts`) until the allowances lane's `ai.reserveVideo` / `settleVideo` / `releaseVideo`
   merge. **Fail closed** (safety review 2026-11-13): GPU time is real money, so "batch" is refused
   (before any job or reservation exists) until an allowance implementation is registered
   (`registerVideoAllowance`, a one-line wiring once the allowances lane merges); only the local fake
   runner runs on the unmetered default. An academy may have at most **two** batch jobs queued or
   running at once (`MAX_OPEN_BATCH_JOBS`; the count is taken under a per-academy advisory lock, so
   starts that race can't both pass, and a refused start gives its reservation back). Credits follow
   at least the wall time since the attempt's accepted `start`, so a worker (or a leaked key) can't
   under-report its GPU seconds. The flag stays `"fake"` everywhere; switching is an operator step.
10. **Container.** A multi-stage Dockerfile on the CUDA 13.2 runtime (Ubuntu 24.04), pinned by
    digest: a build stage with a virtualenv of `requirements-gpu.txt`, a runtime stage with ffmpeg,
    `tini` as PID 1 (signals reach the worker), a non-root user and a health check
    (`academorix-video-batch --self-check`), and a small CPU `test` stage. Never weights in the
    image; CI builds it (too heavy for a laptop).

## Consequences

- Cost when idle is about US$1.5–3.5 a month (ECR storage, small S3 and logs); a video hour costs
  about US$0.25–0.70 on spot and US$0.55–1.60 on demand (0.4–1.5 GPU hours; the runbook's table).
  The first staging jobs measure the real GPU hours per video hour.
- Spot capacity in one region can run dry. The queue falls back to on-demand, but AWS Batch moves
  to the second environment only as capacity allows; a job that waits longer than the deadline
  fails with `timeout` and gives its video back. Raise quotas (runbook step 2) before launch.
- Keyless submit depends on Encore keeping the video-analysis role's ARN stable; a recreated role
  needs one redeploy with the new ARN.
- A new `secret()` (`VideoWorkerCallbackSecret`) must exist in every Encore environment before the
  backend change deploys (an empty value is fine and keeps batch off).
- "batch" can't be chosen anywhere until the allowances lane is wired (decision 9). That is the
  point: no GPU spend without metering.
- Until the platform adds the `video-worker` component (decision 8), the video worker is covered by
  the account budget only. Nothing spends meanwhile: "batch" is refused.

## Alternatives considered

- **SageMaker Processing / Batch Transform.** Listed in me-central-1 for `ml.g5` only and dearer
  than Batch on raw EC2 for the same GPU (research doc §6). Rejected.
- **ECS on Fargate.** No GPUs on Fargate. Rejected.
- **A GPU instance kept running.** Simplest, but ~US$720 a month for one `g6.xlarge` on demand while
  nothing is analysed. Rejected: scale to zero.
- **Bucket credentials on the worker (or a cross-region replica).** Puts academy data, or the power
  to read it, outside the UAE path. Rejected for presigned URLs minted per job.
- **Static IAM keys for the Encore submit path.** The existing pattern for Textract and the scan
  buckets; rejected as the default under the 2026-11-12 secrets standard, kept as the documented
  fallback (decision 5).
- **Terraform.** Equally capable; CDK keeps the infrastructure in TypeScript with the rest of the
  repo and was the owner's stated plan.

## Revival trigger

- The video moves to another region, or a new academy region (regional cells) needs its own GPU
  stack: deploy the stack with `-c region=…` per cell and add the target to `batch-config.ts`.
- Spot interruptions or queue waits make deadlines fail often: revisit the instance mix, the quotas
  or an on-demand-first queue.
- Live analysis (ADR 0041 5b / 5c): a different, always-on serving design; this one is batch only.
