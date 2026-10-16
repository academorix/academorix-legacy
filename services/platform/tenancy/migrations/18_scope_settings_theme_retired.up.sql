-- Spec 049 task 9 (ADR 0029): this store moved into the Settings Service. A row is copied there on
-- the first read of its academy / member and then deleted; nothing writes here any more. Drop the
-- object in a later migration once every environment reads empty.

COMMENT ON TABLE scope_settings IS 'Retired by spec 049 task 9: moved to Settings key pages.values (tenant and node scope). Read-and-delete only; drop once empty.';
COMMENT ON COLUMN tenants.theme IS 'Retired by spec 049 task 9: moved to Settings key branding.theme (tenant scope; swept hourly by tenancy-move-themes). Read-and-delete only; drop once empty.';
