# @academorix/iam-core — agent rules

- Product-free (figentra family): never import an academorix-family package and never name the
  product. A product's catalog, roles and conditions live in its own package
  (`packages/academorix/iam`).
- The server's answer is the authority. Clients use `useCan` only to hide UI and never recompute a
  permission to grant access.
- `restricted` permissions are never reached by a wildcard. A product adds them explicitly to a role.
- Conditions are pure predicates over subject and object. Keep them pure: no I/O.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Subject and owner ids on grants and objects (`ownerIds`) | in memory; grants stored by the backend | Reveal relationships between people; visible to the owner and admins only |
| Role assignments and grant expiry | grants on scope paths | Not personal data in itself; tied to a person by id |
