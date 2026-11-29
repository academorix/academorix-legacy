-- Row 2.8 (spec 049 task 9): the academy's Tenant Theme Input moved to the Settings Service key
-- `branding.theme` (tenant scope). theme-store.ts copies each academy's value across on its first
-- read or write and sets this column to NULL. The column stays until every row is NULL (the move
-- is across databases, so SQL cannot do it); a later migration drops it.

COMMENT ON COLUMN tenants.theme IS
  'RETIRED (row 2.8): moved to the settings key branding.theme; holds only a not-yet-moved value';
