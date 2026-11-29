-- Model tiers and the Bedrock model fallback (ACA-2616, owner's final call 28 Nov 2026).
--
-- ai_usage.tier              the model tier the call ran on: 'deep' (planning, agentic loops),
--                            'main' (the assistant chat, help) or 'fast' (summaries, labels,
--                            classification); NULL on rows written before this migration.
-- ai_usage.fallback_from     on a fallback's row: the model id the first attempt ran on (the row's
--                            own `model` is the fallback model); NULL otherwise.
-- ai_usage.fallback_trigger  why it moved: 'timeout', 'overload', 'server_error' or 'throttle'
--                            (a 429, which moves a Bedrock model, never a provider); NULL otherwise.
--
-- Ids and enum words only: no prompt, output or person. Additive and idempotent: every column is
-- nullable and no row is changed, so reverting the code needs no down step.

ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS tier text NULL;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS fallback_from text NULL;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS fallback_trigger text NULL;

ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_tier_chk;
ALTER TABLE ai_usage
  ADD CONSTRAINT ai_usage_tier_chk CHECK (tier IS NULL OR tier IN ('deep', 'main', 'fast'));
ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_fallback_chk;
ALTER TABLE ai_usage
  ADD CONSTRAINT ai_usage_fallback_chk CHECK (
    (fallback_from IS NULL AND fallback_trigger IS NULL)
    OR (
      fallback_from ~ '^[a-z0-9][a-z0-9.:-]{1,99}$'
      AND fallback_trigger IN ('timeout', 'overload', 'server_error', 'throttle')
    )
  );
