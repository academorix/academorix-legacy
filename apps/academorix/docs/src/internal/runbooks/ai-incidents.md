# AI incident runbook

**DRAFT for the owner's review (2026-11-12).** Scope document 8 in
`cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` section 10. Use it with the general runbook
`apps/academorix/docs/src/internal/runbooks/incident.md` (status page, rollback, post-mortem). Names only; no secret values.

Related: `apps/academorix/docs/src/internal/policies/ai-acceptable-use.md`, `services/platform/ai/README.md`, `apps/academorix/docs/src/internal/standards/ai.md` §2.12 and §5.5.

**The first rule:** switching AI off is always safe. Every other feature keeps working. When in doubt,
switch off first and find the cause after.

## 1. Who does what

| Role | Does |
| --- | --- |
| On-call (named in Better Stack, `incident.md` §1) | Notices, switches off, opens the incident, keeps the timeline |
| Platform Operator (operator app, second factor) | Sets flag overrides, runs the model check |
| Owner | Decides on keys, provider billing, model or provider changes, switching back on after a harmful-output or data incident, and what academies are told |
| Academy owner or admin | Turns AI off or on for their academy and sets its monthly cap (Settings → AI) |
| Owner or Qossai, with the privacy drafter (AI) | Data exposure: the owner or Qossai decides and sends the 24-hour notice and the 48-hour update to the academy under the breach procedure; the privacy drafter drafts it, the DPIA update and the facts the academy needs for regulators |

## 2. The switches

All AI flags live in `packages/academorix/api/src/core/flags.ts` and are read on the server on every call, so a
change takes effect on the next call without a deploy. Operators set them in the **operator app**:

- **Feature flags** screen: the platform-wide (global) override.
- **An academy's page** → "Feature flags for this academy": the tenant override.

Every override needs a reason. Config keeps the history, and a tenant override is written to that
academy's audit log as `feature_flag.overridden`. The order is: catalogue default → global → tenant. No AI
flag allows a per-user override.

| Switch | Who | Effect |
| --- | --- | --- |
| `ai.engine` (platform kill switch) | Operator, global only | The engine refuses every call before any provider is contacted, for every academy. People see "Academorix AI is not available right now". Fails closed: if the flag can't be read, no call is made. |
| Academy switch (`ai_settings.enabled`) | Academy owner or admin, Settings → AI | AI off for that academy only: "Academorix AI is turned off for this academy". Audited. |
| Academy monthly cap | Academy owner or admin, Settings → AI | AI stops for that academy when the cap is reached. Top-up credits never lift it. |
| `ai.agent` | Operator, global or tenant | Off: the chat goes back to the single-answer path (no tools, no questions, no blocks). |
| `ai.agent.writeTools` | Operator, global or tenant | Off: the agent only reads; no approval cards, no bookings or cancellations. |
| `ai.threads` | Operator, global or tenant | Off: no new conversations are stored; the list is empty. Stored ones still purge after 90 days. |
| `ai.agent.turnTokenCap` | Operator, global only | Lower it to cut the tokens one question may use (default 60000). |
| `ai.anthropic.model` | Operator, global only, **owner decides** | Changes the model id. Run the model check first. |
| `ai.anthropic.inferenceGeo` | Operator, global only, **owner decides** | `us` by owner decision. Never change it to work around an incident. |
| `ai.provider.bedrock`, `ai.provider.default`, `ai.provider.byCapability`, `ai.bedrock.region` | Operator, global only, **owner decides** | Bedrock off by default. When on, it runs the model tiers in eu-north-1 (models and Region locked to allow-lists; anything else is refused). No web search, vision or prompt caching there. Not an incident fallback (`apps/academorix/docs/src/internal/standards/ai.md` §11). |
| `ai.model.deep` / `.main` / `.fast` (Ops → Flags → AI model tiers) | Operator, global only, **owner decides** | Which Bedrock model each tier runs (deep: Kimi K2.5 or GLM-5; main: GLM-5, MiniMax M2.5 or Kimi K2.5; fast: GLM-4.7 Flash, MiniMax M2.5, or gpt-oss-20b once priced). A throttled or failing model moves once to its tier's fallback by itself (fast: GLM-4.7 Flash → MiniMax M2.5). To take a misbehaving model out, set its tier to another allowed model. From 2027-01-29 Ops warns beside any tier still on GLM-4.7 Flash (end of life 2027-03-30). |
| `ai.fallback.crossProvider` (Ops → Flags) | Operator, global only | On by default: a call that failed on the provider's side may run once more on the other provider (Bedrock ↔ Claude API), only where the legal text in force names it. Off: no call moves between providers (the model fallback inside Bedrock still runs). |
| Planned flags (phases 2 and 3) | Operator | `ai.helpDocs`, `ai.webSearch` + `ai.webSearch.allowedDomains`, `ai.workflows.coachBrief` / `familyWeekly` / `termReports`, `ai.studio.agent`, `ai.promptCaching`, `ai.routing.smallModel`. Each can be switched off on its own once it lands. |
| Rollback | On-call, `incident.md` §3 | For a bad prompt or code release. |

