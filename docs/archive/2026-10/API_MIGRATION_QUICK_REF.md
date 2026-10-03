# API Migration Quick Reference

## Current Status ✅

**HTTP is ALREADY the default mode:**
- Mobile: `EXPO_PUBLIC_API_MODE=http` (in .env.example)
- Console: `VITE_API_MODE=http` (in .env.example)
- Production: Already HTTP-only (strict mode)

## The Problem ❌

**195 methods (40.6%) still use fixtures** because:
- Backend endpoints exist ✅
- Generated client has methods ✅
- BUT: Routes never mapped to HTTP_ROUTES ❌

## The Solution 🔧

**Map the routes**. Example:

```typescript
// packages/api/src/http/routes-wearables.ts
export const WEARABLES_ROUTES: HttpRoutes = {
  footbarStatus: {
    service: "wearables",
    endpoint: "GET /wearables/footbar/status/:athleteId",
    impl: (c) => (athleteId) => wire(c.enc.wearables.footbarStatus({ athleteId })),
  },
  // ... 11 more methods
};
```

## Files to Create

**Week 1** (Critical - 42 methods):
1. `packages/api/src/http/routes-wearables.ts` (12 methods)
2. `packages/api/src/http/routes-calendar-sync.ts` (7 methods)
3. `packages/api/src/http/routes-messaging.ts` (12 methods)

**Week 2** (Core - 36 methods):
4. `packages/api/src/http/routes-competition.ts` (12 methods)
5. `packages/api/src/http/routes-reports.ts` (12 methods)
6. `packages/api/src/http/routes-person-registry.ts` (7 methods)

## Services Summary

| Service | Backend | Generated | Routes | Status |
|---------|---------|-----------|--------|--------|
| wearables | ✅ | ✅ | ❌ | **MAP NOW** |
| calendar-sync | ✅ | ✅ | ❌ | **MAP NOW** |
| messaging | ✅ | ✅ | ❌ | **MAP NOW** |
| competition | ✅ | ✅ | ❌ | Week 2 |
| reports | ✅ | ✅ | ❌ | Week 2 |
| person-registry | ✅ | ✅ | ❌ | Week 2 |

## Process

```bash
# For each service:

# 1. Check generated client
grep -A 100 "export namespace <service>" packages/api/src/generated/encore-client.ts

# 2. Check backend endpoints
grep -r "^export.*api(" services/<service>/*.ts

# 3. Create routes file
# packages/api/src/http/routes-<service>.ts

# 4. Import in routes.ts
import { SERVICE_ROUTES } from "./routes-<service>";
...SERVICE_ROUTES,

# 5. Add to DEFAULT_HTTP_SERVICES
"<service>",

# 6. Test
pnpm api:coverage --markdown
pnpm verify:fast
```

## Coverage Goal

- **Now**: 270 methods (56%)
- **Week 1**: 312 methods (65%)
- **Week 2**: 348 methods (72%)
- **Week 3**: 380 methods (79%)

## Commands

```bash
# Check coverage
pnpm api:coverage --markdown

# Typecheck
pnpm verify:fast

# Generate client (if needed)
cd services && pnpm gen:client

# Update table in TASKS.md (lines 1182-1201)
pnpm api:coverage --markdown > coverage.txt
```

## Template

```typescript
// packages/api/src/http/routes-<service>.ts

import type { HttpRoutes } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
const w = <T>(v: T) => v as Writable<T>;

export const SERVICE_ROUTES: HttpRoutes = {
  methodName: {
    service: "<service>",
    endpoint: "GET|POST /path",
    impl: (c) => (params) => wire(c.enc.<service>.method({ params })),
  },
};
```

## Start Here

```bash
# Create first route file:
cat packages/api/src/generated/encore-client.ts | grep -A 200 "export namespace wearables"
# Then create: packages/api/src/http/routes-wearables.ts
```

---

**See detailed plans in:**
- `API_MIGRATION_FINAL_SUMMARY.md` - Complete analysis
- `API_MIGRATION_EXECUTION_PLAN.md` - Week-by-week plan
- `API_MIGRATION_REPORT.md` - Full report
