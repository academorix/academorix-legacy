-- The academy's own AI key (AI-D11, ACA-1390): a call that runs on it is billed by the academy's
-- provider account, not by Academorix. Its ai_usage row says so in `source`:
--
--   source = 'academy_key'   the academy's own key paid; credits = 0 and cost_micros = 0, so it
--                            counts toward no credit, cap or allowance, and never toward the
--                            platform's spend. 'plan' and 'top_up' are unchanged.
--
-- A value name only: no key, prompt, output or person. Idempotent; reverting the code needs no
-- down step (no row says 'academy_key' until the code writes one).

ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_source_chk;
ALTER TABLE ai_usage
  ADD CONSTRAINT ai_usage_source_chk CHECK (source IN ('plan', 'top_up', 'academy_key'));
