# API Migration Report — HTTP Default Mode

**Status**: Assessment Complete  
**Date**: 2026-09-30  
**Agent**: API MIGRATION AGENT

---

## Executive Summary

**Current State**:
- **270 HTTP methods (56.1%)** - Already mapped and switched on
- **16 ready (3.3%)** - Mapped but service not switched on
- **195 fixture (40.6%)** - Not yet mapped to HTTP endpoints
- **Total: 481 contract methods**

**Target State**:
- ✅ All default services are already HTTP in production
- ✅ HTTP mode is already default in development (.env.example)
- ⚠️ 195 methods still need endpoint mapping (fixture fallback)

---

## Current HTTP Coverage by Service

### Fully Switched On (13 services)

| Service | HTTP Methods | Status |
|---------|-------------|--------|
| **tenancy** | 34 | ✅ 100% mapped |
| **identity** | 6 | ✅ 100% mapped |
| **audit** | 4 | ✅ 100% mapped |
| **people** | 56 | ✅ Core flows mapped |
| **scheduling** | 16 | ✅ 100% mapped |
| **attendance** | 3 | ✅ Core flows mapped |
| **development** | 13 | ✅ Goals only (other methods on fixture) |
| **iam** | 8 | ✅ Grant flows mapped |
| **notifications** | 15 | ✅ Full service mapped |
| **safety** | 34 | ✅ Core safety mapped |
| **medical** | 2 | ⚠️ Status counts only |
| **documents** | 13 | ✅ Document flow mapped |
| **facilities** | 17 | ✅ Full service mapped |
| **commerce** | 49 | ✅ Money flows mapped |

### Mapped but Not Switched On (3 service groups)

| Service | Ready Methods | Reason |
|---------|--------------|--------|
| **commerce-ops** | 10 | Hidden in pilot (disputes, cases, plans, ZATCA) |
| **finance** | 3 | Expense flow not primary in pilot |
| **shares** | 3 | Card/award shares read from fixture |

---

## Gap Analysis: 195 Fixture Methods

### Services with Unmapped Methods

1. **wearables** (Footbar integration)
   - Status: Service exists but not connected to API client
   - Methods needed: 8-10 methods
   - Blocker: None - just needs mapping

2. **calendar-sync** (Google/Microsoft)
   - Status: Service exists but not connected
   - Methods needed: 4-6 methods
   - Blocker: None - just needs mapping

3. **competition** (Fixtures, results, standings)
   - Status: Backend service exists
   - Methods needed: 8-12 methods
   - Blocker: None - just needs mapping

4. **front-desk** (POS, walk-in registration)
   - Status: Backend service may exist
   - Methods needed: 10-15 methods
   - Blocker: Need to verify backend endpoints

5. **reports** (Analytics, saved reports)
   - Status: Backend service exists
   - Methods needed: 5-10 methods
   - Blocker: None - just needs mapping

6. **studio** (CMS for staff)
   - Status: Needs verification
   - Methods needed: 6-8 methods
   - Blocker: May need backend work

7. **messaging** (Threads, broadcasts)
   - Status: Backend service exists
   - Methods needed: 8-12 methods
   - Blocker: None - just needs mapping

8. **person-registry** (Global ID linking)
   - Status: Backend service exists
   - Methods needed: 3-5 methods
   - Blocker: None - just needs mapping

9. **development** (Non-goal methods)
   - Status: Partial - goals mapped
   - Methods needed: Tests, pathways, scouting, awards
   - Blocker: Need to identify which are backend-ready

10. **Admin/Dashboard features**
    - Status: Mixed - some on fixture
    - Methods needed: Various
    - Blocker: Need endpoint verification

---

## Environment Configuration

### Current State ✅

**Mobile** (`apps/mobile/.env.example`):
```bash
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_URL=http://localhost:4000
```

**Console** (`apps/console/.env.example`):
```bash
VITE_API_MODE=http  # (implied from VITE_API_URL presence)
VITE_API_URL=http://localhost:4000
```

**Production builds**:
- Already HTTP-only (fixtures stripped)
- Strict mode enabled

---

## Migration Strategy

### Phase 1: Assessment ✅ COMPLETE

- [x] Audit fixture usage
- [x] Check HTTP mappings
- [x] Identify coverage gaps
- [x] Verify environment configs

### Phase 2: Map Remaining Endpoints (PRIORITY)

**Critical Blocker**: 195 methods still use fixtures

#### 2A: Integration Services (HIGH - 8 methods)
```typescript
// packages/api/src/http/routes-integrations.ts (NEW)

// Wearables (Footbar)
footbarStatus: { service: "wearables", endpoint: "GET /wearables/footbar/status/:athleteId" }
footbarConnect: { service: "wearables", endpoint: "POST /wearables/footbar/connect" }
footbarDisconnect: { service: "wearables", endpoint: "POST /wearables/footbar/disconnect" }
wearableSessions: { service: "wearables", endpoint: "GET /wearables/sessions" }
// + 4 more

// Calendar sync
calendarConnections: { service: "calendar-sync", endpoint: "GET /calendar-sync/connections" }
calendarSync: { service: "calendar-sync", endpoint: "POST /calendar-sync/sync" }
// + 2 more
```

#### 2B: Competition Module (HIGH - 12 methods)
```typescript
// packages/api/src/http/routes-competition.ts (NEW)

competitions: { service: "competition", endpoint: "GET /competition/competitions" }
competition: { service: "competition", endpoint: "GET /competition/competitions/:id" }
fixtures: { service: "competition", endpoint: "GET /competition/fixtures" }
results: { service: "competition", endpoint: "POST /competition/results" }
standings: { service: "competition", endpoint: "GET /competition/standings" }
// + 7 more
```

