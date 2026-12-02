-- ACA-2733: the Academorix Assistant's own WhatsApp sender, kept apart from the academy messaging
-- number (whatsapp-interactive.ts). An inbound reply to the messaging number may join a staff-family
-- thread (safeguarding evidence); a message to the assistant number never does, and never touches
-- `whatsapp_contacts`, `text_suppressions` or `deliveries`. These two tables are the assistant
-- number's only state here.
--
-- GLOBAL by design (no tenant, no RLS), like `whatsapp_templates`: the assistant number is
-- Academorix's, not an academy's, and which academy a person means is known only from their channel
-- link in the assistant service (ACA-2718), never here. Read and written only by
-- whatsapp-interactive.ts.

-- A phone's state with the assistant number: the 24-hour window it opened by writing, and its STOP.
-- The number is kept only as the keyed HMAC the suppression list uses (`PhoneHashKey`, key named by
-- `key_id`; text-suppressions.ts `suppressionHmacs`). No user, academy, delivery or plain hash is
-- stored with it. A window older than 24 hours with no STOP is deleted on the next inbound message;
-- a STOP stays until START, as on the suppression list.
CREATE TABLE assistant_whatsapp_contacts (
  number_hmac     text PRIMARY KEY CHECK (number_hmac ~ '^[0-9a-f]{64}$'),
  key_id          text NOT NULL CHECK (length(key_id) BETWEEN 1 AND 32),
  last_inbound_at timestamptz NOT NULL,
  opted_out_at    timestamptz
);
CREATE INDEX assistant_whatsapp_contacts_window_idx
  ON assistant_whatsapp_contacts (last_inbound_at) WHERE opted_out_at IS NULL;

-- Meta message ids already handled on the assistant number: each message once (Meta redelivers a
-- webhook it thinks failed). Only the provider's id and when it arrived; a row older than an hour is
-- purged on the next inbound message (a message that old is refused as stale anyway).
CREATE TABLE assistant_whatsapp_inbound (
  provider_message_id text PRIMARY KEY CHECK (length(provider_message_id) BETWEEN 1 AND 256),
  received_at         timestamptz NOT NULL
);
CREATE INDEX assistant_whatsapp_inbound_received_idx ON assistant_whatsapp_inbound (received_at);
