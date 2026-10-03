# API Migration Execution Plan

**Mission**: Map all backend endpoints to HTTP client  
**Scope**: 195 fixture methods → HTTP  
**Timeline**: 3 weeks  
**Agent**: API MIGRATION AGENT

---

## Service Status Matrix

| Service | Backend Exists | Routes Mapped | In DEFAULT_HTTP_SERVICES | Priority |
|---------|---------------|---------------|--------------------------|----------|
| attendance | ✅ | ✅ 3 | ✅ | DONE |
| audit | ✅ | ✅ 4 | ✅ | DONE |
| commerce | ✅ | ✅ 49 | ✅ | DONE |
| development | ✅ | ⚠️ 13 (goals only) | ✅ | HIGH |
| documents | ✅ | ✅ 13 | ✅ | DONE |
| facilities | ✅ | ✅ 17 | ✅ | DONE |
| iam | ✅ | ✅ 8 | ✅ | DONE |
| identity | ✅ | ✅ 6 | ✅ | DONE |
| medical | ✅ | ⚠️ 2 (status only) | ✅ | MEDIUM |
| notifications | ✅ | ✅ 15 | ✅ | DONE |
| people | ✅ | ✅ 56 | ✅ | DONE |
| safety | ✅ | ✅ 34 | ✅ | DONE |
| scheduling | ✅ | ✅ 16 | ✅ | DONE |
| tenancy | ✅ | ✅ 34 | ✅ | DONE |
| **calendar-sync** | ✅ | ❌ 0 | ❌ | **CRITICAL** |
| **wearables** | ✅ | ❌ 0 | ❌ | **CRITICAL** |
| **messaging** | ✅ | ❌ 0 | ❌ | **CRITICAL** |
| **competition** | ✅ | ❌ 0 | ❌ | **HIGH** |
| **reports** | ✅ | ❌ 0 | ❌ | **HIGH** |
| **person-registry** | ✅ | ❌ 0 | ❌ | MEDIUM |
| **finance** | ✅ | ⚠️ 3 (ready, not on) | ❌ | MEDIUM |
| **front-desk** | ✅ | ❌ 0 | ❌ | LOW |
| **studio** | ✅ | ❌ 0 | ❌ | LOW |
| **structure** | ✅ | ❌ 0 | ❌ | LOW |

---

## Week 1: Critical Integration Services

### 1.1 Wearables (Footbar) - CRITICAL

**Backend**: `services/wearables` ✅  
**Status**: Service exists, endpoints verified, NO client routes  
**Priority**: Safety feature (wearable data in sessions)  

**Endpoints to Map**:
```typescript
// services/wearables/api.ts endpoints:
GET  /wearables/footbar/status/:athleteId
POST /wearables/footbar/connect
GET  /integrations/footbar/callback
POST /wearables/footbar/confirm
POST /wearables/footbar/disconnect
GET  /wearables/sessions
GET  /wearables/sessions/:id
GET  /wearables/teams/:teamId/load
GET  /wearables/events/:eventId/load
POST /wearables/epts/quote
POST /wearables/epts/fetch
GET  /wearables/epts/timeline/:wearableSessionId
GET  /wearables/footbar-integration
```

**Action**:
1. Create `packages/api/src/http/routes-wearables.ts`
2. Generate client: `pnpm --filter @academorix/backend gen:client`
3. Map 13 endpoints
4. Add to `routes.ts`: `...WEARABLES_ROUTES`
5. Add to `DEFAULT_HTTP_SERVICES`: `"wearables"`
6. Contract test: `services/lib/contracts-wearables.test.ts`
7. Smoke test: `./scripts/smoke:http --record --service=wearables`

### 1.2 Calendar Sync - CRITICAL

**Backend**: `services/calendar-sync` ✅  
**Status**: Service exists, endpoints verified, NO client routes  
**Priority**: Coach workflow (calendar integration)  

