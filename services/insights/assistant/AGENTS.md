# assistant — agent notes

- Product tier of the AI engine (docs/adr/0007-ai-engine.md). No provider SDK here: model calls go
  through `ai.generate` / `ai.stream` (`services/platform/ai`), which owns keys, limits, redaction, metering
  and audit.
- Context is read from the owning services through `~encore/clients` as the caller — never a
  database read, never `SQLDatabase.named()`. Every builder in `context.ts` copies an explicit
  field allow-list. Adding a field is a privacy decision: never medical notes, injuries,
  safeguarding, consents, documents, contact details, exact dates of birth, register / RSVP notes
  or attachments.
- Never accept a safeguarding / medical kind or its record id (`isDeniedAssistantKind`). Message
  threads are never read (owner decision 8): both thread capabilities refuse and the chat adds no
  facts for a thread.
- Per-child AI consent (C9): every builder asks `aiAllowedAthletes` per call; a child without a
  "yes" is left out and counted (a whole invoice too), or the capability refuses. A withdrawal
  deletes the stored drafts about the child (`consent-withdrawal.ts`). No AI for an athlete under
  18 (C10, `minors.ts`; an unreadable age counts as under 18).
- Outputs are drafts: nothing here writes to a product record. Assessment suggestions are
  validated against `sport(key)` before they are returned.
- `run.ts` holds back a draft that introduces special-category vocabulary (EN / AR / RU) the
  model was not sent (`checks.ts`): one regeneration, then `failed_precondition`.
- Every run answer is stored in `ai_drafts` with its check results (`checkDraft`); a held draft
  keeps no text. A new check is added to `checkDraft` (and its `DraftChecks` field), never run
  outside it. Only the asker reads a draft or leaves feedback (`drafts.ts`); drafts are purged
  after 90 days (`jobs.ts`). `ai` (os tier) never stores an output — drafts live here.
- Prompts are capped at `ASSISTANT_MAX_PROMPT` (2000) characters.

## PII

| Data                                                                                                                          | Table / place                 | Class    | Notes                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Asker's user id                                                                                                               | `assistant_requests`          | internal | reads are the asker's own rows                                                                                                                                                                                                       |
| Prompt text (may name a child)                                                                                                | `assistant_requests`          | personal | returned only to its author; never in logs, audit or events                                                                                                                                                                          |
| Page route + record kind + record id                                                                                          | `assistant_requests`          | internal | never a safeguarding / medical kind                                                                                                                                                                                                  |
| Launch-list membership                                                                                                        | `assistant_waitlist`          | internal | the user's own flag                                                                                                                                                                                                                  |
| Capability context (first names, ages, teams, squad role, shirt number, attendance and register status, attributes, sessions) | memory only                   | personal | allow-listed per capability, children with AI consent only; sent to `ai` (redacted there); never stored; never a message body                                                                                                        |
| Billing context (`family.billing`: children's first names, unit balances, reservations, invoice lines and amounts)            | memory only                   | personal | the caller's own wallet + invoices via commerce as the caller (`billingFacts` allow-list: no payer / lot / booking ids, no card details); a child without AI consent: name, balances and invoices left out and counted, and a family-level line naming them left out (names matched in any letter case); never stored |
| Chat history                                                                                                                  | the client                    | personal | sent per question; never stored server-side                                                                                                                                                                                          |
| MCP billing tools (`POST /assistant/mcp`, spec 058 E.42): pending write confirmations (tool + arguments, token)               | cache `assistant/mcp-confirm` | internal | the caller's own, single-use, 15 minutes; reads reuse the `billingFacts` allow-list; writes run through scheduling's endpoints as the person, only after the confirmation token comes back, need the booking's child's AI consent on every call and answer only id / status / cancel time |
| Onboarding guide message (`onboarding.guide`, row 20.20)                                                                      | memory only                   | internal | founder's description of the academy; context is the step's field allow-list only (no tenant records); proposals validated by `parseGuideAnswer`; owner / `settings.tenant.edit` only; never stored                                  |
| AI draft text (may name a child) + check results                                                                              | `ai_drafts`                   | personal | the asker only; empty when held; purged after 90 days; never in logs, audit or events                                                                                                                                                |
| Draft feedback (verdict, note)                                                                                                | `ai_feedback`                 | personal | the asker only; deleted with its draft                                                                                                                                                                                               |
| Tenant ids the retention job visits                                                                                           | `known_tenants`               | internal | global by design (ids only); backfilled from requests, waitlist and drafts (migration 3)                                                                                                                                             |
