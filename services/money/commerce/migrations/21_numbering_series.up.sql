-- Settings audit 2026-10-18, slice 2: document numbers per series. A counter is keyed by
-- (tenant, kind, series): '' is the academy-wide series every existing counter keeps, so issued
-- numbers continue where they are and nothing is renumbered. `node:<scp_…>` and
-- `entity:<ent_…>` series open when `invoicing.numbering.sequence` says so (numbering.ts).
-- Idempotent: re-running leaves the table as it is.
ALTER TABLE counters ADD COLUMN IF NOT EXISTS series text NOT NULL DEFAULT '';
ALTER TABLE counters DROP CONSTRAINT IF EXISTS counters_pkey;
ALTER TABLE counters ADD CONSTRAINT counters_pkey PRIMARY KEY (tenant_id, kind, series);
