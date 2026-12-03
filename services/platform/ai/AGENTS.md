# ai — agent notes

- os tier: never import from or call a product service (`assistant`, `people`, …). Product
  services call `ai.generate` / `ai.stream`; context building and allow-lists live with them.
- Never store, log or audit a prompt or an output. `ai_usage` and the audit carry counts only.
- AI runs only when: `ai.engine` is on AND read from the flag store (`flagOnFromStore`; a
  catalogue default never switches it back on). `ai.engine` defaults ON in every
  environment (owner decision 2026-11-25, "enable all ai day 1"); an operator turns it off with a
  global override (operator app → Flags). Tests pose as production with `flagEnvForTest` (config/store.ts), the academy's `ai.enabled` is on AND
  `ai.noticeAccepted` equals `AI_NOTICE_VERSION` (`aiRuns`). Both are read through `aiConfig`;
  never read the former `ai_settings` table alone. The operator model check obeys the same switch.
- A provider failure reaches the caller as a stable code or one fixed sentence, and the log as
  status / error type / kind / reason: never the provider's own text. `reason` is our fixed code
  (`providerFailureReason`, provider-status.ts) matched from the message, which is then dropped;
  Bedrock's type is the `x-amzn-errortype` exception name. The request each provider receives is
  pinned in `request-shape.test.ts`.
- Keys are `secret("BedrockApiKey")` (Z.ai GLM-5 on Bedrock, eu-north-1 only) / `secret("AnthropicApiKey")` (the Claude API); a human sets the values. Never
  read or print them; never add a `.env`.
- Bedrock transport: the Chat Completions API on `https://bedrock-mantle.eu-north-1.api.aws/v1`
  (`@ai-sdk/amazon-bedrock/mantle`, `BedrockApiKey` as the bearer token), never the Converse API on
  `bedrock-runtime`, which answers GLM-5 with 400 "Operation not allowed" on our account (26 Nov
  2026). Same model (`zai.glm-5`) and Region (`eu-north-1`, `ai_usage.region`): an endpoint note
  for the sub-processor record, not a residency change. Tests run the real Mantle SDK over
  `lib/ai/bedrock-mantle-fake.ts`; the Converse fake stays for the assistant evals only.
- Data residency (ACA-2747, CTO ruling D3, threat RS in apps/academorix/docs/src/internal/security/threat-model-ai-surface.md): every model
  call made for an academy asks the ONE rule, `aiResidencyVerdict` (`residency-rule.ts`, pure; the assistant
  re-exports it, never copies it), through `engineResidency` and `residency-gate.ts`: `admit` / `admitPriced`
  (so `ai.generate`, `ai.stream`, every `ai.step`) after the provider pick and before any credit, hold, limit or
  provider; the provider fallback (a route the academy's region doesn't allow is never a fallback); and
  `ai.generatePlatform` when the call carries one academy's data (`tenantId`, set by the calling service from its
  own record, never a client; required for `ACADEMY_DATA_CAPABILITIES`). The region is tenancy's answer for the
  session's tenant (or the named academy); unreadable is `unknown` and refused; a refusal is `failed_precondition`
  with an `ai_residency_*` code and the rule's sentence. Never behind a flag; a new model entry point goes through
  `admit` or calls the gate itself.
- The fake engine is selected only by the test environment — never by a request field.
- Redaction (`redact.ts`) runs on everything sent; extend it with a test, never weaken it.
- Tools (`tools` on `ai.generate`, not `ai.stream`): the product defines them (name, description,
  JSON Schema) and gets `toolCalls` back. Nothing here executes a tool — the product validates the
  input and shows it as a proposal (Studio AI: `studio/studio/ai.ts`). Never add an `execute`.
- `ai.step` (internal streamInOut, `step.ts`; cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.1):
  ONE model step of a product's tool loop. The loop runs in the product, as the caller, over
  `services/platform/service-kit/ai/remote-model.ts`; this service still owns every per-step rule — kill switch,
  academy switch, provider + model, `inference_geo`, the allow-list and redaction of everything
  sent (tool results included, `step-call.ts`), the question's budget (read from the question's
  own `ai_usage` rows, never a cache: steps in order, ≤ 6, tokens ≤ `ai.agent.turnTokenCap`),
  limits and the credit (once per question, C2 / C3), one `ai_usage` row per step. It still never
  executes a tool: tool calls go back as parts. Product provider options never pass; the engine
  sets them (`stepProviderOptions`).
