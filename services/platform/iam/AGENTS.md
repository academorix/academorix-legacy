# iam — agent notes

- Decisions are `@academorix/iam`'s. Add a permission to its catalog and a role bundle there;
  this service stores grants and serves decisions.
- Restricted permissions (safeguarding, medical, audit reveals) are never reached by `*`.
  A grant that confers one unconditionally can only be given by someone who holds it there.
- Every grant write bumps `grant_versions` for (tenant, subject) in the same transaction.
- Revocation is soft (`revoked_at`); nothing is deleted.
- Organization grants (BL 2.12, ADR 0025): `origin_account_id` tags a grant materialised from a
  tenancy organization role (`syncOrganizationGrant`, internal, AuthData bound per academy).
  Only that endpoint writes or revokes tagged grants by origin; it never touches a grant with
  `origin_account_id` null.

## PII

| Data                                     | Table    | Class    | Notes                                                                   |
| ---------------------------------------- | -------- | -------- | ----------------------------------------------------------------------- |
| Who holds which access, and why (`note`) | `grants` | internal | staff with `iam.grants.view`; notes may name people — keep them factual |
| Subject / creator user ids               | `grants` | internal | internal UUIDs never leave the API (public `usr_…`)                     |
| Organization a grant came from           | `grants.origin_account_id` | internal | the organization (`acc_…`) whose role it materialises; no personal data |
