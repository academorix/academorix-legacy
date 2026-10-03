# API Migration Final Summary

**Agent**: API MIGRATION AGENT  
**Date**: 2026-09-30  
**Mission**: Assess API migration status and create execution plan

---

## CRITICAL FINDINGS

### ✅ Good News

1. **HTTP mode is ALREADY DEFAULT**
   - Mobile: `EXPO_PUBLIC_API_MODE=http` in .env.example
   - Console: `VITE_API_MODE=http` in .env.example
   - Production: Already HTTP-only (strict mode)

2. **Generated client is COMPLETE**
   - All backend services already in `packages/api/src/generated/encore-client.ts`
   - Wearables, calendar-sync, messaging, competition, reports - ALL GENERATED

3. **Core flows WORK**
   - 270 methods (56%) already mapped and switched on
   - Athletes, sessions, attendance, billing - all functional over HTTP

4. **Backend services EXIST**
   - wearables ✅ (connect.ts, sessions.ts, epts.ts, integration.ts)
   - calendar-sync ✅ (api.ts)
   - messaging ✅ (api.ts)
   - competition ✅ (api.ts)
   - reports ✅ (api.ts)
   - All with working endpoints and tests

### ⚠️ Gap Analysis

**What's Missing**: Route mappings in `packages/api/src/http/routes*.ts`

**Current Coverage**:
- HTTP: 270 methods (56.1%)
- Ready (mapped, not switched): 16 methods (3.3%)
- Fixture (not mapped): 195 methods (40.6%)

**Services with Backend but No Routes**:
1. **wearables** - 12 endpoints generated, 0 routes mapped
2. **calendar-sync** - 7 endpoints generated, 0 routes mapped
3. **messaging** - ~12 endpoints generated, 0 routes mapped
4. **competition** - ~12 endpoints generated, 0 routes mapped
5. **reports** - ~12 endpoints generated, 0 routes mapped
6. **person-registry** - ~7 endpoints generated, 0 routes mapped

---

## Root Cause

**The backend agents completed their work, but the API client routes were never added.**

From TASKS.md (line 1252):
> "Open: wiring the `@academorix/api` http adapter to these endpoints"

This is exactly what needs to be done - the generated client has the methods, but `HTTP_ROUTES` in `packages/api/src/http/routes.ts` doesn't map them.

---

## Solution: Route Mapping

### What Needs to Be Done

For each service that has backend endpoints:

```typescript
// packages/api/src/http/routes-<service>.ts (NEW FILE)

import type { HttpRoutes } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const WEARABLES_ROUTES: HttpRoutes = {
  // Map contract method → generated client method
  footbarStatus: {
    service: "wearables",
    endpoint: "GET /wearables/footbar/status/:athleteId",
    impl: (c) => (athleteId) => wire(c.enc.wearables.footbarStatus({ athleteId })),
  },
  // ... 11 more methods
};
```

### Process for Each Service

```bash
# 1. Check generated client methods
grep -A 50 "export namespace wearables" packages/api/src/generated/encore-client.ts

# 2. Check backend endpoints
grep -r "^export.*api(" services/wearables/*.ts

# 3. Create routes file
# Edit packages/api/src/http/routes-wearables.ts

# 4. Import in routes.ts
# Add: import { WEARABLES_ROUTES } from "./routes-wearables";
# Add: ...WEARABLES_ROUTES to HTTP_ROUTES

# 5. Add to DEFAULT_HTTP_SERVICES
# Edit packages/api/src/http/routes.ts

# 6. Test
pnpm api:coverage --markdown
pnpm verify:fast

# 7. Record smoke test
./scripts/smoke:http --record --service=wearables
```

---

## Execution Plan

### Week 1: Critical Services (42 methods)

**Day 1-2: Wearables (12 methods)**
- Read generated client: `wearables` namespace
- Map: footbarStatus, connectFootbar, confirmFootbarConnect, disconnectFootbar
- Map: wearableSessions, wearableSession, teamLoad, eventLoad
- Map: quoteEpts, fetchEpts, eptsTimeline, footbarIntegration
- Create: `routes-wearables.ts`
- Add to DEFAULT_HTTP_SERVICES
- Test and verify

**Day 3-4: Calendar Sync (7 methods)**
- Map: myCalendars, connectCalendar, calendarSettings
- Map: syncCalendarNow, disconnectCalendar
- Map: syncStaffLinks (internal), renewCalendarChannels (cron)
- Create: `routes-calendar-sync.ts`
- Test

**Day 5: Messaging (12 methods)**
- Map: threads, thread, messages, sendMessage
- Map: markRead, reportMessage, searchMessages
- Map: broadcasts (if in contract)
- Create: `routes-messaging.ts`
- **CRITICAL**: Test RLS (guardian auto-copy, staff no-delete)
- Smoke test with real data

### Week 2: Core Modules (36 methods)

**Day 1-2: Competition (12 methods)**
- Map: competitions, competition, fixtures
- Map: results, standings, galaSessions
- Map: fixture generation endpoints
- Create: `routes-competition.ts`
- Test

**Day 3-4: Reports (12 methods)**
- Map: attendance, finance, retention reports
- Map: saved reports, schedules
- Map: export endpoints
- Create: `routes-reports.ts`
- Test

**Day 5: Person Registry (7 methods)**
- Map: persons, lookup, link-requests
- Map: sent/received, decide, end
- Create: `routes-person-registry.ts`
- Test

### Week 3: Polish & Verify (22+ methods)

- Map remaining development methods (tests, pathways, scouting)
- Map studio endpoints (if needed)
- Map front-desk endpoints (if needed)
- Switch on all services
- Full integration test suite
- Update TASKS.md coverage table
- Documentation

---

