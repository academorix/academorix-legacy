-- The operator's block list of outside assistant apps (ACA-2746, kill switch level 5; threat EX and
-- runbook R-6 in apps/academorix/docs/src/internal/security/threat-model-ai-surface.md; services/academorix/assistant/src/modules/ai_consent/functions/limits.ts,
-- policy/client-blocks.ts). GLOBAL by design: one app (an MCP client: a connector's id, or an OAuth
-- client id, which may be an https address) is blocked in every academy at once, so the table has no
-- tenant and access is code-enforced. Every MCP message reads it (never cached): a blocked app is
-- refused with the fixed words on the very next request.
--
-- Written only by operators holding `platform_config`, with a fresh second factor and a reason of
-- 10–500 characters (`/assistant/operator/ai-clients/*`, tagged operator-system); each block and
-- unblock is also in the operator trail. No academy data and no member's data: the client id
-- (trimmed, lower case), the operator's reason, the operator's user id (usr_…) and the time.
-- Unblocking deletes the row.

CREATE TABLE assistant_ai_client_blocks (
  client_id   text PRIMARY KEY,                -- normalised: trimmed, lower case
  reason      text NOT NULL,                   -- the operator's reason (also in the operator trail)
  blocked_by  text NOT NULL,                   -- usr_… the operator
  created_at  timestamptz NOT NULL,
  CONSTRAINT assistant_ai_client_blocks_id_chk
    CHECK (char_length(client_id) BETWEEN 2 AND 512 AND client_id = lower(client_id) AND client_id !~ '\s'),
  CONSTRAINT assistant_ai_client_blocks_reason_chk CHECK (char_length(reason) BETWEEN 1 AND 2000)
);
