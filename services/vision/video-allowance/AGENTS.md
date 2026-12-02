# video-allowance — agent notes

- Carved from `platform/tenancy` (ACA-2796). The rules are tenancy's, moved unchanged
  (`functions/video-allowance.function.ts`); change them here only.
- Behind `carve.video_allowance.enabled` (global, off everywhere, `#lib/carve-flags`). Off → every
  endpoint is `failed_precondition` and writes nothing. Never forward back to tenancy from here:
  tenancy's aliases forward here when the flag is on, so a forward back could loop.
- Tenant from AuthData only; no endpoint takes a tenant id. Tenancy's webhook path calls `grant`
  with synthetic AuthData for the academy the signed Stripe event named.
- Tenancy's copies of the tables stay one release (tenancy migration 78 stamps `carved_at` on what
  was handed over); dropping them is the follow-up after the flag is on in production.
- PII: none. Ids, counts, money (integer minor units), the buyer's user id.
- Usage ledger (ACA-2797): carved from `platform/ai` (`video-usage.action.ts`, `video-usage.function.ts`,
  `video-pool.function.ts` moved as it was). Behind `carve.ai_video_usage.enabled` (global, off
  everywhere, its own switch). Never forward back to ai from a usage endpoint: ai's aliases forward
  here when the flag is on. Pack calls from the ledger stay in process (`usage-packs.function.ts`).
- ai's `ai_video_usage` stays one release (ai migration 16 stamps `carved_at` on what was handed
  over); dropping it, ai's aliases and the shim `ai/functions/video-pool.function.ts` is the follow-up.
- PII: `video_usage.user_id` (who started a job, a uuid): erased to the zero user on
  `account-erased`, moved on `account-merged`, deleted past the academy's AI usage retention.
