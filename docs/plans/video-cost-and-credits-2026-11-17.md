# Video analysis: cost, caps and alerts as built (17 Nov 2026)

Lane `video-day1`, lead's queue step 4. The step asked that each run record its provider cost into the credits ledger (ADR 0038), stop at the
academy's cap, and show in the operator view, with tests for the cap and the 80 and 100 percent alerts. **What is built is different on purpose,
by the owner's decision of 12 Nov 2026, and the tests for it exist.** This page says what holds today, what I added, and one decision I need.

## What holds today

| Question | Answer | Where |
|---|---|---|
| What pays for a run? | One **Video Analytics video** from the academy's allowance (plan videos, packs, an operator's contract raise). Not Sidekick credits. | `services/platform/ai/video-allowance.ts`, `services/coaching/video-analysis/allowance.ts` |
| Where is the cost recorded? | The reservation is made before the job exists, settled when the result loads, released on failure, timeout or deletion (`ai_video_usage`: job id, minutes, videos, who started it, state). The job keeps its GPU seconds for cost tracking. A run's `credits` is 0. | `allowance.ts`, `video_jobs.gpu_seconds` |
| What stops a run at the cap? | The allowance refuses the reservation before any GPU is used ("a used-up month refuses the next job"); `ai.admitExternal` first checks the AI kill switch and the academy's AI switch. The Sidekick credit cap does **not** hold a match back (tested). | `allowance.test.ts`, `video.test.ts` ("the Sidekick credit cap doesn't hold a match back") |
| 80 and 100 percent alerts | Sent once each, to owners and admins, for the video pool, as video alerts and never as credit alerts; numbers only, never a push. | `services/platform/ai/video-allowance.ts`, tested in `video-allowance.test.ts` ("80% and 100% of the videos are sent once each") |
| The fake runner | Never metered. | `allowanceFor` |

## What I added (step 2 and this step)

The operator view (`GET /support/operator/video/runs`) shows per academy: runs, succeeded, failed, open, GPU seconds, credits (always 0), **videos
used** (settled runs of a real runner) and **videos held** (real runs still open), failures by stable code, and the newest 50 runs.

## Why the ledger is not used for video

The owner's decision of 12 Nov (AGENTS.md, "AI allowances"; ADR 0038's allowance addendum): the two allowances are separate. GPU seconds "are never
metered into Sidekick credits". Recording a run's cost in `ai_usage` would charge the Sidekick credit cap for video and would make the
cap hold matches back, which a test pins the other way. I did not change it.

## Decision needed (owner, through the lead)

Do you want a **provider cost in money** (micro-US$ per run) next to GPU seconds in the operator view? It does not touch the allowance or the credits.
It needs the GPU's hourly price, which must be read with the AWS CLI in the KS account once the quotas arrive (never from memory), then stored as a
platform setting; the view would show seconds × price. Recommendation: yes, after the GPU stack exists; until then the view shows GPU seconds and
videos, which are the numbers the plan limits use. If instead the owner wants video charged to Sidekick credits, that reverses the 12 Nov decision
and needs its own plan (the cap test and the alert pools change with it).
