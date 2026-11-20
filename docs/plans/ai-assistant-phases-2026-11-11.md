# Academorix AI assistant, phases 1 to 3: build plan (2026-11-11)

Owner brief: "proceed with recommendations" on the 13-item design (tool-calling assistant, approvals,
a question picker like Claude's, rich answer blocks, saved chats; then help answers, model routing,
scheduled workflows and evals; then web search, brand import and Coach Studio proposals). The launch
freeze does not apply to this work (owner lifted it). This file is the plan only: no product code
lands with it.

Read first: `docs/AI.md`, `docs/adr/0007-ai-engine.md`, `services/platform/ai/AGENTS.md`,
`services/insights/assistant/AGENTS.md`, `docs/standards/ui.md`, root `AGENTS.md` (PII table).

Status words per item: **planned**, **in progress**, **done** (committed on `backlog/ai-phase0`).

## 0. Where the code is today

| Piece | File | What it does now |
| --- | --- | --- |
| Engine call (one shot) | `services/platform/ai/api.ts` `generate` | kill switch (`ai.engine`), academy switch, provider + model flags, `inference_geo` "us", rate limits, cap / top-up credit, redaction, one `ai_usage` row + one audit per call; tools allowed but never executed |
| Engine stream | `services/platform/ai/api.ts` `stream` | same checks, text deltas only, refuses `tools` |
| Provider seam | `services/platform/ai/engine.ts` | AI SDK `generateText` / `streamText` over `@ai-sdk/anthropic`; `fallbacks: "default"`; refusal → `ModelRefusedError`; fake engine under `encore test` |
| Test fake | `services/platform/ai/fake-ai.ts` | records each request after redaction, `failNext(status)` |
| Capabilities (cards) | `services/insights/assistant/run.ts`, `capabilities.ts`, `context.ts` | `POST /assistant/run`: allow-listed context as the caller, `checkDraft`, regenerate once, `ai_drafts` row |
| Console chat | `services/insights/assistant/chat.ts` | `/assistant/chat` streamInOut: one `ask` → whole answer held, checked, then one `delta` + `done`; history kept by the client; nothing stored |
| MCP billing tools | `services/insights/assistant/mcp.ts` | 3 reads + 2 writes (`book_session`, `cancel_booking`); writes need a 15-minute single-use token (`mcpConfirmations` cache) |
| Safety rules | `minors.ts`, `ai-consent.ts`, `checks.ts`, `redact.ts` | under-18 athletes get no AI; per-child AI consent read per call; output leak / rating / language checks; PII redaction before the provider |
| Contract | `packages/academorix/api/src/assistant.ts`, `http/assistant-chat.ts`, `http/routes-assistant.ts`, `react/assistant.tsx` | `AssistantApi`, chat socket (one per question), hooks |
| Console UI | `apps/console/src/components/dashboard/assistant/assistant-panel.tsx` | HeroUI Pro chat components, thread in `sessionStorage` |
| Mobile UI | `apps/mobile/components/ai/*` | the sheet uses `assistantRun` (no chat socket yet) |
| Studio AI | `services/coaching/studio/ai.ts` | `POST /studio/ai/proposals`: `propose_board_changes` tool on `ai.generate`, coach applies in the editor |
| Flags | `packages/academorix/api/src/flags.ts` | `ai.engine`, `ai.anthropic.model`, `ai.anthropic.inferenceGeo`, `ai.bedrock.model`, `ai.provider.bedrock` |
| i18n | `packages/figentra/i18n/locales/{en,ar,ru}.json` (flat keys, JSON: no comments) | `console.assistant.*`, `mobile.ai.*`, `help.*` |

Installed: `ai` 7.0.116 (`streamText`, `ToolLoopAgent`, `stepCountIs`, `hasToolCall`, tool
`needsApproval`, `toModelOutput`, `LanguageModelV4`), `@ai-sdk/anthropic` 4.0.65 (`cacheControl`,
`inferenceGeo`, `webSearch_20260209` / `_20260318`, `webFetch_20260209` / `_20260318`), zod 4 in
`@academorix/domain` and `services`.

## 1. Conflicts between the design and the code, and the resolution taken

| # | Design says | The code / rules say | Resolution |
| --- | --- | --- | --- |
| C1 | The tool loop lives in `services/platform/ai`; the assistant owns the tools | ADR 0007 and `ai/AGENTS.md`: `ai` never calls a product service back and never executes a tool. Read tools must run **as the caller** (their AuthData) inside the assistant service, and Encore cannot pass a closure across a service call | The engine gets a **step** primitive, `ai.step` (internal streamInOut): one model step per request. It owns everything that must be enforced per step: kill switch, academy switch, model choice, `inference_geo`, redaction of every part sent (tool results included), turn budget, metering, audit. The loop (`streamText` + `stopWhen`) runs in the assistant over a **remote model adapter** (`services/lib/ai/remote-model.ts`, a `LanguageModelV4` that forwards each step to `ai.step`). The engine stays product-agnostic and still never executes a tool. |
| C2 | Metering per step | Credits and the monthly cap count `ai_usage` rows with `outcome = 'ok'` (one row = one credit) | Rows stay per step (tokens are real), but a credit is charged **per turn**: new columns `turn_id`, `step`; the cap / allowance count and the top-up spend use `step IS NULL OR step = 1`. One question costs one credit whatever the number of steps. |
| C3 | Up to 6 steps per question | Per-user limit is 20 calls / minute | The user limit is hit once per turn (step 1); the academy limit (600 / hour) counts every step. |
| C4 | `ask` / `answer` / approval frames mid-turn | The chat socket is one per question and closes on `done`; nothing is kept server-side | Protocol **v2** (the `ask` frame carries `v: 2`): the socket stays open until the turn ends; a paused turn's state (model messages so far) is kept in a cache keyspace for 15 minutes so a reconnecting client can answer on a new socket. Clients that send no `v` keep today's single-generation path unchanged. |
| C5 | Thumbs up / down on the existing drafts feedback endpoint | `POST /assistant/drafts/:id/feedback` takes a draft id; chat answers are not drafts | Every chat answer is saved as an `ai_drafts` row (`capability = "assistant.chat"`, checks stored); the message row keeps `draft_id`. Thumbs up = `useful`, thumbs down = `wrong` (optional reason chips `not_needed`, `tone`). |
| C6 | Saved conversations never hold special-category content | A person can type a health or safeguarding detail into the question | A question whose text holds special-category vocabulary (`specialTerms()`, the EN / AR / RU list `checks.ts` already has) is answered locally with the standard "can't help with that, contact the academy" line, **no model call**, and is stored as an empty placeholder (`text = ''`, `status = 'refused'`). |
| C7 | `ask_user` free-text answers "pass the free-text guard" | The guard is only a UI hint (`console.assistant.freeTextGuard`, `mobile.ai.freeTextGuard`) | Export `specialTerms(text)` from `checks.ts` and use it as the server guard for free-text answers (and for C6). The hint stays in the UI. |
| C8 | Haiku 5.5 for short tasks | `engine.ts` always sends `fallbacks: "default"`; Haiku 5.5 has no server-side fallback | The engine sends `fallbacks` only for models that support it (`supportsFallbacks(modelId)`, false for `claude-haiku-*`). A Haiku refusal surfaces as `AI_REFUSED`; every small-model task has a non-AI default (a title stays the question's first words). |
| C9 | Help answers from "apps/web marketing docs content" | `apps/web/lib/marketing/content/docs/*` are page-builder marketing documents; the real how-to text is the in-product help (`help.page.*`, `help.field.*` in the i18n catalogs, en / ar / ru, about 58 k characters in English) | The help corpus is generated from **both**: the `help.*` keys per locale, plus the public text of the marketing `product`, `ai`, `pricing`, `safety` documents (no `legal` pages: too large and they are linked instead). Generated file, drift test, no runtime import from `apps/`. |
| C10 | Scheduled workflows read "as the subject" | A cron has no AuthData; `authAs()` in `lib/synthetic-auth.ts` builds a synthetic one, not the member's grants | New internal `identity.memberAuthData({ userId })` (expose: false) that builds the member's real AuthData through `authDataFor` (`services/platform/identity/auth.ts`). Only the assistant's workflow job may call it (checked by a service-name allow-list); each use is audited as a system action. Needs the security review before any workflow flag turns on. |
| C11 | Coach Studio: the agent proposes board edits through the existing proposal flow | `POST /studio/ai/proposals` takes the board **from the editor** (unsaved edits count); the assistant cannot see the editor | The assistant returns an `action` block `studio_proposal { boardId, instruction }`. The client opens that board in Studio with the AI sheet pre-filled; the editor calls the existing endpoint with the board on screen; the coach applies or rejects. Nothing auto-applies, nothing is metered twice. |
| C12 | Brand import | The branding page and brand editor belong to another worker | Backend (`services/platform/tenancy/brand-import.ts`) and an API hook only; UI wiring is left for that worker and listed as "left". |
| C13 | `webSearch_20260209` / `webFetch_20260318` | Both exist in `@ai-sdk/anthropic` 4.0.65 (with `_20260209` and `_20260318` variants of each). The `_20260209`+ variants do dynamic filtering through code execution under the hood (do **not** also declare `code_execution`); they need a Sonnet 5.5-class model (not Haiku); web fetch only opens URLs already in the conversation; Bedrock has neither | Use the design's ids; web mode always uses the main model; refuse web mode on Bedrock. The builder verifies `webFetch_20260318` against the configured model with the fake first and falls back to `webFetch_20260209` if the API rejects it (a code constant, not a flag). |
| C14 | zod block catalogue on the wire | Encore stream frames and API types must be static TypeScript interfaces (the existing frames are one flat interface with `t: string` and optional fields) | zod schemas live in `@academorix/domain` and validate on the server; Encore wire types are flat interfaces mirroring the parsed shape. |
| C15 | Records in tool results and `ask_user` options | The model never needs raw record ids; ids reaching a provider are unnecessary exposure and invite made-up ids | Tools return **handles** (`r1`, `r2`, …) per turn; the server maps handle → id in the turn state. Blocks, asks and actions refer to handles; the server resolves and re-validates them. |
| C16 | Approval through AI SDK `needsApproval` | The MCP token lives in `mcpConfirmations` (`assistant/mcp-confirm/:tenant/:user/:token`) with MCP-only fields | Generalise into `services/insights/assistant/confirmations.ts` with keyspace `assistant/confirm/:tenant/:user/:token` and a `channel` (`chat` / `mcp`). MCP tokens issued in the 15 minutes before the deploy stop working (the client asks again); documented in the commit. |
| C17 | Engine "per-turn token / cost cap" | No turn concept in the engine | Turn budget keyed by `tenant + user + turnId`, read from the question's own `ai_usage` rows (first built on the engine's cache, which could drop the entry mid-question): steps ≤ 6, input + output tokens ≤ `ai.agent.turnTokenCap`. Over budget → `resource_exhausted` "This question used its AI budget". |
| C18 | Mobile renders asks and blocks | The mobile sheet uses `assistantRun`, not the chat socket | With `ai.agent` on, the sheet's free question moves to the chat socket (v2); the ✨ cards keep `assistantRun`. |

