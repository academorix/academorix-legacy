-- Spec 058 E.41: utilisation and revenue by programme / coach / venue / kind. The funding engine
-- already receives the session's facts at reserve; it now keeps them on the funding, so the
-- reports are commerce's own SUMs (no cross-service join). Ids and codes only, no names.
-- Rows funded before this migration carry NULLs and report under "not recorded".
--
-- RLS: booking_fundings keeps ENABLE + FORCE and its tenant policies; columns only.
ALTER TABLE booking_fundings ADD COLUMN session_kind text NULL;
ALTER TABLE booking_fundings ADD COLUMN session_scope_path ltree NULL;
ALTER TABLE booking_fundings ADD COLUMN session_coach_ids text[] NULL;     -- stf_…
ALTER TABLE booking_fundings ADD COLUMN session_resource_ids text[] NULL;  -- res_…
ALTER TABLE booking_fundings ADD COLUMN session_starts_at timestamptz NULL;
CREATE INDEX booking_fundings_starts_idx ON booking_fundings (tenant_id, session_starts_at);
