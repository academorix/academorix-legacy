# ai — agent notes

- os tier: never import from or call a product service (`assistant`, `people`, …). Product
  services call `ai.generate` / `ai.stream`; context building and allow-lists live with them.
- Never store, log or audit a prompt or an output. `ai_usage` and the audit carry counts only.
- AI runs only when: `ai.engine` is on AND read from the flag store (`flagOnFromStore`; a
  catalogue default never switches it back on). `ai.engine` defaults OFF in staging and
  production (also `staging-aws`, `prod-aws`, previews: by Encore env type) and on only in
  development / `encore test`; an operator turns it on with a global override (operator app →
  Flags). Tests pose as production with `flagEnvForTest` (config/store.ts), the academy's `ai.enabled` is on AND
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
- `ai.step` (internal streamInOut, `step.ts`; docs/plans/ai-assistant-phases-2026-11-11.md §2.1):
  ONE model step of a product's tool loop. The loop runs in the product, as the caller, over
  `services/lib/ai/remote-model.ts`; this service still owns every per-step rule — kill switch,
  academy switch, provider + model, `inference_geo`, the allow-list and redaction of everything
  sent (tool results included, `step-call.ts`), the question's budget (read from the question's
  own `ai_usage` rows, never a cache: steps in order, ≤ 6, tokens ≤ `ai.agent.turnTokenCap`),
  limits and the credit (once per question, C2 / C3), one `ai_usage` row per step. It still never
  executes a tool: tool calls go back as parts. Product provider options never pass; the engine
  sets them (`stepProviderOptions`).
- `ai.stepOnce` (internal, tests only): `encore test` (v1.58) can't open an authenticated
  streaming endpoint ("401 Unauthorized" on the websocket), so tests run the same `runStep` through
  this buffered entry (`bufferedStepSocket` in `services/lib/ai/remote-model.ts`; the assistant's
  `setStepOpenerForTests`). It refuses outside the test environment; never call it from product
  code, and keep every step rule in `runStep` so both entries share it.
- The engine picks the model, never the product: a product may ask for `tier: "small"`; only
  the operator's `ai.routing.smallModel` makes it the small model (`routing.ts`). Cache markers
  and the reference block (`cachedContext`) are added by the engine (`assembleStep`); a product
  never sends `cacheControl` or other provider options (dropped by the allow-list).
- Credits: one per question. `ai_usage.step` is null for a one-shot call and 1..6 for a step;
  the cap, the plan allowance, the top-up spend and Settings → AI "calls" count `CREDIT_ROWS`
  (`step IS NULL OR step = 1`, `usage-fold.ts`). Tokens count every row.
- Web mode (`mode: "web"` on a step, plan item 11): the engine, never the product, adds the
  provider's web search + fetch (`webTools`, server tools the provider runs) limited to the
  operator's `ai.webSearch.allowedDomains`, and only while `ai.webSearch` is on for the academy
  (checked before the budget, limits and credit). The step may carry exactly ONE system message and ONE
  question only (`checkWebCall`: no function tool, no history, no tool result, no reference block,
  `contextRecords` 0, capability `assistant.web`), so a
  web page never shares a step with records or a write tool. Claude API only (refused on Bedrock),
  main model only. Sources pass back as checked http(s) links (`webSource`); server tool calls and
  results never do; their count is metered (`server_tool_uses`).

## PII

| Data | Table / place | Class | Notes |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| Caller's user id per call | `ai_usage` | internal | counts + capability + model only; RLS ENABLE+FORCE |
| A question's turn id + step, cache / server-tool counts (migration 3) | `ai_usage` | internal | counts only; never a prompt, output or tool argument |
| Who changed the AI settings | Settings Service (`ai.*` keys; `ai_settings` is the read-only former store, drop after `moveAiToRegistry`) | internal | history records the member; the change is audited |
| Prompt / output text (may name a child) | memory only | personal | redacted before the provider; never persisted here; `generate` / `stream` are `sensitive: true` (no payloads in traces) |
| Monthly usage totals | `ai_usage_monthly` | internal | per capability / provider / outcome, no user ids (C7 fold after 13 months); RLS ENABLE+FORCE |
| Tenant ids the retention job visits | `known_tenants` | internal | global by design (ids only); in the tenant-erasure list |
| Accepted AI notice version | Settings Service `ai.noticeAccepted` | internal | written only by `PUT /ai/settings` (`writtenBy`); AI runs only while it is the current `AI_NOTICE_VERSION` |
