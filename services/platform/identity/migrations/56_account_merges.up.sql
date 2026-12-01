-- identity: duplicate accounts, link and merge (ACA-2777; rules in account-merge-rule.ts).
--
-- account_merges   one merge of account B (merged_user_id) into account A (kept_user_id):
--                  the person's own (`self`: a ticket A asks for, B redeems with a fresh sign-in,
--                  A confirms) or Ops-assisted (`assisted`: one operator asks, another approves,
--                  it runs 72 hours later unless either account or an operator cancels).
--                  ticket_hash: SHA-256 of the one-time ticket (never the ticket); reason: the
--                  asking operator's free text (assisted only); counts: what moved (numbers only).
-- user.merged_into / merged_at   B after the merge: closed, its address renamed, never signs in.
-- email_aliases    the address that was not kept, an alias of A for 90 days: an invite to it
--                  reaches A, and no other account may be created with it or move to it.
--
-- Global by design, like "user": accounts are not tenant data (no tenant_id, no RLS).
CREATE TABLE account_merges (
  id             uuid PRIMARY KEY,
  kind           text NOT NULL CHECK (kind IN ('self', 'assisted')),
  status         text NOT NULL CHECK (status IN ('awaiting_proof', 'proved', 'pending_approval',
                                                  'waiting', 'done', 'declined', 'cancelled',
                                                  'lapsed')),
  kept_user_id   text NOT NULL REFERENCES "user" ("id"),
  merged_user_id text NULL REFERENCES "user" ("id"),
  keep_email     text NULL CHECK (keep_email IN ('kept', 'merged')),
  ticket_hash    text NULL UNIQUE,
  requested_by   text NOT NULL,                 -- usr_… the person (self) or the asking operator
  reason         text NULL,                     -- operator free text (assisted)
  proved_at      timestamptz NULL,
  approved_by    text NULL,                     -- usr_… the second operator (assisted)
  approved_at    timestamptz NULL,
  due_at         timestamptz NULL,              -- assisted: approval + 72 hours
  expires_at     timestamptz NULL,              -- self: the ticket; assisted: the approval window
  ended_by       text NULL,                     -- usr_… who declined or cancelled
  ended_at       timestamptz NULL,
  done_at        timestamptz NULL,
  counts         jsonb NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (merged_user_id IS NULL OR merged_user_id <> kept_user_id),
  CHECK (kind = 'assisted' OR reason IS NULL),
  CHECK (status NOT IN ('proved', 'pending_approval', 'waiting', 'done') OR merged_user_id IS NOT NULL)
);
-- At most one unfinished merge per account in each role (the code also refuses one account in two).
CREATE UNIQUE INDEX account_merges_open_kept ON account_merges (kept_user_id)
  WHERE status IN ('awaiting_proof', 'proved', 'pending_approval', 'waiting');
CREATE UNIQUE INDEX account_merges_open_merged ON account_merges (merged_user_id)
  WHERE status IN ('awaiting_proof', 'proved', 'pending_approval', 'waiting');
CREATE INDEX account_merges_due ON account_merges (due_at) WHERE status = 'waiting';
CREATE INDEX account_merges_created ON account_merges (created_at DESC);

ALTER TABLE "user" ADD COLUMN merged_into text NULL REFERENCES "user" ("id");
ALTER TABLE "user" ADD COLUMN merged_at timestamptz NULL;
ALTER TABLE "user" ADD CONSTRAINT user_merged_both CHECK ((merged_into IS NULL) = (merged_at IS NULL));

CREATE TABLE email_aliases (
  address    text PRIMARY KEY,                  -- normalised (lower-case); PII
  user_id    text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  merge_id   uuid NOT NULL REFERENCES account_merges (id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_aliases_user ON email_aliases (user_id);
CREATE INDEX email_aliases_expiry ON email_aliases (expires_at);
