-- identity: breached-password re-checks (spec 044, Requirement 5.4). When the k-anonymity
-- breach lookup can't answer within 1.5 s the password is accepted and a re-check is queued here;
-- the hourly `identity-breach-recheck` cron asks again and emails the account if the password is
-- found in the corpus. Global by design, like "user": a sign-up has no tenant.
--
-- Nothing usable is stored: `prefix` is the first five hex characters of the password's SHA-1
-- (the same thing that is sent to the lookup), and `suffix_hash` is an HMAC (keyed with the
-- service's auth secret) of the remaining 35 — the re-check HMACs each returned suffix and
-- compares. The email is kept to notify the account; rows are deleted once settled.
CREATE TABLE breach_rechecks (
  id           text PRIMARY KEY,
  email        text NOT NULL,
  prefix       text NOT NULL CHECK (prefix ~ '^[0-9A-F]{5}$'),
  suffix_hash  text NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'clean', 'breached', 'expired')),
  attempts     integer NOT NULL DEFAULT 0,
  due_at       timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX breach_rechecks_due ON breach_rechecks (due_at) WHERE status = 'pending';
