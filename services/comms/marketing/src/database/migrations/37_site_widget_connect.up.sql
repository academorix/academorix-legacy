-- Connecting a WordPress plugin or a Shopify app to an academy (sites revamp wave 10, boards
-- EmbedWordPress, EmbedShopify, EmbedUsage, EmbedKeys; docs/integrations/CONNECT-CONTRACT.md).
--
-- A plugin or app asks to connect ONE shop address. An academy admin says yes in the console;
-- yes makes a new publishable key whose allowed sites are that address. Two parts:
--
-- site_connect_requests: the asking, GLOBAL by design (a plugin has no academy yet: no tenant, no
-- RLS). Written by the public `POST /sites/connect/requests`, read by the public poll, answered
-- by an admin in the console, which fills tenant_id / key_id / approved_by in the same
-- transaction as the key. The request code (in the approval address) and the poll value (only the
-- plugin holds it) are random 32 bytes; only their SHA-256 is stored. A request ends 10 minutes
-- after it is made, is single use, and is deleted a day after it ends. Personal data: the
-- approving member's user id only (the name is read from identity per request, never stored).
--
-- site_widget_keys.connect_*: which key a connection made, for the Usage and Keys cards
--   connect_platform  wordpress | shopify (null: a key made by hand)
--   connect_shop      the shop's address (an https origin), also on the key's allowed sites
--   connect_by        the admin who said yes
--   connect_at        when
--   connect_left_at   when the shop said it disconnected itself (public, advisory: it only marks
--                     the connection for the console; an admin removes the address)

CREATE TABLE site_connect_requests (
  code_hash    text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  poll_hash    text NOT NULL CHECK (poll_hash ~ '^[0-9a-f]{64}$'),
  platform     text NOT NULL CHECK (platform IN ('wordpress', 'shopify')),
  shop         text NOT NULL CHECK (length(shop) BETWEEN 9 AND 300),
  return_path  text NULL CHECK (return_path IS NULL OR length(return_path) <= 200),
  state        text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'declined')),
  expires_at   timestamptz NOT NULL,
  tenant_id    uuid NULL,
  key_id       text NULL,
  approved_by  uuid NULL,
  decided_at   timestamptz NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_connect_requests_approved_all CHECK (
    state <> 'approved' OR (tenant_id IS NOT NULL AND key_id IS NOT NULL AND approved_by IS NOT NULL)
  )
);
CREATE INDEX site_connect_requests_expiry_idx ON site_connect_requests (expires_at);

ALTER TABLE site_widget_keys
  ADD COLUMN connect_platform text NULL CHECK (connect_platform IN ('wordpress', 'shopify')),
  ADD COLUMN connect_shop text NULL,
  ADD COLUMN connect_by uuid NULL,
  ADD COLUMN connect_at timestamptz NULL,
  ADD COLUMN connect_left_at timestamptz NULL,
  ADD CONSTRAINT site_widget_keys_connect_all CHECK (
    (connect_platform IS NULL) = (connect_shop IS NULL)
    AND (connect_platform IS NULL) = (connect_by IS NULL)
    AND (connect_platform IS NULL) = (connect_at IS NULL)
  );
CREATE INDEX site_widget_keys_connect_idx ON site_widget_keys (tenant_id, connect_shop)
  WHERE connect_platform IS NOT NULL;
