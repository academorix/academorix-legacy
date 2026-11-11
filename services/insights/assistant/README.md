# assistant

The Academorix Assistant's capabilities (product tier of the AI engine, docs/adr/0007-ai-engine.md):
what each AI entry point may know, and the console chat. Model calls go to `services/platform/ai`.

| Endpoint                   | Contract method      | Who                                          |
| -------------------------- | -------------------- | -------------------------------------------- |
| `POST /assistant/run`      | `assistantRun`       | anyone who can read the subject record       |
| `/assistant/chat` (stream) | `assistantChat`      | any member of the tenant (console Assistant) |
| `POST /assistant/interest` | `assistantInterest`  | any member of the tenant (saved prompts)     |
| `GET /assistant/waitlist`  | `assistantWaitlist`  | the caller (own row)                         |
| `GET /assistant/requests`  | `assistantRequests`  | the caller (own rows)                        |
| `GET /assistant/drafts/:id` | `assistantDraft` | the asker (own draft + check results)        |
| `POST /assistant/drafts/:id/feedback` | `assistantDraftFeedback` | the asker (useful / wrong / not_needed / tone) |

Capabilities (`capabilities.ts`): `coach.brief`, `coach.player-summary`, `coach.session-notes`,
`coach.assessment-wording`, `athlete.progress`, `athlete.drill`, `family.week`,
`family.thread-summary`, `family.translate`, `family.billing` (spec 058 E.42: the payer's session
units, reservations and invoices from commerce's family endpoints, explained read-only — any
change is the app's own button and endpoint). Each reads the owning services as the caller
(`context.ts`, field allow-lists) and returns an AI-labelled draft; assessment suggestions are
validated against the sport's attribute set. `run` is idempotent (`Idempotency-Key`).

- Safeguarding and medical record kinds are refused (`invalid_argument`); thread capabilities
  need thread membership.
- Every `run` answer is stored in `ai_drafts` with its output-check results (`checks.ts`); a
  draft that fails twice is held (kept without text) and the call answers `failed_precondition`.
  Drafts are purged after 90 days (`jobs.ts`).
- Chat protocol v2 (`ask` with `v: 2`; `ai.agent` on, production off): the tool-calling agent
  (`chat-agent.ts`, loop core `agent/turn.ts`). Read tools wrap the `context.ts` builders and the
  owning services as the caller (`agent/tools/`); `ask_user` pauses on a server-built question
  (≤ 2 per question; record options listed and re-checked as the caller); write tools
  (`book_session`, `cancel_booking`, `ai.agent.writeTools`) pause on a server-built approval card
  with a single-use token (`confirmations.ts`, shared with MCP); `show_blocks` returns catalogue
  blocks resolved from the tools' raw results (`blocks.ts`). Frames: `step`, `ask`, `approval`,
  `delta`, `blocks`, `done`, `error` out; `answer`, `approve`, `deny`, `cancel`, `regenerate` in.
  Every model step goes through `ai.step` (engine-side switches, budget, redaction, metering;
  one credit per question). Each answer is an `ai_drafts` row (`assistant.chat`) for feedback.
  With `ai.agent` off a v2 `ask` gets the v1 answer and the other frames are ignored.
- Tables: `assistant_requests`, `assistant_waitlist`, `ai_drafts`, `ai_feedback` — tenant-owned,
  RLS ENABLE + FORCE; `known_tenants` is global (ids only).

```bash
encore test ./assistant/...
```
