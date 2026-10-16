# @academorix/workflows — agent rules

Follow docs/standards/package.md (ADR 0010): logic in `src/core/`, types and constants in
`src/contracts/`, the public surface only in `src/index.ts`. No imports from `services/`, `apps/` or another
package's `src/`; no product literal (brand, locale list, URL) — expose a `define*()` factory instead.
Relative imports inside the package (not `#core/*`): Encore's bundler compiles this source into the backend.

- Never import `encore.dev`: the hosting service declares its `CronJob`, endpoints and topics literally.
- Every query runs inside `withTenant` for the run's tenant and names `tenant_id` explicitly as well; the
  tenant comes from the caller's session, never from a run's input.
- Never edit `workflowMigrationSql()` in a way that changes an applied migration: add a new template
  function for the next migration instead (services assert their file equals the generator).
- Lifecycle events carry ids, names and an error line only — never an input or output.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Run actor (user id + display name of who started it) | the hosting service's `workflow_runs.actor` | shown as "Started by" to `workflows.view` staff; deleted with the run after 30 days (failed: 90) and on tenant erasure |
| Step inputs / outputs / outbox payloads | `workflow_runs.input`, `workflow_steps.output`, `workflow_outbox.payload` | ids, dates, enums and amounts by rule; never returned to a client (the console sees `facts` only) |
| Step error lines | `workflow_steps.error`, `workflow_runs.error` | the step's own message (≤ 500 chars) — steps must not put personal data in an error |
