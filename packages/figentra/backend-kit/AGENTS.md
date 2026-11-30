# @academorix/backend-kit — agent rules

Follow apps/academorix/docs/src/internal/standards/package.md (ADR 0010): logic in `src/core/`, types and constants in
`src/contracts/`, the public surface only in `src/index.ts`. No imports from `services/`, `apps/` or another
package's `src/`; no product literal (brand, locale list, URL) — expose a `define*()` factory instead.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| none | — | — |
