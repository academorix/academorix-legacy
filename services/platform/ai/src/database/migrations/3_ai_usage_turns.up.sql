-- ai_usage turn columns (docs/plans/ai-assistant-phases-2026-11-11.md, item 1, C2 / C17).
-- A product tool loop (the assistant's agent) makes up to 6 model steps for one question; each
-- step is metered as its own row (its tokens are real), and the rows of one question share a
-- turn_id. The academy is charged one AI credit per question: the monthly cap, the plan allowance
-- and the top-up spend count rows with `step IS NULL OR step = 1` (step IS NULL = a one-shot call
-- from ai.generate / ai.stream). Counts only, as before: no prompt, output or tool argument.
-- outcome gains 'aborted' (the person pressed Stop), never counted as a credit.

ALTER TABLE ai_usage
  ADD COLUMN turn_id            uuid NULL,
  ADD COLUMN step               integer NULL,
  ADD COLUMN cache_read_tokens  integer NOT NULL DEFAULT 0,
  ADD COLUMN cache_write_tokens integer NOT NULL DEFAULT 0,
  ADD COLUMN server_tool_uses   integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT ai_usage_step_chk CHECK (step IS NULL OR step BETWEEN 1 AND 6),
  ADD CONSTRAINT ai_usage_turn_step_chk CHECK ((turn_id IS NULL) = (step IS NULL));

CREATE INDEX ai_usage_tenant_turn_idx ON ai_usage (tenant_id, turn_id) WHERE turn_id IS NOT NULL;
