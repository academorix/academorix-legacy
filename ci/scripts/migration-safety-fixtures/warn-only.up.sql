-- Every advisory kind, none of them blocking.
SELECT set_config('app.bypass_rls', 'on', true);
ALTER TABLE athletes ALTER COLUMN age TYPE bigint;
ALTER TABLE athletes ADD COLUMN nickname text NOT NULL;
ALTER TABLE athletes ADD COLUMN level int NOT NULL DEFAULT 1;
UPDATE athletes SET level = 2 WHERE level = 1;
DELETE FROM guardian_links WHERE ended_at IS NOT NULL;
ALTER TABLE athletes ADD CONSTRAINT athletes_age_check CHECK (age > 0);
ALTER TABLE athletes ADD CONSTRAINT athletes_level_check CHECK (level > 0) NOT VALID;
CREATE INDEX athletes_level_idx ON athletes (level);
CREATE INDEX CONCURRENTLY athletes_age_idx ON athletes (age);
ALTER TABLE athletes ALTER COLUMN nickname DROP NOT NULL;
DROP POLICY IF EXISTS athletes_tenant ON athletes;
