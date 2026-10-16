-- Teams › Trials and Enrollment › Leads share ONE trial model (backlog 2.32). Before this the
-- trials board kept its own tables (trial_slots, trial_candidates); now a board "session" is a
-- trial_sessions row and a board "candidate" is a trial_bookings row, so a booking made from a
-- lead and one made from the board are the same record and show on both screens.
--
--   trial_sessions  + origin              scheduling (synced from the trial event) | board (scheduled
--                                         from Teams › Trials; the id is a fresh evt_… uuid)
--                   + created_by_user_id  who scheduled a board session
--   trial_bookings  + child, guardian     the invited child / guardian as given (PII). NULL for a booking
--                                         made from a lead: the lead already holds those details
--                   + source, decision    where the family came from; offer | waitlist | decline (the
--                                         team's verdict after attendance; `outcome` stays the lead
--                                         side's recommendation)
--                   + updated_at
--
-- Existing board rows are copied across (same uuids), then the two old tables are dropped.

ALTER TABLE trial_sessions
  ADD COLUMN origin text NOT NULL DEFAULT 'scheduling',
  ADD COLUMN created_by_user_id uuid NULL;

ALTER TABLE trial_bookings
  ADD COLUMN child jsonb NULL,                 -- PII (a child): firstName, lastName, dateOfBirth, gender
  ADD COLUMN guardian jsonb NULL,              -- PII: firstName, lastName, email, phone
  ADD COLUMN source text NULL,
  ADD COLUMN decision text NULL,               -- offer | waitlist | decline
  ADD COLUMN updated_at timestamptz NULL;

CREATE INDEX trial_sessions_team_idx ON trial_sessions (tenant_id, team_id, starts_at);

INSERT INTO trial_sessions
  (id, tenant_id, scope_id, scope_path, team_id, title, sport_key, branch_name, venue,
   starts_at, ends_at, capacity, status, updated_at, origin, created_by_user_id)
SELECT s.id, s.tenant_id, s.scope_id, s.scope_path, s.team_id,
       COALESCE(t.name, 'Trial') || ' trial', COALESCE(t.sport_key, 'generic'),
       COALESCE(t.branch_name, ''), s.venue, s.starts_at, s.ends_at, s.capacity,
       'scheduled', s.created_at, 'board', s.created_by_user_id
  FROM trial_slots s
  LEFT JOIN team_refs t ON t.id = s.team_id AND t.tenant_id = s.tenant_id
ON CONFLICT (id) DO NOTHING;

INSERT INTO trial_bookings
  (id, tenant_id, event_id, lead_id, registration_id, child_name, status, outcome, note,
   booked_at, booked_by_user_id, child, guardian, source, decision, updated_at)
SELECT c.id, c.tenant_id, c.slot_id, NULL, c.registration_id,
       trim((c.child->>'firstName') || ' ' || (c.child->>'lastName')),
       CASE c.status WHEN 'invited' THEN 'booked' ELSE c.status END,
       NULL, c.note, c.invited_at, NULL, c.child, c.guardian, c.source, c.decision, c.updated_at
  FROM trial_candidates c
ON CONFLICT (id) DO NOTHING;

DROP TABLE trial_candidates;
DROP TABLE trial_slots;
