-- A side task of a product tool loop's question (GenerateRequest.turnId: the chat's
-- help-or-records classifier) is metered as step 0 of that question, so it folds into the
-- question's credit (ADR 0038) instead of costing one of its own. Credits still count
-- `step IS NULL OR step = 1`; the question's budget (max(step)) is unchanged by a step 0 row.
ALTER TABLE ai_usage
  DROP CONSTRAINT ai_usage_step_chk,
  ADD CONSTRAINT ai_usage_step_chk CHECK (step IS NULL OR step BETWEEN 0 AND 6);
