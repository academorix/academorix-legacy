# AI retention schedule (draft for the owner)

Status: draft, 2026-11-12. Scope item 6 in `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` §10. Rows marked
**built** describe the code on this branch; rows marked **proposed** are not built and start on the
default shown. The academy can lengthen a period where the table says so, never shorten it below the
floor (the same rule as `apps/academorix/docs/src/internal/policies/tenant-erasure.md`). Raw video is the one exception: its period is
a maximum, not a floor.

## 1. Rules that hold for every row

- No prompt or answer text is ever stored by the AI engine (`services/platform/ai`), logged or put in
  the audit. Text is stored only where the person needs it back: their saved conversations and their
  drafts, both in `services/insights/assistant` under RLS (ENABLE + FORCE), readable by that person only.
- Never sent to a model, so never stored by the provider: safeguarding records, medical records, message
  text, a child without a current guardian "yes" for AI, any under-18 athlete's own questions.
- Deletion is a hard delete, run per academy by a daily job. A job that fails for one academy logs the
  academy id (never content) and tries again the next day.
- Backups roll off on their normal cycle, as for all other data.

## 2. Schedule

| Data | What it holds | Kept for | Then | State | Where |
| --- | --- | --- | --- | --- | --- |
| **Saved conversations** | thread title, questions, checked answers, answer blocks, question-picker answers, tool names (never arguments or results) | **90 days after the last message** | thread and messages deleted (daily, 03:55 UTC) | built | `assistant_threads`, `assistant_messages`; `thread-retention.ts`, cron `assistant-thread-retention` |
| **Saved prompts** (single-answer path) | the text a person typed | **90 days** from when it was asked | deleted (daily, 03:50 UTC) | built | `assistant_requests`; `retention.ts`, cron `assistant-prompt-retention` |
| **AI drafts** and feedback on them | the draft, its check results (a held draft keeps no text), thumbs and "wrong" reports | **90 days** from creation | draft and feedback deleted (daily, 03:45 UTC) | built | `ai_drafts`, `ai_feedback`; `drafts.ts`, cron `assistant-draft-retention` |
| Approved output | what the person saved after approving (a note, a message, a plan) | the retention of the record it was saved to | follows that record | built | the target service (for example messaging: 7 years for a minor, 2 for an adult) |
| **Match reports** (`match_report_drafts`) | the report text copied from the AI draft | a draft or discarded report: **90 days** from creation. An approved report: **7 years** from its approval when it concerns an under-18 (the subject child; for a coach or owner report, any under-18 in the squad; an unknown date of birth counts as under 18), **2 years** otherwise, fixed at approval (`retain_until`) | deleted (daily, 03:57 UTC); the academy's erasure and a member's erasure (drafts they made) remove rows sooner | built | `match-report-retention.ts`, cron `assistant-match-report-retention`; the same 7 / 2 rule as messages (`recordRetainUntil`) |
| A paused question | the conversation the model saw, the record handle map, a pending question or approval token | **15 minutes** | expires | built | cache `assistant/turn/…`, `assistant/confirm/…` |
| A question's budget | last step, tokens so far | **30 minutes** | expires | built | cache `ai/turn/:tenant/:user/:turn` |
| **Usage detail** | per call: who, capability, model, provider, token counts, cache and web-search counts, outcome (no text) | **13 months** (academy setting `retention.ai.usageMonths`; 13 is the floor) | folded into monthly totals without the user id, then deleted (daily, 03:55 UTC) | built | `ai_usage`; `services/platform/ai/retention.ts`, cron `ai-usage-retention` |
| **Usage totals** | per month, capability, provider and outcome: calls and tokens (and, when built, cost and credits) | the life of the academy | deleted at academy erasure | built | `ai_usage_monthly` |
| Credits ledger additions | cost in micro-dollars per call, credits per question | as usage detail and totals above | as above | proposed | `cbc6fc6270:docs/plans/ai-credits-proposal.md` §3.3 |
| Audit events | `ai.generated` and writes approved through AI: actor, capability, model, record ids read, counts | the audit log's own retention (`retention.audit.years`) | purged by the audit retention | built | `services/platform/audit` |
| Family access log lines | "Academorix AI drafted from attendance for Coach Y" | the access log's retention | as the access log | proposed (scope §11) | `services/care/safety` |
| AI consent decisions | per child (guardian) or adult athlete: yes / no, who, when | as the consent ledger (append-only; it is the proof) | as the consent ledger | built | `services/care/safety` consent kind `ai` |
| Product analytics events | catalogued enums, counts, public ids (see `cbc6fc6270:docs/plans/ai-analytics-events.md`) | the PostHog project's retention | owner sets it in PostHog | built (catalogue proposed) | PostHog, after consent |
| Dictation audio | spoken question on mobile | **never leaves the device**; only the text is sent | — | proposed (phase 4) | on-device speech to text |
| Provider copy (Anthropic) | what was sent and returned for one call | not used for training; zero data retention: declined by Anthropic, 30 Nov 2026; standard API retention applies (Anthropic's commercial terms) | — | owner to confirm the period in the DPA | Claude API, inference in the United States; the default for non-athlete requests (owner decision 2 Dec 2026, ACA-2554); athlete data goes here only while `ai.provider.anthropicAthleteData` is on, and the gate stays off in production unless counsel approves Anthropic's standard retention and no-training terms for athlete data in writing (CTO ruling, 2 Dec 2026) |
| Provider copy (Amazon Bedrock) | what was sent and returned for one call | not passed to the model maker (AWS's stated rule for Bedrock) | — | as the AWS terms | Sweden, eu-north-1 (Stockholm); the mapped fallback route for non-athlete requests (ACA-2554; the platform default from ACA-2892 until 2 Dec 2026), and athlete data's route, on the non-Claude models in the model map, while `ai.provider.anthropicAthleteData` is off. A non-athlete request that fails on Bedrock may retry once on the Claude API; an athlete request never retries to Anthropic |

## 3. Video and performance (phase 5, not built)

Everything here is **proposed**. It needs the video-analysis DPIA and a separate guardian consent kind
"video analysis" before anything is built.

| Data | Kept for | Then | Notes |
| --- | --- | --- | --- |
| **Raw match video** | **30 days** from upload or recording [default] | deleted from object storage | Stored in Qatar (Doha, GCP me-central1; ADR 0073), private bucket, signed URLs only; processed in Doha, or as a transient copy on the EU GPU job (europe-west4) with the owner's assessments, us-central1 only as a declared fallback (off); nothing is kept where it is processed. An academy may shorten it; lengthening it needs the owner's sign-off. (Earlier plan, history: the UAE, AWS me-central-1.) |
| Analysis frames and keyframes | the length of the processing job | deleted when the job ends | never stored in a database; a keyframe sent to Claude vision is not kept by us after the call |
| Clips (short cuts of a player or event) | the academy's retention for performance data | deleted | deleted at once when the child's video-analysis consent is withdrawn |
| **Derived stats** (events, per-player time series, team reports) | the academy's retention for performance data (same rule as wearable data today) | deleted | no raw frames, no faces; identity comes from jersey number and the coach's confirmation, never face recognition |
| Track ↔ athlete links | as derived stats | deleted | on consent withdrawal the link is removed, so the child's numbers leave reports; team totals without the child stay |
| Labelled evaluation set | until the owner retires it | deleted | consented academy footage only; consent per child; kept apart from customer data |

## 4. Erasure paths

| Trigger | What happens | State |
| --- | --- | --- |
| A person deletes a saved conversation | deleted at once with its messages | built (`threads.ts`) |
| A member's account is erased (`identity.account-erased`) | in every academy: their saved prompts, waitlist entry, saved conversations, drafts and the feedback on them, and feedback they gave are deleted; their usage rows stay for the academy's counts but the user id becomes a fixed "erased" id | built (`assistant/member-erasure.ts`, `ai/member-erasure.ts`) |
| An academy is closed (`tenancy.tenant-erasure-requested`, `due` after the 30-day grace) | every AI and assistant table of the academy is hard-deleted, usage totals included | built (`assistant/erasure.ts`, `ai/erasure.ts`, `apps/academorix/docs/src/internal/policies/tenant-erasure.md`) |
| A guardian withdraws a child's AI consent | the next request leaves the child out (every builder asks safety on each call) | built |
| … and drafts already made about that child | today they expire within 90 days. **Proposed:** delete at withdrawal every draft whose subject is that child | proposed |
| A guardian asks for the AI outputs about their child | answered through the normal data-access request from drafts still within 90 days and the audit's record ids | built (process) |
| Video-analysis consent withdrawn | clips deleted, track links removed, no new processing | proposed (phase 5) |
| An academy turns AI off | nothing is deleted; the periods above keep running | built |

## 5. Decisions for the owner

| Decision | [default] |
| --- | --- |
| Conversations | 90 days after the last message |
| Drafts | 90 days from creation |
| Usage detail | 13 months, then monthly totals without the user id |
| Raw video | 30 days |
| Derived stats and clips | the academy's performance-data retention; clips deleted on consent withdrawal |
| Drafts about a child after AI consent is withdrawn | deleted at withdrawal |
| Provider retention | zero data retention: declined by Anthropic, 30 Nov 2026; standard API retention applies. State the period that applies in the DPA and the privacy policy. Routing (CTO ruling 2 Dec 2026, ACA-2554): non-athlete requests go to the Claude API (the default), with Amazon Bedrock (Sweden, eu-north-1) as the mapped fallback; athlete data goes to the Bedrock non-Claude models in the model map while `ai.provider.anthropicAthleteData` is off. The gate stays off in production unless counsel approves Anthropic's standard retention and no-training terms for athlete data in writing; there is no zero-retention condition |

## 6. Provider settings (no training, zero data retention)

Added 2 December 2026 (ACA-2554, legal v2.2 item T08). The settings each AI provider account must hold,
and the evidence to file for each. The v2.2 Responsible AI policy (§3) says external providers must be
contractually barred from training on customer data and that "configuration and contracts must be verified
before activation". The code never assumes a setting below: it routes by the legal text in force and the
academy's choice (`ai-route-lineage.md`). What each route sends, logs and caches is in that file.

| Provider account | Setting | Required value | State today | Evidence to file |
| --- | --- | --- | --- | --- |
| Anthropic, Claude API (platform key) | Training on API inputs and outputs | Off (no training) | Anthropic's commercial terms say so | The signed commercial terms or order form naming no training, with the date |
| Anthropic, Claude API (the default route since 2 December 2026) | Zero data retention | Not a condition (declined) | **Declined by Anthropic, 30 November 2026.** Standard API retention applies. Athlete data goes to the Claude API only while `ai.provider.anthropicAthleteData` is on; the gate stays off in production unless counsel approves Anthropic's standard retention and no-training terms for athlete data in writing (CTO ruling, 2 December 2026) | Anthropic's written answer, and the retention period that applies, stated in the DPA and the privacy notice |
| Anthropic, Claude API | Inference location (`inference_geo`) | "us" | Set by the engine on every call (`ai.anthropic.inferenceGeo`) | None beyond the code; any other value needs the DPIA revised first (`ai.anthropic.globalAssessed`) |
| Anthropic, Claude API | Prompt caching | On only for the platform's prompt prefix and a question's own steps | On in staging and production (`ai.promptCaching`); short provider-side lifetime | Anthropic's prompt caching terms, filed with the retention answer |
| Anthropic, web search and fetch | Server tools for web mode | Allowed domains only | `ai.webSearch` off in production; domains from `ai.webSearch.allowedDomains` | The name and place of Anthropic's search provider, for the DPA annex |
| Amazon Bedrock (platform AWS account) | Inputs and outputs passed to the model maker or used for training | No | AWS's stated rule for Bedrock | The AWS service terms clause and the AWS DPA, with the date read |
| Amazon Bedrock | Model invocation logging | Off | Not set by code; an account setting | A dated record of the account's Bedrock settings page in each Region used |
| Amazon Bedrock | Region | Sweden, eu-north-1 (Stockholm), under every legal version (CTO ruling, 2 December 2026) | eu-north-1 in every environment (`ai.bedrock.region`) | None beyond the code; customer-facing texts that name another Region are corrected in ACA-3058 (`ai-route-lineage.md` R5) |
| The academy's own Claude API key | All of the above | The academy's own agreement with Anthropic | Billed and held in the academy's account | None from us; the console says so where the key is set |

Owner steps (needs owner, ACA-2554): file the signed no-training vendor settings above, with Anthropic and
AWS (Anthropic declined zero data retention, so it is not a condition). Until they are filed, the public
texts make no provider no-retention promise (the website guard `ai-retention-claims.test.mjs` holds that).
