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
- The chat agent (`chat-agent.ts`, `agent/`): the loop core `agent/turn.ts` is pure and owns the
  rules — at most 6 steps, `ask_user` ≤ 2 per question with server-built record options re-checked
  on answer, writes only through the approval card, blocks only from the catalogue with values
  read from tool results. Tools are a closed list (`agent/tools/names.ts`, `agent/tools.test.ts`):
  never import `medical` or `messaging`, and `safety` only for AI consent. A tool's `model` output
  names records by handle, never by id. Never put a token, a record id or untrusted text from a
  client into the system text.
- Tools per request (ACA-2131, `agent/tool-cap.ts`): the engine refuses a step with more than 12
  tools (`ai.step`, `platform/ai/step-call.ts`, the same for Anthropic and Bedrock). A request
  carries at most `REQUEST_TOOL_CAP` (10, one cap per engine in `TOOL_CAP_BY_ENGINE`), and
  `ask_user` / `show_blocks` count, so the product tools get `PRODUCT_TOOL_BUDGET` (8). The chat
  agent offers the caller's permitted tools, then `selectForRequest` only removes: the page's own
  tools first (`PAGE_TOOLS_BY_KIND` / `PAGE_TOOLS_BY_SECTION` plus the screen's UI actions, at most
  5), then the core set (`CORE_TOOLS`), then the rest in catalogue order. Writes are never in the
  core set, so each write is named by a page of its role (ACA-2159; `tool-cap.test.ts` checks every
  role): `send_guardian_note` on athlete / people / attendance / communication, `send_payment_reminder`
  on invoice / finance, `book_session` / `cancel_booking` on schedule / billing / family,
  `goal_checkin` on goals / development. Dropped tools are logged
  once per request by name only (`reportDropped`). A new tool goes in a page map or the core set
  when it should survive; `agent/tool-cap.test.ts` walks every page and fails above the cap.