- `ai.stepOnce` (internal, tests only): `encore test` (v1.58) can't open an authenticated
  streaming endpoint ("401 Unauthorized" on the websocket), so tests run the same `runStep` through
  this buffered entry (`bufferedStepSocket` in `services/platform/service-kit/ai/remote-model.ts`; the assistant's
  `setStepOpenerForTests`). It refuses outside the test environment; never call it from product
  code, and keep every step rule in `runStep` so both entries share it.
- The engine picks the model, never the product: a product may ask for `tier: "small"`; only
  the operator's `ai.routing.smallModel` makes it the small model (`routing.ts`). Cache markers
  and the reference block (`cachedContext`) are added by the engine (`assembleStep`); a product
  never sends `cacheControl` or other provider options (dropped by the allow-list).
- Assistant quality as named modes (ACA-1515, `quality-modes.ts`): a person asks in Fast, Balanced
  or Smart, never a model. A mode is only a request for a tier (`routing.ts` `QUALITY_MODE_TIER`:
  fast / main / deep) on the Assistant's own answers (`QUALITY_MODE_CAPABILITIES`); the tier's model
  still comes from the operator's flags and allow-lists. The engine decides the mode in `admit`
  (before the provider, credit and limits): a mode the academy locked out is refused
  (`ai_quality_mode_locked`), anything else is the academy's default or the allowed pick. Off by
  default (`ai.assistant.qualityModes`, store-only) and in effect only while `ai.routing.smallModel`
  is on; off, any mode sent is ignored. Never put a model id in a mode, a setting, an answer for the
  apps or an audit `qualityMode` field.
- Credits (ADR 0038, `ledger.ts`, `credits.ts`, `prices.ts`, `credits-api.ts`): every metered row
  stores its provider cost (`cost_micros`, `prices.ts`, price table stamped as `price_version`) and
  its share of the question's rounded credits (`credits`, only `ok` rows; the rows of one turn add
  up to `max(1, round(cost / 10,000))`). The ledger is append-only: remaining is always derived,
  never stored. While `ai.credits.tokenPriced` is off (the default) the gate stays the legacy one
  credit per question (`CREDIT_ROWS`: `step IS NULL OR step = 1`, `usage-fold.ts`); with it on,
  `admitPriced` runs the gate under `pg_advisory_xact_lock` per (tenant, month): member cap →
  academy cap (`ai_settings.monthly_cap`, credits) → plan allowance → top-ups, with a 1-credit
  hold per turn (`ai_credit_holds`, 10 min) so parallel turns never spend the same last credit.
  Top-ups never lift a cap. An unpriced model id cannot run ("not configured"): add it to
  `prices.ts` first, with a new `priceVersion`.
- Alerts: `maybeAlert` publishes `ai-credit-alert` once per (tenant, month, threshold) at 80% /
  100% (`ai_credit_alerts` unique key); notifications sends in-app + email, never push, numbers
  only. Never put a member, a question or a child in the alert.
- Platform spend limits (`budget.ts`, CTO 2026-11-25): `ai.budget.monthlyCapMicros` (global
  number flag; production 200,000,000 = US$200, 0 = none) is checked in `admit` / `admitPriced` for
  a new question or one-shot call and in `generatePlatform`, against `ai_platform_spend` (one row a
  month, every academy and platform bucket; `addPlatformSpend` after each metered row). Reached:
  `ai_monthly_budget_reached`; a later step of a question under way still runs. 80% / 100%, once
  each per month (`ai_platform_budget_alerts`): one `warn("ai platform budget alert")` and an email
  (`budget-alerts.ts`) to the roster's `billing` / `platform_config` operators only, via
  `support.listOperators` → `identity.supportContacts` → `notifications.sendTransactionalEmail`
  (numbers only; no in-app notice: notifications has no inbox without an academy). The public help
  chat also has `ai.publicHelp.dailyCapCredits` (200 a UTC day, 0 = none through; unused while
  `ai.publicHelp` is off everywhere, CTO ruling 27 Nov):
  `ai_public_help_daily_cap_reached`. Never lift either from a request.
