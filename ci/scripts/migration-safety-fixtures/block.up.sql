DROP TABLE athletes;
ALTER TABLE guardians DROP COLUMN phone;
ALTER TABLE guardians RENAME COLUMN email TO contact_email;
ALTER TABLE guardians RENAME TO parents;
