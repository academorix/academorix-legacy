-- ACA-2895: a block covers the registered client AND its origins. An outside assistant's client id
-- is the one identity's OAuth server issued at registration (or its metadata document's address),
-- never one the app names; but an app can register again and get a fresh id. So a block also keeps
-- the origins the client's registration answered from when it was blocked (identity's
-- `clientOrigins`: https redirect origins such as `https://app.example.com`, a native app's
-- reverse-domain scheme such as `com.example.app:`, a metadata document's origin; loopback never),
-- and every MCP message from a client whose registration shares one of them is refused the same way.
--
-- Still GLOBAL by design (24_ai_client_blocks.up.sql): no academy and no member data, only origins
-- (public addresses of the app). Numbered 28: above every assistant migration on development and the
-- ai-day1 branches (w7 / w8 hold 27).

ALTER TABLE assistant_ai_client_blocks
  ADD COLUMN origins text[] NOT NULL DEFAULT '{}';

ALTER TABLE assistant_ai_client_blocks
  ADD CONSTRAINT assistant_ai_client_blocks_origins_chk
    CHECK (cardinality(origins) <= 11 AND array_position(origins, NULL) IS NULL);

-- The per-message read matches `client_id = $1 OR origins && $2`.
CREATE INDEX assistant_ai_client_blocks_origins_idx
  ON assistant_ai_client_blocks USING gin (origins);
