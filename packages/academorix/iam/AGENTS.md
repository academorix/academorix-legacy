# @academorix/iam — agent rules

- The server's answer is the authority. Clients use `useCan` only to hide UI and never recompute a
  permission to grant access.
- `restricted` permissions (safeguarding cases, the medical card) are never reached by a wildcard. Add
  them explicitly to a role.
- Conditions (`own-teams`, `own-children`, `self`, `own-records`) are pure predicates over subject and
  object. Keep them pure: no I/O.
- The catalog (`src/core/permissions/permissions.ts`) and the roles (`src/core/permissions/roles.ts`) are the product's definitions. A new
  role or permission is added there in a reviewed change, with a test; every key gets a risk level in
  `src/core/permissions/permission-risk.ts`.
- The engine is `@academorix/iam-core` (figentra family). Change it there, never fork it here.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Subject and owner ids on grants and objects (`ownerIds`) | in memory; grants stored by the backend | Reveal guardian and child relationships; visible to the owner and admins only |
| Role assignments and grant expiry | grants on scope paths | Not personal data in itself; tied to a person by id |
