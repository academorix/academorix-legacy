# Entity Fix Playbook - Lessons Learned

## Problem Pattern

### Root Cause
Services were importing entities with short names that didn't match the exported entity names with prefixes:
- Imported: `AuthorisationRow`
- Exported: `PickupAuthorisationRow`

### Why This Happened
1. **Naming convention evolution**: Entity names evolved to be more specific (adding prefixes)
2. **Read model confusion**: Some entities are read model projections from other services
3. **Missing entity definitions**: Read model tables existed in migrations but not as entity definitions

## Solution Strategy

### Phase 1: Diagnosis
```bash
# 1. Count total errors
cd services && pnpm typecheck 2>&1 | grep "error TS" | wc -l

# 2. Filter entity errors
cd services && pnpm typecheck 2>&1 | grep "has no exported member"

# 3. List actual exports
grep "export const.*Row = defineEntity" entities.ts

# 4. Find what's being imported
grep "import.*from './entities'" *.ts
```

### Phase 2: Assessment
1. **Categorize by service**: Group errors by service
2. **Identify patterns**: Find common naming mismatches
3. **Check migrations**: Verify tables exist in schema
4. **Determine ownership**: Which service should own which entity

### Phase 3: Implementation
1. **Add missing entities**: Define entities for existing tables
2. **Add aliases**: Create backward compatibility aliases
3. **Fix imports**: Update incorrect import statements
4. **Verify each fix**: Run typecheck after each change

## Best Practices

### 1. Entity Naming Convention
```typescript
// Good: Descriptive, prefix indicates domain
export const PickupAuthorisationRow = defineEntity({...})
export const SafeguardingCaseRow = defineEntity({...})

// Avoid: Generic names that could collide
export const AuthorisationRow = defineEntity({...}) // Ambiguous
```

### 2. Backward Compatibility
```typescript
// Add aliases when renaming
export const NewEntityRow = defineEntity({...})
export const OldEntityRow = NewEntityRow; // Alias
```

### 3. Read Model Entities
```typescript
// Clearly document read model entities
/**
 * Read model entity projected from people service.
 * Owned by people service, projected to safety for local queries.
 */
export const AthleteRow = defineEntity({...})
```

### 4. Service Boundaries
- Each service should define its own entities
- Read model projections should be clearly documented
- Avoid circular dependencies between service entity definitions

## Common Pitfalls

### 1. ❌ Forgetting to Export Types
```typescript
// ❌ Wrong
export const AuthorisationRow = PickupAuthorisationRow;

// ✅ Correct
export const AuthorisationRow = PickupAuthorisationRow;
export type Authorisation = PickupAuthorisation;
```

### 2. ❌ Creating Entities for Non-Existent Tables
```typescript
// ❌ Wrong - table doesn't exist
export const MyEntityRow = defineEntity({
  tableName: "non_existent_table", // Will fail at runtime
  ...
});

// ✅ Correct - check migrations first
// 1. Open migrations/1_safety.up.sql
// 2. Verify CREATE TABLE statement exists
// 3. Then define entity
```

### 3. ❌ Importing from Wrong Service
```typescript
// ❌ Wrong - AthleteRow imported from safety but owned by people
import { AthleteRow } from "../safety/entities";

// ✅ Correct - Import from owner service
import { AthleteRow } from "../people/entities";

// ✅ Also correct - Use local read model projection
import { AthleteRow } from "./entities"; // If projected locally
```

## Tooling Recommendations

### 1. Entity Linter Rule
Create a custom lint rule that checks:
- All entity imports resolve correctly
- No duplicate entity names across services
- Type aliases exist for all entity aliases

### 2. Entity Registry
Maintain a central registry documenting:
```typescript
// services/ENTITY_REGISTRY.md
| Entity | Owner Service | Table | Type |
|--------|--------------|-------|------|
| AthleteRow | people | athletes | master |
| AthleteRow | safety | athletes | read_model |
| PickupAuthorisationRow | safety | pickup_authorisations | master |
```

### 3. Migration Validator
Create a pre-commit hook that:
```bash
# Checks that all tables in migrations have corresponding entity definitions
./scripts/validate-entities.sh
```

## Verification Checklist

When fixing entity errors, verify:

- [ ] Typecheck passes with 0 entity errors
- [ ] All entity definitions have corresponding tables
- [ ] All entity aliases have type exports
- [ ] Read model entities are documented
- [ ] No duplicate entity names across services
- [ ] Service boundaries respected (no circular imports)
- [ ] Migration files match entity definitions

## Time Estimates

For future reference, entity fix missions:

- **Small** (<10 errors): 30 minutes
- **Medium** (10-50 errors): 1-2 hours
- **Large** (50-100 errors): 2-4 hours
- **Enterprise** (100+ errors): 1 day

This mission: **30 minutes** for 13 entity errors + client name fixes

## Commands Reference

```bash
# Quick entity error check
alias check-entities='cd services && pnpm typecheck 2>&1 | grep "has no exported member"'

# Count total errors
alias check-errors='cd services && pnpm typecheck 2>&1 | grep "error TS" | wc -l'

# List entity exports
alias list-entities='grep "export const.*Row = defineEntity" **/entities.ts'

# Find entity imports
alias find-entity-imports='grep -r "import.*from.*entities" --include="*.ts"'
```

---

**Documentation**: Entity Fix Playbook v1.0  
**Author**: Entity Fix Agent  
**Date**: 2026-09-30
