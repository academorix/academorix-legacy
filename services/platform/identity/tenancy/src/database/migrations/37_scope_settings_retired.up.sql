-- Row 2.8d (spec 049): settings pages now live in the Settings Service as the keys
-- `pages.<page>` (services/platform/identity/tenancy/src/modules/tenancy/functions/settings.function.ts), read and written through
-- GET|PATCH /settings/:key. An academy's rows are copied into Setting Values on its first read or
-- write (account.ts `moveLegacyPages`) and deleted here afterwards; nothing writes this table any
-- more. Drop it in a later migration once every academy has been moved.
COMMENT ON TABLE scope_settings IS
  'RETIRED (2.8d): moved to Setting Values pages.<page> on first access; drop when empty everywhere';
