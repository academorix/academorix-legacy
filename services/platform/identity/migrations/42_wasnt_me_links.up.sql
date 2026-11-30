-- identity: the "This wasn't me" links of the email-unlock notice (ACA-2901 f4, CTO 30 Nov).
--
-- When a member who has a passkey or an authenticator app unlocks the console, or passes a
-- "Confirm it's you", with the code mailed to their own address (only while the platform flag
-- identity.emailStepUpForEnrolled is on), they are told by email and in the inbox, with a signed
-- link that ends every session (email-unlock.ts, wasnt-me.ts). The link carries a random id; only
-- its SHA-256 is stored here, with the member, where the code was used, the expiry and when the
-- link was used (single use: the row is marked in the statement that checks it).
--
-- Global by design, like "user": a session is not tenant data. No personal data; only a hash.
CREATE TABLE wasnt_me_links (
  id         text PRIMARY KEY,                    -- sha256(link id), hex
  user_id    text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  surface    text NOT NULL CHECK (surface IN ('idle_lock', 'step_up')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,                -- created + 7 days (WASNT_ME_TTL_SECONDS)
  used_at    timestamptz                          -- set once, by POST /identity/me/wasnt-me
);

CREATE INDEX wasnt_me_links_user_id ON wasnt_me_links (user_id);
CREATE INDEX wasnt_me_links_expires_at ON wasnt_me_links (expires_at);
