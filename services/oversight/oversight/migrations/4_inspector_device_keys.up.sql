-- The key an inspector's device seals its offline outbox with (ACA-860, row IN-7; spec "Offline").
--
-- One key per official of an authority: 32 random bytes drawn by the server, handed to the signed-in
-- official by `getInspectorDeviceKey` and held by the device in memory only. The server keeps it
-- sealed (AES-256-GCM under the `OversightDeviceKeyEncryptionKey` keyring, bound to the authority, the
-- official and the key id as additional data), never in the clear and never in a log.
--
-- Two slots per official: `current`, answered until `rotate_at` (30 days after it was drawn); and
-- `previous`, the key a rotation retired, handed beside the new one for 14 days after its `rotate_at`
-- so a device re-seals what it still holds under it, then deleted. A key is never usable later than
-- 14 days after its `rotate_at`: the purge job deletes it then, wherever it sits.
--
-- An authority is a realm, not a tenant (ADR 0057): `authority_id` under RLS ENABLE + FORCE on
-- `app.authority_id` (authority-context.ts), like migrations 1 to 3. `official_id` is the official's
-- user id, never a name.

CREATE TABLE inspector_device_keys (
  authority_id text NOT NULL CHECK (authority_id ~ '^aut_[0-9A-Za-z]{1,96}$'),
  official_id  text NOT NULL CHECK (official_id ~ '^usr_[0-9A-Za-z]{1,96}$'),
  slot         text NOT NULL CHECK (slot IN ('current', 'previous')),
  key_id       text NOT NULL CHECK (key_id ~ '^dk-[0-9a-f]{24}$'),
  seal_key_id  text NOT NULL CHECK (seal_key_id ~ '^[A-Za-z0-9_.-]{1,32}$'),
  key_blob     text NOT NULL CHECK (length(key_blob) BETWEEN 1 AND 256),
  issued_at    timestamptz NOT NULL,
  rotate_at    timestamptz NOT NULL,
  retired_at   timestamptz NULL,
  PRIMARY KEY (authority_id, official_id, slot),
  UNIQUE (authority_id, key_id),
  CHECK (rotate_at > issued_at AND rotate_at <= issued_at + interval '31 days'),
  CHECK ((slot = 'current') = (retired_at IS NULL)),
  CHECK (retired_at IS NULL OR retired_at >= issued_at)
);
CREATE INDEX inspector_device_keys_rotate_at ON inspector_device_keys (rotate_at);

-- RLS: ENABLE + FORCE, one authority per transaction. The purge job lists WHICH authorities hold a key
-- past its last usable day under `app.oversight_device_key_purge` = 'on': SELECT only, never a write
-- (each authority's deletion then runs under `withAuthority`).
ALTER TABLE inspector_device_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspector_device_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY inspector_device_keys_authority_isolation ON inspector_device_keys
  USING (authority_id = NULLIF(current_setting('app.authority_id', true), ''))
  WITH CHECK (authority_id = NULLIF(current_setting('app.authority_id', true), ''));
CREATE POLICY inspector_device_keys_purge_list ON inspector_device_keys FOR SELECT
  USING (current_setting('app.oversight_device_key_purge', true) = 'on');
