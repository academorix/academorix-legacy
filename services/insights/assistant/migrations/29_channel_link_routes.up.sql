-- Channel account linking (ACA-2718, services/insights/assistant/channels/link.ts).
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
-- Number 29 (22 on the ai-foundation f2 branch).
-- Encore skips a number at or below the applied one, and w4 (17, 18, 21, 23, 24) lands first, so
-- the w6 and ai-foundation migrations sit above 24 (ACA-2736 merge, CTO 30 Nov; ACA-2851 rule): 25
-- approval sets, 26 morning brief, 28 turn channel, 29 channel link routes. 27 is w7's ai_policies.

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
