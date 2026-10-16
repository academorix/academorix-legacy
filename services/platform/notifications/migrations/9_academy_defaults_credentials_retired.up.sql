-- Spec 049 task 9 (ADR 0029): this store moved into the Settings Service. A row is copied there on
-- the first read of its academy / member and then deleted; nothing writes here any more. Drop the
-- object in a later migration once every environment reads empty.

COMMENT ON TABLE academy_defaults IS 'Retired by spec 049 task 9: moved to Settings key notifications.defaults. Read-and-delete only; drop once empty.';
COMMENT ON TABLE provider_credentials IS 'Retired by spec 049 task 9: moved to Settings key the secret keys notifications.smsCredentials.<provider>. Read-and-delete only; drop once empty.';
