-- development: `dev_athletes.purge_owed`, set when a photo-consent withdrawal is applied and
-- cleared only after the stylised avatar's purge (files + provider copy) succeeded, whatever the
-- consent is by then. A purge that failed, followed by a re-grant at a newer version, would
-- otherwise leave the pre-withdrawal avatar for good (the redelivery is ignored as older).
--
-- RLS: dev_athletes keeps ENABLE + FORCE and its tenant policies; one column.
ALTER TABLE dev_athletes ADD COLUMN purge_owed boolean NOT NULL DEFAULT false;
