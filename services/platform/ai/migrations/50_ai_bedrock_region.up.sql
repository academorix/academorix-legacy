-- Amazon Bedrock as a second provider (owner decision 2026-11-12: Z.ai GLM-5 in eu-north-1 only).
-- Numbered 50 so it can be renumbered when the AI branches land; it depends only on 1 and 4.
--
-- ai_usage.region      the Bedrock Region a row's call ran in ('eu-north-1'); NULL on the Claude
--                      API, whose location is `inference_geo` (a flag, not per row). A Region
--                      name only: no prompt, output or person.
--
-- ai_settings.provider may now be 'default': follow the platform's `ai.provider.default` flag.
-- Every stored 'anthropic' becomes 'default': until now the Claude API was the only choice an
-- academy could save (`ai.provider.bedrock` off everywhere), so no academy chose it over Bedrock.
-- 'default' resolves to the Claude API while the flag says "anthropic" (its default), so no
-- academy's provider changes at deploy. A stored 'bedrock' stays an explicit choice.

-- Idempotent and safe to re-run on staging / prod-aws data: every step checks before it changes.
-- Reverting the code needs no down step: 'default' and 'anthropic' both resolve to the Claude API
-- while `ai.provider.default` is "anthropic", and the extra column is nullable.

ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS region text NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_usage_region_chk') THEN
    ALTER TABLE ai_usage
      ADD CONSTRAINT ai_usage_region_chk CHECK (region IS NULL OR region ~ '^[a-z]{2}-[a-z]+-[0-9]$');
  END IF;
END $$;

ALTER TABLE ai_settings DROP CONSTRAINT IF EXISTS ai_settings_provider_chk;
ALTER TABLE ai_settings
  ADD CONSTRAINT ai_settings_provider_chk CHECK (provider IN ('default', 'bedrock', 'anthropic'));

SELECT set_config('app.bypass_rls', 'on', false);
UPDATE ai_settings SET provider = 'default' WHERE provider = 'anthropic';
SELECT set_config('app.bypass_rls', '', false);
