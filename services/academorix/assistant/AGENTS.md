# assistant — agent notes

- Product tier of the AI engine (apps/academorix/docs/src/internal/adr/0007-ai-engine.md). No provider SDK here: model calls go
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
- Planner advice (`agent/functions/planner.function.ts`, ACA-1310): `planner_advise_options` is read-only, staff-only and
  offered ONLY on a planner page (`isPlannerPage`: a venue plan on screen or the `planner` section; `toolsFor` with
  `page`), so no MCP client or chat channel gets it. Who may read is the planner's answer (`planner.canPlanNow`
  `canView`); never work it out here. The planner loads the plan and runs `adviseOptions` (`planner.planAdvice`): never
  pass a figure from the model or a client. The plan on screen is a `plan` handle, never its id. An answer that calls a
  layout approved, certified or safe after advice was sent is held (`checks.ts` `layoutClaims`). No write, no approval card.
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
  to community only through `services/platform/service-kit/contracts/community.ts` (`postStory`); never write to the
  community service another way.
- "Ask about this match" (`agent/tools/video-ask.ts`, `ai.video.ask`): offered and run only for a
  US-region academy (`tenancy.academyDataRegion` = "us"; `uae`, any other registry region and unknown are refused), with
  `ai.availability` open and never for an athlete under 18 — every gate re-checked inside `run`
  before the read. The match on screen is a `fixture` handle; never pass a fixture id to the model.
- One brain behind channel adapters (ACA-2717, `channels/adapter.ts`, `channels/brain.ts`): every surface the
  Assistant answers on is a `ChannelAdapter` — in-app (`inAppAdapter`, the `/assistant/chat` socket), MCP
  (`channels/mcp-adapter.ts`, `/assistant/mcp`) and the chat channels (WhatsApp, Telegram, email, Apple: ACA-2735,
  ACA-2737 to ACA-2739 implement the same interface and run through `runChannelMessage` with `channels/ports.ts`). An
  adapter only translates shapes (`sender`, `parse`, `render`); it never imports a service, permissions, consent, a
  tool or the session (`channels/adapter.test.ts` scans the source). The brain refuses an inbound message naming a
  tenant, academy, scope, person or persona (`identityPaths`) and keeps only declared fields (`cleanInbound`); the
  person and academy come from the session or the live channel link, never the message (AGENTS.md rules 5 and 10).
  A chat channel turn runs, in order: STOP / UNLINK, the brain's checks, the link, `channelDelivery`, `ai.agent`, then
  the same `agentSession` as the app with `{ channel }` (approval cards bound to the channel and waiting for its
  button's press, residency asked for the channel, a paused question resumed only on its own channel). Typed text never
  approves. Every turn records its channel: one `assistant turn` log line (channel + outcome word only),
  `ai_drafts.channel` (31_turn_channel.up.sql) and `assistant_threads.channel`. A new surface adds an adapter here,
  never its own agent, tool list or gate.
- Writes on a person's behalf (MCP `book_session` / `cancel_booking`, the chat agent's write tools)
  live in `agent/tools/billing.ts` and take a `ConfirmedWrite` only: `consumeConfirmation`
  (`confirmations.ts`) makes one from the person's single-use token, and the write re-checks the
  tool + resolved arguments before it calls scheduling (`confirm-rule.ts`). Never add a write
  that takes a bare token or a boolean "approved". On MCP (and every channel but the in-app chat)
  the model holds the token, so it approves nothing: `consumeConfirmation` also needs a press
  recorded by `pressConfirmation` from an accepted source (`security/approval-source.ts`: in-app
  press, elicitation, channel button, push), never tool input or typed text (ACA-2754 F-AI-01).
- Confirmation tokens live on the no-eviction `strictCluster` (ACA-2893), never on the evicting
  `cluster`: a token the person was shown is never dropped before their yes. A refused token (the
  strict cluster is full) or a failed read answers `assistant_confirmation_unavailable` (503,
  retryable; MCP: a tool error with `retryable: true`); it never falls back to a fresh preview,
  and a failed read leaves the token for the retry (`confirm-store.ts` tells a missing token from
  a failed read). Never catch that error into "not confirmed".
- AI surface security (ACA-2754, `apps/academorix/docs/src/internal/security/threat-model-ai-surface.md`, `security/`): the
  threat register is `security/threats.ts` (checked by `threats.test.ts`). Every tool result passes
  `guardModelFacts` (no free text written by others, no hidden characters, pages of 50 rows); a
  turn with untrusted content (attachments, web, forwarded messages, email bodies) is offered no
  write (`toolsForSources`); a catalogue row becomes a tool only if `toolRowRefusal` is null;
  tokens, redirects, grants and tool arguments follow `security/deputy-rules.ts`; channels follow
  `security/channel-rules.ts`; limits and minimising follow `security/exfiltration-rules.ts`. New
  OAuth, MCP, channel and tool code imports these rules, never a copy, and adds its attacks to
  `security/red-team-corpus.ts` / `evals/cases/red-team.json` (`pnpm academorix test ai-red-team`, in CI).
- Generated AI tools (ACA-2721, `agent/tools/generated.ts`, `generated/tool-table.ts`, flag
  `ai.tools.generated` off): one tool per catalogue row the safety lines allow, written by `pnpm academorix gen ai-tool-table` from
  the MCP manifest, each with its output allow-list and an eval case (`evals/generated/tool-cases.json`). Off unless
  the flag AND the academy's `ai.tools.generated.on` name it; the gate (`generated-gate.ts`) is read from the session
  on every use. Never edit the table by hand; a new tool needs `pnpm academorix gen ai-tool-table --evals` and a reviewed case.
- AI surface DPIA (ACA-2752, `apps/academorix/docs/src/internal/policies/dpia-ai-surface-addendum-2026-11-29.md`, a draft: counsel reviews, the owner
  signs): one row per new surface (staff connectors, the OAuth registry, generated tools, WhatsApp, Telegram, the Apple
  messaging provider, email, the morning brief, channel transcripts), each naming what is sent, to whom, for how long and
  the control. `security/dpia-surface.test.ts` checks the text against the code. A new channel, connector scope or
  generated-tool batch gets its row (or a changed row) in that file before its flag is switched on anywhere; never mark
  the addendum signed.
