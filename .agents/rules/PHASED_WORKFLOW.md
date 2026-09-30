# Phased Execution Workflow Configuration

This configuration prevents context explosion by implementing proactive compaction.

## Components

### 1. Context Health Hook (`.claude/hooks/context-health.mjs`)

- Fires every 10 tool calls
- Reminds agent to work in phases
- Suggests compacting at natural boundaries

### 2. Session Context Hook (`.claude/hooks/session-context.mjs`)

- Restores invariants after `/compact`
- Ensures critical architecture rules survive compaction
- Runs on startup, resume, compact, clear

### 3. Phased Execution Guide (`.claude/rules/phased-execution.md`)

- Pattern language for breaking work into phases
- Best practices for load-on-demand
- Example workflows

### 4. Context Management Guide (`.claude/rules/context-management.md`)

- Diagnosis framework for context explosion
- Strategies for managing large tasks
- Compaction rituals

## How It Works

```
Repository
    ↓
Cline (load AGENTS.md + CLAUDE.md)
    ↓
Task / Plan
    ↓
Small execution phases (8-12 tool calls)
    ↓  ↓  ↓
    [Context Health Hook reminds every 10 calls]
    ↓
Complete phase → Document → Compact
    ↓
Session Hook restores invariants
    ↓
Continue with clean context
```

## Workflow Example

**Phase 1: Understand** (~8 tool calls)

```bash
1. Read architecture.md (focused section)
2. Read entity schema
3. Search for similar patterns
4. Summarize: "Need to add X to service Y, following pattern Z"
```

→ `/compact` (reminded at tool call 10)

**Phase 2: Data layer** (~7 tool calls)

```bash
1. Load db.ts for target service
2. Write schema changes
3. Generate migration
4. Test migration
```

→ `/compact`

**Phase 3: API layer** (~9 tool calls)

```bash
1. Load api pattern
2. Implement endpoint
3. Add validation + authz
4. Test
```

→ `/compact`

**Phase 4: Integration** (~6 tool calls)

```bash
1. Regenerate client
2. E2E test
3. Changeset
4. Verify
```

Total: 30 tool calls across 4 phases with clean context throughout.

## Configuration

`settings.json`

```json
{
  "hooks": {
    "PreToolUse": [
      // ... existing hooks ...
      {
        "matcher": ".*",
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PROJECT_DIR}/.claude/hooks/context-health.mjs\"",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

## Monitoring

The hook outputs:

```
[CONTEXT HEALTH — Phase 1]
Tool calls: 10 | Consider:
- Complete current unit of work
- Summarize progress in a mission log
- Run `/compact` to reset context before the next phase
- Load only needed files for next task

Prefer: Small execution phases → Compact → Continue
Avoid: Giant conversation → Context exceeded
```

This gets injected as additional context, gently guiding the agent without blocking.

## Tuning

Adjust `PHASE_SIZE` in `context-health.mjs`:

- `10` = gentle reminders, trusted agent
- `8` = more frequent nudges
- `15` = larger tasks, more trust

## Anti-Patterns to Avoid

1. ❌ Reading everything upfront "just in case"
2. ❌ Chaining 20+ tool calls without compacting
3. ❌ Ignoring context health reminders
4. ❌ Compacting without documenting progress
5. ❌ Loading all previous files after compact

## Integration with Agents

When routing to specialist agents:

- Delivery orchestrator: plans phases upfront
- Service builder: executes one phase at a time
- Reviewers: work in single-pass, compact after review

Mission logs preserve handoffs across agent boundaries.
