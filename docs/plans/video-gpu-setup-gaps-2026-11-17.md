# Video GPU set-up in the KS account: what is needed, what is open, the owner's steps (17 Nov 2026)

Lane `video-day1`, lead's queue step 5. **Nothing is deployed, set or switched by this page.** The deploy steps already exist, click by click, in
`docs/runbooks/video-worker.md` (steps 1 to 13) and the prices and parts are in the owner's one-pager
(`.claude/worktrees/handover/reports/aws-bootstrap-onepager-2026-11-17.md`, part b). This page lists what is still missing around them and the
order the owner follows. Account 393764321955 (KS), region me-central-1 (the runbook's fallback is eu-west-1, which needs the privacy assessment updated first).

## 1. What is needed

| Need | State on 17 Nov | Who |
|---|---|---|
| GPU quotas in me-central-1: Running On-Demand G and VT = 16, All G and VT Spot = 16 | **Filed 17 Nov about 12:04, both pending** (the account's general limit was 5 vCPUs, so AWS reviews them; hours to 2 days) | owner waits; nothing to do |
| The platform bootstrap in me-central-1 (CDKToolkit with the `academorix-cdk-boundary`) | runbook step 4; check the stack exists | owner |
| GitHub OIDC subject customisation, then `AcademorixVideoCi` deployed | runbook step 5 (the customisation first, or the deploy jobs are refused) | owner |
| `VIDEO_CI_ROLE_ARN`, `VIDEO_ENCORE_ROLE_ARN` in Infisical `/ci`; `VideoWorkerCallbackSecret` in `/services/backend`, synced to Encore **before** the backend that declares it is deployed | steps 3, 6, 7 | owner (values never in a file or chat) |
| The worker image in ECR (CUDA 13.2.1, about 8 GB, built by `video-worker.yml`) | first run 30 to 60 minutes | CI after the owner runs the workflow |
| Model weights in the weights bucket, sha256 pinned | **gated: do not upload** until v1 and v2 are measured on the same clips (lead's rule; `video-model-finding-2026-11-17.md`) | owner, after the comparison |
| The budget component `video-worker` in the platform budgets stack | step 10 and 11 | owner |
| The real **match video bucket** and its switch | **open, see gap 1** | owner and infrastructure |
| Legal: the video privacy assessment signed, the detector and dataset licences confirmed | the long pole (one to three weeks) | owner and counsel |

## 2. Gaps found while reading, in order of weight

1. **The one-pager says the video stays in `care-files`; the code now has a separate real bucket.** The one-pager (part b, "Real video bucket") says videos
   stay in the app's private `care-files` bucket and the GPU machine only gets 1-hour links. What was built this day is an S3 multipart storage in its
   own private bucket in me-central-1, closed until `video.privacy.assessmentSigned` is on, with its bucket map empty
   (`docs/runbooks/video-storage.md`). **Decision for the owner:** keep the separate bucket (3 GB browser uploads with resume; needs the bucket, a lifecycle,
   CORS, an IAM user and two Infisical values) or stay on the local fake until the privacy assessment is signed. The GPU job works with both: the worker
   downloads the parts or the single presigned object the same way (`workers/video-analysis/worker/batch.py` `_stream_input`, any number of parts).
2. **The GPU price in money is not recorded anywhere.** The one-pager read g6.xlarge on demand at $0.98824/h; the app shows GPU seconds and videos
   only. See `docs/plans/video-cost-and-credits-2026-11-17.md` for the decision about showing a cost in money. The spot price was not read.
3. **Hours per video hour are a guess** (0.4 in the runbook, 1.5 in the planning figure). The first staging job measures it; the staging smoke test must
   use a fixture clip (no real child).
4. **Model weights step 9 is gated** (added a note to the runbook). Until v1 and v2 are compared, the staging stack can be deployed and tested with the
   fake runner; `batch` will refuse to run without weights.
5. **Run `batch` only after the allowance is registered and the AI switches are on** (the service refuses otherwise: allowance, `ai.admitExternal`, callback
   secret, AWS identity; no static keys). A missing item is a refusal, never a spend.
6. **Quota behaviour**: with a quota of 0 a Batch job waits forever; the poll cron fails it at its deadline and gives the video back. The coach sees the
   failed notice and can try again (at most three jobs per match).
7. **`processing` has no retry after a crash** between the retry's claim and the job's creation (rare; support can reset it). Noted in the retry tests.

## 3. The owner's order (each step is in the runbook)

1. Wait for the two quota emails (nothing else depends on being at the keyboard).
2. Runbook 4 (check CDKToolkit), then 5 (OIDC customisation, then `AcademorixVideoCi`), 6 (Infisical `/ci`), 7 (callback secret, synced first).
3. Runbook 8: run `video-worker.yml` for staging (image build, then the stack). Check the stack's outputs.
4. Runbook 10 and 11 (budget).
5. Smoke test on a fixture clip with the runner flag `batch` in staging (runbook 12), `video.analysis` on for one staging academy only. **Not before step 9 is
   released** (weights): until then the smoke test checks the submit, the enrol, the input download and the failure path (`weights_unavailable`), which proves
   the plumbing without a model.
6. Weights (runbook 9) only after the v1 and v2 comparison and the owner's word; then the first real staging job; note the GPU seconds per video hour in
   the report.
7. Production (runbook 13) only after the privacy assessment is signed.

## 4. What I did not and could not do

No AWS call was made (no CLI, no console). The prices and quota state above come from the one-pager and the hand-over, not from a fresh read.
