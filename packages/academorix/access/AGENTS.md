# @academorix/access — agent rules

- The server's answer is the authority. Clients use `useCan` only to hide UI and never recompute a
  permission to grant access.
- `restricted` permissions (safeguarding cases, the medical card) are never reached by a wildcard. Add
  them explicitly to a role.
- Conditions (`own-teams`, `own-children`, `self`, `own-records`) are pure predicates over subject and
  object. Keep them pure: no I/O.
- The definitions in `src/iam/` are the product's catalog and roles. A new role or permission is added
  here in a reviewed change, with a test. The engine itself lives in `@academorix/iam` and names no
  product; do not add a permission, role or product word there.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Subject and owner ids on grants and objects (`ownerIds`) | in memory; grants stored by the backend | Reveal guardian and child relationships; visible to the owner and admins only |
| Role assignments and grant expiry | grants on scope paths | Not personal data in itself; tied to a person by id |
| Access-log entries (who viewed a child's record: actor name, role, reason, time) | projected in memory from audit events; stored by the audit service | The child's guardians (minus safeguarding reads) and console staff |