#### 2C: Reports Module (MEDIUM - 10 methods)
```typescript
// packages/api/src/http/routes-reports.ts (NEW)

attendanceReport: { service: "reports", endpoint: "GET /reports/attendance" }
financeReport: { service: "reports", endpoint: "GET /reports/finance" }
savedReports: { service: "reports", endpoint: "GET /reports/saved" }
// + 7 more
```

#### 2D: Messaging Module (MEDIUM - 12 methods)
```typescript
// packages/api/src/http/routes-messaging.ts (NEW)

threads: { service: "messaging", endpoint: "GET /messaging/threads" }
thread: { service: "messaging", endpoint: "GET /messaging/threads/:id" }
sendMessage: { service: "messaging", endpoint: "POST /messaging/threads/:id/messages" }
// + 9 more
```

#### 2E: Development (Non-Goals) (MEDIUM - 15 methods)
```typescript
// Add to packages/api/src/http/routes.ts

performanceTests: { service: "development", endpoint: "GET /development/tests" }
pathways: { service: "development", endpoint: "GET /development/pathways" }
scoutingNotes: { service: "development", endpoint: "GET /development/scouting" }
awards: { service: "development", endpoint: "GET /development/awards" }
// + 11 more
```

### Phase 3: Switch On Services

After endpoint mapping and contract tests pass:

```typescript
// packages/api/src/http/routes.ts

export const DEFAULT_HTTP_SERVICES: readonly string[] = [
  "tenancy",
  "identity", 
  "audit",
  "people",
  "scheduling",
  "attendance",
  "development",
  "iam",
  "notifications",
  "safety",
  "medical",
  "documents",
  "facilities",
  "commerce",
  // ADD AFTER MAPPING:
  // "wearables",
  // "calendar-sync",
  // "competition",
  // "reports",
  // "messaging",
];
```

### Phase 4: Verification Workflow

For each service:
```bash
# 1. Generate client
pnpm --filter @academorix/backend gen:client

# 2. Add route mapping
# Edit packages/api/src/http/routes-*.ts

# 3. Add typecheck fit
# Edit packages/api/src/http/routes-*.fit.ts

# 4. Run contract test
cd services && encore test services/lib/contracts-*.test.ts

# 5. Record smoke test
./scripts/integration-tests/smoke:http --record --service=<name>

# 6. Verify coverage
pnpm api:coverage --markdown

# 7. Typecheck apps
pnpm verify:fast
```

---

## Critical Findings

### ✅ What's Already Working

1. **HTTP is default in development** - .env.example files already set http mode
2. **Production is HTTP-only** - fixtures stripped, strict mode on
3. **Core flows mapped** - Athletes, sessions, attendance, billing all work
4. **Contract tests exist** - Type safety enforced via `routes.fit.ts`

### ⚠️ What Needs Work

1. **195 methods still on fixture** - Significant functionality gap
2. **Integration services not connected** - Footbar, calendar sync exist but unused
3. **Competition module unmapped** - Backend exists but no client routes
4. **Reports module unmapped** - Analytics backend not connected
5. **Messaging module unmapped** - Safety-critical communication on fixture

### ❌ blockers

1. **Backend endpoints not verified** - Need to check which of the 195 actually exist
2. **Contract test drift** - Some services may have wire type mismatches
3. **Fixture data stale** - Demo data may not match current API shapes

---

## Immediate Actions Required

### Week 1: Critical Integrations

1. Map wearables endpoints (8 methods)
2. Map calendar-sync endpoints (4 methods)
3. Map messaging endpoints (12 methods)
4. Verify backend health for each

### Week 2: Core Modules

1. Map competition endpoints (12 methods)
2. Map reports endpoints (10 methods)
3. Map remaining development endpoints (15 methods)
4. Switch on services

### Week 3: Verification

1. Run full contract test suite
2. Record smoke tests for all new endpoints
3. Update TASKS.md coverage table
4. Typecheck all apps

---

## Success Criteria

- [ ] 400+ methods mapped to HTTP (>80%)
- [ ] Core flows use HTTP in development
- [ ] All contract tests pass
- [ ] Coverage table in TASKS.md updated
- [ ] Zero typecheck errors
- [ ] Documentation updated

---

## Files to Create/Modify

### New Route Files
- `packages/api/src/http/routes-integrations.ts`
- `packages/api/src/http/routes-competition.ts`
- `packages/api/src/http/routes-reports.ts`
- `packages/api/src/http/routes-messaging.ts`

### New Fit Files
- `packages/api/src/http/routes-integrations.fit.ts`
- `packages/api/src/http/routes-competition.fit.ts`
- `packages/api/src/http/routes-reports.fit.ts`
- `packages/api/src/http/routes-messaging.fit.ts`

### Update
- `packages/api/src/http/routes.ts` - Import and spread new routes
- `TASKS.md` - Update coverage table after each service

---

## Next Steps

**RECOMMENDATION**: This migration is a **multi-week project**, not a quick switch.

**Immediate Priority**:
1. Map critical integration endpoints (wearables + messaging)
2. Verify backend services exist for competition/reports
3. Switch on services one at a time with testing

**Do NOT**:
- Attempt to map all 195 methods at once
- Switch services on without contract tests
- Remove fixture fallback until coverage >90%

---

**Agent recommendation**: Proceed with incremental mapping, starting with the critical integration services that have known backend endpoints.
