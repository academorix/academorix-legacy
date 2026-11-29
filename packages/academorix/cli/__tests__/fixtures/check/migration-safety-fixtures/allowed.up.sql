-- migration-safety: allow the table was replaced by athletes_v2 in migration 7 and is empty everywhere
DROP TABLE athletes_old;
-- migration-safety: allow the column was never written; checked on staging
ALTER TABLE guardians DROP COLUMN legacy_note;
-- migration-safety: allow renamed together with its only reader, same release
ALTER TABLE guardians RENAME COLUMN email TO contact_email;
