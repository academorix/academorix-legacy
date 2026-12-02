# AI privacy assessment: addendum for the AI agent (DRAFT)

Status: **draft for the launch session. Not signed. Nothing in it is switched on in production.**

The signed AI privacy assessment covers AI drafts only: the ✨ cards (`POST /assistant/run`), the
single-answer console chat (protocol v1), Studio AI proposals and the MCP billing tools. The code
cites its controls as C5 and C7 to C12. This addendum covers what was built or planned after it on
`backlog/ai-phase0`. The launch session reviews each row in section 3, settles the open items in
section 5, and the owner signs section 7. **No flag in section 3 turns on in production before that
signature.**

Sources: `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md`, `cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md`,
`apps/academorix/docs/src/internal/standards/AI.md`, the code under `services/insights/assistant` and `services/platform/ai`, and the PII
tables in the root `AGENTS.md` and in each service's `AGENTS.md`.

How to read the "State" words: **built** means committed on `backlog/ai-phase0` with the flag off in
production. **Planned** means designed in the phases plan, with no code yet. **Proposed** marks a
control this addendum recommends; it is not in the code yet.

## 1. A change since the signed assessment: provider and location

The signed assessment records Amazon Bedrock in the EU as the only provider (C12). On 2026-11-11 the
owner chose the **Claude API (Anthropic) with inference in the United States**. Academorix is
UAE-based, and AI processing outside the UAE is a recorded exception to the owner's data rule
(section 1a).

- In the code: `inference_geo` is "us" (`services/platform/ai/inference-geo.ts`). Only the value
  "global" changes it. Bedrock is behind the operator flag `ai.provider.bedrock` (off). An academy
  stored as "bedrock" runs on the Claude API (`provider-policy.ts`).
  **Fact, 30 Nov 2026 (ACA-2872):** since 26 Nov 2026 (ACA-2391) Amazon Bedrock in
  eu-north-1 (Stockholm) is the default AI provider in production. The Claude API (United States) is
  used when an academy chooses it, for web searches, and, for an academy that has not chosen a
  provider, as the automatic fallback when Bedrock is unavailable (`services/platform/ai/src/modules/ai/functions/fallback.function.ts`,
  switch `ai.fallback.crossProvider`, on). The lines above record the state on 11 and 19 Nov.
  <!-- TODO(v1.0.3): align with the signed-off v1.0.3 wording: approved AI providers (AWS; Anthropic; Google when added) in the EU or the US, with consent. -->
  **DRAFT amendment, 19 Nov 2026 (AI-D13), NOT SIGNED: awaiting the owner.** In code the flag
  `ai.provider.bedrock` and the check of the AI notice version are removed. Bedrock is now usable only
  while `bedrock` is on the Ops list `ai.provider.allowed` (default `anthropic` only), so the lines of
  this section and of section 5 that name the flag read as that list from this amendment on. The
  code no longer checks the notice wording: naming Bedrock in this addendum, the consent texts and the
  notice, and adding it to the list, are the owner's step and stay in this paperwork.
