-- people's replace (row 2.62): the record that replaced this one, from the optional
-- `details.replacedById` of people.document-changed. Null while the record is current.
ALTER TABLE doc_records ADD COLUMN replaced_by_id uuid NULL;
