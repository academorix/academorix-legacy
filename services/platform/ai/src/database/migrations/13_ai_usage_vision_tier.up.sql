-- The vision model tier (ACA-2616 r2, Idris r2): a call that carries an image runs on the vision
-- tier (`ai.model.vision`, Kimi K2.5), so ai_usage.tier may also be 'vision'. A vision call's
-- text-only fallback (GLM-5 without the image) is recorded as 'main', with fallback_from naming
-- the vision model.
--
-- Enum words only: no prompt, output, image or person. Additive and idempotent: the check only
-- widens, no row is changed, so reverting the code needs no down step.

ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_tier_chk;
ALTER TABLE ai_usage
  ADD CONSTRAINT ai_usage_tier_chk
  CHECK (tier IS NULL OR tier IN ('deep', 'main', 'fast', 'vision'));
