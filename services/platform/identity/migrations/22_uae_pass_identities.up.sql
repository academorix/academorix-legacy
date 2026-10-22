-- UAE PASS verified identity (backlog 16.3, ADR 0030): the attributes UAE PASS verified for the
-- account holder at their last UAE PASS sign-in or link. One row per user; the sign-in link
-- itself is Better Auth's "account" row (providerId 'uaepass', accountId = the UAE PASS uuid).
-- Global by design, like "user" and user_preferences: it belongs to the person, not to an
-- academy. Code enforces access (identity/uae-pass-store.ts): only the user themself reads it,
-- through GET /identity/me/uae-pass. Deleted with the link (unlink), the user (cascade) and the
-- account erasure job.
--
-- The Emirates ID number (`idn`) is special PII: never stored in the clear. idn_sealed is
-- AES-256-GCM under the UaePassIdnEncryptionKey keyring (idn_key_id names the key); idn_hash is
-- an HMAC-SHA-256 keyed with UaePassIdnHashKey, unique, so one Emirates ID verifies one account;
-- idn_last4 is the only part ever returned to a client (masked "•••• 1234").
CREATE TABLE uae_pass_identities (
  user_id         text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,  -- Better Auth user.id
  subject         text NOT NULL UNIQUE,      -- UAE PASS uuid (the account link's accountId)
  user_type       text NOT NULL CHECK (user_type IN ('SOP1', 'SOP2', 'SOP3')),  -- SOP1 = not ID-verified
  full_name_en    text NULL,                 -- PII, verified by UAE PASS
  full_name_ar    text NULL,                 -- PII
  first_name_en   text NULL,                 -- PII
  last_name_en    text NULL,                 -- PII
  first_name_ar   text NULL,                 -- PII
  last_name_ar    text NULL,                 -- PII
  nationality_en  text NULL,                 -- PII
  nationality_ar  text NULL,                 -- PII
  gender          text NULL,                 -- PII, as UAE PASS reports it
  email           text NULL,                 -- PII, verified by UAE PASS (may differ from user.email)
  mobile          text NULL,                 -- PII, verified by UAE PASS
  idn_key_id      text NULL,                 -- keyring id that sealed idn_sealed
  idn_sealed      text NULL,                 -- special: base64(nonce ‖ ciphertext ‖ tag)
  idn_hash        text NULL UNIQUE,          -- HMAC of the 15 digits: duplicate check only
  idn_last4       text NULL CHECK (idn_last4 IS NULL OR idn_last4 ~ '^[0-9]{4}$'),
  linked_at       timestamptz NOT NULL DEFAULT now(),  -- first link / sign-in
  refreshed_at    timestamptz NOT NULL DEFAULT now(),  -- attributes last refreshed from UAE PASS
  CONSTRAINT uae_pass_identities_idn_all_or_none CHECK (
    (idn_key_id IS NULL AND idn_sealed IS NULL AND idn_hash IS NULL AND idn_last4 IS NULL)
    OR (idn_key_id IS NOT NULL AND idn_sealed IS NOT NULL AND idn_hash IS NOT NULL AND idn_last4 IS NOT NULL)
  ),
  -- Only an ID-verified (SOP2 / SOP3) profile carries an Emirates ID.
  CONSTRAINT uae_pass_identities_idn_needs_sop2 CHECK (idn_hash IS NULL OR user_type <> 'SOP1')
);
