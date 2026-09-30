# Phased Execution Workflow

Prevent context explosion by working in small, completable phases with proactive compaction.

## The Problem

```
One giant conversation
    ↓
33+ tool calls
    ↓
all previous tool output
    ↓
all file contents
    ↓
all edits
    ↓
all reasoning
    ↓
194K tokens
    ↓
💥 context exceeded
```

## The Solution

```
Repository
    ↓
Cline
    ↓
Task / Plan
    ↓
Small execution phases (8-12 tool calls each)
    ↓
Compact / summarize
    ↓
Continue with clean context
```

## Workflow Pattern

### Phase 1: Understand & Plan (8-10 tool calls max)

```bash
# Read architecture docs
# Read schemas/specs
# Search for patterns
# Identify files to touch
# STOP and summarize
```

→ Run `/compact` to clear tool outputs

### Phase 2: Implement Unit 1 (8-10 tool calls)

```bash
# Read specific files needed
# Make targeted edits
# Run focused tests
# Document progress in mission log
# STOP and summarize
```

→ Run `/compact`

### Phase 3: Implement Unit 2 (8-10 tool calls)

```bash
# Load fresh context
# Implement next unit
# Validate
# Document
```

→ Run `/compact`

### Phase N: Finalize

```bash
# Integration test
# Update docs
# Create changeset
# Verify
```

## Triggers for Compaction

1. **Automatic**: After every 10 tool calls, the context-health hook reminds you
2. **Manual**: When you notice:
   - 5+ file reads in a single response
   - Large file contents (>30KB) in context
   - Complex reasoning chain finished
   - Unit of work completed

## Hook Configuration

The `context-health.mjs` hook fires on every 10th tool call with a reminder:

```
[CONTEXT HEALTH — Phase 2]
Tool calls: 20 | Consider:
- Complete current unit of work
- Summarize progress in a mission log
- Run `/compact` to reset context before the next phase
- Load only needed files for next task

Prefer: Small execution phases → Compact → Continue
Avoid: Giant conversation → Context exceeded
```

## Best Practices

### DO

- ✅ Work in phases aligned with natural units of work
- ✅ Use mission logs to preserve progress across compaction
- ✅ Load only files needed for the current phase
- ✅ Compact after reading large files, even mid-phase
- ✅ Summarize before compacting

### DON'T

- ❌ Read everything upfront "just in case"
- ❌ Chain 20+ tool calls in one go
- ❌ Keep large file contents in context after use
- ❌ Continue without compacting when reminded

## Integration with Session Hook

The `session-context.mjs` hook restores invariants after compaction:

- Architecture rules
- Tenancy isolation requirements
- Auth/authz contracts
- Data layer patterns

This ensures critical context survives across phases.

## Example: Implement a New Endpoint

### Phase 1: Design (10 min, ~8 tool calls)

```
1. Read service architecture plan
2. Read existing endpoint patterns
3. Read schema for involved entities
4. Search for similar endpoints
5. Summarize: contract, placement, approach
```

→ `/compact`

### Phase 2: Schema (8 min, ~6 tool calls)

```
1. Read db.ts for the service
2. Read scopedTable patterns
3. Add columns/tables
4. Generate migration
5. Verify migration
```

→ `/compact`

### Phase 3: API (10 min, ~9 tool calls)

```
1. Read api conventions
2. Read similar endpoint for reference
3. Implement handler
4. Add auth check
5. Add tenant isolation
6. Test with `encore test`
```

→ `/compact`

### Phase 4: Client & Docs (8 min, ~7 tool calls)

```
1. Regenerate client
2. Update API docs
3. Add changeset
4. Final `pnpm verify`
```

**Total: ~36 tool calls across 4 phases = clean context throughout**
