# @academorix/workflows — agent rules

- A library, not a service. No Encore import, no product literal, no workflow definitions here —
  workflows live in the service that owns their steps.
- Tenant and actor come from `AuthData` at `start()`; never from input. `"system"` scope and
  `startSystem` are for platform-operator / cron code only.
- Run, step and outbox tables stay under RLS (ENABLE + FORCE). `workflow_queue` must never hold
  tenant data — only ids, step names, kinds and times.
- Never publish an event from inside a step: use `ctx.emit()` (the outbox).
- Mapping functions are pure and synchronous; step names are unique per workflow.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Run inputs, step outputs, compensate inputs, outbox payloads (may hold public ids and whatever a service's steps pass) | the owning service's `workflow_runs` / `workflow_steps` / `workflow_outbox`, under RLS | keep special-category values out (pass ids, read the record in the step); the console masks inputs like the audit log |
| Actor (`usr_…` or `system`) | `workflow_runs.actor` | operators and the tenant's `workflows.view` holders |
