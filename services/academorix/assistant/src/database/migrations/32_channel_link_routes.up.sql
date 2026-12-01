-- Channel account linking (ACA-2718, services/academorix/assistant/src/modules/ai_consent/functions/channels/link.ts).
--
-- assistant_channel_links.stepped_up_at: when the person last stepped up for this link (a fresh second
-- factor on the sign-in page). A write from the chat needs one in the last ten minutes, and a link idle
-- for 12 hours carries nothing until one. NULL = never. Goes with its row (unlink, account erase, the
-- member leaving, the academy, the 30-day purge of revoked or expired links), under the table's RLS
-- (ENABLE + FORCE, 18_channel_consents.up.sql).
--
-- assistant_channel_routes: global by design (like known_tenants: ids and a hash only, no person, no
-- number, no address). Which academy a chat sender's one live link is in, so an inbound message finds
-- its link without visiting every academy. The link row in that academy stays the only truth: a route
-- whose link is not live reaches nothing (channels/link.ts reads the link under RLS for the route's
-- tenant and checks it). One route per channel and sender: a sender is linked in one academy at a time
-- (a new link or a move replaces it; `linkedSender` refuses two). Read and written only by the
-- assistant's own code, never from a request field (code-enforced, no RLS). Deleted with its link
-- (unlink, revoke, STOP's unlink, account erase, the member leaving, the purge) and with the academy
-- (tenant erasure, `globalTables`).
--
-- Number 32 (22 on the ai-foundation f2 branch, then 29).
-- Encore skips a number at or below the applied one (migration-order gate). The w4 recut lands
-- first with 17, 18, 21, 23, 24 and 28_ai_client_block_origins (ACA-2895), so every w6 / w7
-- assistant migration sits above 28 (ACA-2736 land recut, CTO 30 Nov): 29 approval sets,
-- 30 morning brief, 31 turn channel, 32 channel link routes, 33 ai policies.

ALTER TABLE assistant_channel_links ADD COLUMN stepped_up_at timestamptz NULL;

CREATE TABLE assistant_channel_routes (
  channel      text NOT NULL,                    -- whatsapp | telegram | email | apple
  sender_hash  text NOT NULL,                    -- SHA-256 hex of channel + normalised sender id
  tenant_id    uuid NOT NULL,                    -- the academy the live link is in
  link_id      uuid NOT NULL,                    -- acl_… (assistant_channel_links.id there)
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (channel, sender_hash),
  CONSTRAINT assistant_channel_routes_channel_chk CHECK (
    channel IN ('whatsapp', 'telegram', 'email', 'apple')
  ),
  CONSTRAINT assistant_channel_routes_hash_chk CHECK (sender_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX assistant_channel_routes_tenant_idx ON assistant_channel_routes (tenant_id);
CREATE UNIQUE INDEX assistant_channel_routes_link_uidx ON assistant_channel_routes (link_id);