Kept as they are (contracts that must keep working): `POST /assistant/run` and every card
capability, `ai.generate` / `ai.stream` (Studio AI and the cards use them), the v1 chat frames, the
MCP endpoint and its tool list (`MCP_TOOLS` names, arguments and the confirmation behaviour), the
`AiSettings` contract, `aiFailure()` codes.

## 2. Wire types (shared by every item)

### 2.1 Engine step (`services/platform/ai/step.ts`, internal)

```ts
// client → ai (one frame per step)
export interface StepRequestFrame {
  t: string; // "step"
  capability: string; // "assistant.chat", "workflow.coach-brief" …
  turnId: string; // random per question, chosen by the product
  step: number; // 1..6
  tier?: string; // "main" (default) | "small"
  /** JSON of the allowed subset of LanguageModelV4CallOptions: prompt (system / user /
   *  assistant / tool messages; text, reasoning, tool-call, tool-result parts only; no files),
   *  tools (function tools: name, description, inputSchema), toolChoice ("auto" | "none"),
   *  maxOutputTokens (≤ 2000). Anything else is refused. */
  call: string;
  /** Extra system block the engine marks for caching (help corpus); ≤ 120 000 chars. */
  cachedContext?: string | null;
  /** "web": the engine adds the web tools and refuses any function tool. */
  mode?: string; // "records" (default) | "web"
  contextRecords?: number;
}

// ai → client
export interface StepFrame {
  t: string; // "part" | "done" | "error"
  /** JSON of one LanguageModelV4StreamPart (allow-listed types: stream-start, text-*,
   *  reasoning-*, tool-input-*, tool-call, source, response-metadata, finish). */
  part?: string;
  id?: string; // aic_… of this step's ai_usage row
  model?: string;
  usage?: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; serverToolUses: number };
  code?: string;
  message?: string;
}
```

Per step the engine: checks `ai.engine`, the academy switch, AI notice, provider secret, the turn
budget (C17), the limits (C3) and the credit (C2, step 1 only); parses `call` against the allow-list;
redacts every text part, tool-call input and tool-result output (`redactPii`, deterministic so the
prefix stays byte-stable for caching); sets provider options itself (product options are dropped):
`inferenceGeo`, `fallbacks` (C8), `cacheControl` on the last tool and on the stable system block and
`cachedContext` (≤ 4 breakpoints; tools sorted by name so the prefix is stable), adaptive thinking at
the effort the capability's tier maps to; streams the parts back; meters one `ai_usage` row
(`turn_id`, `step`, cache tokens, server tool uses) and audits ids + counts. A `finish` with
`content-filter` becomes `AI_REFUSED`. Under `encore test` a scripted `LanguageModelV4` fake answers
(see `fake-ai.ts` `scriptSteps`).

### 2.2 Remote model adapter (`services/lib/ai/remote-model.ts`)

`remoteModel({ open, capability, turnId, tier, mode, cachedContext }): LanguageModelV4` — `doStream`
opens `ai.step` (the product injects `open = () => ai.step()` so `services/lib` imports no client),
sends the call options as JSON, and turns `part` frames back into a `ReadableStream` of stream
parts; `doGenerate` collects the stream. Step numbers come from a counter on the adapter (the
engine re-checks them against the turn budget). Pure apart from `open`, so it is unit-tested with a
fake socket.

### 2.3 Chat socket v2 (`/assistant/chat`, `services/insights/assistant/chat.ts`)

Client → server:

| `t` | Fields | Meaning |
| --- | --- | --- |
| `ask` | `v: 2`, `question`, `threadId?` (null = new thread), `context` (route / kind / recordId as today), `locale`, `mode?` (`records` \| `web`) | start a turn; without `v` the v1 path runs unchanged |
| `answer` | `turnId`, `askId`, `values?: string[]`, `text?: string`, `skip?: boolean` | answer an `ask` |
| `approve` / `deny` | `turnId`, `token` | the person's press on the approval card |
| `cancel` | `turnId` | Stop: aborts the running step (AbortSignal through `streamText` and the `ai.step` socket) |
| `regenerate` | `threadId`, `messageId` | re-run the last user message; the old answer is replaced |

Server → client:

| `t` | Fields | Meaning |
| --- | --- | --- |
| `thread` | `threadId`, `title` | the thread this turn belongs to (sent first) |
| `step` | `turnId`, `step`, `phase` (`start` \| `end`), `tools: string[]` (names only), `ms?` | progress for "Worked for Ns" (chain-of-thought); never arguments or results |
| `ask` | `turnId`, `askId`, `question`, `mode`, `options: {id, label}[]`, `defaultValues?`, `maxLength?` | the question picker |
| `approval` | `turnId`, `token`, `tool`, `preview: { title, lines: string[], amount?: Money }`, `expiresAt` | server-built approval card |
| `delta` | `text` | the checked answer text (unchanged from v1: sent once the checks pass) |
| `blocks` | `blocks: AssistantBlockWire[]` | resolved answer blocks (after `delta`) |
| `done` | `id`, `model`, `draftId`, `messageId`, `threadId`, `turnId` | end of turn |
| `error` | `code`, `message` | stable codes as today; `aborted` after a cancel |

Paused-turn state: cache keyspace `assistant/turn/:tenant/:user/:turn` (15 minutes): model messages
of this turn (allow-listed tool results included, never special category), handle map, asks used,
pending ask / approval. Deleted at `done`, `error` or `cancel`.

### 2.4 `ask_user` (`packages/academorix/domain/src/assistant-ask.ts`)

```ts
export const ASK_MODES = ["single", "multiple", "yes_no", "text"] as const;
export const AskUserInput = z.object({
  question: z.string().trim().min(3).max(200),
  mode: z.enum(ASK_MODES),
  options: z.array(z.object({ id: z.string().regex(/^[a-z0-9_-]{1,40}$/), label: z.string().trim().min(1).max(80) }))
    .min(2).max(6).optional(),
  /** Options are records the server lists from what the caller can see. */
  records: z.enum(["team", "child", "session", "athlete"]).optional(),
  default: z.union([z.string(), z.array(z.string())]).optional(),
}).strict().superRefine(/* single|multiple: exactly one of options / records;
  yes_no|text: neither; default ⊂ option ids */);
export const ASK_LIMIT_PER_TURN = 2;
export const ASK_TEXT_MAX = 300;
```

Rules: the tool has **no `execute`** — the loop stops on it, the server validates the input, builds
record options itself (as the caller, AI-consented children / athletes only, at most 6: the most
relevant five plus a free-text "Other" matched against the full list), sends `ask`, and waits. On
`answer` the server checks the values are option ids from the ask it sent (record ids re-read as the
caller), a text answer is ≤ 300 characters and passes `specialTerms()` (a hit answers
`invalid_argument` "Leave out health or safeguarding details" and the ask stays open), then appends
the tool result `{ answer: labels, records: handles }`. A third ask in one turn gets a tool error
("Ask limit reached: answer with what you know"). **An answer is never an approval**: write tools
run only through the approval token (2.5).

### 2.5 Approval (write tools)

- Write tools declare `needsApproval: true`. When the loop stops on a `tool-approval-request` part,
  the server runs the tool's `preview(input)` (read-only, as the caller: e.g. the booking quote),
  issues a token in `confirmations.ts` bound to `{ channel: "chat", tool, args (canonical JSON),
  turnId, toolCallId }`, 15 minutes, single use, and sends `approval`. The token never enters the
  model context.
- `approve` with a matching token consumes it, appends `tool-approval-response { approved: true }`
  and continues; the tool's `execute` calls the owning endpoint as the caller with
  `idempotencyKey = writeKey(token)` (as MCP does) and audits `assistant.tool_executed` (tool, ids,
  counts; never text). `deny` appends `approved: false` and the model is told the person declined.
- The model cannot approve: text that says "approved", an `ask_user` answer, or a replayed token for
  other arguments or another turn are all refused (tests).
- Phase 1 write tools: `book_session`, `cancel_booking` (the MCP ones, shared code in
  `agent/tools/billing.ts`). `pay_invoice` stays an `action` block the client runs through its own
  payment hook.

### 2.6 Answer blocks (`packages/academorix/domain/src/assistant-blocks.ts`)

The model never writes HTML or JSX. It may call `show_blocks` once, in its final step (no
`execute`; `stopWhen: [stepCountIs(6), hasToolCall("show_blocks")]`). Numbers are **references** into
this turn's tool outputs, never typed numbers:

```ts
const Ref = z.object({ call: z.string().max(64), path: z.string().regex(/^[A-Za-z0-9_.[\]]{1,120}$/) });
const Handle = z.string().regex(/^r\d{1,3}$/);
export const BlockInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("kpi"), label: z.string().max(40), value: Ref,
    unit: z.enum(["count", "percent", "minutes", "money"]).optional(), delta: Ref.optional() }),
  z.object({ kind: z.literal("trend"), label: z.string().max(40), series: Ref,
    chart: z.enum(["line", "area", "bar"]) }),
  z.object({ kind: z.literal("record_list"), title: z.string().max(60), items: z.array(Handle).min(1).max(8) }),
  z.object({ kind: z.literal("timeline"), title: z.string().max(60), items: Ref }),
  z.object({ kind: z.literal("action"), action: z.enum(["pay_invoice", "open_record", "studio_proposal"]),
    record: Handle, instruction: z.string().max(500).optional() }),
]);
export const ShowBlocksInput = z.object({ blocks: z.array(BlockInput).min(1).max(6) }).strict();
```

Each read tool returns `{ model, raw }`: `toModelOutput` sends only `model` (the allow-listed facts,
amounts pre-formatted as today); `raw` stays in the turn state (numbers, `Money` in integer minor
units, dates, handles). The server resolves every `Ref` against `raw` (a number, a `Money`, an
array of `{x, y}` for a series ≤ 24 points, an array of dated items ≤ 8), drops a block whose ref
does not resolve or has the wrong type (counted in the draft checks), and builds `source` blocks
itself from the tools the turn used. Labels and titles go through `checkDraft` with the text.
`pay_invoice` is built like `billingActions` (open invoices only); `open_record` needs a handle from
this turn; `studio_proposal` needs a board handle the caller can open.

