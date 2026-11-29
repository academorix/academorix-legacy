-- 2.43: an entry withdrawn mid-competition stays in the table, marked; its remaining fixtures are cancelled.
ALTER TABLE competition_entries ADD COLUMN withdrawn_at timestamptz NULL;
