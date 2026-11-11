-- PR 874 re-review, finding F: team membership kept per enrolment (id → node, ended), so
-- out-of-order or repeated `enrollment-changed` messages can't drift `team_paths`.
ALTER TABLE athlete_facts ADD COLUMN team_enrolments jsonb NOT NULL DEFAULT '{}';