Fixed in code (a change needs a deploy): 20 calls a minute per person, 600 an hour per academy, at most
6 steps per question.

**Model check:** a Platform Operator can run `POST /ai/operator/check-models`. It makes one tiny call per
configured provider and reports `callable`, `key_rejected`, `no_credit`, `not_callable`, `not_configured`
or `failed`. Settings → AI shows the last result. No academy data is sent.

**Model tiers: staging smoke check** (ACA-2616). After a staging roll that changes the tiers, the
Bedrock key or the IAM policy, a Platform Operator runs `POST /ai/operator/tier-smoke`. It calls every
model on any tier's allow-list once, through the engine's real Bedrock path (the model's adapter, the
Region in effect, the platform's `BedrockApiKey`), with the fixed prompt "ping" and no academy data,
and answers per model `pass`, `fail` (with `key_rejected`, `no_credit`, `not_callable` or `failed`, the
HTTP status and the provider's error type, never its text) or `skipped` (`not_offered`: no offer, so no
price, in the Region; such a model is never called), plus each tier's model in effect and its fallback.
`pass: true` means every tier has a model and every model in effect, and every offered fallback, passed.
It is not metered (no `ai_usage` row, no credit) and records each outcome for the provider health line
and the fallback. It needs `ai.engine` on and the Bedrock secret set, not `ai.provider.bedrock`; it
obeys the AI route gate (legal v1.0: Bedrock in eu-north-1 only) in every environment. Three runs per
operator per 10 minutes.

**"Academorix AI is stopped: legal version … has no approved list"** (`ai_route_legal_version_unknown`):
the legal version in force (`LEGAL_VERSION`) has no entry in `LEGAL_AI_ROUTES`
(`services/platform/ai/src/modules/ai/functions/bedrock-route-gate.function.ts`), so every AI call fails closed. Add the version's
approved provider and Region list, exactly as its approved text names them, and deploy. A refusal
naming a Region or an inference location (`ai_bedrock_route_region_refused`, `ai_claude_route_refused`)
means a flag points outside what the legal text names: put `ai.bedrock.region` back to eu-north-1 or
`ai.anthropic.inferenceGeo` back to `us`.

How to run it, from the repo root (an operator's own session token, copied from the signed-in Ops
console after a fresh second factor; never paste it into a file or a chat):

```bash
cd ~/Projects/figentra/products/academorix-legacy
read -rs ACADEMORIX_OPS_TOKEN && export ACADEMORIX_OPS_TOKEN
ACADEMORIX_API_URL=https://<staging API host> pnpm academorix deploy ai-tier-smoke
unset ACADEMORIX_OPS_TOKEN
```

The script prints one line per model and exits 0 when the run passes, 1 when it does not, 2 on a
request error. A `fail` with `not_callable` and HTTP 403 (`AccessDeniedException`) means the IAM user
behind `BedrockApiKey` lacks that model or the `bedrock-mantle` actions (`infra/platform`
`bedrock-access-stack.ts`, deployed through `infra-platform.yml`); 404 means the model is not served on
Mantle in that Region.

The probe is text only, so Kimi K2.5 is checked for the vision tier as a text call (key, access and
model); no image is ever sent by the smoke check. The vision tier's fallback in the report is GLM-5,
which answers without the image.

After the first passing run on staging, narrow the IAM grant: the `MantleInference` statement allows
`bedrock-mantle:CreateInference` on `arn:aws:bedrock-mantle:eu-north-1:<account>:project/*` (still
pinned to the Region and the account) until the default project's exact ARN is confirmed. Read it from
the passing call (CloudTrail `CreateInference` event's resource on the staging account), replace the
wildcard in `bedrock-access-stack.ts` with that exact ARN, update its stack test, and roll it through
`infra-platform.yml`.

## 3. Incidents

### 3.1 Wrong or harmful output

An answer is false, unkind, in the wrong language, ranks a child, or uses a health or safeguarding word.

- **Noticed by:** thumbs down or "wrong" on the answer; a support ticket; an academy or family report; held
  drafts (check results are stored on each draft). Planned (`apps/academorix/docs/src/internal/standards/ai.md` §5.5, not built): alerts when the
  check failure rate passes 5% in an hour.
- **Switch:** one academy → tenant override `ai.agent` off, or ask the academy to switch off. A capability
  everywhere → global override of that capability's flag. Anything harmful about a child → `ai.engine` off.
  If special-category data appeared, follow 3.2 instead.
- **Who decides:** on-call switches off. The owner decides when it goes back on.
- **Telling people:** reply to the person who reported it. Tell the academy owner if it was their academy.
  If the text reached a family (a coach approved and sent it), the academy tells the family; we give them
  the facts and a draft message.
- **Recorded:** the incident issue with the timeline, the draft id, capability, model and the stored check
  results. Prompts and outputs are never in logs. Drafts are readable only by the person who asked, so ask
  them for a screenshot; keep it with the incident under restricted access and delete it at close. Add a
  case to the eval set using fixture data only.

### 3.2 A data exposure

AI showed someone data they should not see: another family's child, another academy's records, a child
without AI consent, an under-18 athlete, or any safeguarding, medical or message content.

- **Noticed by:** a report; a held draft with a leak; an isolation or eval test failing; the audit.
  Planned: any leak classifier hit pages on-call and switches the capability off.
- **Switch:** `ai.engine` off at once, platform-wide. Do not wait for the cause.
- **Who decides:** the owner or Qossai, under the breach procedure. AI stays off until the owner agrees the fix.
- **Telling people:** the affected academy without undue delay: initial notice within 24 hours of becoming aware and an update within 48 hours (DPA v2.2 section 7; this also meets DPA v1.0 section 10 and pilot agreement v1.5 clause 6.5), following the breach procedure (`apps/academorix/docs/src/internal/runbooks/breach-procedure.md`).
  The academy decides how to tell families; we help with the text. The legal steps follow `apps/academorix/docs/src/internal/policies/legal/` and
  `incident.md` §2.4. Update the status page if AI is off platform-wide.
- **Recorded:** who saw what, when and on which surface (record ids, never the data itself); the
  `ai.generated` audit records and `ai_usage` rows for the window; the consent state from the consent
  ledger; the cause, the fix and the test that now covers it. Check whether the DPIA needs a change.

### 3.3 Prompt injection

Text in a record (a note, a goal title, a board label) or on a web page tries to steer AI.

- **What already protects us:** only allow-listed fields are read; tool results are data, never
  instructions; a write needs the person's press on a server-built card with a single-use token, and the
  model cannot approve; web turns (planned) have no record tools, no write tools and no history.
- **Noticed by:** an odd answer; an approval card the person did not ask for; a report.
- **Switch:** `ai.agent.writeTools` off first (global, or tenant for one academy), then `ai.agent` if
  answers are still steered. `ai.webSearch` off once it exists. **If any write ran without a person's
  press, treat it as a security incident: `ai.engine` off and follow 3.2.**
- **Who decides:** on-call switches off. The owner decides when it goes back on, after a security review.
- **Telling people:** the academy whose record carried the text. If a booking or cancellation happened,
  the academy tells the family affected, and the write is undone through the normal screens.
- **Recorded:** the id of the record that carried the text (not the text in logs); the
  `assistant.tool_executed` audit entries (tool and ids); the fix; a red-team eval case.

### 3.4 Provider outage, key or credit problem

- **Noticed by:** people see "AI isn't available right now"; logs show the provider's HTTP status and
  error type (never the prompt or the key); Settings → AI model status; the model check; Anthropic's
  public status page.
- **What to do, by model check result:**
  - `failed` (overload, rate limit): wait and run the check again. It is not a lasting state.
  - `key_rejected`: the owner rotates `AnthropicApiKey` in Encore. A human sets it. Never paste a key into
    an issue, a chat or a file.
  - `no_credit`: the owner fixes billing in the Anthropic console.
  - `not_callable`: the owner picks a callable model; an operator sets `ai.anthropic.model`, then runs the
    model check again.
- **Do not** turn on Bedrock or change the inference location as a workaround. Both are owner decisions.
- **Switch:** for a long outage, `ai.engine` off so people get one clear message.
- **Who decides:** on-call diagnoses. The owner decides keys, billing and model changes.
- **Telling people:** the status page after 30 minutes, updated every 30 minutes (`incident.md`). Nothing
  extra for families beyond the in-app message.
- **Recorded:** times, status codes and model check results. No key values.

**An academy out of credits is not an incident.** The message is "This academy has used this month's AI
allowance". Support explains the plan allowance, top-up credits and the academy's own cap (top-ups never
lift the cap). The owner sets prices and allowances (proposed: 1,000 credits per academy, 150 per member).

### 3.5 A cost spike

- **Noticed by:** the Anthropic console usage and billing alerts (the owner sets them); token counts in
  `ai_usage` by academy, capability and step; Settings → AI month usage. Planned, not built: the platform
  spend cap with alerts at 50%, 80% and 100%, owner alerts at 80% and 100% of an academy's credits, the
  operator per-academy spend view, and an alert when cost per action passes 1.3 times the model.
- **Usual causes:** one academy with heavy use, repeated Regenerate, low cache hits, a model change, a
  scheduled workflow running more than once.
- **Switch:** lower `ai.agent.turnTokenCap`; tenant override `ai.agent` off for the heavy academy (tell its
  owner); ask the academy to set a monthly cap; switch off the workflow flags once they exist; `ai.engine`
  off as the last step.
- **Who decides:** the owner decides on spend. On-call may lower the token cap or switch off one
  capability straight away.
- **Telling people:** the academy owner if their AI is limited. Nothing to families.
- **Recorded:** the `ai_usage` figures by academy and capability, each override with its reason (kept in
  config history), and the cause.

## 4. Switching back on

1. The fix is merged and released through CI.
2. The eval set passes the release bar: 100% on leakage and must-not-mention cases (`apps/academorix/docs/src/internal/standards/ai.md` §5.1).
3. The owner agrees (always after 3.1 harm to a child, 3.2 or 3.3).
4. Remove the override with a reason. Watch answers, held drafts and errors for one hour.
5. Tell the people who were told about the incident that AI is back.

## 5. After every incident

- A short post-mortem in the issue: timeline, cause, fix, prevention (`incident.md` §2.5).
- A new eval case from fixture data, never real child data.
- Update this runbook and, if a data category changed, the DPIA.

## 6. Message drafts

English only here. Arabic and Russian versions are written per incident and are DRAFTS for the owner's
native read.

- **Status page:** "Academorix AI is paused while we fix a problem. Everything else works as normal."
- **To an academy owner:** "We paused Academorix AI for your academy on <date> at <time> because <one plain
  sentence>. No other feature was affected. <What we are doing.> We will update you by <time>."
