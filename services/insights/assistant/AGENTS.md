# assistant — agent notes

- Product tier of the AI engine (docs/adr/0007-ai-engine.md). No provider SDK here: model calls go
  through `ai.generate` / `ai.stream` (`services/platform/ai`), which owns keys, limits, redaction, metering
  and audit.
- Context is read from the owning services through `~encore/clients` as the caller — never a
  database read, never `SQLDatabase.named()`. Every builder in `context.ts` copies an explicit
  field allow-list. Adding a field is a privacy decision: never medical notes, injuries,
  safeguarding, consents, documents, contact details, exact dates of birth, register / RSVP notes
  or attachments.
- Never accept a safeguarding / medical kind or its record id (`isDeniedAssistantKind`); thread
  capabilities refuse oversight reads (membership only).
- Outputs are drafts: nothing here writes to a product record. Assessment suggestions are
  validated against `sport(key)` before they are returned.
- `run.ts` holds back a draft that introduces special-category vocabulary (EN / AR / RU) the
  model was not sent (`checks.ts`): one regeneration, then `failed_precondition`.
- Every run answer is stored in `ai_drafts` with its check results (`checkDraft`); a held draft
  keeps no text. A new check is added to `checkDraft` (and its `DraftChecks` field), never run
  outside it. Only the asker reads a draft or leaves feedback (`drafts.ts`); drafts are purged
  after 90 days (`jobs.ts`). `ai` (os tier) never stores an output — drafts live here.
- Prompts are capped at `ASSISTANT_MAX_PROMPT` (2000) characters.
- Writes on a person's behalf (MCP `book_session` / `cancel_booking`, the chat agent's write tools)
  live in `agent/tools/billing.ts` and take a `ConfirmedWrite` only: `consumeConfirmation`
  (`confirmations.ts`) makes one from the person's single-use token, and the write re-checks the
  tool + resolved arguments before it calls scheduling (`confirm-rule.ts`). Never add a write
  that takes a bare token or a boolean "approved".

## PII

| Data                                          | Table / place        | Class    | Notes                                                       |
| --------------------------------------------- | -------------------- | -------- | ----------------------------------------------------------- |
| Asker's user id                               | `assistant_requests` | internal | reads are the asker's own rows                              |
| Prompt text (may name a child)                | `assistant_requests` | personal | returned only to its author; never in logs, audit or events |
| Page route + record kind + record id          | `assistant_requests` | internal | never a safeguarding / medical kind                         |
| Launch-list membership                        | `assistant_waitlist` | internal | the user's own flag                                         |
| Capability context (first names, ages, teams, attendance, attributes, sessions, thread bodies) | memory only | personal | allow-listed per capability; sent to `ai` (redacted there); never stored |
| Billing context (`family.billing`: children's first names, unit balances, reservations, invoice lines and amounts) | memory only | personal | the caller's own wallet + invoices via commerce as the caller (`billingFacts` allow-list: no payer / lot / booking ids, no card details); never stored |
| Chat history                                  | the client           | personal | sent per question; never stored server-side                 |
| Pending write confirmations (MCP billing tools, spec 058 E.42; the chat agent's approval card): channel, tool, canonical arguments, the resolved write (record ids), chat question + tool call ids, token | cache `assistant/confirm` (`confirmations.ts`) | internal | the caller's own, single-use (taken atomically), 15 minutes; reads reuse the `billingFacts` allow-list; writes run through scheduling's endpoints as the person only with a `ConfirmedWrite`, re-checked inside the write (`assertConfirmed`); audited `assistant.tool_executed` with tool, channel and record ids only |
| Onboarding guide message (`onboarding.guide`, row 20.20) | memory only | internal | founder's description of the academy; context is the step's field allow-list only (no tenant records); proposals validated by `parseGuideAnswer`; owner / `settings.tenant.edit` only; never stored |
| AI draft text (may name a child) + check results | `ai_drafts`       | personal | the asker only; empty when held; purged after 90 days; never in logs, audit or events |
| Draft feedback (verdict, note)                | `ai_feedback`        | personal | the asker only; deleted with its draft                      |
| Tenant ids the retention job visits           | `known_tenants`      | internal | global by design (ids only)                                 |
