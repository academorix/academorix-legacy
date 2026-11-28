-- ACA-2446: an "AI suggested" mark on the operator trail. An action the operator confirmed on an
-- Ops assistant card is written with origin 'assistant'; an action typed on a page keeps NULL.
-- It is a mark only (the operator still confirmed; the endpoint checks everything as before).
-- The table stays append-only (migration 8): adding a nullable column and a CHECK changes no row,
-- and no UPDATE or DELETE runs here. Existing rows read as typed by the operator (NULL).
ALTER TABLE operator_tenant_log ADD COLUMN origin TEXT NULL;

ALTER TABLE operator_tenant_log
  ADD CONSTRAINT operator_tenant_log_origin_known CHECK (origin IS NULL OR origin IN ('assistant'));
