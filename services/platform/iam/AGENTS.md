# iam — agent notes

- Decisions are `@academorix/iam`'s. Add a permission to its catalog and a role bundle there;
  this service stores grants and serves decisions.
- Restricted permissions (safeguarding, medical, audit reveals) are never reached by `*`.
  A grant that confers one unconditionally can only be given by someone who holds it there.
- Every grant write bumps `grant_versions` for (tenant, subject) in the same transaction.
- Revocation is soft (`revoked_at`); nothing is deleted.

## PII

| Data                                     | Table    | Class    | Notes                                                                   |
| ---------------------------------------- | -------- | -------- | ----------------------------------------------------------------------- |
| Who holds which access, and why (`note`) | `grants` | internal | staff with `iam.grants.view`; notes may name people — keep them factual |
| Subject / creator user ids               | `grants` | internal | internal UUIDs never leave the API (public `usr_…`)                     |
