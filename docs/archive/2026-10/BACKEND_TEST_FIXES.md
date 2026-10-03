# Backend Test Fixes - Summary

## Issues Fixed

### 1. Encore API Path Parameter Errors
**Error**: "request schema must be defined when having path parameters"

**Fix**: 
- Created explicit request interface types for all endpoints with path parameters
- Changed from inline types to named interfaces
- Applied correct pattern: `async (req: RequestType): Promise<ResponseType> => guard(async () => { ... })`

**Files Modified**:
- `services/scheduling/api.ts`:
  - Added `UpdateRosterRoleRequest` interface
  - Added `GetTeamRosterRequest` interface
  - Fixed `updateRosterRole` and `getTeamRoster` endpoints

- `services/structure/api.ts`:
  - Changed `Id<K>` types to `string` in request schemas
  - Added `parseId` calls to validate path parameters

### 2. Encore Id Type Incompatibility
**Error**: "template literal expression not yet supported"

**Root Cause**: 
Encore's static analyzer cannot handle complex TypeScript template literal types like:
```typescript
export type Id<K extends IdKind> = `${(typeof ID_PREFIX)[K]}_${string}` & { readonly __kind?: K };
```

**Fix**: 
- Changed `Id<K>` type to use simple branded string type:
```typescript
export type Id<K extends IdKind> = string & { readonly __kind?: K; readonly __brand?: K };
```

- Changed all API schema types to use plain `string` instead of `Id<K>`
- Added `parseId()` calls in request handlers to validate string IDs

**Files Modified**:
- `packages/domain/src/ids.ts`: Simplified Id type
- `services/structure/wire.ts`: Changed all Id<K> fields to string
- `services/structure/api.ts`: Changed request schema types
- `services/structure/events.ts`: Changed event types
- `services/structure/rollover.ts`: Changed request schema types
- `services/scheduling/api.ts`: Changed request schema types

### 3. Duplicate PubSub Topics
**Error**: "PubSub topic with this name already defined"

**Root Cause**: 
Topics `seasonChanged`, `ageRuleChanged`, and `windowChanged` were defined in both `tenancy/events.ts` and `structure/events.ts`

**Fix**: 
- Removed duplicate topic definitions from `structure/events.ts`
- Re-exported topics from `tenancy/events.ts` in `structure/events.ts`
- Topics are now defined once in `tenancy` service and imported where needed

**Files Modified**:
- `services/structure/events.ts`: Removed duplicate topic definitions, added re-exports

## Verification

All compilation errors have been fixed. The test suite now fails only because Docker is not running:

```
error: The docker daemon is not running. Start it first.
```

## Next Steps

1. Start Docker Desktop
2. Run `cd services && pnpm test` to verify all tests pass
3. Fix any runtime test failures (likely related to the Id type changes)

## Notes

### Type Safety
The Id type changes maintain type safety in application code while being compatible with Encore's static analyzer:
- Internal code still uses `Id<K>` for type safety
- API boundaries use `string` for Encore compatibility  
- `parseId()` validates strings and converts to Id types

### Breaking Changes
- All API request/response types now use plain strings instead of Id types
- Event payloads use plain strings for IDs
- Client code parsing these responses will need to validate IDs if needed
