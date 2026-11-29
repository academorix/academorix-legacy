-- Ops asks an academy for a document (ACA-2444): a requirement can now start as `asked` (a reviewer
-- asked for it; the academy has not sent anything yet), and its history records the ask (`ask`,
-- the reviewer's reason kept with it, never shown to the academy). Both checks are widened only:
-- every existing row already satisfies the new ones.

ALTER TABLE requirements DROP CONSTRAINT requirements_state_chk;
ALTER TABLE requirements ADD CONSTRAINT requirements_state_chk CHECK (state IN (
  'asked','submitted','reupload_requested','approved','rejected','escalated'));

ALTER TABLE requirement_decisions DROP CONSTRAINT requirement_decisions_action_chk;
ALTER TABLE requirement_decisions ADD CONSTRAINT requirement_decisions_action_chk CHECK (action IN (
  'ask','submit','approve','request_reupload','reject','escalate'));
