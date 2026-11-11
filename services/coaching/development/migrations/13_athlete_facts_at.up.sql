-- development (X15): when the athlete facts on a row were true (the people.athlete-updated
-- message's occurredAt). Messages can arrive out of order; an older one must not overwrite a
-- newer one (it once wiped an athlete's own login link). Null until the first dated message.
ALTER TABLE dev_athletes ADD COLUMN facts_at timestamptz NULL;
