-- ACA-2584 (CTO ruling, FIG-88, 28 Nov 2026): from 18 the athlete's own decision supersedes a
-- guardian's decision from their childhood, for a kind the athlete decides themselves (ai, video
-- analysis, leaderboard names, skills challenges). The athlete's first own decision for that kind
-- records the id of the guardian's decision it superseded, so the consent history shows it: ids and
-- the kind only, never a name.
--
-- `consents` stays append-only: a nullable column with no default updates no row (every existing
-- row reads as superseding nothing).
ALTER TABLE consents ADD COLUMN IF NOT EXISTS supersedes uuid NULL;
