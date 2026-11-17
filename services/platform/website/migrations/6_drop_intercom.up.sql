-- Intercom is out of the Academorix stack (owner, 15 and 16 Nov 2026): it is not an integration, not a
-- provider and not a subprocessor, so its site-fields row goes. The provider list is read from
-- provider-catalogue.ts, which no longer has an `intercom` entry. Idempotent: a second run deletes
-- nothing. `website_changes` is append-only history and is left as it is.
DELETE FROM website_providers WHERE key = 'intercom';
