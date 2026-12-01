-- ACA-2640 (CTO ruling, 29 Nov 2026): jsonb values stored as JSON strings become the objects and
-- arrays they spell.
--
-- Four writers bound JSON text straight to a `::jsonb` parameter: a security event's details
-- (security-events-store.ts) and single sign-on's attribute map, group reach and last test steps
-- (sso.ts). Encore's driver sends a string bound to a jsonb parameter as a JSON string, so
-- Postgres stored a jsonb STRING holding the object's JSON (`"{\"reason\": …}"`) and
-- `details->>'reason'` found nothing. The writers now bind `::text::jsonb`, as profile.ts does for
-- the avatar, so Postgres parses the text into the object.
--
-- Rewriting these rows is safe: no hash chain or other tamper evidence covers them. The audit
-- chain (services/platform/audit, chain.ts) seals audit_events rows built from the published
-- message, never a security_events row, and nothing hashes a security event's details, a
-- connection's attribute map, a group's reach or a test's steps. Only the encoding changes: the
-- same keys and values, as an object (the steps as an array). No timestamp, revision or other
-- column moves.
--
-- Forward-only, idempotent and bounded:
--   - a row is touched only when its value is a jsonb string that parses to the shape the column
--     holds (details, attribute map, reach: an object; steps: an array). Any other string is left
--     as it is, never guessed at or dropped; the readers still accept it;
--   - security events are walked in id order, 1000 ids a batch, each row once, so the loop ends;
--     the single sign-on tables hold a row per realm (and per mapped group) and are walked once;
--   - a second run finds no string it can change and changes nothing.
-- The readers accept both shapes for good (security-event-details.ts, sso.ts `json`): an instance
-- of the previous release can still write a string while a deploy rolls out.
--
-- One statement (a single DO block), so security-events.test.ts can run this file again as is.

DO $$
DECLARE
  after_id uuid := '00000000-0000-0000-0000-000000000000';
  batch    uuid[];
  r        record;
  v        jsonb;
BEGIN
  -- security_events.details: an object.
  LOOP
    SELECT array_agg(b.id ORDER BY b.id) INTO batch
      FROM (SELECT id FROM security_events
             WHERE jsonb_typeof(details) = 'string' AND id > after_id
             ORDER BY id LIMIT 1000) b;
    EXIT WHEN batch IS NULL;
    FOR r IN SELECT id, details #>> '{}' AS t FROM security_events WHERE id = ANY (batch) LOOP
      BEGIN
        v := r.t::jsonb;
      EXCEPTION WHEN invalid_text_representation THEN
        v := NULL;
      END;
      IF jsonb_typeof(v) = 'object' THEN
        UPDATE security_events SET details = v
         WHERE id = r.id AND jsonb_typeof(details) = 'string';
      END IF;
    END LOOP;
    after_id := batch[array_length(batch, 1)];
  END LOOP;

  -- sso_connections.attribute_map: an object.
  FOR r IN SELECT id, attribute_map #>> '{}' AS t FROM sso_connections
            WHERE jsonb_typeof(attribute_map) = 'string' LOOP
    BEGIN
      v := r.t::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN
      v := NULL;
    END;
    IF jsonb_typeof(v) = 'object' THEN
      UPDATE sso_connections SET attribute_map = v
       WHERE id = r.id AND jsonb_typeof(attribute_map) = 'string';
    END IF;
  END LOOP;

  -- sso_connections.last_test_steps: an array (NULL until a first test, left alone).
  FOR r IN SELECT id, last_test_steps #>> '{}' AS t FROM sso_connections
            WHERE jsonb_typeof(last_test_steps) = 'string' LOOP
    BEGIN
      v := r.t::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN
      v := NULL;
    END;
    IF jsonb_typeof(v) = 'array' THEN
      UPDATE sso_connections SET last_test_steps = v
       WHERE id = r.id AND jsonb_typeof(last_test_steps) = 'string';
    END IF;
  END LOOP;

  -- sso_group_roles.reach: an object.
  FOR r IN SELECT connection_id, group_name, reach #>> '{}' AS t FROM sso_group_roles
            WHERE jsonb_typeof(reach) = 'string' LOOP
    BEGIN
      v := r.t::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN
      v := NULL;
    END;
    IF jsonb_typeof(v) = 'object' THEN
      UPDATE sso_group_roles SET reach = v
       WHERE connection_id = r.connection_id AND group_name = r.group_name
         AND jsonb_typeof(reach) = 'string';
    END IF;
  END LOOP;
END $$;
