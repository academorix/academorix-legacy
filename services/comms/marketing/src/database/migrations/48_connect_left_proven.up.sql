-- "The shop disconnected" (POST /sites/connect/left, ACA-2451, CTO 28 Nov): the public call is
-- unauthenticated, so an unproven call is recorded (connect_left_at, as before) but shows nothing
-- on the console's card; only a proven signal does. The proof (a per-connection secret the plugin
-- receives with the approved poll answer, sent back as SHA-256 on `left`) needs a plugin release;
-- until then every mark is unproven and the card never nudges an admin to cut a shop off.
--   connect_left_proven  true only when the `left` call proved it holds the connection's secret
-- Additive and idempotent (safe to renumber on a merge). Rows marked before this are unproven.
ALTER TABLE site_widget_keys
  ADD COLUMN IF NOT EXISTS connect_left_proven boolean NOT NULL DEFAULT false;
