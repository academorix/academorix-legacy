# 0018 — Rate-limit counters on a no-eviction cache cluster

- Status: Accepted
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 2.27 (engineering decision; no owner input needed)
- Refines: `services/lib/rate-limit.ts` (the shared fixed-window limiter)

## Context

Every service declares its keyspaces on one Redis cluster, `academorix`, whose eviction policy is
`allkeys-lru`. That is right for caches and idempotency records, but the fixed-window rate limits
(public sign-up, slug checks, `/auth/*`, public registration links, calendar feeds, share links,
ops seeding, person lookup) keep their counters there too. Under memory pressure LRU evicts the
least recently used key, which can be a live counter: the count silently restarts at zero and the
limit is not enforced. CI saw this as a flaky `tenancy/signup.test.ts` ("rate-limits one account to
3 academies a day").

Options considered:

1. **Postgres counters.** Strict and durable, but a write per public request on the hot path of
   endpoints an attacker controls (a flood becomes database load), a new table per service with
   RLS and a purge job, and the counters are throw-away by design (windows of minutes to a day).
2. **A second cache cluster with `noeviction`.** Same call sites and key shapes, one line per
   keyspace, no schema. Under memory pressure Redis refuses new keys instead of dropping live ones.

## Decision

1. `services/lib/cache-cluster.ts` declares `strictCluster` (`academorix-strict`,
   `evictionPolicy: "noeviction"`) next to the shared LRU `cluster`.
2. **Every `IntKeyspace<RateLimitKey>` lives on `strictCluster`**, plus the person-registry lookup
   cap (`lookupCounter`): tenancy (`signupCounters`, `opsSeedCounters`), identity
   (`signupAttempts`, which also backs Better Auth's limiter), config (`hintCounters`), ai
   (`callCounter`), marketing (`sendLimits`), scheduling (`feedCounters`), calendar-sync and
   wearables (`publicLimits`), people (`publicRequestCounter`), development
   (`publicShareMisses`), person-registry (`lookupCounter`).
3. **Only small, self-expiring counters go there** (TTL at most 25 h, integer values). Caches,
   idempotency records, relay sequences and anything larger stay on `cluster`, so the strict
   cluster cannot fill up from ordinary traffic.
4. **Failure mode is unchanged, but visible.** A refused write (memory full) or an outage makes
   `increment` throw; `consume` and `spent` already failed open (an outage must not lock everyone
   out of sign-up) and now both log a warning with the bucket, as does the person-lookup counter
   (whose durable log still records every lookup). An alert on `rate limit: cache unavailable`
   turns "silently reset" into "noticed".
5. `services/lib/cache-cluster.test.ts` pins the placement: every rate-limit keyspace is on
   `strictCluster`, nothing but `IntKeyspace` counters is, and the two clusters keep their policies.

## Consequences

- A live counter can no longer be evicted; the sign-up limit test stops depending on cache memory.
- Encore provisions one more (small) Redis cluster per environment; a new rate-limited endpoint must
  declare its keyspace on `strictCluster` (the test fails otherwise).
- Under extreme pressure (e.g. an attacker rotating thousands of source addresses) new hits are
  let through and logged rather than counted; they were previously let through silently as well
  once the counter was evicted. Counters expire within 25 h, so the cluster drains by itself.
- Windows are still fixed windows keyed on the UTC clock; this ADR does not change the algorithm.

## Revival trigger

Move a specific limit to Postgres if one needs to be exact under a cache outage as well (for
example a money or security limit that must fail closed), or if `rate limit: cache unavailable`
warnings show the strict cluster refusing writes in practice.