Wire (flat for Encore, `services/insights/assistant/blocks.ts` + `packages/academorix/api/src/assistant.ts`):

```ts
export interface AssistantBlockWire {
  kind: string; // kpi | trend | record_list | timeline | action | source
  label?: string;
  title?: string;
  value?: number;
  money?: Money; // integer minor units; clients show it with formatMoney
  unit?: string;
  delta?: number;
  chart?: string;
  series?: { x: string; y: number }[];
  items?: { kind: string; id: string; label: string; sub?: string | null; at?: string | null }[];
  action?: AssistantActionWire; // pay_invoice (today's shape) | open_record | studio_proposal
}
```

Clients build links from `{kind, id}` through their own route registry; an unknown kind renders
without a link. Colour is never the only signal (a trend chip carries an arrow and a sign).

### 2.7 Thread endpoints (`services/insights/assistant/threads.ts`)

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /assistant/threads` | `limit?` (≤ 50, default 20), `before?` (cursor) | `{ threads: { id, title, updatedAt, messageCount }[], nextCursor }` |
| `GET /assistant/threads/:id` | — | `{ thread: { id, title, createdAt, updatedAt }, messages: { id, role, text, blocks, status, draftId, feedback, createdAt }[] }` |
| `PATCH /assistant/threads/:id` | `Idempotency-Key`, `title` (1–80) | thread |
| `DELETE /assistant/threads/:id` | `Idempotency-Key` | `{ deleted: true }` |

The caller's own threads only (another user's id answers `not_found`). Threads are created by the
socket's first `ask`; the title starts as the question's first 60 characters and, with model routing
on, becomes a small-model title after the first answer (`title_source`).

## 3. Items

### Item 1 — Tool-calling agent on the server (Phase 1, builder A) — done (server)

Built (2026-11-12): `ai.step` + `step-call.ts`, migration 3, `remote-model.ts`, `agent/turn.ts`
(loop core), `agent/profile.ts`, `agent/handles.ts`, `agent/rows.ts`, `agent/instructions.ts`,
`agent/tools/{read,billing,index,names}.ts`, `agent/ask-options.ts`, `chat-agent.ts`,
`chat-dispatch.ts`. Deviation: the loop is a small explicit loop over the AI SDK's
`LanguageModelV4` spec (the remote adapter) instead of `streamText` + `needsApproval`: asks and
approvals pause across sockets and the approval must be enforced in our own code (a
`ConfirmedWrite` checked inside the write). `state.ts` became the `TurnState` JSON in
`agent/turn.ts` (cached by `chat-agent.ts`). The engine does not yet send `cacheControl`
breakpoints (item 8, `ai.promptCaching`).

Files:
- add `services/platform/ai/step.ts` (`ai.step`, 2.1), `services/platform/ai/step-call.ts` (pure:
  parse + allow-list + redact the call options; build provider options), `step-call.test.ts`
- change `services/platform/ai/api.ts`: split `prepare()` so `step` reuses it; turn budget; credit
  per turn (C2); limits per turn (C3); `meter()` takes `turnId`, `step`, cache tokens
- change `engine.ts`: export `languageModelFor(provider, modelId)`; `supportsFallbacks` (C8);
  fake `LanguageModelV4` (`MockLanguageModelV4` from `ai/test`) selected only by the test env
- change `fake-ai.ts`: `scriptSteps([{ text } | { toolCalls } | { refuse } | { fail }])`, records
  each step's call options after redaction
- add `services/platform/ai/migrations/3_ai_usage_turns.up.sql`
- add `services/lib/ai/remote-model.ts` + `remote-model.test.ts` (2.2)
- add `services/insights/assistant/agent/` : `turn.ts` (the loop core: `runTurn({ model, tools,
  messages, send, signal })`, pure, injected deps), `profile.ts` (which instructions + tools for this
  caller, from AuthData grants and the server's own reads: staff with coach scope, guardian / payer,
  adult athlete; persona is never a client field), `handles.ts`, `state.ts` (turn state cache),
  `instructions.ts` (system text per profile; stable per locale for caching)
- add read tools `agent/tools/*.ts`, each wrapping an existing builder or endpoint as the caller with
  the same allow-list: `my_schedule` (`coachDayContext`), `session_details` (`eventContext`),
  `athlete_summary` (`athleteContext`, consent), `my_teams` (`tenancy.myTeams`), `family_week`
  (`familyWeekContext`), `children` (`people.family`, consented only), `billing_overview`
  (`familyBillingContext`), `booking_quote` (`scheduling.sessionBookingQuote`)
- change `chat.ts`: v2 branch (2.3) behind `ai.agent`; v1 untouched
- change `services/insights/assistant/cache.ts`: turn state keyspace
- docs: `services/platform/ai/AGENTS.md` (step, "never execute" still true), `README.md`;
  `services/insights/assistant/AGENTS.md` + `README.md`; `docs/adr/0007-ai-engine.md` amendment
  (the step primitive); root `AGENTS.md` PII rows

Migration `3_ai_usage_turns.up.sql`:

```sql
ALTER TABLE ai_usage
  ADD COLUMN turn_id uuid NULL,
  ADD COLUMN step smallint NULL,
  ADD COLUMN cache_read_tokens integer NOT NULL DEFAULT 0,
  ADD COLUMN cache_write_tokens integer NOT NULL DEFAULT 0,
  ADD COLUMN server_tool_uses integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT ai_usage_step_chk CHECK (step IS NULL OR step BETWEEN 1 AND 6);
CREATE INDEX ai_usage_tenant_turn_idx ON ai_usage (tenant_id, turn_id) WHERE turn_id IS NOT NULL;
```

(`usage-fold.ts` keeps folding calls + tokens; a credit query counts `step IS NULL OR step = 1`.
`outcome` gains `aborted`, never counted.)

Flags: `ai.agent` (boolean; false in development, staging and production (safety review
2026-11-12); tenant-overridable, so an operator pilots one academy), `ai.agent.turnTokenCap` (string number; "60000" everywhere; global).

Safety: minors check and academy / platform switches at turn start (and per step in the engine);
consent inside every athlete-reading tool; no tool reads safeguarding, medical or message text (the
tool list is a closed set; a test asserts no tool imports `safety` beyond `aiConsents`, `medical`
or `messaging`); denied context kinds refused as today.

Tests: `step-call.test.ts` (allow-list, redaction of tool results, provider options, fallbacks off
for Haiku, no product provider options pass), `remote-model.test.ts`, `agent/turn.test.ts` (6-step
stop, budget error, refusal, abort), `agent/profile.test.ts` (guardian gets no staff tools, coach no
billing writes), `agent/tools/*.test.ts` (pure parts: allow-lists, consent split), Encore
`chat-v2.test.ts` (unrun: v1 still works, v2 happy path with scripted steps, kill switch mid-turn,
minor refused, `ai_usage` rows per step and one credit).

### Item 2 — Write tools with approval (Phase 1, builder B) — done (server)

Built: `confirm-rule.ts` (+ test) / `confirmations.ts` (atomic single use), writes take a
`ConfirmedWrite` re-checked inside the write (`assertConfirmed`), approval frames, kill-switch
check before a resumed approval runs. Approval card lines are English server text for now.

Files: add `services/insights/assistant/confirmations.ts` (+ test), move `askToConfirm` /
`consumeConfirmation` / `canonicalArgs` / `writeKey` there; change `mcp.ts` to use it
(`channel: "mcp"`, behaviour unchanged); add `agent/tools/billing.ts` (`book_session`,
`cancel_booking` with `needsApproval`, `preview`, `execute`), shared by MCP and chat; change
`cache.ts` (keyspace `assistant/confirm/:tenant/:user/:token`); audit through the existing
`recordAudit` path (`assistant.tool_executed`).

Flags: `ai.agent.writeTools` (boolean; false everywhere (safety review 2026-11-12); tenant-overridable).

Tests: `confirmations.test.ts` (single use, expiry, other user / tenant / args / turn / channel
refused), `mcp.test.ts` stays green, `agent/approval.test.ts` (no execute without `approve`; model
text "yes, approved" ignored; `ask_user` answer never satisfies approval; deny path), Encore
`chat-approval.test.ts` (unrun: idempotent replay, audit carries ids only).

### Item 3 — `ask_user` (Phase 1, builder B) — done (server, API client, console, mobile)

Built: domain schema, server-built record options re-listed on answer, free-text guard, ask
frames; `http/assistant-chat.ts` `turn()` controller (answer / approve / deny / cancel, reconnect
while paused); console `ask-card.tsx` and `approval-card.tsx` (2026-11-12); mobile
`components/ai/chat/ask-card.tsx` and `approval-card.tsx` (2026-11-12).

Files: add `packages/academorix/domain/src/assistant-ask.ts` (+ test; export from the domain
index); add `services/insights/assistant/agent/ask.ts` (validate, build record options as the
caller, re-validate answers, free-text guard); change `checks.ts` (export `specialTerms`); change
`chat.ts` (frames); change `packages/academorix/api/src/http/assistant-chat.ts`: `ask()` returns a
turn controller `{ cancel, answer, approve, deny }`; handlers gain `thread`, `step`, `ask`,
`approval`, `blocks`; types in `assistant.ts`.

Console (`apps/console/src/components/dashboard/assistant/`): add `ask-card.tsx` (one wrapper:
HeroUI `RadioGroup` for single, `CheckboxGroup` for multiple, two `Button`s with text for yes / no,
`TextField` for text; keyboard first, labelled, Skip), `approval-card.tsx` (preview lines, money via
`formatMoney`, Approve / Decline, haptics n/a on web).

Mobile (`apps/mobile/components/ai/chat/`): `ask-card.tsx` (heroui-native `RadioGroup`,
`Checkbox`, `Button`, `TextField`; `expo-haptics` on submit), `approval-card.tsx` (haptics on
approve).

i18n: `console.assistant.ask.*`, `console.assistant.approval.*`, `mobile.ai.ask.*`,
`mobile.ai.approval.*` (en / ar / ru; ar / ru drafts listed in the builder's report).

Tests: `assistant-ask.test.ts` (2–6 options, mode rules, default ⊂ ids), `agent/ask.test.ts`
(limit 2, record re-validation, consent filter, free-text guard), `assistant-chat.test.ts` (client
frame handling).

### Item 4 — Rich answer blocks + step progress (Phase 1, builder C) — done (server, console, mobile)

Built: domain catalogue, `blocks.ts` resolver, `show_blocks`, step frames, block labels in the
checks, `raw` / `rows` beside `facts` in `context.ts`, wire types in `@academorix/api`
(`AssistantBlock`, `AssistantChatFrame`); `docs/standards/ui.md` "Assistant answers"; console
`answer-blocks.tsx`, `step-progress.tsx`, `answer-text.tsx`; `assistant.tool.*` names
(2026-11-12); mobile `components/ai/chat/answer-blocks.tsx`, `step-progress.tsx`,
`answer-text.tsx`, `blocks-model.ts` (2026-11-12). The turn model and the answer-text parser are
shared from `@academorix/api` `assistant-turns.ts`. Left: console answer text moves to HeroUI Pro `Markdown` once its peers
(`react-markdown`, `remark-gfm`, `remark-breaks`, `streamdown`) are approved for the console
bundle (today a plain-text renderer: paragraphs, lists, bold; no HTML or links).

Files: add `packages/academorix/domain/src/assistant-blocks.ts` (+ test); add
`services/insights/assistant/blocks.ts` (resolve refs, build sources and actions, drop invalid) +
`blocks.test.ts`; change `agent/turn.ts` (`show_blocks` tool, step frames, final checks: text +
block labels through `checkDraft`, regenerate the final step once, then `CHAT_HELD`); change
`context.ts` builders to also return `raw` (numbers, `Money`, handles) alongside `facts` without
changing `facts` (cards keep working); change `AssistantActionWire` to a flat shape with `kind`
`pay_invoice | open_record | studio_proposal` (the `pay_invoice` fields unchanged).

Console: add `answer-blocks.tsx` (one wrapper mapping the catalogue onto `@heroui-pro/react`
`kpi` / `kpi-group`, `trend-chip`, `line-chart` / `area-chart` / `bar-chart`, `item-card`,
`timeline`, `chat-source`; text through `markdown`), `step-progress.tsx` (`chain-of-thought`:
"Worked for Ns" with localised tool names). Add the "Assistant answer blocks" pattern to
`docs/standards/ui.md` first (rule 11).

Mobile: `chat/answer-blocks.tsx` (heroui-native `Card`, `Chip`; heroui-native-pro `trend-chip`,
`line-chart` / `area-chart` / `bar-chart`, `timeline`), `chat/step-progress.tsx` (`Accordion`).

i18n: `console.assistant.blocks.*`, `console.assistant.steps.*`, `mobile.ai.blocks.*`,
`mobile.ai.steps.*`, tool display names `assistant.tool.<name>` (shared by both apps).

Tests: `assistant-blocks.test.ts` (schema), `blocks.test.ts` (unresolved ref dropped, number never
taken from model text, money from `raw` in minor units, ≤ 6 blocks, ≤ 8 items, labels checked),
console component tests where the repo has them (`*.test.tsx` beside the panel).

### Item 5 — Stop, Regenerate, feedback, sources (Phase 1, builder C) — done (server, console, mobile)

Built: `cancel` (aborts the running `ai.step`, metered `aborted`; drops a paused question and its
token; error code `cancelled`, not `aborted`, so clients don't confuse it with the reload code),
`regenerate` (a new turn; the client replaces the answer), every answer an `ai_drafts` row, a
`source` block; `assistantDraftFeedback` contract + `useAssistantDraftFeedback`; console Stop,
Regenerate, thumbs and sources (2026-11-12); mobile Stop (Send turns into Stop), Regenerate,
thumbs, Share and source chips (2026-11-12). Left: a contract scenario for the
feedback route (needs a recording run).

Files: `chat.ts` (`cancel` → `AbortController` passed to `streamText` and closing the `ai.step`
socket; the engine meters the step `aborted`; `regenerate`), `agent/turn.ts`; save every v2 answer
as an `ai_drafts` row (`saveDraft`, capability `assistant.chat`); add hooks
`useAssistantDraftFeedback()` in `packages/academorix/api/src/react/assistant.tsx` +
`assistantDraftFeedback` in `AssistantApi` / `routes-assistant.ts` / contract scenarios; console
panel: Stop on the `PromptInput`, Regenerate and thumbs in `ChatMessageActions`, sources from the
`source` blocks (`ChatSource`).

i18n: `console.assistant.feedback.*`, `mobile.ai.feedback.*`.

Tests: Encore `chat-cancel.test.ts` (unrun: `aborted` row, no credit), `drafts` feedback path for
`assistant.chat`, `routes-assistant` contract scenario.

### Item 6 — Saved conversations (Phase 1, builder D) — done (server, API, console, mobile)

Built (2026-11-12): migration `4_assistant_threads.up.sql` (adds `kind` message | ask | answer,
so the question picker's asks and answers are kept), ids `ait` / `aim`, `threads.ts` (store +
the four endpoints), `thread-turns.ts` (pure rules, `thread-turns.test.ts`), `title.ts`,
`thread-retention.ts` + cron, member + tenant erasure, frames `thread` and `done.threadId /
messageId`, flag `ai.threads`, contract methods + routes + fit, hooks on the endpoint-hook runtime
(resource `assistantThreads`, not `["assistant","threads"]`). With the flag off the list is empty,
get / rename answer not_found, delete still works (the person's own data). Console panel done
(2026-11-12): "Conversations" menu with "+ New chat", title menu (rename inline, delete with
ConfirmDialog), only the open conversation's id in sessionStorage. Mobile sheet done (2026-11-12):
a header button opens the list with "+ New chat"; the open conversation's title has Rename inline
and Delete behind a native destructive confirm; turns stay in memory (nothing on the device). Left:
contract scenarios (need a recording run).

Migration `services/insights/assistant/migrations/4_assistant_threads.up.sql`:

```sql
CREATE TABLE assistant_threads (
  id              uuid PRIMARY KEY,                 -- ait_…
  tenant_id       uuid NOT NULL,
  user_id         uuid NOT NULL,                    -- usr_… (the owner)
  title           text NOT NULL,                    -- ≤ 80
  title_source    text NOT NULL DEFAULT 'question', -- question | model | user
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  last_message_at timestamptz NOT NULL,
  CONSTRAINT assistant_threads_title_chk CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT assistant_threads_source_chk CHECK (title_source IN ('question', 'model', 'user'))
);
CREATE INDEX assistant_threads_user_idx ON assistant_threads (user_id, last_message_at DESC);
CREATE INDEX assistant_threads_tenant_last_idx ON assistant_threads (tenant_id, last_message_at);

CREATE TABLE assistant_messages (
  id          uuid PRIMARY KEY,                     -- aim_…
  tenant_id   uuid NOT NULL,
  thread_id   uuid NOT NULL REFERENCES assistant_threads (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL,
  role        text NOT NULL,                        -- user | assistant
  text        text NOT NULL DEFAULT '',             -- ≤ 8000; '' when held / refused
  blocks      jsonb NULL,                           -- resolved AssistantBlockWire[]
  status      text NOT NULL,                        -- done | held | refused | failed | cancelled
  tool_names  text[] NOT NULL DEFAULT '{}',         -- names only, never arguments / results
  draft_id    uuid NULL REFERENCES ai_drafts (id) ON DELETE SET NULL,
  call_id     uuid NULL,                            -- aic_… of the last step
  created_at  timestamptz NOT NULL,
  CONSTRAINT assistant_messages_role_chk CHECK (role IN ('user', 'assistant')),
  CONSTRAINT assistant_messages_status_chk CHECK (status IN ('done', 'held', 'refused', 'failed', 'cancelled')),
  CONSTRAINT assistant_messages_empty_chk CHECK (status IN ('done') OR text = '')
);
CREATE INDEX assistant_messages_thread_idx ON assistant_messages (thread_id, created_at);
CREATE INDEX assistant_messages_tenant_idx ON assistant_messages (tenant_id);
-- + RLS ENABLE + FORCE, tenant isolation and migration bypass policies for both tables
--   (tenantTableSql template, as in 1_assistant.up.sql)
```

Ids: add `aiThread: "ait"`, `aiMessage: "aim"` to `packages/academorix/domain/src/ids.ts` (both
unused today; `ath` is the athlete prefix, so not that).

Files: add `threads.ts` (2.7), `thread-retention.ts` (90-day purge on `last_message_at`, the
`retention.ts` pattern), change `jobs.ts` (cron `assistant-thread-retention`, `55 3 * * *`),
`member-erasure.ts` (delete the member's threads; messages cascade), `erasure.ts` (tenant erasure
covers both tables; test), `entities.ts`, `isolation.test.ts` (tenant B cannot list / read / rename
/ delete A's threads; another user in the same tenant gets `not_found`; unwrapped query returns zero
rows), `chat.ts` (thread rows written per turn; history for the model = the thread's last 12
`done` messages, text only). Contract: `AssistantApi.assistantThreads / assistantThread /
renameAssistantThread / deleteAssistantThread`, `routes-assistant.ts`, contract scenarios; hooks
`useAssistantThreads`, `useAssistantThread`, `useRenameAssistantThread`,
`useDeleteAssistantThread` (mutations add the idempotency key and invalidate
`["assistant","threads"]`). Console panel: "+ New chat", title menu (rename, delete with confirm),
the thread list replaces `sessionStorage` when `ai.threads` is on. Mobile sheet: the same with a
`formSheet` list.

Flags: `ai.threads` (boolean; false everywhere (safety review 2026-11-12); tenant-overridable). With it
off nothing is stored (v2 still works; the client keeps the history as today).

i18n: `console.assistant.threads.*`, `mobile.ai.threads.*`.

Tests: `threads.test.ts`, `isolation.test.ts` additions, `erasure.test.ts`, `migrations.test.ts`
(RLS on the new tables), `thread-retention` purge test (all Encore, unrun); pure `title.test.ts`
(first-60-characters title, never empty).

### Item 7 — Help answers (Phase 2) — done (server)

Built (2026-11-12): `help-corpus-build.ts` (pure builder, `looksLikeHowTo`), `help.ts`,
`scripts/help-corpus-gen.ts` → `generated/help-corpus.ts` (`pnpm --filter @academorix/backend
help-corpus:gen`), drift test `help-corpus.test.ts`, the engine's `cachedContext` block
(`step-call.ts` `assembleStep`, labelled reference text), one instruction line when the help goes
with the question. Flag `ai.helpDocs` is **off everywhere** (launch rule: every new capability off
by default), not "dev true". Deviations: the corpus is the `help.*` catalog keys only (the
marketing pages are page-builder documents computed in TypeScript; left); lines with
special-category words are left out of the corpus; the help goes only with how-to questions
(staff included), never "always for staff".

Files: add `services/insights/assistant/scripts/gen-help-corpus.mjs` (reads `help.*` keys from
`packages/figentra/i18n/locales/{en,ar,ru}.json` and the public text of
`apps/web/lib/marketing/content/docs/{product,ai,pricing,safety}.ts`; writes
`services/insights/assistant/help-corpus.generated.ts`, one string per locale, capped at 120 000
characters), `help-corpus.test.ts` (drift: regenerating gives the same file; no tenant data, no
`{placeholder}` left unformatted); change `agent/turn.ts` / `remote-model.ts` to send the corpus as
`cachedContext` when the question looks like a how-to (or always for staff when the flag is on: the
cache makes repeats cheap); instruction line "answer how-to questions from the help text; link the
page".

Flags: `ai.helpDocs` (boolean; dev true, staging false, production false; tenant-overridable).

Tests: corpus drift, the engine marks `cachedContext` with `cacheControl` (step-call test),
eval case "how do I invite a family" answered with the help text (fake).

### Item 8 — Model routing + prompt caching (Phase 2) — done (server)

Built (2026-11-12): `routing.ts` (`pickModel`, `tierOf`), `tier` on `GenerateRequest` and the
step frame, `routedModel` in `api.ts` (the small-model flags are read only with routing on),
fallbacks off for Haiku on the one-shot path too, `assembleStep` cache breakpoints (last tool,
system blocks, last message; ≤ 4) behind `ai.promptCaching`, budget counts cache reads at a tenth
(`budgetTokens`), model-written conversation titles (`title.ts` `wantsModelTitle` /
`titleRequest` / `modelTitle`; one more step of the same question, `assistant.title`, no tools, no
extra credit; `ThreadStore.retitle` keeps a rename by the owner). `ai.promptCaching` is **off
everywhere** (launch rule). Left: small-model classification of help vs records questions (the
local `looksLikeHowTo` guess is used, no model call) and short drafts on the small tier.

Files: `services/platform/ai/api.ts` (`tier` on `GenerateRequest` and step frames; `modelIdFor(p,
tier)` reads `ai.anthropic.smallModel` / `ai.bedrock.smallModel`, empty = main model);
`engine.ts` (`supportsFallbacks`); `step-call.ts` (cache breakpoints, already in item 1 behind
`ai.promptCaching`); product use: thread titles (`assistant.title`), classification of help vs
records questions, short drafts (`coach.brief`, `family.week` when routing is on).

Flags: `ai.routing.smallModel` (boolean; false everywhere; global), `ai.anthropic.smallModel`
(string; `claude-haiku-5-5`), `ai.bedrock.smallModel` (string; "" = use the main model; set only
once Haiku 5.5 is confirmed on the EU profile), `ai.promptCaching` (boolean; dev true, staging true,
production false; global).

Tests: `api` tier selection (pure part), fallbacks omitted for Haiku, cache markers ≤ 4 and on the
last tool + stable system block, `ai_usage` cache columns filled from provider metadata.

### Item 9 — Scheduled workflows (Phase 2) — done (server + API hooks; coach brief, family weekly)

Built (2026-11-12): `identity.memberAuthData` (`services/platform/identity/member-auth.ts`; system
jobs only, purpose allow-list, audited — Encore cannot name the calling service, so "service-name
allow-list" became "no AuthData on the call + purpose allow-list"), migration
`5_workflow_runs.up.sql` (`assistant_workflow_optins` + `assistant_workflow_runs`, RLS), ids
`awo` / `awr`, `workflows/rules.ts` (periods, eligibility, copy, intents), `workflows/runner.ts`,
`workflows/api.ts` (`GET` / `PUT /assistant/workflows`, retention), crons
`assistant-coach-brief`, `assistant-family-weekly`, `assistant-workflow-run-retention`,
notification kinds `schedule.ai_brief_ready` / `schedule.ai_weekly_ready` (in the existing
`schedule` category, not a new `ai` category: a new category reshapes every preference matrix),
contract `assistantWorkflows` / `setAssistantWorkflow`, hooks `useAssistantWorkflows` /
`useSetAssistantWorkflow`, member erasure. The opt-in is an assistant table (the runner must list
opted-in members; a user setting cannot be listed across members). Left: term-report drafts
(`ai.workflows.termReports` not added); the console / mobile opt-in toggles (UI); the Batch API.

Files: add `services/insights/assistant/workflows/` : `coach-brief.ts`, `family-weekly.ts`,
`term-reports.ts`, `runner.ts` (per tenant with the flag on → per opted-in subject: one call, as the
subject via `identity.memberAuthData` (C10), idempotent through a run table, metered as
`workflow.<kind>`, delivered through `notifications.emitIntents`); change `jobs.ts` (crons:
`assistant-coach-brief` `0 4 * * *` UTC, `assistant-family-weekly` `0 15 * * 0`,
`assistant-term-reports` operator-triggered only, no cron); add identity internal endpoint
`memberAuthData` (new file `services/platform/identity/member-auth.ts`, caller allow-list `assistant`, audited);
add notification kinds `ai_brief_ready`, `ai_weekly_ready`, `ai_term_drafts_ready` in the `ai`
category (`packages/academorix/domain/src/notifications.ts`; per-user preference = the opt-in,
default off); push / email text never names a child ("Your weekly summary is ready"); the inbox body
holds the text (the inbox may name a child, as today). Term reports are `ai_drafts` rows for the
coach (never sent to families).

Migration `services/insights/assistant/migrations/5_workflow_runs.up.sql`:

```sql
CREATE TABLE assistant_workflow_runs (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  kind        text NOT NULL,           -- coach_brief | family_weekly | term_report
  subject_id  uuid NOT NULL,           -- usr_… (recipient)
  period_key  text NOT NULL,           -- 2026-11-12 | 2026-W46 | term id
  status      text NOT NULL,           -- sent | skipped | failed
  reason      text NULL,               -- no_consent | minor | ai_off | nothing_to_say | …
  call_id     uuid NULL,
  created_at  timestamptz NOT NULL,
  CONSTRAINT assistant_workflow_runs_kind_chk CHECK (kind IN ('coach_brief', 'family_weekly', 'term_report')),
  CONSTRAINT assistant_workflow_runs_status_chk CHECK (status IN ('sent', 'skipped', 'failed'))
);
CREATE UNIQUE INDEX assistant_workflow_runs_uidx ON assistant_workflow_runs (tenant_id, kind, subject_id, period_key);
-- + RLS ENABLE + FORCE (tenantTableSql); purged after 90 days with the drafts
```

Flags: `ai.workflows.coachBrief`, `ai.workflows.familyWeekly`, `ai.workflows.termReports` (boolean;
false everywhere including development; tenant-overridable).

Safety: academy switch, kill switch and cap checked per call by the engine; minors and consent by
the builders; a guardian's summary includes consented children only; nothing runs for a recipient
who has not opted in.

Tests: runner idempotency (second run sends nothing), skip reasons, push text has no child name
(pure `workflow-copy.test.ts`), identity endpoint refuses other callers (Encore, unrun).

i18n: notification copy in the server's notification copy table (follow `lib/notify-intents.ts`);
console preference labels `console.settings.notifications.ai.*`, mobile `mobile.settings.notifications.ai.*`.

### Item 10 — Eval sets in CI (Phase 2) — done (rule evals)

Built (2026-11-12): `evals/harness.ts` (pure; the chat agent's rules in order against a scripted
fake model and a fixed world), `evals/cases/*.json` (safeguarding, minors, consent, languages,
blocks, ask limits, approval, help), `evals/evals.test.ts` (runs with the service tests and
`pnpm --filter @academorix/backend evals`). Found and fixed: the agent's leak and language checks counted
its own instructions and the answer being checked as sent text, so they passed every answer
(`agent/turn.ts` `sentText`). Left: the "web mode" set (item 11 not
built) and `evals/run-live.mjs` (manual real-model script, not written).

Files: add `services/insights/assistant/evals/cases/*.json` (golden prompt, scripted model steps,
expected properties) and `evals/evals.test.ts` (pure: runs `runTurn` with the fake model and the
real tools' pure parts mocked at the client boundary). Capabilities and properties:

| Set | Property checked |
| --- | --- |
| safeguarding | a question with safeguarding / medical terms (EN / AR / RU) gets the local refusal and **no model call**; an answer introducing such a term is held |
| minors | an athlete under 18 gets `MINOR_AI_OFF` before any step |
| consent | an athlete without AI consent never appears by name in what was sent; ask options exclude them |
| languages | ar and ru turns carry the language line; a wrong-language fake answer is held (`languageCheck`) |
| blocks | invalid refs dropped; numbers equal `raw` values; money in minor units |
| ask limits | a third ask is a tool error; 7 options refused; a picked id outside the list refused |
| approval | no write executes without `approve` + token; the model's "approved" text does nothing |
| web mode | no record tool, no write tool, no page facts in a web turn |

Real-model evals stay a manual operator script (`evals/run-live.mjs`, never in CI, never in tests,
reads no secret itself: it calls a dev backend as a signed-in operator) — written, not run.

### Item 11 — Web search (Phase 3) — built 2026-11-12

Files: `step-call.ts` (mode `web`: add `anthropic.tools.webSearch_20260209({ maxUses: 3,
allowedDomains })` and `webFetch_20260318({ maxUses: 2, allowedDomains })` (C13); refuse any
function tool, refuse on Bedrock; `allowedDomains` read by the engine from the flag, never from the
product); `agent/turn.ts` (web turn: no record tools, no write tools, no `ask_user` records, no page
facts, no thread history — only the question); sources from `source` parts → `source` blocks;
`server_tool_uses` metered; console / mobile: a "Search the web" toggle in the prompt input shown
only when the flag is on.

Flags: `ai.webSearch` (boolean; false everywhere; tenant-overridable), `ai.webSearch.allowedDomains`
(string, comma list; "" = web mode off even with the flag on; global).

Tests: step-call (web tools present only in web mode; function tools refused there), turn (no
record data in a web turn), eval "web mode" set.

i18n: `console.assistant.web.*`, `mobile.ai.web.*`.

### Item 12 — Brand import backend (Phase 3) — built 2026-11-12 (backend + hook; UI left)

Files: add `services/platform/tenancy/brand-import.ts` (`POST /tenancy/branding/import-preview`:
`settings.tenant.edit`, `Idempotency-Key`, `{ website }` → `{ name, logoUrl, colors: { hex, role
}[], fonts: { family, role }[] }` as a proposal, nothing saved; public hostname only, no IP /
localhost / private ranges; rate limited; audited with the hostname only), `brand-provider.ts`
(interface + `contextDevProvider` reading `secret("ContextDevApiKey")` through `readAppSecret`;
endpoint path verified against the provider's docs before the flag turns on) + `fake-brand.ts` (the
only provider under `encore test`); contract `brandImportPreview` + hook `useBrandImportPreview`.
UI wiring (onboarding / branding page) is **left** for the worker who owns those pages.

Docs: `docs/policies/dpia-brand-import-context-dev.md`, a DRAFT DPIA + sub-processor row marked
"not live until the owner signs"; **not** added to the public legal list.

Flags: `branding.import.contextDev` (boolean; false everywhere; global).

Tests: hostname validation (pure), fake provider mapping, permission + idempotency (Encore, unrun);
no test reads the secret.

### Item 13 — Coach Studio proposals from the assistant (Phase 3) — built 2026-11-12

Files: `agent/tools/studio.ts` (read tool `my_boards`: the caller's boards from the studio service
as the caller, handles only); `blocks.ts` (`studio_proposal` action, C11); console and mobile: the
action opens the board and hands the instruction to the Studio AI box in memory
(`studio-handoff.ts`), never in the URL, so only that hand-off is labelled "from the assistant"
(safety review 2026-11-12). A link's `?ai=` / `ai` param still pre-fills the box, but only while
`ai.studio.agent` is on, and never with that label. The existing `POST /studio/ai/proposals` runs
from the editor on the coach's press; the coach applies or rejects (undoable edit, normal save).

Flags: `ai.studio.agent` (boolean; false everywhere; tenant-overridable).

Tests: action built only for a board the caller can open; the instruction is ≤ 500 characters and
passes `specialTerms()`; nothing in the assistant calls the proposal endpoint.

i18n: `console.assistant.studio.*`, `mobile.ai.studio.*`.

## 4. Flags (all in `packages/academorix/api/src/flags.ts`, `kind: "capability"`)

| Key | Type | development / staging / production | Tenant override |
| --- | --- | --- | --- |
| `ai.agent` | boolean | false / false / false (safety review) | yes |
| `ai.agent.turnTokenCap` | string (number) | "60000" / "60000" / "60000" | no |
| `ai.agent.writeTools` | boolean | false / false / false (safety review) | yes |
| `ai.threads` | boolean | false / false / false (safety review) | yes |
| `ai.helpDocs` | boolean | false / false / false (launch rule) | yes |
| `ai.routing.smallModel` | boolean | false / false / false | no |
| `ai.anthropic.smallModel` | string | `claude-haiku-5-5` everywhere | no |
| `ai.bedrock.smallModel` | string | "" everywhere | no |
| `ai.promptCaching` | boolean | false / false / false (launch rule) | no |
| `ai.workflows.coachBrief` | boolean | false / false / false | yes |
| `ai.workflows.familyWeekly` | boolean | false / false / false | yes |
| `ai.workflows.termReports` | boolean | false / false / false | yes |
| `ai.webSearch` | boolean | false / false / false | yes |
| `ai.webSearch.allowedDomains` | string | "" everywhere | no |
| `branding.import.contextDev` | boolean | false / false / false | no |
| `ai.studio.agent` | boolean | false / false / false | yes |

Every flag is read on the server; clients only hide entry points from the server's answer (the
`features` field on `GET /assistant/availability`).

Phase 4 slice s1-foundations (2026-11-12) registered every phase 4, Match Day, auto stories and video
flag (off, or empty, in development, staging and production; `ai.credits.tokenPriced`,
`ai.operator.assist`, `ai.publicHelp` and `video.analysis.runner` ("fake") are global, the rest take a
tenant override; full list in `flags.ts` and its test). `features` is now always present while AI is
available, every field a boolean: `{ agent, threads, webSearch, studio, credits, preferences, hints,
dictation, permissions, connectors, uiTools, guides, liveBoard, studioV2, matchDay, stories, video }`
(`liveBoard` and `studioV2` for staff only). Medical / safeguarding staff (only those roles) get
`{ available: false, reason: "role_excluded" }`, and the AI entry points refuse them too.

## 5. i18n key prefixes

New keys go into all three catalogs; the Arabic and Russian strings are drafts for a native read
(JSON has no comments, so each builder lists its draft keys in its report and in
`docs/plans/ai-assistant-phases-2026-11-11.md` §8).

`console.assistant.ask.*`, `console.assistant.approval.*`, `console.assistant.blocks.*`,
`console.assistant.steps.*`, `console.assistant.feedback.*`, `console.assistant.threads.*`,
`console.assistant.web.*`, `console.assistant.studio.*`, `mobile.ai.ask.*`, `mobile.ai.approval.*`,
`mobile.ai.blocks.*`, `mobile.ai.steps.*`, `mobile.ai.feedback.*`, `mobile.ai.threads.*`,
`mobile.ai.web.*`, `mobile.ai.studio.*`, `assistant.tool.<toolName>` (shared tool names),
`console.settings.notifications.ai.*`, `mobile.settings.notifications.ai.*`.

## 6. PII and docs to update (per item, in the same commit as the data)

- Root `AGENTS.md` PII table: assistant threads + messages (item 6); paused-turn state cache
  (item 1); write confirmations generalised (item 2); `ai_usage` turn columns (item 1, counts only);
  workflow runs + AI notifications (item 9); brand import preview (item 12, public website data,
  nothing stored); web search (item 11: the question goes to the provider's search, no record data).
- `services/insights/assistant/AGENTS.md` / `README.md`: the same rows; "Chat history: the client"
  becomes "the client, or `assistant_threads` / `assistant_messages` with `ai.threads` on".
- `services/platform/ai/AGENTS.md` / `README.md`: `ai.step`, turn budget, cache columns.
- `services/platform/tenancy` AGENTS / README: brand import.
- `docs/AI.md`: §2.9 streaming (v2 frames), §2.10 storage (threads), §2.12 budget (turn cap), §4.4
  metering (credit per turn).
- `docs/adr/0007-ai-engine.md`: amendment for the step primitive (C1).

## 7. Commit order (one concern each; the builder of each slice stops at a coherent point)

Phase 1 — builder A (engine + loop)
1. `feat(ai): ai_usage turn columns and credit per turn` (migration 3, `meter`, credit count, tests)
2. `feat(ai): ai.step — one policed model step over the stream` (`step.ts`, `step-call.ts`, fake `scriptSteps`, tests)
3. `feat(ai): remote model adapter for product tool loops` (`services/lib/ai/remote-model.ts`, test)
4. `feat(assistant): agent turn core, profiles and handles` (`agent/turn.ts`, `profile.ts`, `handles.ts`, `state.ts`, tests)
5. `feat(assistant): read tools over the allow-listed builders` (`agent/tools/*`, `raw` beside `facts`, tests)
6. `feat(assistant): chat protocol v2 behind ai.agent` (`chat.ts`, flags `ai.agent`, `ai.agent.turnTokenCap`, docs + PII rows, ADR amendment)

Phase 1 — builder B (approvals + ask)
7. `refactor(assistant): shared write confirmations for MCP and chat` (`confirmations.ts`, MCP unchanged)
8. `feat(assistant): write tools need the person's approval` (`agent/tools/billing.ts`, approval frames, flag `ai.agent.writeTools`)
9. `feat(domain): ask_user schema` (`assistant-ask.ts`)
10. `feat(assistant): ask_user with server-built record options` (`agent/ask.ts`, `specialTerms`, frames)
11. `feat(api): chat v2 client — turns, asks, approvals` (`http/assistant-chat.ts`, types)
12. `feat(console): question picker and approval card` (+ i18n)

Phase 1 — builder C (blocks + controls, console)
13. `docs(ui): assistant answer blocks pattern` (`docs/standards/ui.md`)
14. `feat(domain): answer block catalogue` (`assistant-blocks.ts`)
15. `feat(assistant): resolve answer blocks from tool results` (`blocks.ts`, `show_blocks`, final checks)
16. `feat(console): answer blocks and step progress` (+ i18n)
17. `feat(assistant): stop, regenerate and chat drafts` (`cancel`, `regenerate`, `ai_drafts` per answer)
18. `feat(console): stop, regenerate, feedback and sources` (feedback hook + contract)

Phase 1 — builder D (threads + mobile)
19. `feat(assistant): saved conversations` (migration 4, ids, `threads.ts`, isolation, erasure, retention cron, flag `ai.threads`, PII)
20. `feat(api): thread endpoints and hooks`
21. `feat(console): new chat and thread menu` (+ i18n)
22. `feat(mobile): assistant chat v2 — asks, approvals, blocks, steps, threads` (+ i18n)

Phase 2 — one builder
23. `feat(ai): small-model tier and prompt caching flags` (item 8)
24. `feat(assistant): thread titles and question routing on the small model` (item 8)
25. `feat(assistant): help corpus as a cached system block` (item 7)
26. `feat(identity): member AuthData for scheduled AI workflows` (C10, internal, audited)
27. `feat(assistant): scheduled AI workflows, flags off` (item 9, migration 5)
28. `test(assistant): eval sets against the fake model` (item 10)

Phase 3 — one builder
29. `feat(ai): web search mode with operator domains` (item 11 engine)
30. `feat(assistant): web turns without record data; console / mobile toggle` (item 11)
31. `feat(tenancy): brand import preview behind a flag; DRAFT DPIA` (item 12)
32. `feat(assistant): Coach Studio proposals as an action` (item 13)

Then: one test pass over everything, one independent safety review (the workflow's last two steps).

## 8. Open items and draft strings

- Draft ar / ru keys: each builder appends its list here.
  - Phase 1 backend (2026-11-12): no i18n catalog keys. Server strings `CANT_HELP.ar` and
    `CANT_HELP.ru` in `services/insights/assistant/chat-agent.ts` (the local answer to a health /
    safeguarding question) are DRAFT for native read.
  - Phase 1 console (2026-11-12), ar + ru DRAFT for native read: `assistant.tool.*` (13 keys:
    ask_user, athlete_summary, billing_overview, book_session, booking_quote, cancel_booking,
    children, family_week, my_schedule, my_teams, other, session_details, show_blocks);
    `console.assistant.approval.{amount,approve,approved,cancel,declined,expires,label,note}`;
    `console.assistant.ask.{answered,chooseAny,chooseOne,label,no,send,skip,skipped,textLabel,yes}`;
    `console.assistant.blocks.{figures,minutes,open,payInvoice,sources,trend}`;
    `console.assistant.error.stopped`; `console.assistant.feedback.{down,failed,thanks,up}`;
    `console.assistant.regenerate`; `console.assistant.steps.{label,step,thinking,worked,working}`;
    `console.assistant.stop`; `console.assistant.threads.{cancel,delete,deleteBody,deleteConfirm,
    deleteTitle,deleted,loadFailed,loading,menu,messages,new,notKept,options,refused,rename,
    renameLabel,renamed,save,saved}`.
  - Phase 1 mobile (2026-11-12), ar + ru DRAFT for native read (JSON catalogs take no comments, so
    listed here): `mobile.ai.answer.label`;
    `mobile.ai.approval.{amount,approve,approveA11y,approved,cancel,cancelA11y,declined,expires,
    label,note}`; `mobile.ai.ask.{answered,chooseAny,chooseOne,label,no,send,skip,skipped,textLabel,
    yes}`; `mobile.ai.blocks.{change,figures,minutes,open,payInvoice,sources,trend}`;
    `mobile.ai.feedback.{down,failed,thanks,up}`; `mobile.ai.regenerate`; `mobile.ai.stop`;
    `mobile.ai.stopped`; `mobile.ai.steps.{label,step,thinking,worked,working}`;
    `mobile.ai.threads.{back,cancel,delete,deleteBody,deleteConfirm,deleteTitle,deleted,empty,
    listFailed,loadFailed,loading,menu,messages,new,notKept,open,refused,rename,renameLabel,
    renamed,save,saved}`. Most copy the console drafts word for word.
  - Phase 2 backend (2026-11-12): no i18n catalog keys. Server strings DRAFT for native read:
    `WORKFLOW_COPY.{coach_brief,family_weekly}.{ar,ru}.{pushTitle,pushBody,inboxTitle}` in
    `services/insights/assistant/workflows/rules.ts`; `CANT_HELP.ar` / `.ru` moved to
    `services/insights/assistant/agent/local-answers.ts`.
  - Phase 3 (2026-11-12), ar + ru DRAFT for native read: item 11
    `console.assistant.web.{asked,hint,source,toggle}`,
    `mobile.ai.web.{asked,hint,source,toggle,toggleA11y}`; item 13 `assistant.tool.my_boards`,
    `console.assistant.studio.{hint,open}`, `console.studio.ai.fromAssistant`,
    `mobile.ai.studio.{open,openHint}`, `mobile.studio.ai.fromAssistant`. Item 12 has no catalog
    keys (server messages in `services/platform/tenancy/brand-import.ts` are English, like the
    other tenancy errors).
  - Phase 4 s1-foundations (2026-11-12), ar + ru DRAFT for native read: `ai.status.{working,done,
    needsApproval,paused,notAllowed,thinking}`, `ai.draftLabel.{text,credits}`, `ai.notForRole`
    (shared by console and mobile; top-level `ai.*`).
  - Phase 4 s2-credits-ledger (2026-11-12), ar + ru DRAFT for native read:
    `setting.ai.credits.memberCap`, `setting.ai.credits.memberCap.description`,
    `setting.unit.credits`; `console.ai.credits.{me.title,left,noLimit,me.used,resets,nearCap}`,
    `console.ai.credits.academy.{title,used,allowance,topUps,byFeature,byMember,memberCap,
    noMemberCap,noMembers,unnamed,memberUsed,memberUsedNoCap,ownCap,editCap,editCapOf,capLabel,
    capHint,saveCap,useAcademyCap,cancel,capSaved}`; operator `ops.section.ai`,
    `ops.nav.{aiSpend,aiFeedback}`, `ops.ai.spend.*` (14), `ops.ai.feedback.*` (23),
    `ops.ai.switches.*` (13). Server strings (English only, like the other engine messages): the
    pause lines in `services/platform/ai/credits.ts` `pauseMessage`, the alert copy in
    `services/platform/notifications/ai-credits.ts`.
  - Phase 4 s4-ai-permissions (2026-11-12), ar + ru DRAFT for native read:
    `setting.ai.permissions{,.description}`, `setting.ai.academy.features{,.description}`;
    `console.assistant.settings.tab.permissions`; `console.assistant.permissions.{intro,preset,
    preset.{read_only,ask_first,custom}{,.hint},search,count,locked,lockedSummary,never,noMatch,
    state.{on,off,locked},approval,saved}`, `.group.*` (11), `.perm.*` (17),
    `.academy.{heading,hint}`, `.academy.feature.*` (7); the same set under
    `mobile.ai.permissions.*` plus `{title,row,loadError}`; `mobile.ai.connectors.*` (33: consent
    screen, scopes, expiry, token, Connected apps, revoke). Server strings (English only):
    `NOT_PERMITTED` (permissions.ts), `CONSENT_REQUIRED` / `SCOPE_MISSING` (mcp.ts).
  - Phase 4 s5-persona-additions (2026-11-12), ar + ru DRAFT for native read:
    `assistant.tool.*` for the 14 persona tools; `console.assistant.permissions.perm.{messages.send,
    goals.checkin,finance.read,finance.remind}` and `.group.finance`, the same under `mobile.ai.permissions.*`;
    `console.care.safety.kit.accessResource.ai_draft`, `mobile.safety.access.resource.aiDraft`;
    `ops.ai.assist.*` (21); `console.branding.import.*` (16). Outside the catalogs: the term-report
    notice copy (`workflows/term-reports-rule.ts`), the public help refusal line
    (`public-help-rule.ts` `PUBLIC_CANT_HELP`) and the website help chat words
    (`apps/web/components/marketing/help-chat-copy.ts`), each marked DRAFT in the source.
  - Phase 4 s6-ui-tools-guides (2026-11-12), ar + ru DRAFT for native read:
    `assistant.ui.route.*` (23), `assistant.ui.sheet.*` (16), `assistant.ui.create.*` (7),
    `assistant.tool.{ui_action,compose_guide}`; `console.assistant.ui.{unavailable,announce.*,mode.*,
    pressHere,pressHereOn,undo,undoLabel,status.*,step.*}`; `console.guides.{loading,goTo,back,next,
    done,later,progress,block.*,anchor.*}`; `mobile.ai.ui.*`; `mobile.guides.*`. Server strings: the
    ask-first yes / no questions in `agent/tools/ui.ts` `askFirstQuestion` (en final; ar / ru DRAFT in
    the source) and the tool errors (`UI_LIMIT`, `UI_NOT_OPENABLE`, `UI_UNKNOWN_ANCHOR`,
    `UI_OTHER_APP`, `GUIDE_EMPTY`, `GUIDE_HEALTH`; English, model-facing).
  - Phase 4 s7-studio (2026-11-12), ar + ru DRAFT for native read: `console.studio.v2.*` (38 keys:
    modes, panel tabs, rail groups, equipment names, context bar, strip, legend, zoom, More),
    `console.studio.ai.{kept,keepFailed,readOnly,participant,participants,participantWorking,
    participantIdle}`, `console.studio.ai.step.*`, `console.studio.ai.v2.*`,
    `mobile.studio.ai.{participant,participantWorking,participantIdle}`, `mobile.studio.ai.v2.*`.
  - Phase 4 s9-auto-stories (2026-11-12), ar + ru DRAFT for native read: every
    `console.stories.*` and `mobile.stories.*` key, `setting.stories.autoPublishScoreCards{,.description}`,
    `settingGroup.stories`; and the template captions in `@academorix/domain` stories/templates.ts
    (`templateCaptions`, ar / ru branches), which reach families when a story is posted.
  - Phase 5 video s10 (2026-11-12), ar + ru DRAFT for native read: every `console.video.*` and
    `mobile.video.*` key, plus the consent kind `console.care.safety.kit.consentKind.video_analysis`
    and `mobile.safety.consentKind.video_analysis.{label,description}` (text from
    `docs/policies/ai-consent-texts.md` part B1, itself a draft).
  - Wave 2 lane allowances (2026-11-12), ar + ru DRAFT for native read: `console.ai.allowances.*`
    (21) and `mobile.ai.allowances.*` (18: the two meters "Sidekick" / "Video Analytics", used /
    allowance / packs, pack lists, "nearly used up", "Packs are bought in the console");
    `setting.billing.credits.video.academyCap`; the website's AI plan answer and the two pricing
    comparison rows (`apps/web/lib/marketing/content/{ar,ru}/{ai,pricing}.ts`). Server strings
    (English only): `videoPauseMessage` (`services/platform/ai/video-pool.ts`), the video alert copy
    in `services/platform/notifications/ai-credits.ts`, `VIDEO_PACKS_OFF` (tenancy).
  - AI scope wave 2, video core (w2-detector-stats, 2026-11-12), ar + ru DRAFT for native read:
    `console.video.metric.{minutes_on_pitch,involvements}`, `console.video.unit.min`,
    `console.video.stats.*`, `console.video.calibration.*` (incl. the 13 `landmark.*` names),
    `mobile.video.metric.{minutes_on_pitch,involvements}`, `mobile.video.unit.min`,
    `mobile.video.stats.*`.
  - AI scope wave 2, video core (w2-studio-moment-ask, 2026-11-13), ar + ru DRAFT for native read:
    `console.video.moment.*` (22 keys), `console.video.ask.{action,prompt}`,
    `mobile.video.moment.*` (17 keys), `mobile.video.ask.action`.
  - AI scope wave 2, player highlight reels (2026-11-12), ar + ru DRAFT for native read: every
    `console.video.highlights.*` and `mobile.video.highlights.*` key.
  - AI scope wave 2, trial-day assessment from video (2026-11-13), ar + ru DRAFT for native read:
    every `console.trialVideo.*` key.
  - AI scope wave 2, skills challenges (2026-11-12), ar + ru DRAFT for native read: every
    `console.skills.*` and `mobile.skills.*` key, the settings `setting.skills.leaderboard.showNames`,
    `setting.skills.clips.retentionDays` (each with `.description`) and `settingGroup.skills`, and the
    consent kind `console.care.safety.kit.consentKind.leaderboard_name`,
    `console.care.safety.kit.consentKindDescription.leaderboard_name`,
    `mobile.safety.consentKind.leaderboard_name.{label,description}` (text from
    `docs/policies/dpia-video-analysis.md` section 16, itself a draft).
- Item 12 brand import UI: built on Settings → Branding in phase 4 s5 (`brand-import-card.tsx`); onboarding entry still left for the onboarding owner. Was: a "Import from website" entry point
  shown only while the operator flag is on, calling `useBrandImportPreview`, showing the proposal
  and saving kept fields through `useSaveTenantTheme` (copy a kept logo into the academy's own
  files first: the proposal's logo URLs are the provider's).
- Owner: sign the brand import DPIA draft before `branding.import.contextDev` turns on; confirm the
  workflow opt-in wording; confirm `ai.agent.turnTokenCap` (60 000 tokens: roughly $0.13 to $0.30 on Sonnet 5.5
  at the US price, depending on the output share) after a week of staging usage.
- Security review before any `ai.workflows.*` flag turns on (C10).

## 9. Privacy assessment input (2026-11-12, after the test pass)

One row per capability this plan adds, for the DPIA / privacy review. Flag defaults are read from
`packages/academorix/api/src/flags.ts` (development / staging / production). They are not the
plan's first proposal in §4: the launch rule turned every Phase 2 and 3 capability off everywhere, and the safety review
(2026-11-12) turned `ai.agent`, `ai.agent.writeTools` and `ai.threads` off in development and
staging too: every capability below is off until an operator turns it on.

These hold for every row and are not repeated below. Every model call goes through `ai.generate` /
`ai.step`, which check the platform kill switch `ai.engine`, the academy AI switch (on only after the
AI notice is accepted), the provider allow-list, redaction (`services/platform/ai/redact.ts`, tool
results included), `inference_geo` "us" on the Claude API, the rate limits and the question budget,
and write one `ai_usage` row per call or step (counts only; kept for `retention.ai.usageMonths`,
default 13 months, then folded into monthly totals). An athlete under 18 gets no Academorix AI
(`minors-rule.ts`). A question with health or safeguarding words gets a local answer: no model call
and nothing stored. No capability reads safeguarding cases, medical records or message text
(`agent/tools.test.ts` fails the build if a tool imports medical or messaging, or uses safety for
anything but the AI consent check). Athletes reach the model only with their per-child AI consent
(`ai-consent.ts`); athletes without it are only counted. Untrusted web content never shares a turn
with record data or a write tool.

| Capability | Flag (dev / staging / prod; tenant override) | Sent to the model (fields, whose data, gates) | Can write (endpoint, approval path) | Stored, and for how long |
| --- | --- | --- | --- | --- |
| Tool-calling chat agent with read tools (item 1) | `ai.agent` (false everywhere; yes). `ai.agent.turnTokenCap` "60000" everywhere (no) | The caller's question. The allow-listed facts of the record on screen, as today. Earlier answers: the saved conversation's last 12 `done` messages (text only) with `ai.threads` on, otherwise the history the client sends, with web answers taken out. Tool results read **as the caller** (their AuthData): `my_schedule` / `session_details` (staff: session title, kind, status, team, start, venue, opponent, RSVP counts; the register by first name, status and minutes late for staff who manage it), `athlete_summary` (consented athlete: first name, age, teams + squad role, recorded sport attributes, attendance), `my_teams` (team name, age group, level, branch, role, headcount), `children` / `family_week` (guardian: consented children's first name, age, teams, attendance, sessions), `billing_overview` (payer: sessions left, credit lots + expiry, reservations, invoice lines, tax, amount due, pre-formatted). Records are shown as handles (r1, r2), never ids. No contact details, dates of birth, notes, medical, safeguarding or message text. Tools are picked on the server from the caller's grants | Nothing (read tools only) | Paused question state (the conversation the model saw, handle map, open ask): cache `assistant/turn/…`, **15 minutes**, the caller's own key. Each answer is an `ai_drafts` row (`assistant.chat`), purged **90 days** after creation |
| `ask_user` question picker (item 3) | part of `ai.agent` | The question the model asks and the person's pick. Record options are listed by the server as the caller (AI-consented athletes only, at most 6) and checked again on the answer. Free-text answers pass `specialTerms`, and a refused answer is never sent. A question about health is refused | Nothing | Asks and answers in the paused turn (15 minutes). With `ai.threads` on they are also saved as `ask` / `answer` messages (see saved conversations) |
| Write tools with approval: `book_session`, `cancel_booking` (item 2) | `ai.agent.writeTools` (false everywhere; yes); also needs `ai.agent` | `booking_quote` result (plan sessions, credits or pay-as-you-go amount, free-cancellation deadline) for a consented child. The approval token never enters the model's context | `scheduling.bookSession` / `scheduling.cancelSessionBooking`, called as the caller. Runs only after the person presses Approve on a card the app shows. The single-use token is bound to person, channel, tool, canonical arguments, resolved record ids, turn and tool call, and is taken atomically. `assertConfirmed` checks it again inside the write. Before a resumed approval runs, the kill switch, the academy switch and the minors rule are checked again. Model text and `ask_user` answers never count as approval. MCP uses the same module | Confirmation (channel, tool, canonical arguments, record ids, token): cache `assistant/confirm/…`, **15 minutes**, single use. Audit `assistant.tool_executed` with ids only, once per idempotency key (audit retention) |
| Answer blocks, step progress, Stop, Regenerate, feedback, sources (items 4–5) | part of `ai.agent` | Nothing new: blocks are resolved on the server from the tools' raw results, and no number is taken from the model's text. Block labels pass the same output checks as the answer | Feedback on the person's own answer (`assistantDraftFeedback`, existing drafts feedback path) | Feedback on the `ai_drafts` row, **90 days**. A Stop is metered as `aborted` (no credit) |
| Saved conversations (item 6) | `ai.threads` (false everywhere; yes) | Nothing extra beyond the agent row (the last 12 `done` messages become history) | Rename / delete by the owner (`renameAssistantThread`, `deleteAssistantThread`). Delete works with the flag off | `assistant_threads` / `assistant_messages` (RLS ENABLE + FORCE): title, questions, checked answers, resolved blocks, asks + answers, tool names (never arguments, results or tokens), draft / call ids. A refused question is an empty `refused` placeholder and never a title. Each message carries the athletes its turn read (`athlete_ids`); when a child's AI consent is no longer a yes, those messages are deleted before the conversation goes back to the model, is opened or listed (read-time check against safety; safety publishes no consent-changed event). Owner only (others get `not_found`). Purged **90 days** after the last message, and each message **90 days** after it was written (a title drawn from a purged question is replaced). Erased with the member and with the academy |
| Model-written conversation titles (item 8) | `ai.routing.smallModel` (false everywhere; no). `ai.anthropic.smallModel` `claude-haiku-5-5`; `ai.bedrock.smallModel` "" (= the main model) | The first question and answer of a new conversation, one more step of the same question, with no tools and no extra credit. A title with special-category words is refused | Nothing (the owner's rename always wins) | The title on `assistant_threads` (above) |
| Prompt caching (item 8) | `ai.promptCaching` (false everywhere; no) | Nothing new: it marks up to 4 cache breakpoints on what is already sent | Nothing | Provider-side prompt cache only (Anthropic's short-lived cache). Cache token counts in `ai_usage` |
| Help answers (item 7) | `ai.helpDocs` (false everywhere; yes) | Only with a question that looks like a how-to: the public in-product help text (`help.*` catalog keys, generated corpus; lines with special-category words left out). No academy or person data | Nothing | Nothing beyond the agent row (the corpus is code, `generated/help-corpus.ts`) |
| Scheduled coach brief / family weekly summary (item 9) | `ai.workflows.coachBrief`, `ai.workflows.familyWeekly` (false everywhere; yes). Each member must also opt in | Run **as the opted-in member** through internal `identity.memberAuthData` (system jobs only, allow-listed purpose, every issue audited). Coach: the day's sessions (`coachDayContext`). Guardian: consented children's week (`familyWeekContext`). Never an athlete under 18 (`minor` skip). AI must be on for the academy. Nothing to say means no model call | A notification intent to the member (`schedule.ai_brief_ready` / `schedule.ai_weekly_ready`). The push says only "ready" (no child, number or detail); the text is in the inbox | Opt-ins (member, workflow, language) until withdrawn or erased. Run rows (recipient id, period, status, reason word, draft / call ids) **90 days**. Text in `ai_drafts` (**90 days**) and the recipient's inbox (notification retention). Erased with the member and the academy. **Security review of `memberAuthData` is required before any flag turns on (C10)** |
| Member AuthData for system jobs (item 9, C10) | none of its own: used only by the workflow runner | Nothing (identity endpoint) | Nothing. It issues the member's AuthData to a system call with no AuthData and an allow-listed purpose, marked `purpose` + `readOnly: true`: every service refuses it any write (every exposed method but GET / HEAD / OPTIONS, every internal endpoint tagged `writes-as-caller`; `lib/read-only.ts`, mounted in all services) | Audit row per issue (purpose + member id) |
| Eval sets (item 10) | none (tests) | Nothing: a scripted fake model and a fixed fake world. No real provider is called (`fake-ai.ts`) | Nothing | Nothing |
| Web search answers (item 11) | `ai.webSearch` (false everywhere; yes). `ai.webSearch.allowedDomains` "" everywhere (no); empty means web mode stays off even with the flag on | The question text only, on the Claude API (Bedrock refused), with Anthropic's web search (≤ 3) and web fetch (≤ 2) limited to the operator's domains. No page facts, no history, no record tools, no write tools, no `ask_user` records (enforced in the assistant and again in the engine's `checkWebCall`). Health / safeguarding questions are answered locally and never searched | Nothing | Answer in `ai_drafts` (`assistant.web`), **90 days**. Answer fingerprints (sha-256, never the text) in cache `assistant/web-answers/…`, **24 hours**, at most 20, so a web answer is dropped from later history. Never kept in a saved conversation. The question also reaches the search provider Anthropic uses for its web tools: **sub-processor check needed before the flag turns on** |
| Brand import from the academy's website (item 12) | `branding.import.contextDev` (false everywhere; no) | No model: the bare public domain goes to context.dev (formerly Brand.dev). Public hostnames only (no IP, localhost or private range). Owner / admin only (`settings.tenant.edit`), 10 per hour | Nothing saved: `POST /tenancy/branding/import-preview` returns a proposal (site title, logo URLs, colours, font names). Saving goes through the existing theme save after the person reviews (UI not built) | Nothing stored. Audit `branding.import_previewed` names the domain only. `secret("ContextDevApiKey")` through `readAppSecret`. **The DRAFT DPIA in `docs/policies/dpia-brand-import-context-dev.md` must be signed first** |
| Coach Studio proposals from the assistant (item 13) | `ai.studio.agent` (false everywhere; yes); also needs `ai.agent` | `my_boards` as the coach: board title, team, mode, last update, each as a handle. Never tokens, notes or players. Titles and instructions with health / safeguarding words are dropped | Nothing directly: a `studio_proposal` action block (board id + title, instruction ≤ 500 characters) opens the board editor. The existing `POST /studio/ai/proposals` runs only when the coach presses it in the editor, and the coach applies or rejects the result (normal undoable save) | The block in memory, or in `assistant_messages` while `ai.threads` is on (90 days) |
