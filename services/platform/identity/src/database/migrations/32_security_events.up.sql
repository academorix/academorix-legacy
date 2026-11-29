-- Sign-in by realm, step f (docs/plans/signin-by-realm-2026-11-16.md): security events.
--
-- Sign-ins and refusals, single-sign-on changes, passkey changes, session revocations, step-ups
-- and an authority's official changes. An academy's own audit (services/platform/audit) needs a
-- tenant; most of these have none (an authority, an organization, the person's own account), so
-- identity keeps them here, global by design and code-enforced (security-events.ts): the person
-- reads their own, a realm's administrators read their realm's. When the event happened in an
-- academy it is also published to that academy's audit.
--
-- Ids, kinds, method and reason words, counts. Never an email, a name, a token, a certificate, a
-- secret, an IP address or a user agent.
CREATE TABLE security_events (
  id          uuid PRIMARY KEY,
  action      text NOT NULL,                       -- sign_in.succeeded, sso.connection.saved …
  actor_id    text NULL,                           -- usr_… who did it (null: the system)
  subject_id  text NULL,                           -- usr_… it is about, when not the actor
  realm_kind  text NULL CHECK (realm_kind IS NULL OR realm_kind IN ('academy', 'organization', 'authority', 'platform', 'ops')),
  realm_id    text NULL,                           -- ten_… / acc_… / aut_…
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,  -- words and counts only
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_events_actor ON security_events (actor_id, at DESC);
CREATE INDEX security_events_subject ON security_events (subject_id, at DESC);
CREATE INDEX security_events_realm ON security_events (realm_kind, realm_id, at DESC);
CREATE INDEX security_events_at ON security_events (at);
