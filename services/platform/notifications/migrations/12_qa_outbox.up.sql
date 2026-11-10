-- Staging QA outbox (owner decision 2026-10-25, FINDINGS O-3): a copy of every transactional
-- email sent to a QA test address (`*@qa.academorix.test`, `*@resend.dev`), read back through the
-- SeedKey-guarded `GET /ops/outbox` (qa-outbox.ts). Written only where the demo seed is allowed —
-- never in production. Global by design (test addresses belong to no academy): no tenant_id, no RLS.
CREATE TABLE qa_outbox (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipient  text NOT NULL,                 -- normalised (trimmed, lower-case)
  subject    text NOT NULL,
  body_text  text NOT NULL,
  links      jsonb NOT NULL,                -- every href of the HTML body, in order (string array)
  sent_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX qa_outbox_recipient_idx ON qa_outbox (recipient, sent_at DESC);

-- Landed on main on 2026-11-10 on its own: staging was deployed from the QA branch on 2026-10-26, so
-- its database is already at version 12 and Encore refuses a release without this file. The reader
-- (`qa-outbox.ts`) is not on main yet; until it is, the table stays empty everywhere.
