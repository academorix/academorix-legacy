-- 2.61: a head coach / manager sends a submitted register back for correction. The register
-- returns to draft and keeps who sent it back, when and why until it is submitted again.
-- Additive columns on an RLS table: policies unchanged.

ALTER TABLE registers
  ADD COLUMN rejected_by   uuid NULL,
  ADD COLUMN rejected_at   timestamptz NULL,
  ADD COLUMN reject_reason text NULL;            -- the reviewer's note (≤ 280); no medical detail