- The AI notice an owner accepts before turning AI on is version `2026-11-11.3` ("the Claude API in
  the United States"). The public AI page (`apps/academorix/landing/src/constants/marketing/content/docs/ai.constant.ts`) says the
  same.
- No training on customer data (Anthropic's commercial terms).
- **Open:** Anthropic's retention period for API inputs and outputs. Zero data retention is requested.
  Then write the period that applies into the privacy policy (`apps/academorix/docs/src/internal/standards/AI.md` §2.8 and §7.1 item 7).

### 1a. Processing locations: a recorded exception to the UAE data rule

**Owner decision, 2026-11-12.** Every AI feature is on from day 1 for every academy, UAE academies
included. This replaces the earlier "AI only for US-region academies" wording.

**Owner confirmation, 2026-11-12, given directly to the launch session:** AI is on for every academy,
UAE included; processing outside the UAE is the recorded exception; storage stays in the UAE; the
defaults stay off until the owner signs.

> **DRAFT amendment 18 Nov 2026 for the owner's reading, not signed.** The one AI feature that still
> refused non-US academies in code is "Ask about this match" (row 12). The amendment applies the
> exception of this section to it **behind its own switch**: a new operator flag
> `ai.video.ask.outsideUs`, off in every environment, that an operator turns on per academy (or
> globally) only after the owner's word and the consent wording in
> `apps/academorix/docs/src/internal/policies/draft-video-ask-consent-wording-2026-11-17.md`. The video summaries
> (`video.match-summary`, flag `ai.video.summaries`) have no region rule in code and were already
> available to every academy under this section; the amendment leaves them as they are and asks the
> owner whether they too should wait for the same switch (row 12, "Questions for the owner").

> **Decided 26 Nov 2026 (CTO, on the owner's "apply all recommendations"; ACA-1422).** Video
> questions are allowed for academies outside the US (the owner's 17 Nov exception).
> `ai.video.ask.outsideUs` is an **academy setting** (Settings Service, tenant scope), not an
> operator flag: off by default, turned on by an owner or admin in Settings → AI only after
> accepting the words `setting.ai.video.ask.outsideUs.description` (en, ar, ru, fr, es, pt-BR;
> version `VIDEO_OUTSIDE_US_WORDING_VERSION`, written only by `PUT /ai/settings`, audited). Per-child
> guardian consent stays required (the AI yes and the Video analysis yes). The video summaries
> (`ai.video.summaries`) wait behind the same setting. Video AI stays off in production until a
> real video runner exists (`ai.video.ask` and `ai.video.summaries` are off there). Code:
> `services/platform/ai/settings-read.ts` (`videoOutsideUsOn`), the region rule in
> `services/insights/assistant/agent/tools/video-outside-us.function.ts`, used by both video paths.

The owner's rule is that all customer data stays in the UAE. **AI processing is a recorded exception
to that rule**, made by the owner on 2026-11-12, on this basis: no UAE region offers a model the
product can use (the Claude API has no UAE value for `inference_geo`, and GLM-5 on Bedrock is not
offered in me-central-1); the data sent is the minimum each request needs, with the denylist and
redaction in section 2; and storage does not move.

- **Where processing happens. There are exactly two AI providers.**
  <!-- TODO(v1.0.3): align with the signed-off v1.0.3 wording: approved AI providers (AWS; Anthropic; Google when added) in the EU or the US, with consent. -->
  - **The Anthropic Claude API, directly**, through the AI SDK, with no gateway in between, and
    `inference_geo` "us": the United States. The provider in use until 26 Nov 2026, the second provider
    from then to the AWS cutover (ACA-2391), and the default provider after it (owner decision 2 Dec 2026,
    ACA-2554); it is also the automatic fallback for requests without athlete data when Bedrock fails.
    While the operator gate `ai.provider.anthropicAthleteData` is off, no athlete data reaches it,
    whatever the academy chose.
  - **Amazon Bedrock running Z.ai GLM-5 only** (`zai.glm-5`), hosted by AWS, **in eu-north-1
    (Stockholm, EU) only**, and only while the operator flag `ai.provider.bedrock` is on. It is on in
    production. It was the default provider from 26 Nov 2026 to the AWS cutover (ACA-2391), is the
    fallback after it (ACA-2554), and is the only route for athlete data while the gate is off.
    No other Bedrock model and no other Bedrock region is used. It runs **in-region only**: GLM-5 has
    no Geo or Global cross-region inference on Bedrock, so a request is processed in Stockholm and
    nowhere else (AWS model card, https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5.md).
  - **GLM-5 is text-only on Bedrock** (text in, text out; no image input). So web search (row 7), any
    image or vision step (including the video keyframe step, if it is ever approved), and prompt
    caching (row 5's cached help corpus) stay on the Claude API even while Bedrock is on.
  - Video processing (phase 5, ADR 0073 and its EU GPU addendum): the CPU job in Qatar (Doha, GCP
    me-central1), or, with the owner's assessments, the GPU job in the EU (europe-west4); the
    us-central1 fallback is off. The stored video stays in Doha and only a temporary copy is
    processed, then deleted. History: this line first said AWS GPUs in me-central-1, otherwise
    eu-west-1 (ADR 0045, superseded). See `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md` section 7.
- **Storage stays in the UAE.** Records, AI drafts, saved conversations, usage rows and the audit stay
  in the UAE region. Only the request a model needs leaves it; nothing else is copied out. How long
  the provider may hold a request follows the retention terms below.
- **International transfer safeguards.**
  - Anthropic: its Data Processing Addendum with the Standard Contractual Clauses (or the equivalent
    transfer terms the UAE PDPL accepts) on file before the first production call.
  - Amazon Bedrock: the AWS Data Processing Addendum, which already covers the existing AWS hosting.
    Z.ai is not a sub-processor: AWS runs the model in AWS-owned accounts and "model providers don't
    have access to those accounts ... they don't have access to Amazon Bedrock logs or to customer
    prompts and completions" (AWS, Amazon Bedrock data protection, https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html). AWS's
    data retention page adds that "Amazon Bedrock does not share your content with model providers
    today" (https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html).
  - Bedrock retention: set the account's Bedrock data retention mode to `none` (zero data retention)
    in eu-north-1 if GLM-5 allows it. Otherwise the `default` mode applies: AWS may keep
    requests for abuse detection, and the model provider does not receive them (same page).
  - Zero data retention (ZDR) requested from Anthropic. Until it is granted, Anthropic's standard
    retention period applies, and that period is written into the privacy policy (section 1, open
    item).
  - No training on customer data (Anthropic's commercial terms; on Bedrock the model provider never
    receives the requests, as above).
  - Anthropic and AWS are listed as sub-processors with the country of processing.
- **Launch position.** AI is on from day 1 for every academy **once the owner signs this addendum**
  (section 7). Until then the switches stay off: each academy's own AI switch is off by default, the
  operator can turn the platform kill switch `ai.engine` off in production, and the agent flags in
  section 3 are off in production. Signing turns no switch on by itself; the launch session turns on
  the approved rows for every academy. The controls in section 2 still apply on day 1: an owner or
  admin accepts the academy notice, and each child needs a guardian's AI consent.
- **What does not change.** Per-child AI consent (opt-in), no direct AI for athletes under 18, no
  special-category data to any model (section 2), and the default-off switches until the owner signs.

## 2. Controls every row relies on (already in the code)

These hold for every capability below. A row lists only what it adds.

| Control | Where |
| --- | --- |
| Platform kill switch `ai.engine`, checked on every call and every agent step | `services/platform/ai/api.ts`, `step.ts` |
| Academy switch: off by default; turning it on needs the current notice accepted (who, when, version in the `ai_settings.changed` audit) | `services/platform/ai/api.ts` |
| Athletes under 18 get no AI, decided from the server's own date of birth (C10) | `services/insights/assistant/minors.ts` |
| Per-child AI consent, opt-in, read on each call; no decision means no. Children without a yes are only counted (C9) | `services/insights/assistant/ai-consent.ts` |
| Hard denylist: never sent are safeguarding, medical, injuries, incidents, pickup, message text, identity documents, contact details, exact dates of birth, staff pay and bank details | `apps/academorix/docs/src/internal/standards/AI.md` §2.3; `agent/tools.test.ts` checks no tool imports `medical` or `messaging`, or `safety` beyond the consent read |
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
| 5 | **Help-docs answers.** Planned (item 7). How-to questions are answered from the product's own help text. | `ai.helpDocs`: on / off / off; academy override. | Whose data: none new. A help corpus built from the `help.*` texts (en / ar / ru) and the public text of the marketing product, AI, pricing and safety pages, at most 120,000 characters per language, sent as a cached system block. A drift test checks it holds no tenant data. The question and history as in row 1. | Nothing. | Nothing new. Anthropic's prompt cache holds the public corpus for the cache lifetime (5 minutes, `apps/academorix/docs/src/internal/standards/AI.md` §2.7). | Anthropic. | **(a)** Out-of-date help gives wrong steps. Mitigations: the corpus is regenerated and checked by the drift test; answers link to the help page. **(b)** Tenant data in the shared cached prefix. Mitigation: the corpus is public text only, and the system text holds no record data. | Low |
| 6 | **Scheduled briefs.** Planned (item 9). A coach's daily brief, a guardian's weekly summary, and term report drafts for coaches. | `ai.workflows.coachBrief`, `ai.workflows.familyWeekly`, `ai.workflows.termReports`: off / off / off, development included; academy override. Each recipient must also opt in (a notification setting, default off). | Whose data: the recipient's own view. Fields: the same allow-listed builders as the cards (coach day; family week with consented children only), read **as the recipient** through a new internal `identity.memberAuthData`. Only the assistant may call it, and each use is audited as a system action. Gates: academy switch, kill switch and credit cap on each call; minors and consent in the builders; nothing runs for a recipient who has not opted in. Term reports use the same opt-in (an `assistant_workflow_optins` row of kind `term_report`, set by the coach in Sidekick settings, default off); a coach without one gets nothing (no read, no model call, no credit). | Drafts only. The coach brief and family weekly go to the recipient through notifications. Term reports are `ai_drafts` for the coach and are never sent to families. | `assistant_workflow_runs` (kind, recipient, period, status, skip reason): 90 days. Draft text: `ai_drafts`, 90 days. Inbox entry: under the notifications retention. Push and email text never names a child ("Your weekly summary is ready"); the inbox body holds the text. | Anthropic. The existing push and email providers (they receive no child name). | **(a)** `memberAuthData` acts as a member with no one present. Mitigations: the caller allow-list, the audit, a security review before any `ai.workflows.*` flag turns on (plan C10). **(b)** A guardian gets AI-written text with no coach review. `apps/academorix/docs/src/internal/standards/AI.md` M4 planned a coach approval queue; item 9 sends it straight to the guardian. Mitigations: the guardian's own consented children only, the output checks, the "AI-generated" label (decision in section 5). **(c)** Grants change between runs. Mitigation: AuthData is rebuilt from the current grants on every run. | Medium |
| 7 | **Web search.** Planned (item 11). In "Search the web" mode the model searches and reads web pages. | `ai.webSearch`: off / off / off; academy override. `ai.webSearch.allowedDomains`: seeded everywhere with theifab.com, fifa.com, the-afc.com, uaefa.ae, fiba.basketball, worldathletics.org, worldaquatics.com, itftennis.com, padelfip.com and who.int (ACA-1423, AI-D25); global, edited by an operator. | Whose data: only what the person typed. Fields: the question alone. A web question has no record tools, no write tools, no record options, no page facts and no history. Anthropic's web search (at most 3 uses) and web fetch (at most 2 uses) run only on the operator's domains, on the main model. Refused on Bedrock. | Nothing. | The answer, like any chat answer: `ai_drafts` for 90 days, and the thread when row 4 is on. Usage counts include the number of searches. | Anthropic. The search runs on Anthropic's side, through Anthropic's own sub-processors: **Brave** (Brave Software, the search index; receives the search query Claude writes) and **TurboPuffer** (search storage on Anthropic's side). Both are listed in section 5 (ACA-1423). | **(a)** A person types a child's name or details into a web question, and it leaves as a search query. Mitigations: the special-category local answer and redaction. Names are not caught yet (section 4). **(b)** A web page carries instructions (prompt injection). Mitigation: a web question never shares a turn with record data or write tools (full scope rule 4); sources are shown. | Medium until names are caught, then Low |
| 8 | **Brand import.** Planned (item 12); context.dev is **not live**. During onboarding, it proposes the academy's name, logo, colours and fonts from the academy's website. | `branding.import.contextDev`: off / off / off; global. | **No model call.** context.dev gets the academy's public website hostname only. The call is made from the server, so no user IP and no records are sent. | A proposal only: nothing is saved until a person applies it in the brand editor. Needs `settings.tenant.edit` and an idempotency key. Rate limited. | Nothing kept. The audit holds the hostname only. | **context.dev (new).** Its own DRAFT assessment and sub-processor row go in `apps/academorix/docs/src/internal/policies/dpia-brand-import-context-dev.md`, marked "not live until the owner signs", and stay off the public legal list until then. The key is `secret("ContextDevApiKey")`, set by a human. | **(a)** A sole trader's website names a person, and that name comes back as the proposed academy name. Mitigation: a person reviews the proposal; nothing is stored. **(b)** The server is tricked into fetching an internal address. Mitigation: public hostnames only; IPs, localhost and private ranges are refused. **(c)** The logo is shown from context.dev's URL (section 4). | Low |
| 9 | **Studio proposals.** Planned (item 13) from the assistant; the Studio AI endpoint `POST /studio/ai/proposals` is built. The assistant gives a coach a button that opens the board in Studio with the instruction filled in. | `ai.studio.agent`: off / off / off; academy override. Studio AI itself follows the platform and academy AI switches. | Whose data: the coach's board. From the assistant: the caller's boards by handle (`my_boards`, planned) and an instruction of at most 500 characters, which must pass the health and safeguarding word check. From the editor: the board on screen (surface, formation, tokens with id, kind, **label**, role and position; equipment; zone labels; arrows; step count), the instruction and the language. A token linked to an athlete carries that child's label (roster name) and shirt number **only with the child's own AI yes** (`boardFacts` in `services/coaching/studio/ai-facts.ts`, consent read per call); otherwise only the formation slot's role. Coach-typed labels with health or safeguarding words are dropped. | A proposal only. The coach applies it (an undoable edit, then the normal versioned save, which checks edit rights) or rejects it. The assistant never calls the proposal endpoint, and nothing is applied automatically. | Nothing new: the proposal is not saved. Usage counts as in section 2. | Anthropic. | **(a)** The name of a child without AI consent reaches the model through a board token. Handled: `boardFacts` withholds the label and shirt number (tested in `ai-facts.test.ts` and, for the session draft, `session-draft.test.ts`). **(b)** A zone label or instruction carries instructions. Mitigations: the model can answer only through the proposal tool, and `applyAiOps` checks every operation against the board. | Low |
| 10 | **Client UI tools (AI moves around the app).** Planned (phase 4; full scope §6). The page lists the UI actions it supports; the agent may call only those, and the browser or app runs them with the person's own session. | No flag yet. The draft ADR 0037 (`apps/academorix/docs/src/internal/adr/0037-ai-client-ui-tools.md`, proposed) names it `ai.uiTools`: boolean, academy override, off in production until the safety review. | Whose data: none new. The model gets the page's action list (route ids, drawer kinds, filter names) as tools. A client tool sends back only a status (`done`, `undone`, `declined` or `unavailable`), never screen content (draft ADR 0037, rule 5). Record reads still go through row 1's tools. | Four tiers. **Automatic:** go to a named route, open or close a drawer or sheet, open a record, set a filter or search, point to a control, open a create form filled in but not submitted. **Automatic with Undo:** light / dark mode, density, sidebar. **Ask first (yes / no):** interface language, switching academy or scope, signing in on another device. **Never:** submit a form, pay, delete, change permissions, change settings that affect other people; the AI points to the control and the person presses it. The server never treats a client tool result as permission. | Nothing new. Actions are listed in the reply. Analytics events carry no personal data (shown, used, dismissed). | Anthropic. | **(a)** A filled-in form holds AI-written text about a child. Mitigation: the person reads it and submits it themselves. **(b)** The AI opens a page with sensitive records while the screen is shared. **Proposed:** medical, safeguarding and emergency routes are not in the AI route list. **(c)** A screen reader user loses track. Mitigation: every AI-driven change is announced and focus moves predictably. | Low |
| 11 | **AI as a Live Board participant.** Planned (phase 4; full scope §7). "Academorix AI for <member>" joins a Live Board, shows a cursor, and drafts changes. | No flag yet. **Proposed:** off everywhere, with academy override; the name is set by the phase 4 ADR. | Whose data: the board as the member sees it, including edits by other coaches in the room. The fields are row 9's, with the same consent rule for token labels. Presence events stay content-free (identity, state, room only), as the presence service requires. **Proposed:** board comments are not sent. | Only its own draft layer, kept apart from the shared document. "Keep" merges the drafts a person chooses through the normal versioned write. When a person changes an element the AI draft touched, the draft is marked "changed by <name>, check again" instead of overwriting. Stop ends the AI's session. | Presence: cache, 30 seconds, never cursors. The draft layer is **not decided**. Proposed: held only while the AI session runs, and deleted on Keep, Stop or session end. | Anthropic. | **(a)** Other coaches' work goes to AI without their own action. Mitigations: the AI is admitted only through the member's own read check, and its avatar sits in the header for everyone in the room. **(b)** It shows that a member used AI. This is accepted: it is the transparency the room needs. **(c)** Token labels follow row 9's consent rule (fixed). | Medium until the ADR, then Low |
| 12 | **Match Day half-time talk points.** Built (phase 4, plan §16). The coach asks for talk points at half time from the live match log. | `ai.match.halfTime`: off / off / off; academy override. | Whose data: the team's match so far. Fields: score, goals, assists and substitutions by minute; children by first name **only with their AI yes** (the rest are counted); never an injury flag, a card, the coach's note or the opponent's name (`matchReportFacts` allow-list in `@academorix/domain`). Gates: the team's coaches only; no AI for an athlete under 18 or medical / safeguarding staff. | Nothing: a draft for the coach. | The answer in `ai_drafts` (the coach only), 90 days. | Anthropic. | **(a)** A note or injury reaches the model. Mitigation: the facts allow-list leaves them out (tested). **(b)** A child without consent is named. Mitigation: consent per call, the rest counted. | Low |
| 13 | **Match reports.** Built (phase 4, plan §16). After the confirmed full time, per-role drafts: coach, owner, each consented child's guardians (in the family's language), an athlete 18+ for themself. A coach edits and approves; families see only an approved report about their own child. | `ai.match.reports`: off / off / off; academy override. | As row 12, after full time; a guardian's or athlete's report is about the one child (first name, minutes, goals, assists). | Drafts only. A coach approves (may edit) before any family sees it; the "report ready" push names no child. | `match_report_drafts` (RLS ENABLE + FORCE): role, the child's id, the report text (may name that child by first name). **Drafts and discarded reports are deleted 90 days after they were made; an approved report is kept like messages (owner decision 2026-11-15): 7 years from its approval when it concerns an under-18 (the subject child, or any under-18 in the squad for a coach or owner report; an unknown date of birth counts as under 18), 2 years otherwise, fixed at approval**; a member's erasure removes the unapproved drafts they made; the academy's erasure removes all. The AI copy in `ai_drafts`: 90 days. | Anthropic. | **(a)** A report reaches the wrong family. Mitigation: a family reads only approved reports about its own child (server check; tested, including another academy). **(b)** AI text naming a child kept indefinitely. Mitigation: the purge above (daily job `assistant-match-report-retention`). | Low |
| 14 | **Auto story captions.** Built (phase 4, plan §17). A match moment, milestone or coach-started highlight becomes a branded story draft; with captions on, Academorix AI writes the caption in the families' languages. A coach or media admin approves before anything posts (community, 24 h, team or academy, never public). | `stories.auto` and `ai.stories.captions`: off / off / off; academy override. | Fields: the moment (kind, team name, score, minute, result, label, the sport's words) and the first names of tagged children who have **both** photo consent and AI consent; never the opponent. | A story draft. Approval hands it to community; a child-free score card may auto-post only if the academy allows it. | `assistant_story_drafts` (RLS ENABLE + FORCE): tags, captions, card names, media refs (the coach's own `story_media` uploads only), the consent check; 90 days. AI captions also in `ai_drafts` (90 days). | Anthropic. Community (internal service, not live). | **(a)** A child without photo consent is named in an edited caption. Mitigation: an edit is checked against every squad member without current photo consent and against health / safeguarding words. **(b)** Consent is withdrawn while the draft waits. Mitigation: photo consent is checked again at posting; the child is taken out (tag, card name, photos) and nothing posts while a caption still names them. **(c)** A file from another slot is posted as a story photo. Mitigation: only the caller's own clean `story_media` image or video uploads are accepted. | Low |
| 15 | **Studio session draft.** Built (plan §11, §13). The team's coach asks for a whole training session: objectives and blocks, and board ops per drill for a field sport. | `ai.studio.sessionDraft`: off / off / off; academy override. | Fields: the sport's Studio mode, surfaces and formation ids; the team's age group and how many athletes may be included; goal titles of consented athletes (no names; health / safeguarding words left out); the last three session plans (phases, titles, minutes); the board on screen through `boardFacts` (row 9's consent rule for linked tokens); the coach's focus (at most 500 characters, refused with health / safeguarding words). | A proposal only: nothing is saved until the coach keeps a drill (one batch, the normal versioned save). | Nothing new; usage counts as in section 2. | Anthropic. | **(a)** The model rates a child or writes a health word into a block or a token label the coach keeps. Mitigation: the shared output checks (special-category, no-ratings, language) on objectives and every block, and a failing op label or note drops that block's board proposal. **(b)** A child's name through the board. Mitigation: row 9's rule. | Low |
| 16 | **Operator ticket triage.** Built (phase 4, plan §2 "Operator"). A platform operator asks for a category, priority and draft reply for one support ticket. | `ai.operator.assist`: off / off / off; global (operators only). | Whose data: one ticket's thread, free text written by an academy member and operators, quoted as untrusted data (at most 6,000 characters), no tools, no record data. Redacted (contact details, numbers). Gates: refused locally, with no model call, when the thread holds a health, injury or safeguarding word, or when the ticket's academy has Academorix AI off (its switch, or the current notice not accepted). | Nothing: the operator edits the draft and replies through the normal endpoint. | Counts only in `ai_platform_usage` (operator bucket; no user, tenant or text). | Anthropic. | **(a)** A ticket about a child's injury or a safeguarding concern goes to the model. Mitigation: the special-category refusal above; the word list can miss a paraphrase, and a name in a plain ticket still goes (redaction catches contact details, not names). **(b)** An academy that turned AI off has its members' text sent. Mitigation: the academy-switch check above. | Low |

### Row 12 (DRAFT, AI scope wave 2, 2026-11-13): "Ask about this match"

Status: **draft for the owner.** Built behind `ai.video.ask` (on in staging only, off in development
and production). As first built it was offered only to **US-region academies**, so no academy could use
it (every academy is in the UAE region, `tenants.data_region` = `uae`).

> **DRAFT amendment 18 Nov 2026 for the owner's reading, not signed.** The tool is also offered to an
> academy in any other registry region (`uae`, `ksa`, `bhr`) **only while the operator's exception
> switch `ai.video.ask.outsideUs` is on for that academy**. The switch is off in every environment
> and changes nothing else: the owner's exception of section 1a is what it applies (the model step
> runs outside the UAE, in the United States where the engine pins `inference_geo`; the data stays
> stored in the UAE; the tool reads event lists and numbers only, never a frame). Rows and text below
> marked "amended" show the change; the rest of the row is as it was.

> **Since decided, 26 Nov 2026 (CTO, on the owner's "apply all recommendations"; ACA-1422).** Video
> questions are allowed for academies outside the US (the owner's 17 Nov exception).
> `ai.video.ask.outsideUs` is an **academy setting** (Settings Service, tenant scope), not an
> operator flag: off by default, turned on by an owner or admin in Settings → AI only after
> accepting the words `setting.ai.video.ask.outsideUs.description` (en, ar, ru, fr, es, pt-BR;
> version `VIDEO_OUTSIDE_US_WORDING_VERSION`, written only by `PUT /ai/settings`, audited). Per-child
> guardian consent stays required (the AI yes and the Video analysis yes). The video summaries
> (`ai.video.summaries`) wait behind the same setting. Video AI stays off in production until a
> real video runner exists (`ai.video.ask` and `ai.video.summaries` are off there). Code:
> `services/platform/ai/settings-read.ts` (`videoOutsideUsOn`), the region rule in
> `services/insights/assistant/agent/tools/video-outside-us.function.ts`, used by both video paths.

| | |
| --- | --- |
| Capability and state | Built. A Sidekick read tool, `video_match_events`, for the chat agent (row 1): a coach asks about a match on screen ("when did we shoot?", "how many sprints did Omar make?") and the answer quotes the matching clips' time ranges (5 s either side of each event). |
| Flag and default | `ai.video.ask`: off / on in staging / off; academy override. Off: the tool is not offered, its read (`video-analysis` `POST /internal/video/match-events`) answers `not_found`, and `features.videoAsk` is false. **Amended:** `ai.video.ask.outsideUs` (the exception switch): off / off / off; academy override, set by an operator only; read only for an academy outside the US, and only after `ai.video.ask` is on. **Decided 26 Nov 2026 (ACA-1422):** an academy setting, off by default, turned on by an owner or admin after accepting the words (not an operator flag); `ai.video.summaries` waits behind it too. |
| Gates (all re-checked inside the tool before anything is read) | The flag; **amended:** the data-region rule (`tenancy.academyDataRegion`, from the session; one pure function, `agent/tools/video-region.function.ts`): `us` passes with the flag alone, any other registry region (`uae`, `ksa`, `bhr`) passes only with `ai.video.ask.outsideUs` on, and an unknown or unreadable region is refused whatever the switch says; the platform/ai gate (`ai.availability`: the kill switch `ai.engine` and the academy's AI switch); the caller is not an athlete under 18 (C10); the read answers only the coach of the fixture's team (competition's answer, as the caller; anyone else, in this academy or another, gets `not_found`). |
| Whose data, and what is sent to the model | One analysed match of the coach's own team. From video-analysis' **event list and stats only**: event kind, time and clip range, side, a player label and the confidence; per-player numbers (distance, high-speed distance, top speed, sprints, passes, shots, and minutes / involvements when player stats are on) with their confidence. **Never a frame, an image, the video, a position history or a record id** (the match is a handle). Naming (C9): a player of ours is a first name only when the coach confirmed the track, the athlete still has a video analysis consent and their AI consent is a yes (for a child, the guardian's); otherwise "a player of ours", no number, no stats, and only counted. Only a named player has a shirt number or per-player numbers: an unconfirmed track is "a player of ours" and an opponent is "an opponent", with no shirt number and no stats (video-analysis returns neither for them; DPIA video §6). Their events keep only kind, time, side and confidence. No special-category data exists in the read. |
| What it can write | Nothing. The tool only reads. |
| What is stored, and for how long | Nothing new. The answer is a chat answer like row 1 (`ai_drafts`, 90 days; the thread with row 4 on). The tool result lives in the paused-question cache (15 minutes) like any tool result. |
| Sub-processors | Anthropic (Claude API, `inference_geo` "us"; **amended:** for an academy outside the US this is the section 1a exception, with the UAE copy of the data unchanged). No video, frame or image reaches Anthropic or any other provider: video processing stays in me-central-1 on our own open models (`apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`). |
| Risks and mitigations | **(a)** A shirt number of an unconfirmed track points to a child without AI consent (the coach knows the roster). Mitigation: no shirt number and no stats leave video-analysis for any track that is not named (confirmed, video-consented, AI-allowed); opponents likewise. **(b)** The model invents a time or a number. Mitigation: the description says to quote the given ranges only; clip ranges are built on the server. **(c)** A UAE academy's data reaches the US. **Amended:** this is now the recorded exception of section 1a, behind its own off switch. Mitigation: the region gate refuses before the read unless the switch is on for that academy and the rule above holds; an unknown region is refused; what is sent is the event list and numbers only, and a child is named only with the AI consent (and the video analysis consent) whose wording says so (`apps/academorix/docs/src/internal/policies/draft-video-ask-consent-wording-2026-11-17.md`); tested with the real tenancy region and a table of regions. |
| Residual risk | Low |
| Tests | `services/insights/assistant/video-ask.test.ts` (flag off, UAE region with the exception switch off and on, unknown region refused, a US academy with the flag alone, gate off before the read, consent missing → no names, another academy or team → `not_found`); `agent/tools/video-region.function.test.ts` (the region table); `agent/video-ask-facts.test.ts` (naming; no number or stats for an unconfirmed or opponent track even when measured; clip ranges, filters, caps, handle-only input); `video-ask.test.ts` also checks the read returns numbers and metrics for named tracks only. |

**Questions for the owner (DRAFT amendment 18 Nov 2026, not signed).**

1. May an operator turn on `ai.video.ask.outsideUs` for academies outside the US (the section 1a
   exception applied to this tool)? Recommended: yes, per academy, after the consent wording below.
2. Consent wording: add one sentence to the existing "Academorix AI" text, with a new wording
   version, or keep the texts as they are? Proposed text, the choice and what a new version does to
   existing "yes" answers: `apps/academorix/docs/src/internal/policies/draft-video-ask-consent-wording-2026-11-17.md`.
3. The video summaries (`video.match-summary`) have no region rule in code. Leave them under
   section 1a alone (recommended: it is the rule for every other AI feature), or put them behind
   the same switch too (a one-line change; it would turn them off for every UAE academy until the
   switch is on).

## 4. Before each flag turns on in production

| Flag | Must be done first |
| --- | --- |
| All rows | Owner signature in section 7. Anthropic's DPA with the SCCs (or equivalent) on file, and the AWS DPA for Bedrock. Anthropic retention confirmed (ZDR requested) and stated in the privacy policy. The notice and the public AI page updated (section 5). The eval sets for safeguarding, minors, consent, languages, approval and web mode pass against the fake model (plan item 10). |
| `ai.agent` | The family access log shows AI reads ("Academorix AI read attendance for <member>"), or the owner accepts going live without it (section 5). |
| `ai.agent.writeTools` | Approval card lines in Arabic and Russian (DRAFT for the owner's native read). |
| `ai.threads` | When a guardian withdraws AI consent, earlier answers that used that child's records are left out of the history sent to the model. Proposed: leave out any message whose blocks or draft subject name that athlete. |
| `ai.helpDocs` | The corpus drift test is green; no tenant data in the corpus. |
| `ai.workflows.*` | Security review of `identity.memberAuthData` (plan C10). The owner's decision on coach review for family summaries. Opt-in wording confirmed. |
| `ai.webSearch` | A web question that names an athlete the person can see is refused before anything is sent (proposed guard, the same pattern as `specialTerms`). The operator domain list is reviewed (seeded, ACA-1423). Brave and TurboPuffer are signed off in the ACA-1419 pack. |
| `branding.import.contextDev` | context.dev's DRAFT assessment is signed; its sub-processor row and DPA are on file; its endpoint is checked against the provider's docs; on apply, the chosen logo is copied into Academorix storage instead of being linked. |
| `ai.studio.agent` (and Studio AI) | `boardFacts` sends a role or shirt number instead of the label for a token linked to an athlete without AI consent. This also closes the gap in the Studio AI endpoint that is already built; the launch session confirms whether the signed assessment covered that endpoint. |
| `ai.uiTools` (client UI tools) | ADR 0037 is accepted, with the action registry leaving out medical, safeguarding and emergency routes, and with the status-only result (its rule 5). |
| Live Board participant | The phase 4 ADR fixes the flag name and where the draft layer lives and for how long. The row 9 fix is in. |
| `ai.match.halfTime`, `ai.match.reports` | Guardian report wording in Arabic and Russian (DRAFT for the owner's native read). |
| `stories.auto`, `ai.stories.captions` | The community service exists and runs its own photo-consent check on receipt (the contract fake simulates it). The consent text names story captions (see `ai-consent-texts.md` A10, DRAFT). |
| `ai.studio.sessionDraft` | Nothing beyond the row 15 controls (built). |
| `ai.operator.assist` | The owner accepts that a plain ticket can name a person (row 16 (a)); the roster of operators who may triage is reviewed. |
| `ai.video.ask` (row 12) | The video DPIA is signed for the academy's matches. Then a US-region academy needs this flag alone. **Amended (DRAFT 18 Nov 2026):** an academy outside the US also needs the operator to turn on `ai.video.ask.outsideUs` for it, and that only after the owner's word on the amendment and the owner's decision on the consent wording (`apps/academorix/docs/src/internal/policies/draft-video-ask-consent-wording-2026-11-17.md`). **Decided 26 Nov 2026 (ACA-1422):** `ai.video.ask.outsideUs` is the academy's own setting, turned on by an owner or admin after accepting the words; it gates `ai.video.summaries` as well. Video AI stays off in production until a real video runner exists. |

## 5. Notice, public text, sub-processors and decisions

**Notice and public text.** Update the AI notice for what is new: saved conversations (90 days), web
questions sent to a search, scheduled briefs, and the AI acting in the app with the person's approval.
Then bump `AI_NOTICE_VERSION`. A bump asks academies that already have AI on to accept again (D3,
applied 2026-11-13 with `2026-11-13.1`): AI reads as off until an owner or admin accepts the new
version, and Settings → AI says the notice changed. Update the public AI page (`apps/academorix/landing/src/constants/marketing/content/docs/ai.constant.ts`) in the same change.
New Arabic and Russian text is a DRAFT for the owner's native read. The local refusal lines
`CANT_HELP.ar` and `CANT_HELP.ru` in `chat-agent.ts` are already listed as DRAFT.

**Sub-processors.** Anthropic is listed today (United States). Amazon Web Services is listed for
hosting; add Amazon Bedrock (Z.ai GLM-5 only, hosted by AWS, eu-north-1, Sweden) before
`ai.provider.bedrock` turns on. Z.ai is not listed: it has no
access to requests (section 1a). To add: context.dev (row 8, when signed). Web search (row 7, decided 26 Nov, ACA-1423 / AI-D25:
yes, through Anthropic's web search tool, no-record mode only, the operator's domain list):

| Sub-processor | Purpose | Data | Country | Reaches it through |
| --- | --- | --- | --- | --- |
| Brave Software (Brave Search API) | Search index behind Anthropic's web search tool | The search query Claude writes from the person's web question; no record, account or academy data | United States | Anthropic (its sub-processor) |
| TurboPuffer | Search storage behind Anthropic's web search tool | Search queries and results on Anthropic's side; no record, account or academy data | United States | Anthropic (its sub-processor) |

The owner's signature for these two rows goes in the ACA-1419 signature pack. Phase 5 adds a video
provider and a GPU provider under its own assessment.

**Decisions for the owner.** Work starts on the recommended default.

| # | Decision | Recommended default |
| --- | --- | --- |
| D1 | Go live with `ai.agent` before the family access log shows AI reads | No: build the access-log line first (full scope §11) |
| D2 | Family weekly summary: sent straight to the guardian, or held for a coach's review (`apps/academorix/docs/src/internal/standards/AI.md` M4) | Straight to the guardian, for their own consented children only, labelled "AI-generated", after the output checks |
| D3 | Ask academies that already have AI on to accept the new notice | Yes: require the new version on the next AI request from an owner or admin |
| D4 | Saved conversations kept after a member leaves an academy | Keep the 90-day purge; delete at once on account erase (built) |
| D5 | Where the Live Board AI draft layer lives | Only while the AI session runs; deleted on Keep, Stop or session end |
| D6 | Credits | 1,000 per academy and 150 per member each month (full scope §8); the owner may change them |

Decisions already made by the owner (2026-11-11): the Claude API with US inference; per-child AI
consent, opt-in; no direct AI for athletes under 18; video stored in the UAE region (proposed for
phase 5); no face recognition; an Apache-licensed detector unless an Ultralytics licence is bought.

Decision made by the owner (2026-11-12): every AI feature is on from day 1 for every academy, UAE
included, once this addendum is signed. Exactly two providers: the Anthropic Claude API directly
(AI SDK, no gateway, United States) and Amazon Bedrock running Z.ai GLM-5 only, in eu-north-1
(Stockholm) only, in-region, only while its flag is on. Processing outside the UAE is a recorded
exception to the all-data-in-UAE rule; storage stays in the UAE; the defaults stay off until the
owner signs. Confirmed by the owner directly to the launch session on 2026-11-12 (section 1a).

## 6. Out of scope here

- **Model routing and prompt caching** (plan item 8): same provider, no new data. Haiku 5.5 gets no
  server-side fallback; a refusal shows as "AI refused".
- **Eval sets** (item 10): fake model and fixture data only in CI. Live evals are a manual operator
  script against a dev backend.
- **Credits ledger, hints and the AI look** (phase 4): counts only; hints are in-app only and never
  appear on safeguarding, medical or emergency items or in push text.
- **Video and performance analysis** (phase 5): needs its own assessment (draft: `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`) and a separate "video
  analysis" consent per child.

## 7. Sign-off

Counsel reviews this addendum, with its 18 Nov amendments and the 25 Nov US-inference addendum, in
the AI sign pack (`cbc6fc6270:docs/history/reviews/ai-sign-pack-2026-11-26/README.md`, parts A and B, ACA-1419) before
the owner signs here.

By signing, the owner extends the signed AI privacy assessment to the rows in section 3, on the
conditions in section 4 and the decisions in section 5, and records the processing-location
exception in section 1a. Once signed, the launch session turns the approved rows on for every
academy from day 1.

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Rows approved (1 to 11, or a list) | |
| Conditions or changes | |