- AI legal wording and consent texts (ACA-2753, `apps/academorix/docs/src/internal/policies/legal/drafts/v1.0.2-outside-assistants-and-chat-channels.md` and
  `apps/academorix/docs/src/internal/policies/ai-consent-texts.md` part D, both drafts: counsel reviews, the owner approves): the sub-processor rows for
  Meta, Telegram, the Apple messaging service provider and the inbound mail provider, the DPA and Terms lines for outside
  assistants and staff connections, and one consent text per channel. `security/legal-wording.test.ts` keeps them drafts
  and ties them to the code. A new channel gets its consent text and its provider row there before its flag is switched
  on anywhere; never mark them approved, and never add a legal version without declaring it `material: true|false`
  (`FAMILY_CONSENT_VERSION` and the academy re-acceptance follow the newest material version only, ACA-3953).
- AI data residency (ACA-2747, `residency.ts`, threat RS): `aiResidencyVerdict` is the ONE decision for every AI
  call. It lives in `services/platform/ai/src/modules/ai/functions/residency-rule.ts` (re-exported by `residency.ts`; never copy it here),
  because the engine also asks it on every model call made for an academy (`platform/ai/residency-gate.ts` in
  `admit`, the provider fallback and `ai.generatePlatform` with `tenantId`; CTO ruling D3, 29 Nov), so a product
  outside this service is covered too. The assistant still asks it first, with what only it knows (channels, MCP,
  children). The rule: the academy's region is a registry id (unknown or unreadable = refused, nothing sent), the region is open
  and the serving cell is that region (storage in the academy's region), our own model runs only on an approved
  route (`LEGAL_AI_ROUTES` ∩ the region's processor policy; never a copy of either), a channel message passes only
  through a provider on the processor register at a confirmed place that the academy recorded
  (`assistant_channel_providers`; a changed provider or place pauses the channel), and a child's data needs the
  academy's switch and the guardian's AI consent. Callers use `policy/residency-api.ts`: `assertAiResidency` (chat
  turns, `chat.ts`, `run.ts`, `match-reports.ts`), `residencyRefusal` (every chat-agent tool call via
  `TurnDeps.residency`, every MCP message, story captions, `workflows/runner.ts` (skip `residency`),
  `workflows/term-reports.ts`). A new AI entry point, channel adapter or brief calls one of them (a channel passes `{ channel }`); a
  new channel's provider joins `processors.ts` before its channel can be recorded. The admin's "where AI data goes"
  view and the provider records are behind `ai.policies` (off everywhere); the check itself never is. Its console
  card is ACA-2744 (CTO ruling D1: drawn on a board first, then built on `useAiDataFlow`).
- The academy's AI policy (ACA-2744, `policy/api.ts`, `policy/store.ts`, `policy/rules.ts`, `ai.policies`, off in
  production): channels (MCP, WhatsApp, Telegram, email, Apple), the roles that may connect, generated tools by role,
  the approval mode (ACA-2723's words), the morning brief and transcript days (7 to 90). An organization's ceiling
  (`assistant_ai_policy_ceilings`, global, code-enforced: `org:manage_ai_policy` through `policy/org-guard.ts`) bounds
  every academy; a save above it is refused, never trimmed. Read it on the server on every call through
  `policy/store.ts` (never cache it, never take a role or tenant from a client); while the flag is off nothing
  narrows. Every change needs `requireFreshSecondFactor` and the loaded version, and is audited as words, tool names
  and numbers. The policy and its ceiling are never a tool (`ai_control`). The console page and the "where AI data
  goes" card wait for their board; hooks: `useAiPolicy`, `useSetAiPolicy`, `useAiPolicyCeiling`,
  `useSetAiPolicyCeiling`, `useAiDataFlow`.
- Channel consent, STOP and erasure (ACA-2755, `consent-channels-rule.ts` / `consent-channels.ts`, threat CN): a person
  has a switch per channel (WhatsApp, Telegram, email, Apple) and one for the morning brief, per academy; each change is
  a row of `assistant_channel_consents` (append-only, the latest row is the answer, no row is no). A yes only from the
  person's own `PUT /assistant/ai/channel-consents/:channel` under the academy's ceiling (`ai.availability` and the
  channel's flag `ai.channels.*` / `ai.morningBrief`, all off in production) — never from typed text, a tool or the
  model; a no, STOP and unlink are never refused. Every channel adapter calls `applyChannelControl` on each inbound
  message first (exact STOP / UNLINK in en / ar / ru, applied in every academy the sender is linked to, one reply) and
  `channelDelivery` / `assertChannelDelivery` before anything reaches the agent or goes out (the gate, children through
  `childrenForChannel`, then residency); the brief passes `{ brief: true }`. Links live in `assistant_channel_links`
  (sender id only as SHA-256 + a four-character hint). Channel transcripts are threads with a `channel`, purged at 90
  days at most (`channelTranscriptCutoff`). Links, consents and connector grants go with the account
  (`member-erasure.ts`), the leaver (`onGrantRevoked`) and the academy (tenant erasure).
- Channel account linking (ACA-2718, `channels/link-rule.ts` / `channels/link.ts`, threats CS, TI, CN): the brain's
  ports for chat channels are `channelLinkPorts()` (adapters call `runChannelMessage(adapter, raw, channelLinkPorts())`).
  An unknown sender gets one fixed reply: a sign-in link `auth.<apex>/link/chat#r=<token>` and "type the 6-digit code
  back here". The signed-in member opens it (`POST /assistant/channel-links/requests/view`), the academy is the
  session's (switched with `useSwitchTenant`, never a field), WhatsApp needs the member's VERIFIED phone (hashes
  compared), and `.../requests/confirm` shows the code; the right code typed back in that chat links it for 90 days.
  Pending links and step-ups are in the cache only (`linkRequests`, `linkTokens`, `linkOwners`, `stepUpRequests`:
  hashes, never a token, code or number). `assistant_channel_routes` (global by design, 32_channel_link_routes.up.sql)
  says which academy a sender's one live link is in; the link row there, under RLS, is the truth. A link idle for 12
  hours waits for a step-up link; a write waits for a step-up (fresh second factor,
  `POST /assistant/channel-links/step-up/confirm`) in the last ten minutes; a channel turn runs on identity's read-only
  `ai.channel.linked_member` AuthData and only an approved, stepped-up press gets `ai.channel.approved_write`: identity
  issues it only for a one-use grant the brain makes for that press (`channels/write-grant.ts`: academy, person, link
  and pressed confirmation, one minute, taken atomically by `redeemChannelWriteGrant`, which re-checks the link, the
  step-up and the press), and marks it `aiChannelWrite` (channel + link; the audit actor says `via: assistant_<channel>`).
  A job, subscriber or public handler asking without a live grant gets nothing. Connected
  apps: `GET /assistant/channel-links`, `DELETE /assistant/channel-links/:id` (unlinks the channel),
  `POST /assistant/channel-links/move-here/:channel` (to the session's academy; the link keeps its 90 days). The number
  is never logged, audited (ids only), sent to analytics or notified (`channels/link-scan.test.ts`). Routes go with
  their link (unlink, revoke, STOP's UNLINK, leaver, account and academy erasure, the 30-day purge: `pruneRoutes`).
- Telegram (ACA-2737, `channels/telegram-rule.ts` pure / `channels/telegram.ts` Encore, `ai.channels.telegram`, off in
  production): `POST /assistant/channels/telegram/webhook` is public and answers 401 unless the
  `X-Telegram-Bot-Api-Secret-Token` header matches `secret("TelegramAssistantWebhookSecret")` (constant time,
  `secretTokenMatches`; unset = every request refused). Then: a text message or a key press in the person's own private
  chat only (no group, channel, bot or edit; no file is ever downloaded), a message only while fresh (five minutes) and
  every update once (`update_id` in the cache `assistant/telegram-update`, ten minutes; a store that can't record it
  processes nothing), then `runChannelMessage(telegramAdapter, update, channelLinkPorts())`: the sender is the Telegram
  user id (never a name, username or phone), a forwarded message is untrusted (no write), `/start <payload>` carries its
  payload. Replies are plain text through the Bot API (`secret("TelegramAssistantBotToken")`, read only through
  `readAppSecret()`, value set by the owner, ACA-2759; unset = nothing is processed); the agent's answer goes through
  the channel kit after `heldReasons`, its own reply keys left off until a pressed one maps back to the stored answer.
  Approvals are the ACA-2724 controls as an inline keyboard: the brain draws them for the person's own paused question
  (`LinkedCaller.controls`, `channels/ports.ts` `linkedControls`), and a key press (`InboundPress`, callback data shaped
  like a control id only) is peeked (reads only), held for a step-up when it is Approve, redeemed once as the linked
  person, then resumes the question with the server's token (Approve in the write session, Change / Cancel as a
  decline). Typed text never approves. Never log a Telegram user id, chat id, text, token or Bot API URL. Telegram joins
  `BRIEF_SENDABLE_CHANNELS` only after the test track passes this adapter.
- Email (ACA-2738, `channels/email-rule.ts` pure / `channels/email.ts` Encore, `ai.channels.email`, off in production):
  inbound arrives through SES Mail Manager in the configured self-host region only (ACA-3137, CTO ruling 2 Dec; the
  SES receipt rule / SNS hand-over is removed). Mail Manager's traffic policy admits `email.assistantInbound.address`
  only and its rule set's one action writes the raw message, after its SPF + DKIM PASS, to the private SSE-KMS bucket
  `email.assistantInbound.bucket` under `email.assistantInbound.prefix` (lib/env-config.ts, any "" = off;
  infra/selfhost/src/mail-ingress.ts). The cron `assistant-email-inbound` (every minute) runs
  `POST /internal/assistant/channels/email/poll` (`pollAssistantEmail`, internal, sensitive): it lists the prefix
  (`channels/mail-store.ts`, SigV4 with the instance role, in the ACTIVE self-host region: service-kit `activeSelfHostRegion` from `ACADEMORIX_SELFHOST_REGION`, `AWS_REGION` only as a check that must agree, ACA-3982; unset, unknown or disagreeing = off), reads each object once and deletes it
  after its parse, whatever the outcome (1-day lifecycle as the backstop). Mail Manager gives SPF + DKIM only and no
  DMARC pass result, so **DMARC is computed in the app** (ACA-3137, CTO ruling 3 Dec; `channels/dmarc.ts`
  `evaluateDmarc`, wired by `EmailInboundDeps.dmarcLookup` = `dnsTxtLookup`): pass = (SPF PASS and the MAIL FROM
  domain aligned) or (DKIM PASS and EVERY DKIM-Signature d= aligned) with the From domain, per the `_dmarc` TXT record
  (organisational-domain fallback, `sp` for a subdomain, `aspf` / `adkim` relaxed or strict). The MAIL FROM domain is the
  Return-Path only when it is the one, first header line (the receiving MTA's). No record, several records, a DNS
  error or a lookup over 3 s: never answered (fail closed). The public-suffix rules are vendored in `dmarc.ts` (no
  new dependency). **Attachments: not processed** — the scan rule, no paid add-on: an attachment is counted and its
  bytes are never decoded, opened, stored, logged or handed on (`walk`), so the virus verdict is `NOT_PROCESSED`
  (`ATTACHMENTS_NOT_PROCESSED`) and satisfies the gate's scan requirement. Per email: addressed to the assistant, SPF +
  DKIM + DMARC PASS (DMARC ties the passing domain to
  the From address the link is checked against) and no failed spam / virus scan, else never answered (no backscatter);
  exactly one From address, not the assistant's own and not a machine (Auto-Submitted, Precedence, list headers, a
  report, mailer-daemon / no-reply); fresh (five minutes since stored) and once (the object id in `assistant/email-inbound`, two
  hours); then `runChannelMessage(emailAdapter, …)` with the linking ports, and one reply email through the brand kit
  ("assistant-answer", notifications `sendTransactionalEmail`, Reply-To the assistant's address). The MIME is read
  here without a library: the text/plain part (else HTML as text), attachments and attached emails counted and never
  decoded (the reply says they weren't read). Only the person's own words reach the model: the body cut at the first
  quoted reply, without `>` lines or the signature, the subject only when the body is empty; quoted text from others
  never reaches it. The adapter only ever hands the brain a question: a reply email never approves.
  **Email is strict (ACA-2738, CTO ruling 4, 30 Nov): email never gets write tools, whatever DMARC says.** Every email
  body is untrusted: the adapter marks every question `email_body` (a forward `inbound_forwarded` too), and the server
  marks every email turn again (`security/turn-sources.ts` `READ_ONLY_CHANNELS`, `chatTurnSources({ channel })`), so
  the agent is offered no write tool and a write the model forces is refused as a tool it was not offered. The linked
  person on email is read-only (`emailReadOnlyCaller`: no write session, no press, no approval controls), and identity
  never gets a write session for an email grant (`channels/write-grant-rule.ts` `redeemVerdict`). Approvals happen in
  the app only: an approval part is the "approve it in the app" line and the email's button only opens the console;
  no email carries the ACA-2724 controls (`issueControls` answers in-app for email). A signed link already sent can
  only open the app: `/assistant/approvals/link/view` answers the in-app line and reads no set, and
  `/assistant/approvals/link/press` and `redeemControl` refuse an email press server-side before anything is read,
  taken, pressed, dropped or published (`approvalSourceForPress("email", …)` is `channel_text`). A decision published
  for email resumes nothing (`handleEmailDecision` answers `refused`, sends nothing). `assistant/email-reply` is no
  longer written. Never log an address, subject, body or message id. Tests: `channels/email-rule.test.ts`,
  `security/turn-sources.test.ts`, `agent/turn.test.ts`, `approvals/redeem.test.ts`, `approvals/control-rule.test.ts`,
  `channels/write-grant-rule.test.ts`.
  Email is not in `BRIEF_SENDABLE_CHANNELS` because of this adapter: the brief's email is the member's own sign-in
  address through notifications (ACA-2736).
- Apple Messages for Business (ACA-2739, `channels/apple-rule.ts` pure / `channels/apple.ts` Encore,
  `ai.channels.apple`, off in every environment): through an Apple-approved messaging service provider (MSP) only,
  never an unofficial iMessage relay. The MSP is not chosen (owner step ACA-2757), so the channel runs against a fake
  provider only (tests, previews; `fakeAppleProvider`, `setAppleForTests`); elsewhere the webhook processes nothing.
  `POST /assistant/channels/apple/webhook` is public and answers 401 unless the MSP's HMAC-SHA256 of the raw body
  (`X-Msp-Signature: sha256=<hex>`, scheme TO CONFIRM with the MSP) verifies under
  `secret("AppleMessagesWebhookSecret")` (constant time, `verifyHmacSha256`; unset = every request refused). Then: a
  text message or a one-item list-picker reply only (no typing indicator, close or receipt; an attachment is counted,
  never fetched), a message only while fresh (five minutes) and every message once (the MSP id in the cache
  `assistant/apple-message`, ten minutes; a store that can't record it processes nothing), then
  `runChannelMessage(appleAdapter, event, channelLinkPorts())`: the sender is Apple's opaque id (`sourceId`), never a
  phone number, Apple ID or name; Apple's `intent` / `group` are never read (anyone can write them into a "Message
  us" link). Apple lets a business answer only in a conversation the person started: the provider port has no send
  call of its own and replies only to the conversation of the message being handled, so there is no proactive
  message, reminder or morning brief on Apple (`BRIEF_CHANNELS` keeps it out). The agent's answer goes through the
  channel kit after `heldReasons`, its own list picker drawn as text lines until a picked row maps back to the stored
  answer. Approvals are the ACA-2724 controls as a list picker (one section: Approve, Change, Cancel, each item's
  identifier a single-use id); a pick (`interactiveData`, identifier shaped like a control id only; the reply's text
  is never read) is peeked, held for a step-up when it is Approve, redeemed once as the linked person, then resumes
  the question with the server's token. Typed text never approves. Never log an opaque id, text, MSP id or signature.
- Channel send costs (ACA-2751, `channels/send-rule.ts` pure, `channels/metering.ts` `recordChannelSend`): once the
  brain has read the sender's live link, the reply it hands back carries `recordSend`, which `channels/ports.ts`
  `linkedCaller` binds to the linked person's AuthData from the link record (`resolveLinkedSender`). The Telegram,
  Apple and email webhooks call it through `meterReply` after their own send, with the messages that actually went
  out and an id they already saw once (`tg:<update_id>`, `apple:<message id>`, `assistant-email:<stored object id>`),
  so `ai.recordChannelCost` prices it from `CHANNEL_PRICES` (email = SES; Telegram and Apple 0) once per inbound
  message. Never bill from the message: no field, header or text in it may name who pays, and an adapter never calls
  `recordChannelSend` itself (`metering-wiring.test.ts`). A reply to a sender with no live link (the linking reply,
  STOP, a message refused before the link is read) records nothing. Best effort: a failure is logged as a code and
  never stops the reply.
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
- Morning brief (`brief/`, ACA-2736, `ai.morningBrief`, off in production): opt-in per member at a quarter hour
  they choose in their own time zone (`assistant_brief_schedules`); the runner (`brief/runner.ts`, every 15
  minutes) claims one `assistant_brief_runs` row per member and local date and reads as the member
  (`identity.memberAuthData`, purpose `ai.brief.morning`; never write with it). Facts by role, each read as the
  member and left out when they can't read it; `briefFacts` rebuilds them from an allow-list and `briefChildren`
  names only children with a current AI yes. Never add a fact that is not a count, a local time or a consented
  first name. The push never names anyone; every brief ends with its own opt-out link (`/ai/brief/stop`, the
  token's SHA-256 on the member's run row). In-app and email only (CTO 30 Nov, the ACA-2736 split):
  `BRIEF_SENDABLE_CHANNELS` is `["email"]`, and WhatsApp (ACA-2735) and Telegram (ACA-2737) join it only after
  their adapter passes the test track; until then they can't be chosen, linked or not. The settings offer a
  channel only with its ceiling on, a live, verified link from the ACA-2718 linking flow and the member's yes for
  it (`readyChannels`). The email goes to the member's own sign-in address through notifications. When WhatsApp
  opens, it goes only as the approved Utility template outside the window, its one variable the date
  (`briefWhatsAppPlan`). Never send it on Apple Messages. The switch is the member's `morning_brief` consent
  (ACA-2755, `recordOwnBriefConsent`): on records a yes after `mayGrant`, off and the opt-out link a no; the
  runner sends nothing without a current yes. Email goes only through `channelDelivery` with `brief: true` and
  the children the text names (live, verified email link; no child withheld). Never send a brief on any channel
  around that gate.
- Outside assistants (`connectors.ts`, `ai.connectors.consent`, on from launch): with the flag on the session
  MCP endpoint (`mcp/legacy.ts`, `POST /assistant/mcp`) needs the connector token of a
  live, unexpired, unrevoked grant (`assistant_connector_grants`) whose scopes cover the tool. Paying is
  never a scope. The token is shown once and stored only as its SHA-256; never log, audit or return it again.
- The pasted token is retired where OAuth is on (ACA-2726, `connectors/retirement.ts`; `ai.oauth` on for the
  academy in an environment that serves the authorization server, so never production before the switch-on):
  `POST /assistant/connectors/grants` mints nothing (`assistant_connector_token_retired`), the consent answer
  says `pastedTokenRetired`, and `/assistant/mcp` takes a token minted before only through its live grant, never
  the session alone, whatever `ai.connectors.consent` says. Never add a way back. Delete `mcp/legacy.ts`, the
  header, the grant endpoints and `assistant_connector_grants` 90 days after the production `ai.oauth` switch-on
  (the last pasted grant has expired by then). The phone sheet (`apps/academorix/mobile/src/app/ai/connect.tsx`) is the OAuth
  consent screen; Connected apps lists OAuth grants, pasted-token grants and the linked chat channels (ACA-2755,
  `useAiChannelConsents`) together, each with Revoke or Unlink (`useUnlinkAiChannel`, never refused).
- Connect buttons (ACA-2748, `connectors/connect-options.ts`, `GET /assistant/ai/connect-options`,
  `useAiConnectOptions`; the hosts and their links are `@academorix/domain` `ai-connect-hosts.ts`): Claude, ChatGPT,
  Cursor and Codex, each opening its own setup or copying the MCP address, plus Copy address. The server answers
  them for the caller in the session's academy only when every gate says yes (this environment serves the MCP and
  OAuth servers, `ai.oauth`, `ai.mcp.server`, the academy's AI policy for MCP and the caller's roles, at least one
  area scope offered now); otherwise none and why. A failed read hides them. A button carries only the MCP address
  (OAuth, never a key, token, code, academy or person) and decides nothing: the consent, the grant and every call
  check again. Never add a host or a link outside `ai-connect-hosts.ts`. The console and phone buttons wait for
  their board. Its tests: `ai-connect-hosts.test.ts` (domain) and `connectors/connect-options.test.ts`.
- WhatsApp and Telegram connect buttons (ACA-2748, app → chat → app; rules `channels/chat-start-rule.ts`, I/O in
  `channels/link.ts`, cache in `channels/link-pending.ts`): `aiConnectOptions.chats` lists the chats the person may
  start here (this environment has the assistant's bot or number, `lib/env-config.ts`
  `telegram.assistantBotUsername` / `whatsapp.assistantNumber`, "" until the owner sets them, ACA-2758 / ACA-2759;
  the academy's AI and `ai.channels.<channel>` on; `mayGrant`; the academy's AI policy), WhatsApp as `verify_phone`
  until the member's phone is verified. `POST /assistant/channel-links/starts` (`useStartChannelLink`) answers the
  deeplink (`https://t.me/<bot>?start=lk_<code>`, `https://wa.me/<number>?text=…lk_<code>`); the chat that sends a
  live code first claims it (`startReply`, caught in the brain's control port before the link or the model reads
  the message; WhatsApp only from the verified phone bound at the start); `GET …/starts/:channel`
  (`useChannelLinkStart`) shows the claiming chat's •••hint; `POST …/starts/:channel/confirm`
  (`useConfirmChannelLinkStart`) links it through the same `completeLink` as ACA-2718. The code is 32 random bytes,
  kept as its SHA-256, ten minutes, claimed once and confirmed once; a new start replaces the old; account erasure
  drops it. The code alone links nothing. Never put a code in a log, an audit or a notification. Tests:
  `channels/chat-start-rule.test.ts` (pure), `channels/chat-start.test.ts` (Encore), `channels/link-scan.test.ts`.
- The MCP server (`mcp/`, ACA-2725, `ai.mcp.server`, off in production and in code there: `MCP_SERVER_ON`):
  `mcp.<apex>/mcp` and `<api>/mcp`, streamable HTTP (2025-06-18, and 2025-11-25 when a client asks), OAuth
  bearer tokens only. `mcp/endpoint.ts` publishes RFC 9728 metadata and the `WWW-Authenticate` challenge,
  asks identity's `oauthIntrospect` for exactly the resource the request arrived at, and builds the session
  from the grant alone: never read an academy, scope or person from a header (no `X-Tenant-Hint`), an
  argument or a parameter, and never send the client's token anywhere but the introspection. Tools are the
  hand-written billing tools (`mcp/billing-tools.ts`) and the chat agent's own tools (`mcp/agent-tools.ts`
  adapts `toolsFor`; never copy a chat tool), listed by four layers (`mcp/catalogue.ts`: the grant's scope,
  the person's grants, their AI permissions, the academy's `ai.academy.tools`); a chat tool needs a connector
  scope in `MCP_AGENT_TOOL_SCOPE` and must not be in `MCP_NEVER_TOOLS` (message sends, in-app-only tools).
  Writes park in the shared confirmations and run only after the person's press, as the billing writes do.
  Record ids never reach the client: records go out as sealed handles (`mcp/handles.ts`). Prompts and
  instructions are `mcp/prompts.ts`. Every call is audited (`assistant.mcp_tool_called` /
  `assistant.mcp_tool_refused`: tool and grant only).
- MCP Apps cards (`mcp/apps/`, ACA-2727, `ai.mcp.apps`, off in production): the bundles are built by the
  console (`apps/academorix/console/src/styles/mcp-apps`, `scripts/mcp-apps.mjs`), never here; regenerate
  `mcp/apps/generated/bundles.ts` with `pnpm --filter @academorix/console mcp-apps:gen` after changing a card, its
  words (`ai.mcpCard.*`) or `@academorix/domain` `ai-mcp-cards.ts` (the console's lint runs `--check`). A card
  model is built from the tool's own result only (`mcpCardFor`) and attached only when `cardDataWithin` holds
  and `recordIdsIn` finds nothing; never put a value in it the result doesn't hold, never a record id or a
  handle, and never give the approval preview a control or a tool the card could call (`visibility: ["model"]`).
  The bundle's policy stays hash-only with `connect-src 'none'`; a card never fetches or links out.
- Connector grants v2 (ACA-2716, `connectors.ts`, `connectors/`, `@academorix/domain`
  `ai-connector-scopes.ts`): the area scopes are the only scopes a new grant or an OAuth grant may hold;
  the two v1 billing scopes stay valid on guardians' earlier grants (they count as `family.read` /
  `family.book`) and are never an OAuth scope. Effective access is the overlap of four layers read on
  the server on every use (`connectors/layers.ts`), never cached and never recomputed by a client; a
  layer that can't be read counts as off. Staff scopes need `ai.connectors.staff` AND the academy
  owner's switch (`connectors/staff-switch.ts`, owner-only, audited); a `staff` grant stops whole when
  either goes off, a `family` grant never turns into staff access. A grant is for one academy, the
  session's (`grantAcademyMatches` on every use and revoke). A new scope is added in
  `ai-connector-scopes.ts` (and the migration's scope check) first, never carries a never-word, and gets
  its DPIA row before any flag turns it on.
- Limits, quotas and kill switches (ACA-2746, `policy/limits-rule.ts` pure, `limits.ts` I/O; no flag, always on):
  every call an outside party drives is counted per UTC minute and day against its grant or link (60 / 2,000, the
  academy's `ai.limits.perMinute` / `ai.limits.perDay` may only lower them), its academy (600 / 20,000) and its client
  (3,000 / 100,000 across academies) with `takeAiCall` (one atomic increment per counter; a refused call is given
  back; counters that can't be read refuse). The five kill switches are read on every request, never cached, and the
  first one off answers its fixed words (`AI_KILL_MESSAGE`): platform `ai.engine`, the academy's switch, the
  channel's `ai.channels.<channel>`, the grant or link, the operator's block list (`aiClientBlocked`, fails closed).
  MCP counts each tools/call on both endpoints (`mcp/legacy.ts` and the OAuth server `mcp/server.ts`;
  `mcpLimitSubject`: the connector grant, else the OAuth grant, else the person's session) and answers
  `MCP_RATE_LIMITED` / `MCP_CLIENT_BLOCKED` (`mcp/protocol.ts`, data `retryAfter`); `channelDelivery` counts every message but a
  `reply`. A new outside entry point (a channel adapter, the MCP module, the brief) calls `takeAiLimit` and
  `aiClientBlocked` or goes through `channelDelivery`, never a copy of the numbers. The block list is written only
  through `policy/client-blocks.ts` (Ops > AI > Assistant apps: `platform_config`, a fresh second factor, a reason).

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
| Chat agent answers (protocol v2) | `ai_drafts` (`capability = 'assistant.chat'`) | personal | as drafts above: the asker only, empty when held, 90 days; the page's record kind + id as subject; `channel` names the surface only (in_app · mcp · whatsapp · telegram · email · apple, ACA-2717), never a sender id, number or address |
| MCP sealed handles (ACA-2725): record kind, id, label (a consented child's first name, a team or session title, an invoice number) and the chat's server-only facts behind each `h_…` handle an outside assistant was shown | cache `assistant/mcp-handle/:tenant/:grant/:handle` (`mcp/handles.ts`) | personal | resolvable only by the same OAuth grant in the same academy; one hour, then gone; never returned (the client sees the handle only); never special-category (only what an allow-listed chat tool already returned) |
| MCP tool audit (ACA-2725) | audit log `assistant.mcp_tool_called` / `assistant.mcp_tool_refused` | internal | the tool name, its kind or the refusal code, the grant id and client id; never an argument, a result or a token |
| Pending write confirmations (MCP billing tools, spec 058 E.42; the chat agent's approval card): channel, tool, canonical arguments, the resolved write (record ids), chat question + tool call ids, token | cache `assistant/confirm` on the no-eviction `strictCluster` (`confirmations.ts`) | internal | the caller's own, single-use (taken atomically), 15 minutes; reads reuse the `billingFacts` allow-list; writes run through scheduling's endpoints as the person only with a `ConfirmedWrite`, re-checked inside the write (`assertConfirmed`); MCP writes need the booking's child's AI consent on every call and answer only id / status / cancel time; audited `assistant.tool_executed` with tool, channel and record ids only |
| Approval controls in chat apps (ACA-2724, `approvals/`): per previewed write, the SHA-256 of each control id (Approve, Change, Cancel), of the confirmation token and of the channel + sender id; the paused question and tool call ids; the tool name; the language; while open, the preview (the approval card's title, at most 8 lines, the amount in minor units) | `assistant_approval_sets` (migration 29, RLS ENABLE + FORCE) | personal | the member it was sent to only (another member or academy: the one fixed "expired or used" line); never the ids, the token, the phone number or address in plain; a preview with a contact detail or a special-category term is never sent and never stored (approve in the app); single use (the first press takes the set and clears the preview); the hourly sweep clears expired previews and deletes rows 30 days after expiry; erased with the member and the academy; audited `assistant.approval_approved` / `_changed` / `_cancelled` / `_refused` with the set id, tool, channel and outcome or reason only; `assistant-approval-decided` carries ids only; the email link key is `secret("AssistantApprovalLinkKey")` (a name only) |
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
| Help corpus | `generated/help-corpus.ts` (code) | public | public in-product help text and Help Centre articles (`apps/academorix/docs/src/content/docs`) only; no academy data |
| Help Centre Assistant (ACA-2732, `docs-help.ts`, `ai.publicHelp` + `ai.publicHelp.docs`, the latter off everywhere): the visitor's question; the per-article corpus `generated/docs-help-corpus.ts` | memory only; the rate-limit counter `publicHelpCounter` (bucket `docs-help`, a hash of the address, the hour); metering counts in `ai_platform_usage` (public bucket, `public.help.docs`) | personal (the question) / public (the corpus) | no sign-in, no academy, no record, no tool; the model gets the few matching public articles only (`assistant: false` never, in any language); health / safeguarding words, email addresses and phone numbers answered locally with no model call; an answer that cites none of the pages it was given is never shown; nothing is stored |
| Public AI Turnstile check (ACA-2952, `public-turnstile.ts`, `ai.publicHelp.turnstile`, off everywhere): the single-use widget token on `POST /assistant/public/help` and `/assistant/public/docs-help` | memory only: sent once to Cloudflare siteverify with `TurnstileSecretKey`, and the visitor's address only when our own Worker vouched for it (edge proof) | personal in transit (the address; the browser signals Cloudflare's widget reads on our page) | never stored, logged or returned (the log keeps at most five of Cloudflare's error codes); fail closed while on; keys by name only, "unset" read as missing; switching it on waits for the Cloudflare row in the processor register and the DPIA addendum (Cloudflare-first rule 4) |
| Web questions (`ai.webSearch`, on in staging; production waits for the owner's signature on the AI addendum): the question text, sent alone to the model and the Claude API's web search / fetch (operator's domains only) | memory only; the answer in `ai_drafts` (`assistant.web`, no subject) | personal | no page record, no history, no tool (no record reader, write, ask or blocks): `agent/web-turn.ts` + the engine's `checkWebCall`; health / safeguarding questions answered locally, never searched; never kept in a saved conversation |
| Coach Studio board facts (`ai.studio.agent`, off; staff only): board title, team name, mode, last update | memory only (the `my_boards` tool result); a `studio_proposal` block (board id + title, the instruction) is kept with a saved conversation's answer while `ai.threads` is on | internal | read from studio as the coach (Studio's own read rules); never tokens, notes or players; a title with health / safeguarding words is left out; the instruction is ≤ 500 characters and passes `specialTerms`; the assistant never calls the proposal endpoint |
| "Ask about this match" facts (`ai.video.ask`, off; staff only; US-region academies only): event kinds, times, clip ranges, sides, players by first name (AI-consented, confirmed, video-consented athletes), shirt number and per-player stats with confidence for those named players only | memory only (the `video_match_events` tool result); the answer in `ai_drafts` as any chat answer | personal | read from video-analysis as the coach (the fixture's team only); a child without AI consent is "a player of ours" and counted, never named or numbered; an unconfirmed track is "a player of ours" and an opponent "an opponent", both with no shirt number and no stats (video-analysis returns no number or metrics for them either); never a frame, image, position history or record id (the match is a handle); refused before the read unless the flag, the `us` data region, the platform/ai gate and the minors rule all hold |
| Web answer fingerprints (sha-256 of the text, never the text) | cache `assistant/web-answers/:tenant/:user` | internal | the person's own key, 24 hours, at most 20; used only to drop a web answer from a later question's client-kept history |
| AI permissions (`ai.permissions`, on from launch): preset (read_only / ask_first / custom) and Custom switches (permission ids → on / off) | settings service, user scope `ai.permissions` (`permissions.ts`, written as the caller) | internal | the member only; read on every use; changes audited `assistant.permissions_changed` with the preset, counts and the ids switched off (never free text) |
| Academy AI ceiling (`ai.permissions`): feature switches (chat, family billing, Studio, briefs, web search, UI tools, guides) | settings service, tenant scope `ai.academy.features` | internal | owners / admins write (`settings.tenant.edit`, re-checked by settings); audited `assistant.academy_features_changed` (feature, before, after) |
| Academy assistant instructions (ACA-2711, no flag; empty by default = no change): one house-style text (at most 1 000 characters, 20 lines) the academy's owners / admins write | settings service, tenant scope `ai.academy.instructions` (`settings.ts`, `academy-instructions-rule.ts`) | internal | written only through the Settings Service's own write (`settings.tenant.edit`; versioned; audited `setting.changed` with the before / after text); the validator refuses special-category words (`specialTerms`, EN / AR / RU), email addresses, phone numbers and record ids, so it can't hold a note about a person; read per turn on the server as the session's academy (`academyInstructionsFor`), a refused or unreadable value reads as none (fail closed); goes into the chat agent's system text as one quoted line before the fixed safety lines, never into a web step, tool, log or event |
| Outside assistant consents (`ai.connectors.consent`, on from launch; staff grants `ai.connectors.staff`, off): member id, the app's id and display name, scopes (area scopes, or a guardian's earlier v1 billing scopes), kind (family / staff), created / expires (90 days) / last used / revoked times, SHA-256 of the connector token | `assistant_connector_grants` (`connectors.ts`, `7_connector_grants.up.sql`, `21_connector_grants_v2.up.sql`; RLS ENABLE + FORCE) | personal | the member only (anyone else, in this academy or another: `not_found`); the academy's owners see grants, uses and revokes in the audit log (`assistant.connector_granted` / `_used` / `_revoked`: grant id, app name, scopes, kind or tool name; never a token or arguments); the token is shown once and never stored; purged 30 days after expiry or revocation; erased with the member and the academy |
| Staff connector switch (`ai.connectors.staff`): on / off and when it last changed | `assistant_connector_switches` (`connectors/switch-store.ts`, `21_connector_grants_v2.up.sql`; RLS ENABLE + FORCE) | internal | no person in the row; owners / admins read it, the academy's owner alone changes it; who changed it is in the audit log only (`assistant.connectors_staff_changed`: before / after); erased with the academy |
| Saved AI guides (`ai.guides`, on from launch): title, steps (route ids, guide anchor names, label keys, one short line each), app, the curator's user id | `assistant_saved_guides` (`guides.ts`, `8_saved_guides.up.sql`; RLS ENABLE + FORCE) | internal | every member of the academy reads them, narrowed to steps they may follow; owners / admins save (`settings.tenant.edit`, after review; audited `assistant.guide_saved` with id, app, step count); anchors checked against the manifest and lines against special-category words on save; no record ids or children's names; `created_by` cleared on the member's erasure; erased with the academy |
| Platform tours (ACA-1540, move 3; no flag): the walkthroughs Ops manages for every academy and app: console section stories, mobile stories, What's new highlights and the welcome tour — slides (words in English and Arabic, one brand illustration name per slide, scene and spotlight keys, an optional call to action), audience roles, order, on / off, the operator who saved it | `assistant_platform_guides` (`guides-platform.ts`, `15_platform_guides.up.sql`; GLOBAL by design: no tenant, code-enforced) | internal | no personal data; served enabled-only to any signed-in person of an academy (`GET /assistant/guides/platform`, presentation only: the apps still check module, role and route); written only by operators holding `platform_config` with a fresh second factor and a reason (`/assistant/operator/guides/*`, tagged `operator-system`), each change in the operator trail with field names only, never the words; pictures checked against the brand illustration set (shapes, never words), spotlights against the guide map; the code catalogues are the seed (`pnpm academorix gen tours-seed`) and the fallback, a reset deletes the row |
| UI actions (`ai.uiTools`, on in staging; production waits for the owner's signature on the AI addendum): action name, resolved route id / record id + label, the app's status word | memory only (the turn's state, 15 minutes while paused) | internal | the caller only; the model sees action names, handles and status words, never page content; no audit row (a UI action changes no record) |
| Channel forms of an answer (ACA-2731, `channels/fallback.ts`): the answer's text, facts and lists as WhatsApp, Telegram, Apple Messages or email messages (children by first name only, no detail line), reply ids (`ax.b<n>`, never a record id) | memory only; handed to the channel sender | personal | built per send and never stored here; an answer whose model words carry a contact detail or a special-category term is held and the channel gets the held line; guides and message drafts never reach a channel; the email's subject and preheader never carry a name or any of the answer |
| Morning brief schedule (ACA-2736, `brief/`, `ai.morningBrief`, off in production): the member, the time they chose (minutes after local midnight), their time zone, the extra channels, the language | `assistant_brief_schedules` (migration 30, RLS ENABLE + FORCE) | personal | the member only (`GET` / `PUT /assistant/brief`; another member or academy: not theirs); deleted when they turn it off (in the settings or from any brief's opt-out link), when a run finds they left the academy, with the member and with the academy; audited `assistant.brief_opted_in` / `_changed` / `_opted_out` with the time, channels, language or source only |
| Morning brief runs: academy, member, local date, status, reason word, where it went, draft / call ids, the SHA-256 of the brief's opt-out token | `assistant_brief_runs` (migration 30, RLS ENABLE + FORCE) | internal | the idempotency record; no text (the text is the member's `ai_drafts` row and inbox entry: counts, local times and consented children's first names only; the push says only "ready"; the email subject carries no name or number); never the token; purged after 90 days; erased with the member and the academy |
| AI chat channel provider records (ACA-2747, `ai.policies`, off everywhere): channel, processor register key, the register's place when recorded, the recording member's id and time | `assistant_channel_providers` (`policy/residency-api.ts`, `17_channel_providers.up.sql`; RLS ENABLE + FORCE) | internal | owners / admins read (`settings.tenant.view` / `.edit`) and write (`settings.tenant.edit`); audited `assistant.channel_provider_recorded` / `_removed` (channel, key, place; never a message, number or person); no message content, sender id or child; erased with the academy |
| The academy's AI policy (ACA-2744, `ai.policies`, off in production): channel words, role words, generated tool names, the approval mode, the brief switch and roles, transcript days, a version, the saving member's id and time | `assistant_ai_policies` (migration 33, RLS ENABLE + FORCE) | internal | owners / admins read and write (`settings.tenant.edit`, a fresh second factor); read by the server on every call; audited `assistant.ai_policy_changed` (field, before, after); no person's data but the saver's id (cleared on member erasure); erased with the academy |
| An organization's AI ceiling (ACA-2744): the same words as upper bounds, a version, the saving member's id and time | `assistant_ai_policy_ceilings` (migration 33; GLOBAL by design, no tenant, code-enforced) | internal | read by the organization's members (`org:view`), written by owners and admins reaching every academy (`org:manage_ai_policy`, a fresh second factor); read for an academy only through tenancy's answer for the session's academy; audited `assistant.ai_policy_ceiling_changed` in every academy of the organization |
| Assistant channel switches (ACA-2755): per channel and the morning brief — yes / no, how (settings, stop_reply, unlink), who recorded it (the member's id), when, the consent text version | `assistant_channel_consents` (`consent-channels.ts`, `18_channel_consents.up.sql`; append-only, RLS ENABLE + FORCE) | personal | the member only (their own switches); a yes only from their own switch under the academy's ceiling; audit carries the channel and on / off only; erased with the account, on leaving and with the academy |
| Assistant channel links (ACA-2755, built on by ACA-2718): channel, the sender id as SHA-256 only, a four-character hint (•••4567), verified / expires (90 days) / last used / stepped up / revoked times | `assistant_channel_links` (RLS ENABLE + FORCE) | personal | the member sees their own hint (Connected apps); never the full number or address; purged 30 days after revoke or expiry; erased with the account, on leaving and with the academy |
| Channel link routes (ACA-2718): channel, sender SHA-256, academy id, link id | `assistant_channel_routes` (global by design, code-enforced; 32_channel_link_routes.up.sql) | internal | never read from a request; deleted with its link (unlink, revoke, STOP's UNLINK, leaver, account erasure, purge) and with the academy (tenant erasure) |
| Pending channel links and step-ups (ACA-2718): channel, sender SHA-256 + hint, sign-in token SHA-256, the confirming member's id and session academy, code SHA-256 over the request id, tries | cache `assistant/link-request`, `link-token`, `link-owner`, `link-step-up` (`channels/link-pending.ts`) | internal | ten minutes, single use (taken atomically); never the token, the code or the number; dropped on account erasure |
| Assistant email (ACA-2738, `channels/email*.ts`): an inbound email (sender address, subject, body, attachments) | the self-host region's mail bucket until the poll, then memory only | personal | ACA-3137: the raw message sits in the private bucket in the configured self-host region (SSE-KMS) until the next poll (at most a minute) reads it once and deletes it (1-day lifecycle backstop); in the poll the address is compared with the link (its SHA-256) and used for the one reply; only the person's own words become the question (a forward is kept, untrusted); attachments are NOT PROCESSED: counted, never decoded, opened, stored, logged or sent anywhere (the scan rule); DMARC is computed in the app from the From, Return-Path and DKIM d= domains plus a DNS TXT lookup of `_dmarc.<domain>` (only the domain is queried, never the address; the verdict word alone is kept for the one poll); nothing logged, audited or stored |
| Inbound emails seen (ACA-2738, ACA-3137): the stored object id | cache `assistant/email-inbound/:message` (`channels/email.ts`) | internal | two hours; no address, subject or text |
| Email approval reply-to (ACA-2738): retired by the strict email rule (CTO ruling 4, 30 Nov) | cache `assistant/email-reply/:tenant/:user/:turn` (declared in `cache.ts`, no longer written) | personal | nothing is written: email carries no approval controls, so no address is held for a decision; any old entry expires within 15 minutes |
| Apple Messages for Business (ACA-2739, `channels/apple*.ts`): an inbound message (Apple's opaque id for the person, text, language hint) | memory only, per request | personal | read once in the request the MSP's webhook arrives in; the opaque id is the sender looked up in the link (as its SHA-256) and the conversation the reply goes to; attachments counted, never fetched; never logged, audited or sent to analytics |
| Apple messages seen (ACA-2739): the MSP's message id | cache `assistant/apple-message/:message` (`channels/apple.ts`) | internal | ten minutes; no opaque id, conversation or text |
| Channel transcripts (ACA-2755): a saved conversation held on a chat channel | `assistant_threads.channel` + `assistant_messages` | personal | the member only; 90 days at most whatever the working-copy window (`thread-retention.ts`); erased with the account and the academy |
| Outside assistant app block list (ACA-2746): the app's client id (a connector id or an OAuth client id), the operator's reason and user id, the time | `assistant_ai_client_blocks` (`policy/client-blocks.ts`, `24_ai_client_blocks.up.sql`; GLOBAL by design, code-enforced) | internal | no academy or member data; every operator reads, `platform_config` writes with a fresh second factor and a reason; each change in the operator trail (client id and reason); read on every MCP message; unblocking deletes the row |
| AI call counters (ACA-2746): counts per grant or link, academy and client per UTC minute and day | cache `assistant/ai-limit-m/…` (3 minutes), `assistant/ai-limit-d/…` (25 hours) (`limits.ts`) | internal | numbers only; the key holds a hash of the subject (never a grant, link or client id, never a person); the academy's lower policy is the tenant settings `ai.limits.perMinute` / `ai.limits.perDay` |
| Generated AI tools (`ai.tools.generated`, off; ACA-2721): the tool table (catalogue keys, descriptions, input schemas, output allow-lists) and the tool names each academy switched on | `generated/tool-table.ts` (code); settings service, tenant scope `ai.tools.generated.on` | internal | no personal data in either; a tool's answer is cut to its output allow-list (no name, contact, free text, special / secret / personal field, link or picture), passes `guardModelFacts`, lives in memory only and is never stored; a child is only counted; owners / admins switch tools on (`settings.tenant.edit`, re-checked by settings) |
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
feature needs its own row in the AI agent addendum (`apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md`) as well.