**Endpoints to Map**:
```typescript
// services/calendar-sync/api.ts endpoints:
GET  /calendar-sync/connections
POST /calendar-sync/connect
POST /calendar-sync/settings
POST /calendar-sync/sync
POST /calendar-sync/disconnect
GET  /integrations/calendar/google/callback
GET  /integrations/calendar/microsoft/callback
POST /integrations/calendar/google/notify
POST /integrations/calendar/microsoft/notify
```

**Action**:
1. Create `packages/api/src/http/routes-calendar-sync.ts`
2. Map 9 endpoints
3. Add to routes.ts
4. Add to DEFAULT_HTTP_SERVICES
5. Contract test
6. Smoke test

### 1.3 Messaging - CRITICAL

**Backend**: `services/messaging` ✅  
**Status**: Service exists, NO client routes  
**Priority**: Safety-critical (guardian communication, DSL oversight)  

**Endpoints to Map**:
```typescript
// Based on TASKS.md and fixtures:
GET  /messaging/threads
POST /messaging/threads
GET  /messaging/threads/:id
POST /messaging/threads/:id/messages
GET  /messaging/threads/:id/messages
POST /messaging/threads/:id/read
POST /messaging/broadcasts
GET  /messaging/broadcasts
POST /messaging/report
GET  /messaging/search
```

**Action**:
1. Verify all endpoints in `services/messaging/api.ts`
2. Create `packages/api/src/http/routes-messaging.ts`
3. Map endpoints
4. Add to routes.ts
5. Add to DEFAULT_HTTP_SERVICES
6. Contract test (critical: RLS counts)
7. Smoke test

---

## Week 2: Core Modules

### 2.1 Competition - HIGH

**Backend**: `services/competition` ✅  
**Status**: Service exists, NO client routes  
**Priority**: Sports operations  

**Endpoints to Map**:
```typescript
// Based on TASKS.md:
GET  /competition/competitions
POST /competition/competitions
GET  /competition/competitions/:id
GET  /competition/fixtures
POST /competition/fixtures
POST /competition/fixtures/generate
POST /competition/results
GET  /competition/standings
GET  /competition/gala-sessions
POST /competition/gala-times
```

**Action**:
1. Read `services/competition/api.ts` for exact endpoints
2. Create `routes-competition.ts`
3. Map endpoints
4. Add to routes.ts
5. Switch on
6. Test

### 2.2 Reports - HIGH

**Backend**: `services/reports` ✅  
**Status**: Service exists, NO client routes  
**Priority**: Analytics dashboard  

**Endpoints to Map**:
```typescript
// Based on TASKS.md:
GET  /reports/attendance
GET  /reports/finance
GET  /reports/retention
GET  /reports/occupancy
GET  /reports/funnel
GET  /reports/owner-snapshot
POST /reports/export
GET  /reports/saved
POST /reports/saved
POST /reports/schedules
GET  /reports/schedules
```

**Action**:
1. Read `services/reports/api.ts`
2. Create `routes-reports.ts`
3. Map endpoints
4. Add to routes.ts
5. Switch on
6. Test

### 2.3 Development (Non-Goals) - MEDIUM

**Backend**: `services/development` ✅  
**Status**: Goals mapped, other methods on fixture  
**Priority**: Player development  

**Endpoints to Map** (verify which exist):
```typescript
// Performance tests
GET  /development/tests
POST /development/tests
GET  /development/tests/:id
POST /development/tests/:id/results

// Pathways
GET  /development/pathways
POST /development/pathways/promote

// Scouting
GET  /development/scouting
POST /development/scouting
GET  /development/scouting/:id

// Awards
GET  /development/awards
POST /development/awards/:id/issue
GET  /development/awards/certificates

// Player card (beyond goals)
GET  /development/athletes/:id/card
GET  /development/assessments
POST /development/assessments
```

**Action**:
1. Read `services/development/api.ts`
2. Identify which non-goal endpoints exist
3. Add routes to `routes.ts` (or new file)
4. Test

