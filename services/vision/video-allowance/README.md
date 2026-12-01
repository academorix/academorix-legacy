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
