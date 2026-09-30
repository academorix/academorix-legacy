---
name: ai-mcp-tools
description: How platform/ai exposes capabilities to agents as MCP tools — same authorization as humans, tools derived from the registry, request context (agent, human actor, tenant), risk-based confirmation and budgets, redacted audit. Use when building or reviewing anything an AI can call.
---
# MCP tools (AI is an actor, not the executor)

`Human/AI → same iam.check() → capability`. The AI never gets SQL, secrets, shell, or unfiltered HTTP. A tool is a projection of a registered capability, nothing more.

## Derivation
For each registry entry with `ai: { discoverable: true }`: `name` = capability key with dots → underscores (`academorix_attendance_record`), `description` from the endpoint docblock + risk, `inputSchema` from the request interface (Encore's schema), `annotations { risk, permissions, approval }`.

## Request context (all three required)
`agentId` · `humanActorId` (+ session) · `tenantId`. `listTools()` returns only entries whose permissions the **human** holds in that tenant (via `iam` effective perms). `callTool()` re-checks server-side — visibility is convenience, not authority.

| Risk | Default |
|---|---|
| Read | execute |
| Write | execute within budget (actions per request, tokens); else `approval_required` |
| Destructive / Financial / Security | create an approval record → return `{ status: "pending", approvalId }`; execute only after a human approves |

Budgets per role from `platform/ai` config; exhausted → `resource_exhausted` even when authorized.

## Audit and metering
Every call → `audit` entry: agent, human, tenant, capability, redacted input (fields marked sensitive in the registry), result status, approval id; `usage` meters tokens/cost per tenant; the AI registry records model + prompt version that produced the output.

## Tests
A coach sees `academorix_attendance_record` but not `figentra_iam_grant_create`; a Financial tool returns `pending` without approval; an approved call executes exactly once.
