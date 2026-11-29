-- ACA-1463 (ID-D13): an academy connects its own single sign-on too (sso.ts). Its members sign in
-- through it; it maps no groups, makes no accounts and has no SCIM (enforced in sso.ts). The
-- connection's realm id is the academy's public id (ten_…), like the realm-host tables.
ALTER TABLE sso_connections DROP CONSTRAINT IF EXISTS sso_connections_realm_kind_check;
ALTER TABLE sso_connections ADD CONSTRAINT sso_connections_realm_kind_check
  CHECK (realm_kind IN ('organization', 'authority', 'academy'));