- Two allowances (owner decision 2026-11-12): Sidekick credits (the token-priced credits above;
  the plan's figure from `aiTokenCreditAllowance(plan, status)` — trial 300, Starter 500, Pro
  1,000, Business 2,000, Enterprise 6,000, owner decision D3; a subscription pinned before price-book
  version 4 keeps 3,000 / 10,000 — raised only by `ai.credits.contractAllowance`) and
  Video Analytics, metered in VIDEOS (`video-allowance.ts`, `video-pool.ts`; one video = up to 120
  minutes): `reserveVideo` / `settleVideo` / `releaseVideo` (internal, tenant from AuthData,
  idempotent per job id) under a (tenant, month, video) lock: the academy's own
  `billing.credits.video.academyCap` → the plan's videos (`videoAnalysisAllowance`, raised only by
  `ai.video.contractAllowance`) → tenancy's video packs, oldest first; a failed / cancelled job's
  videos stop counting and pack videos go back to their packs; a reservation still `reserved`
  after 48 hours (a lost job) is given back the same way (`failed`, audited by the `system` actor)
  by the hourly `ai-video-reservation-expiry` cron. `ai.video.allowance` off = a
  reserve writes nothing (`metered: false`). Alerts per pool (`alertPool`); `GET /ai/allowances`
  is the two meters for owners / admins.
  Carve (ACA-2797): the ledger moves to services/vision/video-allowance (`video_usage`; the pure
  `video-pool.function.ts` already lives there, re-exported here for one release) behind
  `carve.ai_video_usage.enabled` (global, off everywhere). On: `reserveVideo` / `settleVideo` /
  `releaseVideo` / `aiVideoFootageOperator` forward there with a deprecation log, `videoMonth`
  reads there, `exportVideoUsage` hands each academy's rows over once (stamps `carved_at`,
  migration 16) and the hourly expiry here skips handed-over rows. `ai_video_usage` is dropped in
  the follow-up release.
- Attachments (ACA-1513, `attachments` on a step frame): file ids only, at most five
  (`parseStepAttachments`). For every step the engine asks files (`assistantAttachmentUrls`, as the
  caller) for a two-minute signed URL per file, which re-checks every rule, and adds the files to
  the question (`withAttachments`: the last user message, before its text). A product's own file
  part is still refused (`message`). Refused in web mode (`WEB_NO_ATTACHMENTS`) and, through
  `needs: ["vision"]`, on a provider that can't read images and PDFs (Bedrock) before the credit.
  Redaction can't reach inside a file: that is why care-service and special-category files are
  refused by files and the assistant checks the family's AI yes. Never log, audit or store a URL;
  a refused read is the fixed `ai_attachment_refused`. The files' tokens count like any input in
  the token-priced credits (the fake counts `FAKE_ATTACHMENT_TOKENS` per file).
- Per-capability switch: `ai.capabilities.off` (comma list, parents cover children) is read in
  `gate()` for every generate / stream / step; a listed capability answers `AI_PLATFORM_OFF` before
  anything is spent.
- The Ops provider switch (ACA-1386): `provider-switch.ts` (pure rules) + `ai.aiProviderSwitchPlan`
  (internal, operators only) plan the global flag writes for support's
  `GET` / `PUT /support/operator/ai/provider-switch`. Bedrock stays off by default; switching it on is
  refused while the AI notice does not name it (`noticeNamesBedrock`); the model and Region must be on
  the ACA-1383 allow-list (`BEDROCK_OFFERS`). Bedrock off is written first and on last. Never add a
  second spend cap or a model catalogue here: spend is ACA-2132's budget.
