-- Assistant quality as named modes (AI-L7, ACA-1515).
--
-- ai_usage.quality_mode   the Assistant's quality mode the call ran in: 'fast', 'balanced' or
--                         'smart' (the engine's tier for it is in `tier`); NULL when no mode
--                         applied (another capability, modes off) and on rows written before
--                         this migration.
--
-- A mode word only: never a model, a prompt, an output or a person. Additive and idempotent: the
-- column is nullable and no row is changed, so reverting the code needs no down step.

ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS quality_mode text NULL;

ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_quality_mode_chk;
ALTER TABLE ai_usage
  ADD CONSTRAINT ai_usage_quality_mode_chk CHECK (
    quality_mode IS NULL OR quality_mode IN ('fast', 'balanced', 'smart')
  );
