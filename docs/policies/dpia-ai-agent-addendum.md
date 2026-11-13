# AI privacy assessment: addendum for the AI agent (DRAFT)

Status: **draft for the launch session. Not signed. Nothing in it is switched on in production.**

The signed AI privacy assessment covers AI drafts only: the ✨ cards (`POST /assistant/run`), the
single-answer console chat (protocol v1), Studio AI proposals and the MCP billing tools. The code
cites its controls as C5 and C7 to C12. This addendum covers what was built or planned after it on
`backlog/ai-phase0`. The launch session reviews each row in section 3, settles the open items in
section 5, and the owner signs section 7. **No flag in section 3 turns on in production before that
signature.**

Sources: `docs/plans/ai-full-scope-2026-11-11.md`, `docs/plans/ai-assistant-phases-2026-11-11.md`,
`docs/AI.md`, the code under `services/insights/assistant` and `services/platform/ai`, and the PII
tables in the root `AGENTS.md` and in each service's `AGENTS.md`.

How to read the "State" words: **built** means committed on `backlog/ai-phase0` with the flag off in
production. **Planned** means designed in the phases plan, with no code yet. **Proposed** marks a
control this addendum recommends; it is not in the code yet.

## 1. A change since the signed assessment: provider and location

The signed assessment records Amazon Bedrock in the EU as the only provider (C12). On 2026-11-11 the
owner chose the **Claude API (Anthropic) with inference in the United States**. Academorix is
UAE-based, and the US is the accepted location outside the UAE.

- In the code: `inference_geo` is "us" (`services/platform/ai/inference-geo.ts`). Only the value
  "global" changes it. Bedrock is behind the operator flag `ai.provider.bedrock` (off). An academy
  stored as "bedrock" runs on the Claude API (`provider-policy.ts`).
