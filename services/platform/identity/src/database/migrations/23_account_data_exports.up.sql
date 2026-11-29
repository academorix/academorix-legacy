-- identity: account data exports (spec 057 V.30, POST /identity/me/data-export). One row per
-- request: when it was asked, whether the emailed link went out, and where the file sits until
-- the link expires (a daily job deletes the file then). Global by design, like "user": the
-- export spans every academy the member belongs to; read and written by identity only.
CREATE TABLE account_data_exports (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL,                     -- usr_… (the requester; never another user)
  requested_at  timestamptz NOT NULL,
  status        text NOT NULL,                     -- queued | sent | failed | expired
  object_key    text NULL,                         -- in the private account-exports bucket
  expires_at    timestamptz NULL,                  -- when the signed link (and the file) end
  completed_at  timestamptz NULL
);
CREATE INDEX account_data_exports_user_idx ON account_data_exports (user_id, requested_at DESC);
CREATE INDEX account_data_exports_expiry_idx ON account_data_exports (expires_at)
  WHERE object_key IS NOT NULL;