---

## Week 3: Remaining Services

### 3.1 Person Registry

**Backend**: `services/person-registry` ✅  
**Endpoints**:
```typescript
POST /person-registry/persons
POST /person-registry/lookup
POST /person-registry/link-requests
GET  /person-registry/link-requests/sent
GET  /person-registry/link-requests/received
POST /person-registry/link-requests/:id/decide
POST /person-registry/link-requests/:id/end
```

### 3.2 Finance (Switch On)

**Status**: 3 methods mapped but not in DEFAULT_HTTP_SERVICES  
**Action**: Switch on `"finance"` service

### 3.3 Front Desk

**Backend**: `services/front-desk` ✅  
**Priority**: Low (pilot may not use)

### 3.4 Studio

**Backend**: `services/studio` ✅  
**Priority**: Low (staff CMS)

### 3.5 Structure

**Backend**: `services/structure` ✅  
**Priority**: Low (may merge with tenancy)

---

## Execution Workflow

### For Each Service:

```bash
# 1. Generate client
cd services
pnpm gen:client

# 2. Read endpoints
cat services/<name>/api.ts

# 3. Create route file
# Edit packages/api/src/http/routes-<name>.ts

# 4. Add type fit
# Edit packages/api/src/http/routes-<name>.fit.ts

# 5. Import in routes.ts
# Add: import { <NAME>_ROUTES } from "./routes-<name>";
# Add: ...<NAME>_ROUTES to HTTP_ROUTES

# 6. Add to DEFAULT_HTTP_SERVICES
# Edit packages/api/src/http/routes.ts

# 7. Run contract test
cd services
encore test services/lib/contracts-<name>.test.ts

# 8. Record smoke test
./scripts/smoke:http --record --service=<name>

# 9. Update coverage
pnpm api:coverage --markdown > TASKS.md section

# 10. Verify apps
pnpm verify:fast
```

---

## Files to Create

### Week 1
- [ ] `packages/api/src/http/routes-wearables.ts`
- [ ] `packages/api/src/http/routes-wearables.fit.ts`
- [ ] `packages/api/src/http/routes-calendar-sync.ts`
- [ ] `packages/api/src/http/routes-calendar-sync.fit.ts`
- [ ] `packages/api/src/http/routes-messaging.ts`
- [ ] `packages/api/src/http/routes-messaging.fit.ts`

### Week 2
- [ ] `packages/api/src/http/routes-competition.ts`
- [ ] `packages/api/src/http/routes-competition.fit.ts`
- [ ] `packages/api/src/http/routes-reports.ts`
- [ ] `packages/api/src/http/routes-reports.fit.ts`

### Week 3
- [ ] `packages/api/src/http/routes-person-registry.ts`
- [ ] `packages/api/src/http/routes-person-registry.fit.ts`

---

## Daily Checklist

- [ ] Morning: Generate client, read endpoints
- [ ] Midday: Create route mappings
- [ ] Afternoon: Contract tests, smoke tests
- [ ] EOD: Update coverage, verify typecheck

---

## Success Metrics

**Week 1 Goal**: +40 methods (300+ total)
**Week 2 Goal**: +50 methods (350+ total)
**Week 3 Goal**: +30 methods (380+ total, 80%+ coverage)

**Final Target**: 400+ methods (85%+ coverage)

---

## Risk Mitigation

1. **Contract drift**: Run contract tests before switching on
2. **RLS missing**: Verify RLS policies before messaging
3. **Fixture data**: Keep fixture fallback until >90% coverage
4. **Breaking changes**: Typecheck all apps after each service

---

## Rollback Plan

If a service breaks:
1. Remove from `DEFAULT_HTTP_SERVICES`
2. Methods fall back to fixture
3. No code changes needed

---

## Next Immediate Action

**START HERE**: 
```bash
cd services && pnpm gen:client
cat services/wearables/api.ts
```

Then create `packages/api/src/http/routes-wearables.ts`