## Success Metrics

| Week | Target | Cumulative |
|------|--------|------------|
| Week 0 (Now) | 270 | 270 (56%) |
| Week 1 | +42 | 312 (65%) |
| Week 2 | +36 | 348 (72%) |
| Week 3 | +32 | 380 (79%) |

**Goal**: 380+ methods (80%+ coverage)

---

## Immediate Next Steps

### Start Here:

```bash
# 1. Check current generated client
cat packages/api/src/generated/encore-client.ts | grep -A 200 "export namespace wearables"

# 2. Check contract methods
cat packages/api/src/client.ts | grep -A 5 "footbarStatus"

# 3. Create first route file
# packages/api/src/http/routes-wearables.ts
```

### First File to Create:

```typescript
// packages/api/src/http/routes-wearables.ts

import type { HttpRoutes } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
const w = <T>(v: T) => v as Writable<T>;
type Writable<T> = T extends object 
  ? { -readonly [K in keyof T]: Writable<T[K]> } 
  : T;

export const WEARABLES_ROUTES: HttpRoutes = {
  // Footbar integration
  footbarStatus: {
    service: "wearables",
    endpoint: "GET /wearables/footbar/status/:athleteId",
    impl: (c) => (athleteId) => wire(c.enc.wearables.footbarStatus({ athleteId })),
  },
  connectFootbar: {
    service: "wearables",
    endpoint: "POST /wearables/footbar/connect",
    impl: (c) => (i) => wire(c.enc.wearables.connectFootbar(w(i))),
  },
  confirmFootbarConnect: {
    service: "wearables",
    endpoint: "POST /wearables/footbar/confirm",
    impl: (c) => (i) => wire(c.enc.wearables.confirmFootbarConnect(w(i))),
  },
  disconnectFootbar: {
    service: "wearables",
    endpoint: "POST /wearables/footbar/disconnect",
    impl: (c) => (i) => wire(c.enc.wearables.disconnectFootbar(w(i))),
  },
  
  // Sessions
  wearableSessions: {
    service: "wearables",
    endpoint: "GET /wearables/sessions",
    impl: (c) => async () => wire((await c.enc.wearables.wearableSessions()).sessions),
  },
  wearableSession: {
    service: "wearables",
    endpoint: "GET /wearables/sessions/:id",
    impl: (c) => (id) => wire(c.enc.wearables.wearableSession({ id })),
  },
  teamLoad: {
    service: "wearables",
    endpoint: "GET /wearables/teams/:teamId/load",
    impl: (c) => (teamId) => wire(c.enc.wearables.teamLoad({ teamId })),
  },
  eventLoad: {
    service: "wearables",
    endpoint: "GET /wearables/events/:eventId/load",
    impl: (c) => (eventId) => wire(c.enc.wearables.eventLoad({ eventId })),
  },
  
  // EPTS
  quoteEpts: {
    service: "wearables",
    endpoint: "POST /wearables/epts/quote",
    impl: (c) => (i) => wire(c.enc.wearables.quoteEpts(w(i))),
  },
  fetchEpts: {
    service: "wearables",
    endpoint: "POST /wearables/epts/fetch",
    impl: (c) => (i) => wire(c.enc.wearables.fetchEpts(w(i))),
  },
  eptsTimeline: {
    service: "wearables",
    endpoint: "GET /wearables/epts/timeline/:wearableSessionId",
    impl: (c) => (wearableSessionId) => wire(c.enc.wearables.eptsTimeline({ wearableSessionId })),
  },
  
  // Integration status
  footbarIntegration: {
    service: "wearables",
    endpoint: "GET /wearables/footbar-integration",
    impl: (c) => () => wire(c.enc.wearables.footbarIntegration()),
  },
};
```

---

## Documentation to Update

After each service:

1. **Update coverage table in TASKS.md**
   ```bash
   pnpm api:coverage --markdown > coverage.txt
   # Replace table in TASKS.md lines 1182-1201
   ```

2. **Add route files to git**
   ```bash
   git add packages/api/src/http/routes-*.ts
   ```

3. **Comment in routes.ts**
   ```typescript
   // Map wearables endpoints (agent-be-integrations, 2026-09-30)
   ...WEARABLES_ROUTES,
   ```

---

## Key Success Factors

✅ **Do This**:
- Map one service at a time
- Test after each service
- Keep fixture fallback until >90%
- Run contract tests
- Update coverage table

❌ **Don't Do This**:
- Map all 195 methods at once
- Remove fixture imports
- Skip contract tests
- Switch on services without testing

---

## Risk: Contract Drift

**Problem**: Generated client may not match contract interface

**Solution**: Create fit files for each service:
```typescript
// packages/api/src/http/routes-wearables.fit.ts

import type { AcademorixClient } from "../client";
import { HTTP_ROUTES } from "./routes";
import { ROUTE_SERVES } from "./routes.fit";

// Compile-time check that each route serves the contract
declare const wearablesFits: {
  [K in keyof Pick<AcademorixClient, "footbarStatus" | "connectFootbar">]:
    typeof HTTP_ROUTES[K] extends { impl: (ctx: any) => (args: any) => Promise<infer R> }
      ? R extends ReturnType<AcademorixClient[K]>
        ? true
        : never
      : never;
};
```

---

## Conclusion

**Status**: HTTP is already default, but 195 methods still use fixtures

**Root Cause**: Backend endpoints exist but routes were never mapped

**Solution**: Create 5-6 route files (week 1-2 work)

**Priority**: Start with wearables (safety-critical for session data)

**Ownership**: This is a well-defined, incremental task - route mapping

---

**RECOMMENDATION**: Execute the Week 1 plan, starting with `routes-wearables.ts`. This is straightforward work that enables critical features.
