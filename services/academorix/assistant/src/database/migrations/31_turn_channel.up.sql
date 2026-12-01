-- Every assistant turn records its channel (ACA-2717, services/academorix/assistant/src/modules/ai_consent/functions/channels/adapter.ts).
--
-- ai_drafts.channel: the surface a chat turn was answered on: in_app (the console / mobile
-- Assistant), mcp (an outside assistant's tools), or a chat channel (whatsapp, telegram, email,
-- apple: the person and the academy from the live channel link). Every chat turn's draft carries it
-- (chat-agent.ts, saveDraft); NULL is a draft that is not a chat turn (a card capability, a match
-- report, a brief) or one written before this column. It names a surface only, never a sender id,
-- a number or an address. The column goes with its row: purged after 90 days, erased with the member
-- and with the academy, under the table's existing RLS (ENABLE + FORCE, 2_ai_drafts.up.sql).
--
-- Number 31 (21 on the ai-foundation f1 branch, then 28).
-- Encore skips a number at or below the applied one (migration-order gate). The w4 recut lands
-- first with 17, 18, 21, 23, 24 and 28_ai_client_block_origins (ACA-2895), so every w6 / w7
-- assistant migration sits above 28 (ACA-2736 land recut, CTO 30 Nov): 29 approval sets,
-- 30 morning brief, 31 turn channel, 32 channel link routes, 33 ai policies.

ALTER TABLE ai_drafts ADD COLUMN channel text NULL;
ALTER TABLE ai_drafts ADD CONSTRAINT ai_drafts_channel_chk CHECK (
  channel IS NULL OR channel IN ('in_app', 'mcp', 'whatsapp', 'telegram', 'email', 'apple')
);
