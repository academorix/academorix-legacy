-- The self-hosted Chatwoot support chat was cancelled on 29 Nov 2026 (CTO ruling 30 Nov 2026,
-- ACA-2838): support runs on Zoho Desk. It is no longer a provider, so its site-fields row goes. The
-- provider list is read from provider-catalogue.ts, which no longer has a `chatwoot` entry. As in
-- migration 6, a row an operator has edited (`changed_by` set: wording, purpose, location) is left
-- alone: the code no longer lists the key, so the row is never shown, and nothing an operator wrote
-- is dropped without a choice. Idempotent: a second run deletes nothing. `website_changes` is
-- append-only history and is left as it is.
DELETE FROM website_providers WHERE key = 'chatwoot' AND changed_by IS NULL;
