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
