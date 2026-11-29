-- Backlog 13.5: the WhatsApp template catalogue synced from Meta. Global by design: the templates
-- belong to Academorix's one WhatsApp Business Account, not to an academy (no tenant_id, no RLS).
CREATE TABLE whatsapp_templates (
  name            text NOT NULL,
  language        text NOT NULL,                 -- en | ar | ru (Meta's language code, first two letters)
  status          text NOT NULL,                 -- APPROVED | PENDING | REJECTED | PAUSED | DISABLED
  category        text NOT NULL,                 -- UTILITY | AUTHENTICATION | MARKETING
  rejected_reason text NULL,
  synced_at       timestamptz NOT NULL,
  PRIMARY KEY (name, language)
);