- Scheduled workflows (`workflows/`): every workflow has its own `ai.workflows.*` flag (on in staging; production waits for the owner's signature on the AI addendum) and
  runs only for an opted-in member, as that member (`identity.memberAuthData`, which a request
  carrying AuthData can never call; what it issues is read-only everywhere: never write with it).
  A new internal endpoint that writes as its caller is tagged `writes-as-caller`. Never send a push that names a child or carries a detail
  (`workflows/rules.ts` `workflowIntents`); never run a workflow without claiming its period's
  row first.
- Coach Studio (`agent/tools/studio.ts`, `ai.studio.agent`): the assistant only READS boards and
  hands the coach an "open in Studio" action. Never call `studio.proposeStudioBoardChanges` or
  apply ops from here (`agent/studio.test.ts` fails on it): the editor runs the proposal on the
  board on screen and the coach applies it.
- Auto stories (`stories/`, flags `stories.auto` and `ai.stories.captions`, on in staging; production waits for the owner's signature on the AI addendum): one draft per
  moment (dedupe key); every tagged or pictured child goes through `safety.photoConsents` (left out,
  or the photo dropped) before anything is stored, and is named only with that consent. A first name
  reaches the model only with an AI yes too (`aiAllowedAthletes`); never send the opponent, a note, a
  card or an injury. Every caption (AI or a coach's edit) passes `captionProblem` (opponent, left-out
  child). Only a child-free score card auto-posts, and only with `stories.autoPublishScoreCards` on;
  approve / edit / discard are for the team's coach or a media admin (`canApproveOn`). Hand a story
  to community only through `services/lib/contracts/community.ts` (`postStory`); never write to the
  community service another way.
- "Ask about this match" (`agent/tools/video-ask.ts`, `ai.video.ask`): offered and run only for a
  US-region academy (`tenancy.academyDataRegion` = "us"; `uae`, any other registry region and unknown are refused), with
  `ai.availability` open and never for an athlete under 18 — every gate re-checked inside `run`
  before the read. The match on screen is a `fixture` handle; never pass a fixture id to the model.
- Writes on a person's behalf (MCP `book_session` / `cancel_booking`, the chat agent's write tools)
  live in `agent/tools/billing.ts` and take a `ConfirmedWrite` only: `consumeConfirmation`
  (`confirmations.ts`) makes one from the person's single-use token, and the write re-checks the
  tool + resolved arguments before it calls scheduling (`confirm-rule.ts`). Never add a write
  that takes a bare token or a boolean "approved".
- Confirmation tokens live on the no-eviction `strictCluster` (ACA-2893), never on the evicting
  `cluster`: a token the person was shown is never dropped before their yes. A refused token (the
  strict cluster is full) or a failed read answers `assistant_confirmation_unavailable` (503,
  retryable; MCP: a tool error with `retryable: true`); it never falls back to a fresh preview,
  and a failed read leaves the token for the retry (`confirm-store.ts` tells a missing token from
  a failed read). Never catch that error into "not confirmed".
- AI permissions (`permissions.ts`, `ai.permissions`, on from launch): `aiPermissionsFor` is the one check —
  the academy's ceiling (`ai.academy.features`) ∩ the caller's grants (their server profile) ∩ their
  own choice (`ai.permissions`). The chat agent's tools (`agent/profile.ts` `permittedTools`), card
  capabilities (`run.ts`), scheduled briefs (`workflows/runner.ts`), web search and Studio proposals
  (`chat-agent.ts`) all ask it; null (flag off) changes nothing. A new tool, capability, answer action
  or UI action gets a permission in `@academorix/domain` `ai-permissions.ts` first (the map tests fail
  otherwise). Never add a permission that pays, deletes, sends for the person or changes
  permissions (`AI_NEVER`), and never an "act without asking": approvals stay server-side.
- Attachments (`attachments.ts`, `ai.attachments`, ACA-1513): a v2 `ask` may name up to five
  `assistant_attachment` file ids. Before the question starts (and again before a paused one goes
  on) `checkAttachments` refuses with a stable code: switch off or a provider without vision
  (`assistant_attachments_unavailable`), a web question (`assistant_attachment_web`), the files
  service's verdict per file (care-service / special-category or a copy → `_restricted`, not clean →
  `_not_ready`, someone else's → `_not_found`, type / size), and the family gate: the athlete on
  screen and, for a guardian, every child must have an AI yes (`_consent`, fails closed). Only ids
  travel (`remoteModel` `attachments`); the engine signs and adds the files per step. Never put a
  file name, link or content in the system text, a tool result, a log or the audit. Saved
  conversations keep the ids on the question (`attachment_ids`); a regenerate re-sends and
  re-checks them.
- Outside assistants (`connectors.ts`, `ai.connectors.consent`, on from launch): with the flag on the billing
  MCP server needs the connector token of a live, unexpired, unrevoked grant
  (`assistant_connector_grants`) whose scopes cover the tool. Paying is never a scope. The token is
  shown once and stored only as its SHA-256; never log, audit or return it again.

## PII

| Data                                          | Table / place        | Class    | Notes                                                       |
| --------------------------------------------- | -------------------- | -------- | ----------------------------------------------------------- |
| Asker's user id                               | `assistant_requests` | internal | reads are the asker's own rows                              |
| Prompt text (may name a child)                | `assistant_requests` | personal | returned only to its author; never in logs, audit or events |
| Page route + record kind + record id          | `assistant_requests` | internal | never a safeguarding / medical kind                         |
| Launch-list membership                        | `assistant_waitlist` | internal | the user's own flag                                         |
| Capability context (first names, ages, teams, squad role, shirt number, attendance and register status, attributes, sessions) | memory only | personal | allow-listed per capability, children with AI consent only; sent to `ai` (redacted there); never stored; never a message body |
| Billing context (`family.billing`: children's first names, unit balances, reservations, invoice lines and amounts) | memory only | personal | the caller's own wallet + invoices via commerce as the caller (`billingFacts` allow-list: no payer / lot / booking ids, no card details); a child without AI consent: name, balances and invoices left out and counted, and a family-level line naming them left out (names matched in any letter case); never stored |
| Chat history                                  | the client, or `assistant_threads` / `assistant_messages` with `ai.threads` on | personal | without threads: sent per question, never stored server-side; with threads the model's history is the thread's last 12 answered messages (text only) |
| Saved conversations (`ai.threads`, on in staging; production waits for the owner's signature on the AI addendum): thread title (the first question's first 60 characters or the owner's name), questions, checked answers, resolved answer blocks, question-picker asks + answers, tool names, draft / call ids | `assistant_threads`, `assistant_messages` (`threads.ts`, `thread-turns.ts`; RLS ENABLE + FORCE) | personal | the owner only (anyone else, in this academy or another: `not_found`); never special-category (a question with health / safeguarding words is an empty `refused` placeholder and never a title; a title with such words is refused; held / failed / cancelled answers keep no text); tool names only, never arguments or results; never an approval token; each message carries the athletes its turn read (`athlete_ids`, ids only) and a child whose AI consent is no longer a yes has those messages deleted before the conversation is re-sent to the model, opened or listed (`forgetWithdrawn`; consent unreadable = left out); purged 90 days after the last message, and each message 90 days after it was written (a title from a purged question is replaced); deleted with the member (`identity.account-erased`) and the academy (tenant erasure) |
| Operator feedback review (`operator-feedback.ts`: internal `assistant.operatorFeedback`, served to the operator app by support as `GET /support/operator/ai/feedback`; `GET /assistant/operator/feedback` inside a support session): thumbs and reasons per capability / model / price version; inside a spec-046 support session also the academy's rated-down drafts (text + the asker's note) | read from `ai_drafts` / `ai_feedback` per request, never copied | personal | operators (roster + second factor) see counts only across academies, never text, a note, an academy or a person; draft text and notes only inside an active support session for that academy, each read audited (`ai_feedback.reviewed`, counts only) |
| Chat agent paused question (protocol v2): the conversation the model saw (question, allow-listed tool results by handle, the model's text), handle → record id map, the pending ask's options or approval card's token + resolved write | cache `assistant/turn/:tenant/:user/:turn` (`chat-agent.ts`) | personal | the caller's own key; 15 minutes; deleted when the question ends, is stopped or the AI switch is off; never special-category (questions with health / safeguarding words are answered locally and never kept; free-text answers pass `specialTerms`) |
| Chat agent answers (protocol v2) | `ai_drafts` (`capability = 'assistant.chat'`) | personal | as drafts above: the asker only, empty when held, 90 days; the page's record kind + id as subject |
| Pending write confirmations (MCP billing tools, spec 058 E.42; the chat agent's approval card): channel, tool, canonical arguments, the resolved write (record ids), chat question + tool call ids, token | cache `assistant/confirm` on the no-eviction `strictCluster` (`confirmations.ts`) | internal | the caller's own, single-use (taken atomically), 15 minutes; reads reuse the `billingFacts` allow-list; writes run through scheduling's endpoints as the person only with a `ConfirmedWrite`, re-checked inside the write (`assertConfirmed`); MCP writes need the booking's child's AI consent on every call and answer only id / status / cancel time; audited `assistant.tool_executed` with tool, channel and record ids only |
| Match facts (Match Day: score, goal minutes, consented children's first names and minutes, fair-minutes counts) | memory only (`match-context.ts`) | personal | allow-list `matchReportFacts` / `halftimeFacts`: never an injury, card, coach's note or the opponent; children without AI consent are counts; under-18 athletes and medical / safeguarding staff get no AI; never stored |
| Match reports (coach, guardian, athlete 18+, owner; may name the subject child by first name) | `match_report_drafts` (RLS ENABLE + FORCE) + `ai_drafts` | personal | the team's coaches see and approve drafts; a family sees a report only once approved (guardian: own child; athlete: self, 18+ only); "report ready" push carries no child name; audit records role + edited yes/no, never the text; drafts / discarded purged after 90 days, an approved report on its `retain_until` (7 years from approval when it concerns an under-18, else 2; decided in `decide` from people's `anyUnder18`, fixed at approval) |
| Story drafts (auto stories, `stories.auto`): tagged athlete ids, captions per locale (may name a consented child by first name), the card (team name, score, consented first names, a result), media file refs with who is in each, the consent check (ids + counts) | `assistant_story_drafts` (RLS ENABLE + FORCE) + `ai_drafts` (`stories.caption`) | personal | the team's coach or a media admin (`announcements.send` over the team) only; families never see drafts; a child without photo consent is never tagged, named or shown; never the opponent; audit records ids, the trigger and counts, never a caption; purged 90 days after creation; posted stories live in community |
| Question attachments (`ai.attachments`, ACA-1513): file ids (fil_…) a question carried | `assistant_messages.attachment_ids` (migration 14) with `ai.threads` on; the paused-turn cache entry | personal | ids only, never a name, link or the bytes (the files service keeps those a day); the owner's own rows; refused questions keep none; checked again on regenerate and on resume |
| Onboarding guide message (`onboarding.guide`, row 20.20) | memory only | internal | founder's description of the academy; context is the step's field allow-list only (no tenant records); proposals validated by `parseGuideAnswer`; owner / `settings.tenant.edit` only; never stored |
| AI draft text (may name a child) + check results | `ai_drafts`       | personal | the asker only; empty when held; purged after 90 days; never in logs, audit or events |
| Draft feedback (verdict, note)                | `ai_feedback`        | personal | the asker only; deleted with its draft                      |
| Scheduled workflow opt-ins (`ai.workflows.*`, on in staging; production waits for the owner's signature on the AI addendum): member id, workflow, language | `assistant_workflow_optins` | internal | the member's own row (`GET` / `PUT /assistant/workflows`); erased with the member and the academy |
| Scheduled workflow runs: academy, workflow, recipient id, period key, status, reason word, draft / call ids | `assistant_workflow_runs` | internal | the idempotency record; no text (the text is the recipient's `ai_drafts` row and inbox entry); purged after 90 days; erased with the member and the academy |
| Morning brief / weekly summary text (may name the recipient's own consented children) | `ai_drafts` (`workflow.*`) + the recipient's notification inbox (in-app only) | personal | read as the member through `identity.memberAuthData`; the push says only "ready", never a child, number or detail |
| Sidekick preferences (`ai.preferences`, `ai.dictation`, on from launch): tone, length, reply language, dictation on / off, "Suggest AI on tasks" | settings service, user scope (`settings.ts`, written by `preferences.ts` as the caller) | personal | the member only; read per turn by the chat agent (`readPreferences`, null while the flag is off = today's system text); never inferred; never sent anywhere but the system text's tone / length line and the reply language |
| AI hint counters (`ai.hints`, on from launch): per-kind showings, uses, "Don't suggest this", today's count | settings service, user scope `ai.hints.state` (`hints.ts`) | internal | coded hint kinds and counts only (validated: anything else is refused); the member's own, written and read as the caller; Reset clears them; `assistant.aiHintAllowed` decides per inbox item from the flag, the academy switch, the recipient's grants and the child's AI consent, never on safeguarding / medical / emergency items |
| Help corpus | `generated/help-corpus.ts` (code) | public | public in-product help text and Help Centre articles (`apps/docs/content/docs`) only; no academy data |
| Web questions (`ai.webSearch`, on in staging; production waits for the owner's signature on the AI addendum): the question text, sent alone to the model and the Claude API's web search / fetch (operator's domains only) | memory only; the answer in `ai_drafts` (`assistant.web`, no subject) | personal | no page record, no history, no tool (no record reader, write, ask or blocks): `agent/web-turn.ts` + the engine's `checkWebCall`; health / safeguarding questions answered locally, never searched; never kept in a saved conversation |
| Coach Studio board facts (`ai.studio.agent`, off; staff only): board title, team name, mode, last update | memory only (the `my_boards` tool result); a `studio_proposal` block (board id + title, the instruction) is kept with a saved conversation's answer while `ai.threads` is on | internal | read from studio as the coach (Studio's own read rules); never tokens, notes or players; a title with health / safeguarding words is left out; the instruction is ≤ 500 characters and passes `specialTerms`; the assistant never calls the proposal endpoint |
| "Ask about this match" facts (`ai.video.ask`, off; staff only; US-region academies only): event kinds, times, clip ranges, sides, players by first name (AI-consented, confirmed, video-consented athletes), shirt number and per-player stats with confidence for those named players only | memory only (the `video_match_events` tool result); the answer in `ai_drafts` as any chat answer | personal | read from video-analysis as the coach (the fixture's team only); a child without AI consent is "a player of ours" and counted, never named or numbered; an unconfirmed track is "a player of ours" and an opponent "an opponent", both with no shirt number and no stats (video-analysis returns no number or metrics for them either); never a frame, image, position history or record id (the match is a handle); refused before the read unless the flag, the `us` data region, the platform/ai gate and the minors rule all hold |
| Web answer fingerprints (sha-256 of the text, never the text) | cache `assistant/web-answers/:tenant/:user` | internal | the person's own key, 24 hours, at most 20; used only to drop a web answer from a later question's client-kept history |
| AI permissions (`ai.permissions`, on from launch): preset (read_only / ask_first / custom) and Custom switches (permission ids → on / off) | settings service, user scope `ai.permissions` (`permissions.ts`, written as the caller) | internal | the member only; read on every use; changes audited `assistant.permissions_changed` with the preset, counts and the ids switched off (never free text) |
| Academy AI ceiling (`ai.permissions`): feature switches (chat, family billing, Studio, briefs, web search, UI tools, guides) | settings service, tenant scope `ai.academy.features` | internal | owners / admins write (`settings.tenant.edit`, re-checked by settings); audited `assistant.academy_features_changed` (feature, before, after) |
| Academy assistant instructions (ACA-2711, no flag; empty by default = no change): one house-style text (at most 1 000 characters, 20 lines) the academy's owners / admins write | settings service, tenant scope `ai.academy.instructions` (`settings.ts`, `academy-instructions-rule.ts`) | internal | written only through the Settings Service's own write (`settings.tenant.edit`; versioned; audited `setting.changed` with the before / after text); the validator refuses special-category words (`specialTerms`, EN / AR / RU), email addresses, phone numbers and record ids, so it can't hold a note about a person; read per turn on the server as the session's academy (`academyInstructionsFor`), a refused or unreadable value reads as none (fail closed); goes into the chat agent's system text as one quoted line before the fixed safety lines, never into a web step, tool, log or event |
| Outside assistant consents (`ai.connectors.consent`, on from launch): member id, the app's id and display name, scopes, created / expires (90 days) / last used / revoked times, SHA-256 of the connector token | `assistant_connector_grants` (`connectors.ts`, `6_connector_grants.up.sql`; RLS ENABLE + FORCE) | personal | the member only (anyone else, in this academy or another: `not_found`); the academy's owners see grants, uses and revokes in the audit log (`assistant.connector_granted` / `_used` / `_revoked`: grant id, app name, scopes or tool name; never a token or arguments); the token is shown once and never stored; purged 30 days after expiry or revocation; erased with the member and the academy |
| Saved AI guides (`ai.guides`, on from launch): title, steps (route ids, guide anchor names, label keys, one short line each), app, the curator's user id | `assistant_saved_guides` (`guides.ts`, `8_saved_guides.up.sql`; RLS ENABLE + FORCE) | internal | every member of the academy reads them, narrowed to steps they may follow; owners / admins save (`settings.tenant.edit`, after review; audited `assistant.guide_saved` with id, app, step count); anchors checked against the manifest and lines against special-category words on save; no record ids or children's names; `created_by` cleared on the member's erasure; erased with the academy |
| Platform tours (ACA-1540, move 3; no flag): the walkthroughs Ops manages for every academy and app: console section stories, mobile stories, What's new highlights and the welcome tour — slides (words in English and Arabic, one brand illustration name per slide, scene and spotlight keys, an optional call to action), audience roles, order, on / off, the operator who saved it | `assistant_platform_guides` (`guides-platform.ts`, `15_platform_guides.up.sql`; GLOBAL by design: no tenant, code-enforced) | internal | no personal data; served enabled-only to any signed-in person of an academy (`GET /assistant/guides/platform`, presentation only: the apps still check module, role and route); written only by operators holding `platform_config` with a fresh second factor and a reason (`/assistant/operator/guides/*`, tagged `operator-system`), each change in the operator trail with field names only, never the words; pictures checked against the brand illustration set (shapes, never words), spotlights against the guide map; the code catalogues are the seed (`pnpm tours:seed:gen`) and the fallback, a reset deletes the row |
| UI actions (`ai.uiTools`, on in staging; production waits for the owner's signature on the AI addendum): action name, resolved route id / record id + label, the app's status word | memory only (the turn's state, 15 minutes while paused) | internal | the caller only; the model sees action names, handles and status words, never page content; no audit row (a UI action changes no record) |
| Tenant ids the retention job visits | `known_tenants` | internal | global by design (ids only); backfilled from requests, waitlist and drafts (migration 3) |

## Memory notes: privacy review (ACA-2711, carried from ACA-1509)

Reviewed 30 Nov 2026 for the AI day-1 build. "Memory notes" means anything the Assistant keeps about a
person, or about the academy, that it uses again in a later conversation. `memory-notes-privacy.test.ts`
holds this review in code and fails when the code drifts from it.

**What the Assistant remembers between conversations**, and nothing else:

1. **The person's own settings** (user scope, the Sidekick drawer's Me tab): tone, length, reply language
   (enums), dictation and "Suggest AI on tasks" (booleans), hint counters (coded kinds and counts,
   validated), AI permissions (a preset and switches, validated) and when the first-open choice was
   answered (an ISO time). None of them is free text, so none can hold a note about a child. A new
   user-scope key, or one that becomes free text, fails the test until this review is updated.
2. **Saved conversations** (`ai.threads`, see the PII table): the owner's own, purged 90 days after the
   last message. A question with special-category words is stored as an empty `refused` placeholder and
   never becomes a title; a model title with such words is refused; a child whose AI consent ends has the
   messages that read their records deleted before the conversation is used again.
3. **The academy's instructions** (`ai.academy.instructions`): one house-style text from owners / admins,
   audited, which refuses special-category words and personal details (email, phone, record id).

**What it does not do.** There is no free-text memory store: the Assistant never writes a note about a
person from a conversation, never infers a preference, and never learns from one member's chat for
another. The console's "What the assistant remembers" card lists exactly items 1 and 2 and deletes the
conversations.

**Rule for any future memory feature.** A memory note never holds special-category data (health, medical,
injury, safeguarding): the write passes `specialTerms` and refuses, never strips; it is the owner's own
(or, at academy level, owners / admins, audited); it has a retention limit no longer than saved
conversations (90 days); it is deleted with the member and the academy; and it is added to this review
and to `memory-notes-privacy.test.ts` before it ships. Medical staff and minors get no AI at all
(`role-rule.ts`, `minors.ts`), so nothing about them is remembered.

**Result.** No special-category data is kept as a memory note today; the one new free-text value
(academy instructions) is validated against it. This review changes no DPIA text; a future memory
feature needs its own row in the AI agent addendum (`docs/policies/dpia-ai-agent-addendum.md`) as well.
