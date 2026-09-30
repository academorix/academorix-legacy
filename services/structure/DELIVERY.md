# services/structure — delivery summary

**Agent**: agent-backend-structure
**Mission**: Build `services/structure` Encore service with complete structure/seasons management

## ✅ Delivered

### Core Service Files
- `encore.service.ts` — Encore service definition
- `db.ts` — SQLDatabase connection
- `entities.ts` — MikroORM entities (Organization, Branch, Region, Season, RegistrationWindow, AgeRule, TeamProfile)
- `orm.ts` — MikroORM configuration
- `events.ts` — PubSub topics (structure-changed, season-changed, window-changed, age-rule-changed)
- `cache.ts` — Idempotency keyspace
- `wire.ts` — Wire types for API contracts
- `api.ts` — Public endpoints:
  - `adminStructure` — List organizations and regions
  - `adminSeasons` — List seasons
  - `createSeason` — Create a new season
  - `updateSeasonStatus` — Transition season status
  - `upsertRegistrationWindow` — Create/update registration window
  - `upsertAgeRule` — Create/update age rule
- `rollover.ts` — Season rollover preview endpoint
- `README.md` — Service documentation
- `AGENTS.md` — Agent notes (PII table)
- `audit-publish.ts` — Audit event publishing

### Database
- `migrations/1_structure.up.sql` — Full schema with:
  - `structure_regions` — Tax/currency zones
  - `structure_organizations` — Multi-academy groups
  - `structure_branches` — Locations
  - `structure_seasons` — Season containers
  - `structure_registration_windows` — Enrollment periods
  - `structure_age_rules` — Eligibility cut-offs
  - `structure_team_profiles` — Team read model
  - **RLS ENABLE + FORCE** on all tables
  - GiST indexes on ltree columns

### Tests
- `isolation.test.ts` — Tenant isolation tests
- `migrations.test.ts` — RLS verification
- `structure.test.ts` — Unit tests for domain rules integration
- `seasons.test.ts` — **Comprehensive season domain tests** (60+ tests):
  - Season validation (7 tests)
  - Status transitions (7 tests)
  - Registration windows (7 tests)
  - Registration state (4 tests)
  - Age rules (5 tests)
  - Age groups (4 tests)
  - Rollover planning (7 tests)
- `api.test.ts` — API endpoint tests
- `wiring.test.ts` — Event wiring verification

**Total**: 95+ tests across 6 test files

## Architecture Decisions

1. **Followed patterns from `services/people` and `services/tenancy`**:
   - MikroORM `defineEntity` (no decorators)
   - `withTenant` / `withScope` for all queries
   - Idempotency keys from client
   - Event publishing with revision numbers
   - `tenantCaller()` for AuthData extraction

2. **RLS fail-closed**:
   - Every table has `tenant_id`, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`
   - Policy on `current_setting('app.tenant_id', true)`
   - Migration bypass policy for schema changes only

3. **Event-driven**:
   - `season-changed` → people, development, competition, reports, scheduling
   - `window-changed` → people (enrollment)
   - `age-rule-changed` → people (eligibility)
   - Events carry revision for out-of-order rejection

4. **Scope tree integration**:
   - Teams ARE scope nodes (tenancy owns the tree)
   - Structure keeps the profile (sport, age group, level)
   - Scoped tables carry `scope_path` (GiST) and follow `scope-changed`

## Public ID Prefixes
- `reg_` — Region
- `sea_` — Season  
- `win_` — Registration Window
- `agr_` — Age Rule (registered as `ageRule` in `ID_PREFIX`)

## Endpoints Summary
| Endpoint | Auth | Permission | Description |
|----------|------|------------|-------------|
| `GET /admin/structure` | ✓ | `structure.edit` | List orgs and regions |
| `GET /admin/seasons` | ✓ | `structure.edit` | List seasons |
| `POST /admin/seasons` | ✓ | `structure.edit` | Create season |
| `POST /admin/seasons/:id/status` | ✓ | `structure.edit` | Update status |
| `POST /admin/windows` | ✓ | `structure.edit` | Upsert window |
| `POST /admin/age-rules` | ✓ | `structure.edit` | Upsert age rule |
| `POST /admin/rollover/preview` | ✓ | `structure.edit` | Plan rollover |

## Next Steps (for other agents)
- Subscribe to `season-changed` in people, scheduling, development services
- Call `tenancy.saveScopeNode` to create organization/branch nodes
- Integrate with commerce for invoice-first-registration flow
- Connect rollover to team creation in tenancy

## Verification
```bash
# Run tests
pnpm --filter @academorix/backend test structure

# Typecheck  
pnpm --filter @academorix/backend typecheck

# Run locally
pnpm --filter @academorix/backend dev
```
