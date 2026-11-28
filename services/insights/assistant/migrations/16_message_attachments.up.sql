-- Attachments on a chat question (ACA-1513, `ai.attachments`).
--
-- assistant_messages.attachment_ids: the file ids (fil_…) a question carried, kept on the question
-- message so a regenerate re-sends the same files (the engine checks each again and signs it for
-- that step only). Ids only: never a file name, a link or the bytes. The files themselves are
-- removed by the files service a day after upload; an id that no longer resolves is refused.
-- The owner's own rows; RLS unchanged (the table is already ENABLE + FORCE).

ALTER TABLE assistant_messages ADD COLUMN attachment_ids text[] NOT NULL DEFAULT '{}';
