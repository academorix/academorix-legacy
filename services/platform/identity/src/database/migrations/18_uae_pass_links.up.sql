-- identity: UAE PASS verification per UAE PASS user (ADR 0011, backlog 16.6). Keyed by the UAE PASS
-- `uuid`, which is the `accountId` of the linked "account" row (providerId 'uaepass'); a person is
-- "verified" when their linked uuid has level sop2/sop3. Global by design (like "account"): it
-- belongs to the person, not an academy. Never holds the Emirates ID number (`idn`); the encrypted
-- idn + dedupe hash are a later slice with their own secrets.
CREATE TABLE uae_pass_links (
  uuid              text PRIMARY KEY,
  level             text NOT NULL CHECK (level IN ('sop1', 'sop2', 'sop3')),
  verified_name_en  text NULL,
  verified_name_ar  text NULL,
  confirmed_at      timestamptz NOT NULL DEFAULT now()
);
