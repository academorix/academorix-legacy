-- Member erasure follow-ups (ACA-2211, after ACA-1681).
--
-- 1. `contact_members`: which member a number was texted for (SMS or WhatsApp), by its SHA-256.
--    The delivery row's `to_hash` is the only other link, and it is lost when a WhatsApp send falls
--    back to email (the email hop records the address hash instead) and absent for a staff
--    member's test send to themself. Erasure reads these links with the delivery hashes to find
--    the member's contact rows, then deletes the member's links. Written per send
--    (`contact-members.ts`), never for a lead (leads have no account). The hash is unsalted SHA-256
--    of the number, so it is linkable to the number: it is personal data, kept per academy only.
--
-- 2. `erased_members`: the academies' record that a member's account was erased (user id and
--    time only). A delivery written after erasure, by a send already in flight or a queued row,
--    never keeps a number hash or provider message id for that member: the trigger below drops
--    them, and the dispatcher, the digest sender and the WhatsApp fallback skip the member.
--
-- RLS ENABLE + FORCE with the tenant policy on both, as every tenant-owned table here.

CREATE TABLE contact_members (
  tenant_id uuid NOT NULL,
  channel   text NOT NULL CHECK (channel IN ('sms', 'whatsapp')),
  to_hash   text NOT NULL,
  user_id   uuid NOT NULL,
  last_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, channel, to_hash, user_id)
);

CREATE INDEX IF NOT EXISTS contact_members_user_idx ON contact_members (tenant_id, user_id);
CREATE INDEX IF NOT EXISTS contact_members_hash_idx ON contact_members (tenant_id, to_hash);
ALTER TABLE contact_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_members FORCE ROW LEVEL SECURITY;
CREATE POLICY contact_members_tenant_isolation ON contact_members
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY contact_members_migration_bypass ON contact_members
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE erased_members (
  tenant_id uuid NOT NULL,
  user_id   uuid NOT NULL,
  erased_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);

ALTER TABLE erased_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE erased_members FORCE ROW LEVEL SECURITY;
CREATE POLICY erased_members_tenant_isolation ON erased_members
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY erased_members_migration_bypass ON erased_members
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

-- The queued-delivery race: a send that commits after the erasure (it was in flight, or it was
-- claimed before and ran after) must not write the member's number hash or provider message id
-- back. The erasure locks the member's delivery rows first, so a send in flight finishes before
-- it and is then cleared by it; anything written after it commits sees its `erased_members` row
-- here. The lookup runs under the writer's RLS, i.e. in the delivery's own academy.
CREATE FUNCTION deliveries_forget_erased() RETURNS trigger AS $$
BEGIN
  IF (NEW.to_hash IS NOT NULL OR (NEW.provider_ref IS NOT NULL AND NEW.channel <> 'in_app'))
     AND EXISTS (SELECT 1 FROM erased_members e
                  WHERE e.tenant_id = NEW.tenant_id AND e.user_id = NEW.recipient_user_id) THEN
    NEW.to_hash := NULL;
    IF NEW.channel <> 'in_app' THEN
      NEW.provider_ref := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER deliveries_forget_erased
  BEFORE INSERT OR UPDATE OF to_hash, provider_ref ON deliveries
  FOR EACH ROW EXECUTE FUNCTION deliveries_forget_erased();
