-- Every assistant turn records its channel (ACA-2717, services/insights/assistant/channels/adapter.ts).
--
-- ai_drafts.channel: the surface a chat turn was answered on: in_app (the console / mobile
-- Assistant), mcp (an outside assistant's tools), or a chat channel (whatsapp, telegram, email,
-- apple: the person and the academy from the live channel link). Every chat turn's draft carries it
-- (chat-agent.ts, saveDraft); NULL is a draft that is not a chat turn (a card capability, a match
-- report, a brief) or one written before this column. It names a surface only, never a sender id,
-- a number or an address. The column goes with its row: purged after 90 days, erased with the member
-- and with the academy, under the table's existing RLS (ENABLE + FORCE, 2_ai_drafts.up.sql).
--
-- Number 28 (21 on the ai-foundation f1 branch).
-- Encore skips a number at or below the applied one, and w4 (17, 18, 21, 23, 24) lands first, so
-- the w6 and ai-foundation migrations sit above 24 (ACA-2736 merge, CTO 30 Nov; ACA-2851 rule): 25
-- approval sets, 26 morning brief, 28 turn channel, 29 channel link routes. 27 is w7's ai_policies.

ALTER TABLE ai_drafts ADD COLUMN channel text NULL;
ALTER TABLE ai_drafts ADD CONSTRAINT ai_drafts_channel_chk CHECK (
  channel IS NULL OR channel IN ('in_app', 'mcp', 'whatsapp', 'telegram', 'email', 'apple')
);
