-- medical: optimistic-lock versions on the card and the profile.
-- A save replaces the whole document, so a save from a form that loaded an older version is
-- refused (`aborted`) instead of dropping what someone else added meanwhile (an allergy, a
-- medication, an immunisation). The version is a counter only: no medical value, never audited.
-- `profiles.version` covers immunisations, the emergency plan and the clinical notes, which one
-- save always writes together. The counter starts at 0 (a record with no row yet reads as 0).

ALTER TABLE cards ADD COLUMN version int NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN version int NOT NULL DEFAULT 0;
