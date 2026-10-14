# @academorix/settings — agent rules

- Every key is declared once with `defineSettings`, in the owning module's `settings.ts`. Reviewers
  read every key in a pull request.
- A `secret` setting is write-only: never return its value, never log it, never put it in an audit
  diff. Use `maskForAudit`.
- A `pii` setting is masked in audit diffs (`••••` plus the last two characters).
- Stricter-only: a lower layer may tighten a value, never loosen a locked one. Keep this in the
  resolver, not in the call site.
- The core holds no product literal. Plans, labels and options arrive in the definitions.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Setting values (general) | resolved from definitions; stored by the settings service | Not personal data by default |
| Secret setting values (for example provider credentials) | the settings service only; a human sets the value | Write-only; the audit and the client see "set" or "cleared" |
| PII-sensitive settings (for example a member's analytics consent) | the settings service, user scope | Masked in audit diffs; the history is the consent record |
