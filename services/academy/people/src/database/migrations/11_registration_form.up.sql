-- Row 12.37: the academy's own registration questions (services/platform/forms). A request keeps the
-- form key + version it answered and the cleaned answers, so it reads with that version's labels
-- after a newer version is published. NULL = the academy asked no extra questions.
ALTER TABLE registrations ADD COLUMN form_key text NULL;
ALTER TABLE registrations ADD COLUMN form_version integer NULL;
ALTER TABLE registrations ADD COLUMN form_answers jsonb NULL;
