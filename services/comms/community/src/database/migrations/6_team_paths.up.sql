-- PR 874 review, finding 6: people places an athlete on a branch; teams are enrolments. The
-- athlete's active team nodes (people.athleteFacts backfill, people.enrollment-changed after)
-- decide who can be tagged for a team audience and who counts for a team's go-live check.
ALTER TABLE athlete_facts ADD COLUMN team_paths text[] NOT NULL DEFAULT '{}';
