# video-allowance

The Video Analytics packs an academy bought and which pack paid which video job, carved out of
`platform/tenancy` (ACA-2796). One pack = a number of videos (one video = up to 120 minutes of
footage), valid 12 months, spent after the plan's monthly videos, oldest-expiring first; a job that
fails or is cancelled gives its videos back to the packs that paid, once.

Behind `carve.video_allowance.enabled` (global, off everywhere). Off: every endpoint answers
`failed_precondition` (`video_allowance_carve_off`) and tenancy keeps serving from its own tables.
On: the academy's first call copies its rows from tenancy once (ids kept, `copy.function.ts`), then
this service owns them; tenancy's billing grants and reads here, the AI video pool spends and
refunds here, and tenancy's old internal names forward here for one release with a deprecation
log.

## Endpoints (internal only; tenant from AuthData)

| Endpoint | Caller | What |
| --- | --- | --- |
| `POST /internal/video-allowance/balance` | ai, tenancy billing | videos left, next expiry |
| `POST /internal/video-allowance/spend` | ai | spend for one job (`refId`), idempotent per job |
| `POST /internal/video-allowance/refund` | ai | give one job's videos back, once |
| `POST /internal/video-allowance/grant` | tenancy billing | record one paid pack, once per Checkout Session |

The checkout itself (`POST /tenancy/billing/video-top-up`) and the Stripe webhook stay in tenancy
billing, which owns the platform Stripe account.

## Tables

`video_top_ups`, `video_top_up_spends` (same columns and ids as tenancy migration 42),
`video_allowance_copies` (one row per academy once copied). Ids, counts and money (integer minor
units) only. All tenant-owned: RLS ENABLE + FORCE. Tenant erasure deletes them all.

## Usage ledger (ACA-2797)

The Video Analytics usage ledger, carved out of `platform/ai`: one row per video job
(`video_usage`, ai's `ai_video_usage` with the same columns and ids), reserved when a job is
accepted, settled when it finishes, released when it fails, is cancelled or was not paid. Order of
checks at reserve, under the (academy, month, video) lock: the academy's own cap
(`billing.credits.video.academyCap`) → the plan's videos this month (`ai.video.contractAllowance`
raises them) → the packs above. `ai.video.allowance` off = a reserve writes nothing
(`metered: false`). The flag keys and the error codes callers handle stay ai's.

Behind its own switch, `carve.ai_video_usage.enabled` (global, off everywhere; best switched after
`carve.video_allowance.enabled`). Off: every usage endpoint answers `failed_precondition`
(`video_allowance_usage_carve_off`), the crons do nothing and ai keeps serving from its own table.
On: the academy's first call copies its jobs and this pool's sent notices from ai once
(`ai.exportVideoUsage`, which stamps `carved_at` there; ids kept, `usage-copy.function.ts`); ai's
old internal names forward here for one release with a deprecation log, and `GET /ai/allowances`
reads its video meter here.

| Endpoint | Caller | What |
| --- | --- | --- |
| `POST /internal/video-allowance/usage/reserve` | video-analysis (via `ai.reserveVideo` for one release) | reserve one job's videos, idempotent per `refId` |
| `POST /internal/video-allowance/usage/settle` | video-analysis (via `ai.settleVideo`) | the job finished |
| `POST /internal/video-allowance/usage/release` | video-analysis (via `ai.releaseVideo`) | `failed` / `cancelled`: videos stop counting, pack videos go back |
| `POST /internal/video-allowance/usage/month` | ai (`GET /ai/allowances`) | this month's videos and limits |
| `POST /internal/video-allowance/usage/operator-footage` | ai (`ai.aiVideoFootageOperator`), operators only | footage hours per academy, close from 80% |
| `POST /internal/video-allowance/usage/expire` | cron `video-allowance-reservation-expiry` (hourly) | give back reservations older than 48 hours as `failed` |
| `POST /internal/video-allowance/usage/retention` | cron `video-allowance-usage-retention` (daily) | delete rows past `retention.ai.usageMonths` (13, never fewer) |

Tables: `video_usage`, `video_usage_alerts` (80% / 100% notices sent, once per academy, month and
threshold; published on ai's `ai-credit-alert` topic with pool `video`), `video_usage_copies`, all
RLS ENABLE + FORCE; `video_usage_tenants` is global by design (ids only), erased with the academy.
A member's erasure sets their `user_id` to the zero user; an account merge moves it to the kept
account. Ids and counts only: no footage, file name, athlete or result.
