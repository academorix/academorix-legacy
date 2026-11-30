-- The App Store review academy (services/platform/service-kit/seed/review-world.ts) is the one fictional academy
-- production may hold. `is_demo` marks it so platform jobs leave it out: the trial sweep
-- (tenancy), membership billing / dunning / credit expiry (commerce) and marketing dispatch
-- (marketing); the operator directory reports it and the operator listing does not count it.
-- Only the review seed sets it (the staging demo world keeps its normal jobs).
--
-- `tenants` is a global registry (its own id IS the tenant id; no RLS) — unchanged.

ALTER TABLE tenants ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
