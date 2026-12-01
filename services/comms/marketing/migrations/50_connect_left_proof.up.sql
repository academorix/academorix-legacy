-- "The shop disconnected", proven (POST /sites/connect/left, ACA-2625, CTO 28 Nov after ACA-2451):
-- each connection gets its own left proof, handed to the plugin once it is approved (the poll's
-- `leftProof`, worked out from the poll value only the plugin holds). Only its SHA-256 is stored, on
-- the key. A `left` call that sends the proof sets connect_left_proven (migration 48), and only then
-- does the console's card show the mark.
--   connect_left_hash     SHA-256 (hex) of the connection's left proof; null until the plugin's
--                         first approved poll for the request that made or renewed the connection
--   connect_left_request  SHA-256 of the request code that made or renewed the connection: only that
--                         request's poll may bind the proof, so an older request of the same shop can
--                         never replace a newer one
-- Both are cleared when the connection ends (Disconnect in the console) or is renewed (a new Allow).
-- Additive and idempotent (safe to renumber on a merge). Keys connected before this have neither:
-- their `left` stays unproven, as it was.
ALTER TABLE site_widget_keys
  ADD COLUMN IF NOT EXISTS connect_left_hash text,
  ADD COLUMN IF NOT EXISTS connect_left_request text;