- Operator views (`ai.aiOperatorSpend`, internal; the operator app reads it through support as
  `GET /support/operator/ai/spend`, because this service answers an operator `not_found` outside a
  session) need the roster flag and a second factor and are never
  served inside a support session. Counts and money only. The spend view's `breakdown` (by month,
  bucket, provider, model, capability) and `totals` (cost per credit, platform cost) add every
  academy up and never name one (ACA-2268).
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
| A row's provider cost, credits, price version, conversation id, pool (migration 4) | `ai_usage` | internal | numbers + ids only; the monthly fold keeps credits + cost without the user id |
| The academy's own AI key (AI-D11, `ai.academyKey.<provider>`) | Settings Service `secret_values` (sealed under the academy data key) | secret | write-only: read in plaintext by this module only (`academy-keys.ts`), held in memory for one call, never returned, logged, traced, audited or put in an event; the view says "set on <date> by <name>"; a call on it is `ai_usage.source = 'academy_key'` (migration 10, no credit, no cost) |
| The Bedrock Region a call ran in (migration 8) | `ai_usage.region` | internal | a Region name (`eu-north-1`) or null; never a prompt or output |
| A member's own monthly credit cap and who set it | `ai_member_caps` | internal | owners / admins; audited (`ai_member_cap.changed`, ids + numbers) |
| A turn's 1-credit hold (user id, turn id) | `ai_credit_holds` | internal | deleted when the step is metered; expires after 10 minutes |
| Which 80% / 100% alerts were sent (tenant, month, pool, threshold; `pool` migration 7) | `ai_credit_alerts` | internal | no person; recipients are resolved per send and never stored here |
| Video Analytics usage per job: who started it (user id), the job id, footage minutes, videos and which pool paid, status (migration 7) | `ai_video_usage` | internal | numbers + ids only (no footage, file name, athlete or result); RLS ENABLE + FORCE; audited `video_allowance.reserved` / `.released` (ids + numbers) |
| Attachment links (ACA-1513): a two-minute signed URL per attached file, per step | memory only (the provider request) | personal | sent to the Claude API for that step only; never in `ai_usage`, a log, the audit or a cache; Bedrock never gets one |
| Prompt / output text (may name a child) | memory only | personal | redacted before the provider; never persisted here; `generate` / `stream` are `sensitive: true` (no payloads in traces) |
| Monthly usage totals | `ai_usage_monthly` | internal | per capability / provider / outcome / channel (migration 14), no user ids (C7 fold after 13 months); RLS ENABLE+FORCE |
| The channel a model call served (ACA-2751, migration 14) | `ai_usage.channel` | internal | a word (in_app, whatsapp, telegram, email, apple, brief) named by the calling service; never a number, address or message |
| Outside-assistant MCP calls per member, app and month (ACA-2751) | `ai_outside_calls` | internal | user id, the app's client id and public name, calls / refused counts; counted, never charged; RLS ENABLE+FORCE; the member sees their own, owners / admins the academy's with member counts (no names); erased members move to the zero user |
| What sending on a chat app or email cost, per academy (ACA-2751) | `ai_channel_costs` | internal | channel, kind, the provider's message id or our run id (idempotency), message count, integer micro-US$, price version; no person, number, address or body; RLS ENABLE+FORCE; owners / admins see the month's totals in US cents |
| Tenant ids the retention job visits | `known_tenants` | internal | global by design (ids only); in the tenant-erasure list |
| Accepted AI notice version | Settings Service `ai.noticeAccepted` | internal | written only by `PUT /ai/settings` (`writtenBy`); AI runs only while it is the current `AI_NOTICE_VERSION`; an older one reads as `noticeOutdated` in `GET /ai/settings` (D3) |
| The Assistant's quality mode a call ran in (ACA-1515, migration 15) | `ai_usage.quality_mode` + `ai.generated` audit `qualityMode` | internal | a mode word (`fast`, `balanced`, `smart`) or null; never a model, prompt or person |
| The academy's Assistant mode and its lock (ACA-1515) | Settings Service `ai.assistant.qualityMode` + `ai.assistant.qualityMode.locked` | internal | written only by `PUT /ai/quality-modes` (`writtenBy`, `settings.tenant.edit`, flag first); audited `ai_settings.changed` with mode words and a boolean |
| Match video AI outside the US (ACA-1422) | Settings Service `ai.video.ask.outsideUs` + `ai.video.ask.outsideUs.wordingAccepted` | internal | an academy switch, off by default; written only by `PUT /ai/settings` (`writtenBy`), turning it on needs `acceptedVideoWording` = `VIDEO_OUTSIDE_US_WORDING_VERSION` (@academorix/domain; the console sends its own build's copy, so a console showing older words is refused); audited (`videoOutsideUs`, `videoWordingAccepted`); the assistant reads `POST /internal/ai/video-outside-us` |
