-- The inspection handshake (ACA-859, CTO ruling 26 Nov; Inspection row IN-11, Oversight OV-5b).
--
-- An Oversight inspector at an academy's gate shows an 8-digit code (an HMAC under the server secret
-- `InspectionHandshakeSecret`, rotating every five minutes); the academy's person types it in their own
-- signed-in Academorix app, which checks their role. An academy off Academorix confirms on a public page
-- opened by a single-use token, with a one-time code sent to the contact on its licence.
--
-- Global by design, enforced in code (like identity's authority_members): a handshake belongs to an
-- authority (an Oversight realm, not a tenant) AND names the academy being visited, so neither
-- app.tenant_id nor an authority setting can own it alone. Every read and write in store.ts is filtered
-- on the caller's authority id (inspector side), the caller's active academy (academy side) or the
-- token's SHA-256 (public page). No secret is stored: the nonce is useless without the server key,
-- the token and the contact code are kept as hashes only.

CREATE TABLE inspection_handshakes (
  id                  uuid PRIMARY KEY,
  authority_id        text NOT NULL,                 -- aut_… of the inspector's authority
  inspector_id        text NOT NULL,                 -- usr_… of the inspector who began it
  inspection_id       text NOT NULL,                 -- the Oversight contract's inspection id
  phase               text NOT NULL,
  academy_ref         text NOT NULL,                 -- the academy as the authority's licence register names it
  academy_tenant_id   uuid NULL,                     -- the academy on Academorix; null when it is off Academorix
  nonce               text NOT NULL,                 -- 128 random bits; the code is derived from it under the key
  token_hash          text NOT NULL,                 -- SHA-256 of the public token, never the token
  state               text NOT NULL DEFAULT 'open',
  failed_attempts     integer NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL,
  expires_at          timestamptz NOT NULL,
  confirmed_at        timestamptz NULL,
  confirmed_by        text NULL,                     -- usr_… when confirmed in the academy's app
  confirmed_via       text NULL,
  representative_role text NULL,
  representative_name text NULL,
  token_used_at       timestamptz NULL,
  CONSTRAINT inspection_handshakes_phase_chk CHECK (phase IN ('start', 'close', 'reveal')),
  CONSTRAINT inspection_handshakes_state_chk CHECK (state IN ('open', 'confirmed', 'locked', 'cancelled')),
  CONSTRAINT inspection_handshakes_via_chk CHECK (confirmed_via IS NULL OR confirmed_via IN ('academy_app', 'licence_contact')),
  CONSTRAINT inspection_handshakes_attempts_chk CHECK (failed_attempts >= 0),
  CONSTRAINT inspection_handshakes_window_chk CHECK (expires_at > created_at),
  CONSTRAINT inspection_handshakes_confirmed_chk CHECK ((state = 'confirmed') = (confirmed_at IS NOT NULL AND confirmed_via IS NOT NULL))
);
CREATE UNIQUE INDEX inspection_handshakes_token ON inspection_handshakes (token_hash);
CREATE INDEX inspection_handshakes_academy_open ON inspection_handshakes (academy_tenant_id, expires_at)
  WHERE state = 'open';
CREATE INDEX inspection_handshakes_inspection ON inspection_handshakes (authority_id, inspection_id, phase);

-- One-time codes sent to the licence contact for the public page. Only an HMAC of the code is kept.
CREATE TABLE handshake_contact_codes (
  id            uuid PRIMARY KEY,
  handshake_id  uuid NOT NULL REFERENCES inspection_handshakes (id) ON DELETE CASCADE,
  code_hash     text NOT NULL,
  created_at    timestamptz NOT NULL,
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz NULL,
  CONSTRAINT handshake_contact_codes_window_chk CHECK (expires_at > created_at)
);
CREATE INDEX handshake_contact_codes_handshake ON handshake_contact_codes (handshake_id, created_at DESC);

-- The contact on an academy's licence, as the authority keeps it (who gets the one-time code).
-- An adult's work address; read by the handshake only, shown to officials masked.
CREATE TABLE licence_contacts (
  authority_id  text NOT NULL,
  academy_ref   text NOT NULL,
  email         text NOT NULL,
  language      text NOT NULL DEFAULT 'en',
  updated_by    text NOT NULL,
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (authority_id, academy_ref),
  CONSTRAINT licence_contacts_language_chk CHECK (language IN ('en', 'ar', 'ru'))
);
