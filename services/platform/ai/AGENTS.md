# ai — agent notes

- os tier: never import from or call a product service (`assistant`, `people`, …). Product
  services call `ai.generate` / `ai.stream`; context building and allow-lists live with them.
- Never store, log or audit a prompt or an output. `ai_usage` and the audit carry counts only.
- AI runs only when: `ai.engine` is on AND read from the flag store (`flagOnFromStore`; a
  catalogue default never switches it back on), the academy's `ai.enabled` is on AND
  `ai.noticeAccepted` equals `AI_NOTICE_VERSION` (`aiRuns`). Both are read through `aiConfig`;
  never read the former `ai_settings` table alone. The operator model check obeys the same switch.
- A provider failure reaches the caller as a stable code or one fixed sentence, and the log as
  status / error type / kind: never the provider's own text.
- Keys are `secret("BedrockApiKey")` / `secret("AnthropicApiKey")`; a human sets the values. Never
  read or print them; never add a `.env`.
- The fake engine is selected only by the test environment — never by a request field.
- Redaction (`redact.ts`) runs on everything sent; extend it with a test, never weaken it.
- Tools (`tools` on `ai.generate`, not `ai.stream`): the product defines them (name, description,
  JSON Schema) and gets `toolCalls` back. Nothing here executes a tool — the product validates the
  input and shows it as a proposal (Studio AI: `coaching/studio/ai.ts`). Never add an `execute`.

## PII

| Data                                    | Table / place                                                                                              | Class    | Notes                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| Caller's user id per call               | `ai_usage`                                                                                                 | internal | counts + capability + model only; RLS ENABLE+FORCE                                                                      |
| Who changed the AI settings             | Settings Service (`ai.*` keys; `ai_settings` is the read-only former store, drop after `moveAiToRegistry`) | internal | history records the member; the change is audited                                                                       |
| Prompt / output text (may name a child) | memory only                                                                                                | personal | redacted before the provider; never persisted here; `generate` / `stream` are `sensitive: true` (no payloads in traces) |
| Monthly usage totals                    | `ai_usage_monthly`                                                                                         | internal | per capability / provider / outcome, no user ids (C7 fold after 13 months); RLS ENABLE+FORCE                            |
| Tenant ids the retention job visits     | `known_tenants`                                                                                            | internal | global by design (ids only); in the tenant-erasure list                                                                 |
| Accepted AI notice version              | Settings Service `ai.noticeAccepted`                                                                       | internal | written only by `PUT /ai/settings` (`writtenBy`); AI runs only while it is the current `AI_NOTICE_VERSION`              |
