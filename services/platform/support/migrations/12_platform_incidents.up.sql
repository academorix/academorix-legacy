-- Platform incidents (R1-108d, ACA-1054; boards OpsIncidents, OpsIncident): an outage or a
-- degradation of Academorix itself, declared and updated by operators in Ops. There was no
-- incident service; the public status page stays on Better Stack. Global by design (an incident
-- belongs to the platform, never to an academy) and read by operators only (`operatorFor`,
-- code-enforced, like `health_samples`). The words are checked for personal data before they are
-- stored (no email address, phone number or person's id), so a row names no academy member; the
-- operator's own name is kept, as in the operator trail.
CREATE TABLE platform_incidents (
  id                uuid PRIMARY KEY,                -- inc_…
  title             text NOT NULL,
  severity          text NOT NULL,                   -- the latest update's
  status            text NOT NULL,                   -- the latest update's
  areas             text[] NOT NULL DEFAULT '{}',    -- the parts of the platform affected
  declared_by       text NOT NULL,                   -- the operator (usr_…)
  declared_by_name  text NOT NULL,
  declared_at       timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  resolved_at       timestamptz NULL,
  CONSTRAINT platform_incidents_severity_chk CHECK (severity IN ('minor', 'major', 'critical')),
  CONSTRAINT platform_incidents_status_chk
    CHECK (status IN ('investigating', 'identified', 'monitoring', 'resolved')),
  CONSTRAINT platform_incidents_resolved_chk CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CONSTRAINT platform_incidents_title_chk CHECK (char_length(title) BETWEEN 1 AND 120)
);
CREATE INDEX IF NOT EXISTS platform_incidents_list_idx
  ON platform_incidents ((resolved_at IS NULL) DESC, declared_at DESC);

-- Every update an operator posted (the first one is the declaration). Evidence of what Ops said
-- and when, so the database refuses to change or remove a row (the trail's append-only trigger,
-- migration 8).
CREATE TABLE platform_incident_updates (
  id              uuid PRIMARY KEY,                  -- evt_…
  incident_id     uuid NOT NULL REFERENCES platform_incidents (id),
  status          text NOT NULL,
  severity        text NOT NULL,
  body            text NOT NULL,
  posted_by       text NOT NULL,                     -- the operator (usr_…)
  posted_by_name  text NOT NULL,
  posted_at       timestamptz NOT NULL,
  CONSTRAINT platform_incident_updates_status_chk
    CHECK (status IN ('investigating', 'identified', 'monitoring', 'resolved')),
  CONSTRAINT platform_incident_updates_severity_chk
    CHECK (severity IN ('minor', 'major', 'critical')),
  CONSTRAINT platform_incident_updates_body_chk CHECK (char_length(body) BETWEEN 1 AND 2000)
);
CREATE INDEX IF NOT EXISTS platform_incident_updates_incident_idx
  ON platform_incident_updates (incident_id, posted_at, id);

CREATE TRIGGER platform_incident_updates_no_update
  BEFORE UPDATE OR DELETE ON platform_incident_updates
  FOR EACH ROW EXECUTE FUNCTION operator_trail_append_only();
CREATE TRIGGER platform_incident_updates_no_truncate
  BEFORE TRUNCATE ON platform_incident_updates
  FOR EACH STATEMENT EXECUTE FUNCTION operator_trail_append_only();
