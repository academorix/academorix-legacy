-- Integration wiring (agent-wiring, 2026-09-29). Additive only.

-- The first invoice's pay link on an offer (commerce.invoice-issued-for-registration).
ALTER TABLE offers ADD COLUMN pay_link jsonb NULL;

-- The tenancy.team-changed revision a team row holds (drops out-of-order redeliveries).
ALTER TABLE team_refs ADD COLUMN structure_revision integer NOT NULL DEFAULT 0;

-- Medical clearance for eligibility, mirrored from medical.medical-status-changed.
ALTER TABLE athletes ADD COLUMN medical_clearance text NOT NULL DEFAULT 'unknown';  -- valid | expired | unknown
