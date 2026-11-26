-- medical: which alert-flag rule a record's "Medical alert" flag was last published under.
-- ACA-2151 (D6): the flag safety shows coaches and reception now reflects the emergency
-- information only (a severe / anaphylaxis allergy, or an emergency plan), never a condition or
-- medication. Rule 1 = the old rule (any condition counted); rule 2 = emergency information only.
-- Existing rows are marked 1 so the hourly `medical-alert-flag-republish` job republishes their
-- flag once under rule 2; rows written from now on start at 2 (every write publishes anyway).
-- A counter only: no medical value, never audited.

ALTER TABLE cards ADD COLUMN alert_rule int NOT NULL DEFAULT 1;
ALTER TABLE cards ALTER COLUMN alert_rule SET DEFAULT 2;
ALTER TABLE profiles ADD COLUMN alert_rule int NOT NULL DEFAULT 1;
ALTER TABLE profiles ALTER COLUMN alert_rule SET DEFAULT 2;
