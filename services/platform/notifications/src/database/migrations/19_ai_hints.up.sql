-- "Let AI draft this" (plan ai-full-scope §5, `ai.hints`): the hint an inbox item may carry,
-- attached at delivery only when the assistant allows it for the recipient
-- (`assistant.aiHintAllowed`: flag, the academy's AI switch, the recipient's own grants, a child's
-- guardian "yes" for AI). Coded values only: {kind, capability, recordRef} — a hint kind, an AI
-- capability key and a public record id, never a name or text. In-app only: never copied into a
-- push, email, SMS or WhatsApp send. Null on every existing row and while the flag is off.
-- Tenant isolation: the existing notifications policy (RLS ENABLE + FORCE on app.tenant_id).
ALTER TABLE notifications ADD COLUMN ai jsonb NULL;
