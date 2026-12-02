# academorix/assistant

## Unreleased

- `planner_advise_options` (ACA-1310): read-only Planner advice, offered on a planner page only; the planner decides who
  may read and works the advice out; an answer calling a layout approved, certified or safe is held (`layoutClaims`).
  The planner is called through the context builders (`plannerAccessContext`, `planAdviceContext`), and the tool's name is
  declared beside it (`planner-names.function.ts`) and only registered by `AGENT_TOOL_NAMES` (ADR 0084 ratchets).

- File added (repo layout, Window B)