- The AI notice an owner accepts before turning AI on is version `2026-11-11.3` ("the Claude API in
  the United States"). The public AI page (`apps/web/lib/marketing/content/docs/ai.ts`) says the
  same.
- No training on customer data (Anthropic's commercial terms).
- **Open:** Anthropic's retention period for API inputs and outputs. Ask for zero data retention.
  Then write the period that applies into the privacy policy (`docs/AI.md` §2.8 and §7.1 item 7).

## 2. Controls every row relies on (already in the code)

These hold for every capability below. A row lists only what it adds.

| Control | Where |
| --- | --- |
| Platform kill switch `ai.engine`, checked on every call and every agent step | `services/platform/ai/api.ts`, `step.ts` |
| Academy switch: off by default; turning it on needs the current notice accepted (who, when, version in the `ai_settings.changed` audit) | `services/platform/ai/api.ts` |
| Athletes under 18 get no AI, decided from the server's own date of birth (C10) | `services/insights/assistant/minors.ts` |
| Per-child AI consent, opt-in, read on each call; no decision means no. Children without a yes are only counted (C9) | `services/insights/assistant/ai-consent.ts` |
| Hard denylist: never sent are safeguarding, medical, injuries, incidents, pickup, message text, identity documents, contact details, exact dates of birth, staff pay and bank details | `docs/AI.md` §2.3; `agent/tools.test.ts` checks no tool imports `medical` or `messaging`, or `safety` beyond the consent read |
| A question with health or safeguarding words (EN / AR / RU word list) gets a fixed local answer: no model call, nothing kept | `chat-agent.ts` (`specialTerms`, `CANT_HELP`) |
| Redaction of every part sent, tool results included: email addresses, phone, card and ID numbers, IBANs | `services/platform/ai/redact.ts`, `step-call.ts` |
| Records reach the model as handles (`r1`, `r2`), never as ids | `agent/handles.ts` |
| Output checks: special-category words, ratings, language; a failing answer is held and keeps no text | `checks.ts` (`checkDraft`) |
| Budget: at most 6 steps and 60,000 tokens per question; one credit per question | `ai.agent.turnTokenCap`; `services/platform/ai/step.ts` |
| Usage rows hold counts only, kept 13 months (academy setting, 13 to 120), then folded into monthly totals with no user id (C7) | `services/platform/ai/retention.ts`, `usage-fold.ts` |
| AI drafts and saved prompts: 90 days (C7) | `drafts.ts`, `retention.ts` |
| Account erase and academy erase remove the AI rows (C8) | `member-erasure.ts`, `erasure.ts` in both services |
| Audit: ids and counts only, never a prompt, answer or tool argument | `ai.generated`, `assistant.tool_executed` |

## 3. Capabilities

Residual risk is the risk left after the listed mitigations **and** the section 4 items for that
row. Scale: Low, Medium, High.

| # | Capability and state | Flag and default (dev / staging / prod) | Data sent to the model | What it can write, and the approval path | What is stored, and for how long | Sub-processors | Risks and mitigations | Residual risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Tool-calling agent with read tools.** Built (item 1). The console and mobile chat answer by calling read tools, over chat protocol v2. | `ai.agent`: on / on / off; an operator can turn it on for one academy. `ai.agent.turnTokenCap`: 60,000 everywhere. | Whose data: the asker's own, and the children, athletes and sessions the asker can already see. Fields: the question (at most 2,000 characters); earlier answers as text (row 4); results of 8 read tools run as the caller. `my_schedule`: session title, kind, status, team, start, venue, opponent, RSVP counts. `session_details`: the same, plus the register by first name, status and minutes late, for the staff who manage it. `athlete_summary`: first name, age, teams and squad role, sport attributes, attendance. `my_teams`: team name, age group, level, branch, role, athlete count. `children`: first name, age, teams. `family_week`: attendance and the next 7 days of sessions. `billing_overview`: each child's sessions left, reservations, invoice lines and amounts. `booking_quote`: the price of one booking. Gates: the minors check runs before anything is read; the AI consent check runs inside every tool that reads an athlete; the special-category question gets the local answer. | Nothing. The tools only read. | Paused question (the conversation so far, tool results by handle, handle map): cache, the caller's own key, 15 minutes, deleted when the question ends. The answer: `ai_drafts`, the asker only, 90 days. Per-step usage counts: 13 months. Budget counts: cache, 30 minutes. | Anthropic (Claude API, US). Existing AWS hosting. | **(a)** One question can gather more child data than one card. Mitigations: closed list of 8 tools, the caller's own permissions, consent per call, 6 steps, token cap. **(b)** Text in records (a session title, a team name) tries to steer the model. Mitigations: the system text says tool text is data; tools only read; writes need row 3's approval; made-up handles are refused. **(c)** The model invents a number. Mitigation: block values are read from tool results, never from model text. **(d)** A guardian cannot see that AI read their child's data: the audit holds counts, not record ids. The family access log line is planned (full scope §11). | Medium until the access-log line exists, then Low |
| 2 | **`ask_user`, the question picker.** Built (item 3). The model asks the person one question: single choice, multiple choice, yes / no or short text. | Part of `ai.agent`; no flag of its own. | Whose data: the asker's own answer. Fields: the chosen option labels and handles. Record options (child, athlete, team, session) are built by the server as the caller, AI-consented children and athletes only, at most 6. Free text: at most 300 characters, refused when it holds health or safeguarding words ("Leave out health or safeguarding details"). | Nothing. An answer is never an approval (tested). At most 2 questions per answer. | Inside the paused-question cache (15 minutes). With row 4 on: the asks and answers are kept in the conversation (90 days). | Anthropic. | **(a)** A person types a health detail in free text. Mitigations: the server word list, the hint in the composer, redaction. The word list can miss a paraphrase. **(b)** An option names a child without consent. Mitigation: the server builds the options and re-checks the answer against them. | Low |
| 3 | **Writes with approval.** Built (item 2). `book_session` and `cancel_booking` for a family. Paying is never a tool: `pay_invoice` is a button that runs the person's own payment flow. | `ai.agent.writeTools`: on / on / off; academy override. | Whose data: the payer's own family. Fields: the booking quote (session, child by handle, price, whether the wallet covers it). A child without AI consent is refused. | The model only asks. The server builds a preview as the person and shows an approval card (title, lines, amount from the quote in integer minor units). The person presses Approve. The token is single-use, lasts 15 minutes, and is bound to the tool, the exact arguments, the question and the tool call. It never enters the model's context. The write re-checks the token inside (`ConfirmedWrite`, `assertConfirmed`), runs as the person through scheduling with an idempotency key, and checks the kill switch again before a resumed approval runs. | Pending confirmation (channel, tool, arguments, record ids, token): cache, 15 minutes, taken once. Audit `assistant.tool_executed`: tool, channel, record ids; kept with the audit log. | Anthropic. | **(a)** The model or injected text "approves" a write. Mitigation: tests show model text saying "approved", an `ask_user` answer and a replayed token for other arguments are all refused. **(b)** A wrong booking costs the family money. Mitigations: the amount comes from scheduling's quote; scheduling's own cancellation rules apply. **(c)** The approval card lines are English server text for now, so an Arabic or Russian reader may not understand them (section 4). | Low once the card is translated |
| 4 | **Saved conversations.** Built (item 6). A person's chats are kept as threads they can reopen, rename and delete. | `ai.threads`: on / on / off; academy override. Off: nothing is stored and the client keeps the history. | Whose data: the asker's own conversation. Fields: the thread's last 12 answered messages, as text, sent as history with each new question. | Nothing in product records. The person can rename and delete their threads. | `assistant_threads` and `assistant_messages` (RLS ENABLE + FORCE). The owner only; anyone else gets `not_found`. Kept: title (the first 60 characters of the first question, or a name the owner gives; refused when it holds special-category words), questions, checked answers, answer blocks, asks and answers, tool names. Not kept: tool arguments, tool results, tokens, or text of held, failed or stopped answers. A health or safeguarding question is an empty "refused" placeholder. Deleted 90 days after the last message (daily job), with the member's account, and with the academy. | Anthropic (history). Existing AWS hosting. | **(a)** Free text can name a child, and it is kept for 90 days. Mitigations: the owner only, the 90-day purge, delete at any time. **(b)** A guardian withdraws AI consent, but an open conversation still holds earlier answers with that child's first name, and they are sent again as history. Not handled yet (section 4). **(c)** A coach leaves the academy. The academy-erase and account-erase paths cover the rows; a member removed from one academy keeps their threads until the 90-day purge. | Medium until (b) is handled, then Low |
| 5 | **Help-docs answers.** Planned (item 7). How-to questions are answered from the product's own help text. | `ai.helpDocs`: on / off / off; academy override. | Whose data: none new. A help corpus built from the `help.*` texts (en / ar / ru) and the public text of the marketing product, AI, pricing and safety pages, at most 120,000 characters per language, sent as a cached system block. A drift test checks it holds no tenant data. The question and history as in row 1. | Nothing. | Nothing new. Anthropic's prompt cache holds the public corpus for the cache lifetime (5 minutes, `docs/AI.md` §2.7). | Anthropic. | **(a)** Out-of-date help gives wrong steps. Mitigations: the corpus is regenerated and checked by the drift test; answers link to the help page. **(b)** Tenant data in the shared cached prefix. Mitigation: the corpus is public text only, and the system text holds no record data. | Low |
| 6 | **Scheduled briefs.** Planned (item 9). A coach's daily brief, a guardian's weekly summary, and term report drafts for coaches. | `ai.workflows.coachBrief`, `ai.workflows.familyWeekly`, `ai.workflows.termReports`: off / off / off, development included; academy override. Each recipient must also opt in (a notification setting, default off). | Whose data: the recipient's own view. Fields: the same allow-listed builders as the cards (coach day; family week with consented children only), read **as the recipient** through a new internal `identity.memberAuthData`. Only the assistant may call it, and each use is audited as a system action. Gates: academy switch, kill switch and credit cap on each call; minors and consent in the builders; nothing runs for a recipient who has not opted in. | Drafts only. The coach brief and family weekly go to the recipient through notifications. Term reports are `ai_drafts` for the coach and are never sent to families. | `assistant_workflow_runs` (kind, recipient, period, status, skip reason): 90 days. Draft text: `ai_drafts`, 90 days. Inbox entry: under the notifications retention. Push and email text never names a child ("Your weekly summary is ready"); the inbox body holds the text. | Anthropic. The existing push and email providers (they receive no child name). | **(a)** `memberAuthData` acts as a member with no one present. Mitigations: the caller allow-list, the audit, a security review before any `ai.workflows.*` flag turns on (plan C10). **(b)** A guardian gets AI-written text with no coach review. `docs/AI.md` M4 planned a coach approval queue; item 9 sends it straight to the guardian. Mitigations: the guardian's own consented children only, the output checks, the "AI-generated" label (decision in section 5). **(c)** Grants change between runs. Mitigation: AuthData is rebuilt from the current grants on every run. | Medium |
| 7 | **Web search.** Planned (item 11). In "Search the web" mode the model searches and reads web pages. | `ai.webSearch`: off / off / off; academy override. `ai.webSearch.allowedDomains`: "" everywhere, which keeps web mode off; global, set by an operator. | Whose data: only what the person typed. Fields: the question alone. A web question has no record tools, no write tools, no record options, no page facts and no history. Anthropic's web search (at most 3 uses) and web fetch (at most 2 uses) run only on the operator's domains, on the main model. Refused on Bedrock. | Nothing. | The answer, like any chat answer: `ai_drafts` for 90 days, and the thread when row 4 is on. Usage counts include the number of searches. | Anthropic. The search runs on Anthropic's side; confirm in Anthropic's sub-processor list whether a search partner receives the query. | **(a)** A person types a child's name or details into a web question, and it leaves as a search query. Mitigations: the special-category local answer and redaction. Names are not caught yet (section 4). **(b)** A web page carries instructions (prompt injection). Mitigation: a web question never shares a turn with record data or write tools (full scope rule 4); sources are shown. | Medium until names are caught, then Low |
| 8 | **Brand import.** Planned (item 12); context.dev is **not live**. During onboarding, it proposes the academy's name, logo, colours and fonts from the academy's website. | `branding.import.contextDev`: off / off / off; global. | **No model call.** context.dev gets the academy's public website hostname only. The call is made from the server, so no user IP and no records are sent. | A proposal only: nothing is saved until a person applies it in the brand editor. Needs `settings.tenant.edit` and an idempotency key. Rate limited. | Nothing kept. The audit holds the hostname only. | **context.dev (new).** Its own DRAFT assessment and sub-processor row go in `docs/policies/dpia-brand-import-context-dev.md`, marked "not live until the owner signs", and stay off the public legal list until then. The key is `secret("ContextDevApiKey")`, set by a human. | **(a)** A sole trader's website names a person, and that name comes back as the proposed academy name. Mitigation: a person reviews the proposal; nothing is stored. **(b)** The server is tricked into fetching an internal address. Mitigation: public hostnames only; IPs, localhost and private ranges are refused. **(c)** The logo is shown from context.dev's URL (section 4). | Low |
| 9 | **Studio proposals.** Planned (item 13) from the assistant; the Studio AI endpoint `POST /studio/ai/proposals` is built. The assistant gives a coach a button that opens the board in Studio with the instruction filled in. | `ai.studio.agent`: off / off / off; academy override. Studio AI itself follows the platform and academy AI switches. | Whose data: the coach's board. From the assistant: the caller's boards by handle (`my_boards`, planned) and an instruction of at most 500 characters, which must pass the health and safeguarding word check. From the editor: the board on screen (surface, formation, tokens with id, kind, **label**, role and position; equipment; zone labels; arrows; step count), the instruction and the language. **Gap:** a token linked to an athlete carries the athlete's label from the roster, and Studio AI sends it without the AI consent check. | A proposal only. The coach applies it (an undoable edit, then the normal versioned save, which checks edit rights) or rejects it. The assistant never calls the proposal endpoint, and nothing is applied automatically. | Nothing new: the proposal is not saved. Usage counts as in section 2. | Anthropic. | **(a)** The name of a child without AI consent reaches the model through a board token. Not handled yet (section 4). **(b)** A zone label or instruction carries instructions. Mitigations: the model can answer only through the proposal tool, and `applyAiOps` checks every operation against the board. | Medium until (a) is fixed, then Low |
| 10 | **Client UI tools (AI moves around the app).** Planned (phase 4; full scope §6). The page lists the UI actions it supports; the agent may call only those, and the browser or app runs them with the person's own session. | No flag yet. The draft ADR 0037 (`docs/adr/0037-ai-client-ui-tools.md`, proposed) names it `ai.uiTools`: boolean, academy override, off in production until the safety review. | Whose data: none new. The model gets the page's action list (route ids, drawer kinds, filter names) as tools. A client tool sends back only a status (`done`, `undone`, `declined` or `unavailable`), never screen content (draft ADR 0037, rule 5). Record reads still go through row 1's tools. | Four tiers. **Automatic:** go to a named route, open or close a drawer or sheet, open a record, set a filter or search, point to a control, open a create form filled in but not submitted. **Automatic with Undo:** light / dark mode, density, sidebar. **Ask first (yes / no):** interface language, switching academy or scope, signing in on another device. **Never:** submit a form, pay, delete, change permissions, change settings that affect other people; the AI points to the control and the person presses it. The server never treats a client tool result as permission. | Nothing new. Actions are listed in the reply. Analytics events carry no personal data (shown, used, dismissed). | Anthropic. | **(a)** A filled-in form holds AI-written text about a child. Mitigation: the person reads it and submits it themselves. **(b)** The AI opens a page with sensitive records while the screen is shared. **Proposed:** medical, safeguarding and emergency routes are not in the AI route list. **(c)** A screen reader user loses track. Mitigation: every AI-driven change is announced and focus moves predictably. | Low |
| 11 | **AI as a Live Board participant.** Planned (phase 4; full scope §7). "Academorix AI for <member>" joins a Live Board, shows a cursor, and drafts changes. | No flag yet. **Proposed:** off everywhere, with academy override; the name is set by the phase 4 ADR. | Whose data: the board as the member sees it, including edits by other coaches in the room. The fields are row 9's, with the same token-label gap. Presence events stay content-free (identity, state, room only), as the presence service requires. **Proposed:** board comments are not sent. | Only its own draft layer, kept apart from the shared document. "Keep" merges the drafts a person chooses through the normal versioned write. When a person changes an element the AI draft touched, the draft is marked "changed by <name>, check again" instead of overwriting. Stop ends the AI's session. | Presence: cache, 30 seconds, never cursors. The draft layer is **not decided**. Proposed: held only while the AI session runs, and deleted on Keep, Stop or session end. | Anthropic. | **(a)** Other coaches' work goes to AI without their own action. Mitigations: the AI is admitted only through the member's own read check, and its avatar sits in the header for everyone in the room. **(b)** It shows that a member used AI. This is accepted: it is the transparency the room needs. **(c)** The token-label gap (row 9). | Medium until the ADR and the row 9 fix, then Low |

### Row 12 (DRAFT, AI scope wave 2, 2026-11-13): "Ask about this match"

Status: **draft for the owner.** Built behind `ai.video.ask`, off in development, staging and
production. No academy can use it today: it is offered only to **US-region academies** (section 1a),
and every academy is in the UAE region (`tenants.data_region` = `primary`).

| | |
| --- | --- |
| Capability and state | Built. A Sidekick read tool, `video_match_events`, for the chat agent (row 1): a coach asks about a match on screen ("when did we shoot?", "how many sprints did Omar make?") and the answer quotes the matching clips' time ranges (5 s either side of each event). |
| Flag and default | `ai.video.ask`: off / off / off; academy override. Off: the tool is not offered, its read (`video-analysis` `POST /internal/video/match-events`) answers `not_found`, and `features.videoAsk` is false. |
| Gates (all re-checked inside the tool before anything is read) | The flag; the academy's data region is `us` (`tenancy.academyDataRegion`, from the session; `primary` and an unknown region are refused); the platform/ai gate (`ai.availability`: the kill switch `ai.engine` and the academy's AI switch); the caller is not an athlete under 18 (C10); the read answers only the coach of the fixture's team (competition's answer, as the caller; anyone else, in this academy or another, gets `not_found`). |
| Whose data, and what is sent to the model | One analysed match of the coach's own team. From video-analysis' **event list and stats only**: event kind, time and clip range, side, a player label and the confidence; per-player numbers (distance, high-speed distance, top speed, sprints, passes, shots, and minutes / involvements when player stats are on) with their confidence. **Never a frame, an image, the video, a position history or a record id** (the match is a handle). Naming (C9): a player of ours is a first name only when the coach confirmed the track, the athlete still has a video analysis consent and their AI consent is a yes (for a child, the guardian's); otherwise "a player of ours", no number, no stats, and only counted. Only a named player has a shirt number or per-player numbers: an unconfirmed track is "a player of ours" and an opponent is "an opponent", with no shirt number and no stats (video-analysis returns neither for them; DPIA video §6). Their events keep only kind, time, side and confidence. No special-category data exists in the read. |
| What it can write | Nothing. The tool only reads. |
| What is stored, and for how long | Nothing new. The answer is a chat answer like row 1 (`ai_drafts`, 90 days; the thread with row 4 on). The tool result lives in the paused-question cache (15 minutes) like any tool result. |
| Sub-processors | Anthropic (Claude API, `inference_geo` "us"). No video, frame or image reaches Anthropic or any other provider: video processing stays in me-central-1 on our own open models (`docs/policies/dpia-video-analysis.md`). |
| Risks and mitigations | **(a)** A shirt number of an unconfirmed track points to a child without AI consent (the coach knows the roster). Mitigation: no shirt number and no stats leave video-analysis for any track that is not named (confirmed, video-consented, AI-allowed); opponents likewise. **(b)** The model invents a time or a number. Mitigation: the description says to quote the given ranges only; clip ranges are built on the server. **(c)** A UAE academy's data reaches the US. Mitigation: the region gate refuses before the read; tested with the real tenancy region. |
| Residual risk | Low |
| Tests | `services/insights/assistant/video-ask.test.ts` (flag off, UAE region, gate off before the read, consent missing → no names, another academy or team → `not_found`); `agent/video-ask-facts.test.ts` (naming; no number or stats for an unconfirmed or opponent track even when measured; clip ranges, filters, caps, handle-only input); `video-ask.test.ts` also checks the read returns numbers and metrics for named tracks only. |

## 4. Before each flag turns on in production

| Flag | Must be done first |
| --- | --- |
| All rows | Owner signature in section 7. Anthropic retention confirmed and stated in the privacy policy. The notice and the public AI page updated (section 5). The eval sets for safeguarding, minors, consent, languages, approval and web mode pass against the fake model (plan item 10). |
| `ai.agent` | The family access log shows AI reads ("Academorix AI read attendance for <member>"), or the owner accepts going live without it (section 5). |
| `ai.agent.writeTools` | Approval card lines in Arabic and Russian (DRAFT for the owner's native read). |
| `ai.threads` | When a guardian withdraws AI consent, earlier answers that used that child's records are left out of the history sent to the model. Proposed: leave out any message whose blocks or draft subject name that athlete. |
| `ai.helpDocs` | The corpus drift test is green; no tenant data in the corpus. |
| `ai.workflows.*` | Security review of `identity.memberAuthData` (plan C10). The owner's decision on coach review for family summaries. Opt-in wording confirmed. |
| `ai.webSearch` | A web question that names an athlete the person can see is refused before anything is sent (proposed guard, the same pattern as `specialTerms`). The operator domain list is reviewed. Anthropic's search partner is confirmed in its sub-processor list. |
| `branding.import.contextDev` | context.dev's DRAFT assessment is signed; its sub-processor row and DPA are on file; its endpoint is checked against the provider's docs; on apply, the chosen logo is copied into Academorix storage instead of being linked. |
| `ai.studio.agent` (and Studio AI) | `boardFacts` sends a role or shirt number instead of the label for a token linked to an athlete without AI consent. This also closes the gap in the Studio AI endpoint that is already built; the launch session confirms whether the signed assessment covered that endpoint. |
| `ai.uiTools` (client UI tools) | ADR 0037 is accepted, with the action registry leaving out medical, safeguarding and emergency routes, and with the status-only result (its rule 5). |
| Live Board participant | The phase 4 ADR fixes the flag name and where the draft layer lives and for how long. The row 9 fix is in. |
| `ai.video.ask` (row 12) | The region rule exists for a real US region (a `us` value in `DATA_REGIONS` with its environment, decision 6.1) and the video DPIA is signed for the academy's matches. Until then no academy can use it. |

## 5. Notice, public text, sub-processors and decisions

**Notice and public text.** Update the AI notice for what is new: saved conversations (90 days), web
questions sent to a search, scheduled briefs, and the AI acting in the app with the person's approval.
Then bump `AI_NOTICE_VERSION`. Today a bump does not ask academies that already have AI on to accept
again. Update the public AI page (`apps/web/lib/marketing/content/docs/ai.ts`) in the same change.
New Arabic and Russian text is a DRAFT for the owner's native read. The local refusal lines
`CANT_HELP.ar` and `CANT_HELP.ru` in `chat-agent.ts` are already listed as DRAFT.

**Sub-processors.** Anthropic is listed today. To add: context.dev (row 8, when signed). To confirm:
whether Anthropic's web search passes the query to a search partner (row 7). Phase 5 adds a video
provider and a GPU provider under its own assessment.

**Decisions for the owner.** Work starts on the recommended default.

| # | Decision | Recommended default |
| --- | --- | --- |
| D1 | Go live with `ai.agent` before the family access log shows AI reads | No: build the access-log line first (full scope §11) |
| D2 | Family weekly summary: sent straight to the guardian, or held for a coach's review (`docs/AI.md` M4) | Straight to the guardian, for their own consented children only, labelled "AI-generated", after the output checks |
| D3 | Ask academies that already have AI on to accept the new notice | Yes: require the new version on the next AI request from an owner or admin |
| D4 | Saved conversations kept after a member leaves an academy | Keep the 90-day purge; delete at once on account erase (built) |
| D5 | Where the Live Board AI draft layer lives | Only while the AI session runs; deleted on Keep, Stop or session end |
| D6 | Credits | 1,000 per academy and 150 per member each month (full scope §8); the owner may change them |

Decisions already made by the owner (2026-11-11): the Claude API with US inference; per-child AI
consent, opt-in; no direct AI for athletes under 18; video stored in the UAE region (proposed for
phase 5); no face recognition; an Apache-licensed detector unless an Ultralytics licence is bought.

## 6. Out of scope here

- **Model routing and prompt caching** (plan item 8): same provider, no new data. Haiku 5.5 gets no
  server-side fallback; a refusal shows as "AI refused".
- **Eval sets** (item 10): fake model and fixture data only in CI. Live evals are a manual operator
  script against a dev backend.
- **Credits ledger, hints and the AI look** (phase 4): counts only; hints are in-app only and never
  appear on safeguarding, medical or emergency items or in push text.
- **Video and performance analysis** (phase 5): needs its own assessment (draft: `docs/policies/dpia-video-analysis.md`) and a separate "video
  analysis" consent per child.

## 7. Sign-off

By signing, the owner extends the signed AI privacy assessment to the rows in section 3, on the
conditions in section 4 and the decisions in section 5.

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Rows approved (1 to 11, or a list) | |
| Conditions or changes | |
