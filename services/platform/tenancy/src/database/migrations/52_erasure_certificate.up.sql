-- The certificate of erasure (ACA-854, docs/policies/tenant-erasure.md). `tenants` is the global
-- registry (no RLS). The owner is the user who held the owner role when closing started: every
-- read of the certificate is checked against this id (the academy's grants are erased with it).
-- The certificate itself is a private file in platform/files; the row keeps its id, when it was
-- issued and, after retention.audit.years, when the daily sweep deleted it. Ids and dates only.
ALTER TABLE tenants
  ADD COLUMN closure_owner_user_id          uuid,         -- owner when closing started
  ADD COLUMN erasure_certificate_file_id    uuid,         -- platform/files erasure_certificates.id
  ADD COLUMN erasure_certificate_issued_at  timestamptz,
  ADD COLUMN erasure_certificate_deleted_at timestamptz;  -- end of retention.audit.years
