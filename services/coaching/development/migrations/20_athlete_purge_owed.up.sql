-- development: `dev_athletes.purge_owed_at`, set (to the time of the withdrawal) when a photo-consent
-- withdrawal is applied and cleared only after the stylised avatar's purge (files + provider copy)
-- succeeded, or found nothing older than it, whatever the consent is by then. A purge that failed,
-- followed by a re-grant at a newer version, would otherwise leave the pre-withdrawal avatar for
-- good (the redelivery is ignored as older). It is a time, not a flag, so that only an avatar that
-- existed at the withdrawal is purged: one made after a later grant is newer and is kept.
--
-- RLS: dev_athletes keeps ENABLE + FORCE and its tenant policies; one column.
ALTER TABLE dev_athletes ADD COLUMN purge_owed_at timestamptz NULL;
