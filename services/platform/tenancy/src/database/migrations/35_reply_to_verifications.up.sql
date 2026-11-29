-- Spec 057 §4.3 (V.7, row 15.20): an academy's Reply-To address (`branding.email.replyTo` in the
-- settings service) is used on its mail only after the academy proves it reads that mailbox:
-- saving the setting mails a one-time code to the address, and `brandingFor` returns the address
-- only while this row says `verified` for the same address (tenancy/reply-to.ts).
--
--   address   the address the last code was sent to, lower-cased; '' = the setting was cleared
--             (the row stays only for the hourly send counter)
--   status    pending (a code is out, expired or used up) | verified
--   code_hash sha256(code_salt : code) — the code itself is never stored
--
-- One row per academy. Tenant-owned: RLS ENABLE + FORCE.
CREATE TABLE reply_to_verifications (
  tenant_id uuid PRIMARY KEY,
  address text NOT NULL DEFAULT '' CHECK (address = lower(address)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified')),
  code_hash text,
  code_salt text,
  expires_at timestamptz,
  -- Wrong codes entered against the current code.
  attempts integer NOT NULL DEFAULT 0,
  last_sent_at timestamptz,
  -- Codes mailed in the hour that started at sends_window_start (per academy, any address).
  sends_window_start timestamptz,
  sends_in_window integer NOT NULL DEFAULT 0,
  verified_at timestamptz,
  -- usr_… of the member who entered the code / asked for the last code (null = sent on save).
  verified_by text,
  requested_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE reply_to_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE reply_to_verifications FORCE ROW LEVEL SECURITY;
CREATE POLICY reply_to_verifications_tenant_isolation ON reply_to_verifications
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
