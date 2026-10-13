-- Team coaches on the team read model (agent-be-http, 2026-09-29). Additive only.
-- From tenancy.team-changed: [{ staffId, userId, name, title, role }], head coach first. Session
-- detail (`GET /events/:id` coaches) and the schedule board's coach list read it; names are
-- staff display names (work identity, no personal contact data).
ALTER TABLE teams ADD COLUMN coaches jsonb NOT NULL DEFAULT '[]';
