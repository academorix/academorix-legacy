-- messaging: inbound replies are never lost (ACA-2889, CTO ruling 30 Nov 2026, 22d r4 w4fix
-- follow-up). An inbound reply (WhatsApp) that arrives while the `messages` module is closed for
-- the academy (a stored OFF, the global kill switch, or nothing known under
-- `whenUnknown: "closed"`) used to be acknowledged and dropped. A family's reply may be
-- safeguarding evidence, so it is held here instead and replayed into its thread, in received
-- order, once the gate opens again (the next inbound reply, or the messaging-inbound-replay sweep).
--
-- - `id` is the id the reply takes as a message when it is replayed, so a replay can only ever
--   write it once.
-- - `provider_message_id` is the provider's id as the inbound event carries it
--   (`whatsapp:<id or hash>`): unique per academy, so a redelivery is never held twice and a reply
--   already replayed is never appended again.
-- - `thread_id` is the sender's direct thread chosen when the reply arrived (the same choice the
--   live path makes); `retain_until` follows it: 7 years when the thread involves a minor, 2
--   otherwise, exactly like the message the reply becomes.
-- - `body` is the reply's text, as the live path stores it on `messages.body`. It is cleared when
--   the reply is replayed: from then on the message row is the evidence and this row only remembers
--   the provider id (idempotency) until `retain_until`.
-- - A live reply (appended while the gate was open) leaves a row too, with no body and
--   `replayed_at` set when it is written: only its provider id, so a redelivery of it after the
--   gate closes is never held and replayed a second time.
-- - Nothing here is shown to anyone: no endpoint reads it while the gate is closed (the member's
--   own account export lists their own replies still held).
--
-- The guard keeps the row as evidence: the only UPDATE allowed is the replay mark (replayed_at set
-- once, body cleared, nothing else changed); DELETE only past retain_until or inside the academy's
-- own erasure (the same rule as `messages`).
-- Tenant-owned: RLS ENABLE + FORCE, policy on app.tenant_id (@academorix/db tenantTableSql).

CREATE TABLE inbound_dead_letters (
  id                   uuid PRIMARY KEY,
  tenant_id            uuid NOT NULL,
  channel              text NOT NULL,
  provider_message_id  text NOT NULL,
  thread_id            uuid NULL,
  sender_user_id       uuid NOT NULL,
  body                 text NULL,                      -- PII / safeguarding evidence until replayed
  received_at          timestamptz NOT NULL,
  held_at              timestamptz NOT NULL,
  replayed_at          timestamptz NULL,
  retain_until         timestamptz NOT NULL,
  CONSTRAINT inbound_dead_letters_body_until_replayed
    CHECK (replayed_at IS NOT NULL OR body IS NOT NULL)
);
CREATE UNIQUE INDEX inbound_dead_letters_provider_idx
  ON inbound_dead_letters (tenant_id, provider_message_id);
CREATE INDEX inbound_dead_letters_pending_idx
  ON inbound_dead_letters (tenant_id, received_at)
  WHERE replayed_at IS NULL;
CREATE INDEX IF NOT EXISTS inbound_dead_letters_tenant_idx ON inbound_dead_letters (tenant_id);
ALTER TABLE inbound_dead_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE inbound_dead_letters FORCE ROW LEVEL SECURITY;
CREATE POLICY inbound_dead_letters_tenant_isolation ON inbound_dead_letters
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY inbound_dead_letters_migration_bypass ON inbound_dead_letters
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE OR REPLACE FUNCTION inbound_dead_letters_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.replayed_at IS NULL
       AND NEW.replayed_at IS NOT NULL
       AND NEW.body IS NULL
       AND (to_jsonb(NEW) - 'replayed_at' - 'body') = (to_jsonb(OLD) - 'replayed_at' - 'body') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'held inbound replies are never edited';
  END IF;
  IF current_setting('app.erasing', true) = 'on'
     AND OLD.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid THEN
    RETURN OLD;
  END IF;
  IF OLD.retain_until > now() THEN
    RAISE EXCEPTION 'held inbound replies are kept until retain_until';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER inbound_dead_letters_guard
  BEFORE UPDATE OR DELETE ON inbound_dead_letters
  FOR EACH ROW EXECUTE FUNCTION inbound_dead_letters_guard();
