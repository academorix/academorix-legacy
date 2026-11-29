-- DROP TABLE athletes;
/* ALTER TABLE athletes DROP COLUMN age; */
SELECT 'DROP TABLE athletes; UPDATE athletes SET x = 1' AS note;
CREATE TABLE IF NOT EXISTS fresh (id int primary key, n text);
ALTER TABLE fresh ADD COLUMN extra text NOT NULL;
UPDATE fresh SET n = 'x';
CREATE INDEX fresh_n_idx ON fresh (n);
DO $$
BEGIN
  ALTER TABLE athletes DROP COLUMN IF EXISTS gone;
END
$$;
