# DPIA addendum: Academorix AI in production, processing outside the hosting region (ACA-2253)

**Draft for counsel review. Not legal advice. Not signed. Not sent or published.**

| | |
| --- | --- |
| Who reviews | 1. Layla (privacy) checks the facts. 2. Outside counsel reviews the law. 3. The DPO (FIG-84), once named, signs section 12. 4. The owner signs last. |
| What we need back | Section 11 answered, question by question. A result for section 12: approved, approved with changes (listed), or not approved (with the reason). Any change counsel requires, such as an age gate or a UAE or EU inference region, written as a follow-up for the owner. |
| By when | TO SET |
| One-page summary | `docs/reviews/ai-inference-counsel-2026-11-26/counsel-summary.md` |
| Proposed public wording | `docs/reviews/ai-privacy-notice-2026-11-26/` (ACA-1444): privacy policy text, sub-processor lines, store privacy labels |

Prepared 25 Nov 2026 by Layla (Privacy, an AI role of the Figentra team). Finished 26 Nov 2026 for the
CTO's "apply all recommendations" instruction. Facts come from the code on `development` at
`8b099f243c` and from the Linear records named in each line. Where a fact is unknown, the text says
**TO CONFIRM**. Where the law decides, the text says **for counsel**.

This addendum builds on `apps/academorix/docs/src/internal/policies/dpia-ai-agent-addendum.md`, which covers each AI feature row
by row. Its sign-off (section 7) is still blank. This addendum covers only two things: switching AI
on in production, and the processing outside the hosting region that follows.

The legal entity is "Figentra Technologies FZ-LLC". Licence details are added when the new certificate
arrives (ACA-2113). Counsel confirms the controller and processor roles (FIG-81).

**Amendment, 30 Nov 2026 (ACA-2872 r7, owner-approved).** The wording people accept no longer names a
model and no longer says "if Academorix switches to it": the academy notice
(`console.assistant.notice.to`, `AI_NOTICE_VERSION` 2026-11-30.1, r6), the guardian's and the adult
athlete's AI consent (`mobile.safety.consentKind.ai.description` and `.descriptionSelf`,
`AI_CONSENT_TEXT_VERSION` 2026-11-30.1, r7) and the Bedrock row of `apps/academorix/docs/src/internal/policies/sub-processors.md`.
Every processor, place, hosting and no-training statement in them is word for word the same; only the
model clause and the "if Academorix switches to it" clause were removed (old and new text:
`apps/academorix/docs/src/internal/policies/ai-consent-texts.md`, A1 and "A2 and A2a, model-neutral"). This addendum is the dated
record of 25 and 26 Nov and is not rewritten. Where it names the model (the rows of 12 and 26 Nov in
section 1, the table in section 2, the provider tables in section 6) or quotes the old words (section 8,
"The wording people accepted no longer matches the default provider"), read that as the state on those
dates. The new versions re-ask academies (decision D3) and guardians through the existing mechanism;
whether earlier yes answers stay valid is still the question for counsel in section 11.

**Amendment, 2 Dec 2026 (ACA-2554, ACA-3058).** From the AWS cutover the Claude API in the United States is the
default provider for requests without athlete data. Read sections 2, 6, 8, 9 and 10 with that in mind; the lines that
say Bedrock is the default describe 26 Nov to the cutover. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. Athlete data, children's
included, stays on Amazon Bedrock in Sweden, whatever the academy chose, while the operator gate
`ai.provider.anthropicAthleteData` is off (off in production). It would go to the United States only if counsel
approves Anthropic's standard retention and no-training terms for it in writing, and then only for an academy that has
explicitly chosen the Claude API, never under the platform default. Signed by the owner on 2 Dec 2026 (FIG-88, "I sign
the AI texts"); counsel reviews after launch.

## 1. The decisions this addendum records

| Date | Who | Decision | Source |
| --- | --- | --- | --- |
| 11 Nov 2026 | Owner | Launch provider is the Claude API (Anthropic). Inference is pinned to the US. | `services/platform/ai/inference-geo.ts:1-10`; `flags.ts:808-821` (`ai.anthropic.inferenceGeo`) |
| 12 Nov 2026 | Owner | AI on for every academy, UAE included. Processing outside the UAE is a recorded exception. Storage does not move. Bedrock runs Z.ai GLM-5 only, in eu-north-1 only. | `bedrock-policy.ts:1-20`; `dpia-ai-agent-addendum.md` §1a |
| 22–25 Nov 2026 | Owner | Production is hosted on Google Cloud in Doha, Qatar (`me-central1`) until AWS UAE is ready. (Since 3 Dec 2026: AWS in Milan, Italy, eu-south-1, for now; the interim EU hosting, ACA-3137.) Real academy data may go there from launch ("Yes, I accept", 25 Nov, ACA-2342). | DPA v1.0 §8; privacy policy v1.0 §10 |
| 25 Nov 2026 | Owner, via the CTO | "Enable all AI day 1", including AI used directly by athletes under 18. The CTO recommended keeping minors off until this addendum is signed. The owner chose "No, enable all". | ACA-2253 description |
| 25 Nov 2026 | CTO | Production runs the Claude API first. Bedrock is the fallback, off in production. No automatic fallback. | ACA-2253 comment, 25 Nov; `apps/academorix/docs/src/internal/runbooks/ai-provider-per-environment.md` |
| 26 Nov 2026 | Owner ("set it to Bedrock GLM-5 for now") | Production flag store overrides written by the CTO: `ai.engine` = on, `ai.provider.bedrock` = on, `ai.provider.default` = "bedrock". So **Bedrock GLM-5 in eu-north-1 (Sweden) is the production default provider**, and the Claude API (US) is the second. | ACA-2391 |
| 2 Dec 2026 | Owner, and CTO rulings the same day | Claude models are not available to us on Amazon Bedrock. The platform default becomes the Claude API (Anthropic), inference in the United States; Amazon Bedrock (eu-north-1, Sweden) stays as the mapped fallback; one per-task model map for both. The production switch happens at the AWS cutover. A request without athlete data follows the academy's choice, and if it fails on Bedrock it may be retried once on the Claude API. The operator gate `ai.provider.anthropicAthleteData` is the master for athlete data: while it is off, athlete data runs only on the Bedrock non-Claude models in eu-north-1, whatever the academy chose, with no retry or fallback to the Claude API. Anthropic declined zero retention, so the gate stays off in production unless counsel approves in writing Anthropic's standard retention and no-training terms for athlete data. Even with the gate on, athlete data goes to the Claude API only for an academy that has explicitly chosen it; the platform default never sends athlete data there, and default academies keep it on Bedrock in eu-north-1. | ACA-2554, ACA-3058 |

The 26 Nov change replaces the 25 Nov CTO ruling on the provider order. The other rulings stand.
The 2 Dec change replaces the 26 Nov provider order from the AWS cutover, and the athlete-data exception for an
academy's own Claude API choice from the release that carries ACA-2554 (on development 2 Dec 2026).

## 2. What runs in production today

**Switches, read per call** (`services/platform/ai/AGENTS.md`):

- AI runs only when all three hold:
  - the platform kill switch `ai.engine` is on, read from the flag store (it fails closed);
  - the academy's own switch `ai.enabled` is on;
  - an owner or admin of that academy has accepted the current AI notice, version `2026-11-23.1`
    (`packages/academorix/domain/src/assistant.ts:48`).
- Code defaults: `ai.engine` is off in production (`flags.ts:733-740`). `ai.enabled` is off for
  every academy (`services/platform/ai/settings-definitions.ts`). The 26 Nov override turned
  `ai.engine` on.
- On 26 Nov one academy had `ai.enabled` on and the notice accepted: the App Review academy
  ("Academorix Demo Academy", slug `review`, demo data). **TO CONFIRM:** which real academies have
  turned AI on since.
- On 26 Nov every production call failed at the provider with a 400 error. A fix was in progress on
  `fix/ai-provider-400-2026-11-26` (ACA-2391). **TO CONFIRM:** whether the fix is deployed.

**Providers** (`services/platform/ai/provider-policy.ts`, `provider-features.ts`):

| Provider | Model | Where inference runs | When it is used in production |
| --- | --- | --- | --- |
| Amazon Web Services, Amazon Bedrock | Z.ai GLM-5 (`zai.glm-5`), main and small tier | eu-north-1, Stockholm, Sweden. In-region only. The server refuses any other region or model. (`bedrock-policy.ts`) | Default for every academy that follows the platform default (26 Nov override) |
| Anthropic, Claude API | `claude-sonnet-5-5` main, `claude-haiku-5-5` small | United States (`inference_geo` "us"). "global" is refused unless an operator also turns on `ai.anthropic.globalAssessed`, which is off everywhere. (`inference-geo.ts`, `flags.ts:813-834`) | When an academy chooses "Anthropic" in Settings → AI; for web search, which Bedrock cannot do; and if an operator sets a per-capability override |

Rules that limit where a request goes:

- An operator's per-capability override to Bedrock never replaces an academy's explicit choice of
  the Claude API (`provider-policy.ts:20-23`, the order note).
- Bedrock is allowed only while the accepted notice names Bedrock. Notice versions from
  `2026-11-13.1` do (`BEDROCK_NOTICE_FROM`, `provider-policy.ts:33`).
- Bedrock gets text only: no web search, no images, no prompt caching (`provider-features.ts`).
- Since 26 Nov, Bedrock calls go to the Chat Completions API on the `bedrock-mantle` endpoint in
  eu-north-1, not the Converse API (`services/platform/ai/AGENTS.md`). Same model, same region.
  **TO CONFIRM:** that AWS's Bedrock data terms cover the Mantle endpoint in the same way.

**Features.** The production catalogue on `development` turns these on from launch:
`ai.permissions`, `ai.connectors.consent`, the persona additions (`ai.personas.*`, with the athlete
persona limited to adults), hints and on-device dictation (`flags.ts:1100-1116`). The chat agent,
saved threads, help answers and web search are off in the production catalogue (`flags.ts:861-1034`).

A branch not yet merged, `feat/ai-day1-prod-defaults-2026-11-25` (commit `9583317a23`), turns on the
agent, threads, help answers, web search (with no allowed domains, so it stays off in effect), the
Studio agent, match points and reports, story captions, token-priced credits and the public help
chat. It keeps the coach brief, family weekly summary, term reports, write tools and operator
assist off. It adds a US$200 a month platform spend cap.

- **TO CONFIRM:** the production flag overrides in effect today. They are not in the repo.
- **TO CONFIRM (for the CTO, not counsel):** that branch turns `ai.publicHelp` on. The owner's
  25 Nov ruling, as recorded, keeps the public help chat off.

**Always off:** video AI (`video.analysis`, `ai.video.summaries`, `ai.video.ask`). The production
video runner is a fake.

## 3. Data subjects and data

**Data subjects:**

- **Children** (athletes under 18). Their records reach a model when a guardian or a coach asks
  about them, and only with a current per-child AI "yes".
- Guardians, adult athletes, coaches and other staff.
- Platform operators (support ticket text, operator assist, if on).

**What may be sent** (allow-listed per tool; detail in `dpia-ai-agent-addendum.md` section 3; the
guardian's consent text lists the same fields, `mobile.safety.consentKind.ai.description`):

- first name and age;
- teams, squad role and shirt number;
- attendance and register status;
- assessment results and goals progress;
- session balances and invoice lines;
- match facts by first name (if match features are on);
- board labels in Coach Studio (if on);
- what the person typed, up to 2,000 characters (`ASSISTANT_MAX_PROMPT`, `assistant.ts:40`).

**Children appear only with a current per-child AI "yes"** (`services/insights/assistant/ai-consent-rule.ts`):

- A guardian decides. From 18 the athlete decides for themself.
- No decision means no. Children without a yes are only counted, never named.
- Names of children without a yes are replaced in free text with "a child" (`withoutNames`).
- Each decision is recorded with the wording version it was given against
  (`AI_CONSENT_TEXT_VERSION = "2026-11-23.1"`, `packages/academorix/domain/src/safety/consent.ts:124`).
- When a yes is withdrawn, saved conversation messages that read that child are deleted before the
  conversation is used again (`services/insights/assistant/AGENTS.md`, `forgetWithdrawn`).

**The family sees it.** Each AI read of a child's record by someone other than the guardian writes a
line in the child's access log: "Academorix AI drafted from <source> for <member>"
(`services/insights/assistant/ai-access-log.ts`).

## 4. What never reaches a model (checked in code)

- **Medical, safeguarding, injuries, incidents, concerns and clearances.** These record kinds are
  refused on both sides of the wire, ids included (`ASSISTANT_DENIED_KINDS`, `assistant.ts:5-14`).
- **Field names and free text with health or welfare words** are dropped or refused
  (`ASSISTANT_SENSITIVE_KEY_PATTERN`, `ASSISTANT_SENSITIVE_TEXT_PATTERN`, `assistant.ts:26-37`).
- **A question with health, injury or safeguarding words** in English, Arabic or Russian gets a
  fixed local answer. Nothing is sent (`CANT_HELP`, `services/insights/assistant/chat-agent.ts:758`).
- **Message text.** The assistant never reads two-way messages. Messaging is off in the pilot.
- **Clinical notes** sit behind restrictive RLS in their own database (`services/care/medical`).
- **Medical and safeguarding staff** get no AI at all when those are their only roles
  (`services/insights/assistant/role-rule.ts`).
- **Redaction before sending:** email addresses, IBANs and number runs of 9 or more digits are
  replaced (`services/platform/ai/redact.ts`). **Names are not redacted.**

## 5. Athletes under 18 using AI themselves

- **Owner decision (25 Nov):** enable AI for athletes under 18 too.
- **The code today does not do this.** Every AI entry point refuses an athlete under 18. The age is
  read on the server from the athlete's own date of birth. An unreadable age counts as a minor.
  (`services/insights/assistant/minors-rule.ts`, `minors.ts`; refusal "Academorix AI is not
  available for athletes under 18".) The athlete persona is labelled "adult athlete"
  (`flags.ts:1114`). The unmerged branch above keeps this guard unchanged.
- So on day 1, children's data flows only when a guardian or coach asks about them. A child cannot
  ask the assistant directly.
- **For counsel:** whether direct AI use by a child (13 to 17; the Play target audience is 13 and
  over) is lawful, and on what conditions: guardian consent, an age floor, a different notice, or
  a UAE or EU inference region. The answer goes back to the owner as a follow-up. No agent changes
  the guard before then.
- **TO CONFIRM (owner):** whether the 25 Nov "enable all" was meant to remove this guard, or only to
  turn on the AI features for everyone else.

## 6. Transfers outside the hosting region

Three movements of data are involved. Counsel should look at all three.

1. **Hosting: UAE (and any KSA) data subjects to Qatar.** Production data, backups included, is on
   Google Cloud in Doha (`me-central1`). The planned home is AWS UAE (`me-central-1`). (DPA v1.0 §8.)
2. **Inference, default: [hosting region] to the United States.** The Claude API, from the AWS cutover
   (ACA-2554), for requests without athlete data: by default, where the academy chose it, and as the fallback when
   Amazon Bedrock fails. No athlete data while the operator gate is off. (Until the cutover: Qatar to Sweden,
   Bedrock in eu-north-1, the default since 26 Nov.)
3. **Inference, fallback: [hosting region] to Sweden.** Amazon Bedrock in eu-north-1: the fallback, an academy's
   own choice, and the only route for athlete data while the gate is off. (Default from 26 Nov 2026 to the cutover.)
   "[hosting region]" is Qatar (Google Cloud `me-central1`) until the hosting move, which has its own issue (ACA-3060).

Storage does not move. Only the request a model needs leaves the hosting region, for the length of
the call. AI drafts, saved conversations, usage rows and the audit stay in the hosting region.

**Basis options under the UAE PDPL (Arts. 22 and 23), for counsel to choose:**

- (a) An adequacy decision for the destination country. None is known to us for Sweden, the EU or
  the US. **For counsel.**
- (b) Appropriate safeguards: the processor's data processing terms with contractual clauses
  accepted under the PDPL (AWS DPA for Bedrock; Anthropic's DPA for the Claude API).
- (c) Necessity for the contract with the academy.
- (d) Explicit consent: the academy's accepted notice plus each child's AI consent from a guardian.

Also for counsel:

- whether the Saudi transfer regulation needs a transfer risk assessment before a KSA academy uses AI;
- whether the jurisdiction of the entity's licence (the new licence, ACA-2113) changes the applicable law (FIG-81);
- whether GDPR applies to EU-resident data subjects in an academy, and whether processing in Sweden
  changes anything for them.

**Provider terms, TO CONFIRM against each provider's current published terms** (nothing here is
asserted):

| Question | Anthropic (Claude API) | AWS (Bedrock, GLM-5, Mantle endpoint) |
| --- | --- | --- |
| Inputs and outputs used for training? | TO CONFIRM (our DPA and privacy policy already say "not used to train AI models") | TO CONFIRM |
| How long are inputs and outputs kept? | Zero data retention declined by Anthropic, 30 Nov 2026; standard API retention applies (period TO CONFIRM in writing). For that reason no athlete data goes to the Claude API, whatever the academy chose: the operator gate `ai.provider.anthropicAthleteData` stays off unless counsel approves Anthropic's standard retention and no-training terms for athlete data in writing (ACA-2554) | TO CONFIRM. Whether Bedrock keeps prompts or outputs at all on the Mantle endpoint |
| Does the model developer see requests? | Anthropic is the developer | TO CONFIRM that Z.ai has no access to prompts or outputs |
| Sub-processors of the provider? | TO CONFIRM. Web search may pass the search query to a search partner (Brave is named in the AI sign pack; TO CONFIRM) | TO CONFIRM |
| DPA in place for our account? | TO CONFIRM (commercial terms with DPA incorporated) | TO CONFIRM (AWS DPA in the AWS service terms) |

## 7. Retention

| Data | Where | How long | Source |
| --- | --- | --- | --- |
| Prompts and outputs at the provider | Anthropic (US) or AWS Bedrock (Sweden) | **TO CONFIRM** (section 6) | — |
| AI drafts and their check results | `ai_drafts`, hosting region | 90 days | `services/insights/assistant/AGENTS.md` |
| Saved conversations | `assistant_threads`, `assistant_messages`, hosting region | 90 days after the last message, and each message 90 days after it was written; deleted at once with the member's account or the academy | `services/insights/assistant/AGENTS.md` |
| Usage rows (who, which feature, token counts; never a prompt or an output) | `ai_usage`, hosting region | `retention.ai.usageMonths`, default 13 months, never fewer; then folded into monthly totals with no user id | `services/platform/ai/retention.ts` |
| Audit lines | audit log | Academy's audit retention; counts and ids only | `services/platform/ai/AGENTS.md` |
| Outside assistant grants | `assistant_connector_grants` | 90 days per grant; revocable | `services/insights/assistant/connectors.ts` |

## 8. The consent model

There are four layers. All four must say yes before a child's record reaches a model.

1. **Platform:** `ai.engine` (operator, audited, second factor).
2. **Academy:** `ai.enabled` and the accepted notice `2026-11-23.1` (owner or admin; who, when and
   version are audited).
3. **Child:** the per-child AI consent in the Consent Centre (kind `ai`; guardian, or the athlete
   from 18).
4. **Person:** "What Academorix AI may do for me" (`ai.permissions`, on from launch). It can only
   narrow what the agent does. A never-list (pay, delete, send for you, change permissions) has no switch
   (`AI_NEVER`, `packages/academorix/domain/src/ai-permissions.ts:223`).

Outside assistants: `ai.connectors.consent` (on from launch) shows a consent screen before a family
connects its own outside assistant to the billing tools. Scopes are `billing.read` and
`bookings.with_confirmation`. Paying is never a scope. Each grant lasts 90 days, is audited, and can
be revoked. **For counsel:** whether this is a transfer by Figentra or a disclosure the user directs.

**The wording people accepted no longer matches the default provider.** The live notice
(`console.assistant.notice.to`) and the guardian consent (`mobile.safety.consentKind.ai.description`)
say: Anthropic in the United States, "or Amazon Bedrock ... in the EU (Sweden), if Academorix
switches to it". Since 26 Nov Bedrock is the default. From the AWS cutover the Claude API in the United States is the
default again for requests without athlete data (ACA-2554). The notice and consent in force since 30 Nov (r6, r7) name
both providers and both places, with Anthropic first. **For counsel:** whether the existing yes
answers stay valid, or whether the notice and consent need a new version (which re-asks academies
under decision D3, and re-shows the text to guardians). Proposed wording is in
`docs/reviews/ai-privacy-notice-2026-11-26/privacy-policy-ai-text.md` section E.

## 9. Risks, measures, residual risk

| # | Risk | Measures in the code | Residual (our view, for counsel) |
| --- | --- | --- | --- |
| 1 | A child's data reaches Sweden or the US without a lawful transfer basis | Per-child opt-in; allow-listed fields; storage does not move; basis open (section 6) | **High until a basis is confirmed**, then Low to Medium |
| 2 | Special-category data reaches a model | Denied kinds, sensitive-word patterns, local refusal, role exclusion, output checks (section 4) | Low. A paraphrase can slip past a word list. |
| 3 | A name typed in free text leaves the hosting region | Redaction covers contact details and long numbers only. Names of children without consent are replaced. Other names are not. | Medium |
| 4 | The default provider changed twice (Claude API, then Bedrock on 26 Nov, then the Claude API from the AWS cutover) | Notice and consent name both providers and both places; athlete data stays on Amazon Bedrock in Sweden, whatever the academy chose, while the gate is off, and the gate stays off unless counsel approves Anthropic's standard terms for athlete data in writing | Medium until counsel rules on the wording (section 8, Q4) |
| 5 | A provider keeps prompts or uses them for training | Depends on each provider's terms (section 6) | Unknown until confirmed |
| 6 | A guardian cannot see that AI read their child's data | Access-log line for each AI read by someone else | Low |
| 7 | A scheduled job acts as a member with no one present (coach brief, family weekly, term reports) | Off in production. Read-only member AuthData, allow-list, audited. Security review of member AuthData has no sign-off recorded (`flags.ts`, `ai.workflows.coachBrief` note) | Medium if turned on before the review |
| 8 | The model or a page "approves" a write | Single-use approval token bound to the arguments, re-checked in the write; write tools off in production | Low |
| 9 | A child uses AI directly | Server-side under-18 refusal (section 5) | Low while the guard stays |
| 10 | Spend runs away | Per-member and per-academy credit caps; platform cap of US$200 a month on the unmerged branch | Low (not a privacy risk) |

**Overall residual risk, our view for counsel to confirm:** Medium. It falls to Low once the
transfer basis, both providers' retention and training terms, and the wording question in
section 8 are on file.

## 10. Actions before more academies turn AI on

**Must be true first:**

1. Counsel names the transfer basis for Sweden (Bedrock) and the US (Claude API) (section 6).
2. Both providers' DPA terms, retention periods and no-training terms are on file in writing.
3. Counsel rules on the notice and consent wording now that the Claude API in the United States is the default from
   the AWS cutover (section 8; ACA-3058).
4. `dpia-ai-agent-addendum.md` section 7 is signed, or this addendum states which of its rows the
   owner's 25 Nov decision overrides.
5. The security review of member AuthData is done, or the coach brief, family weekly and term
   reports stay off.

**Within 30 days of signing:**

- The privacy policy, the DPA Annex C and the public sub-processor page state both providers, their
  places, and their retention (ACA-1444 pack).
- The store privacy labels are updated for AI (ACA-1444 pack, `store-privacy-labels-ai.md`).
- Names are caught in web questions and operator tickets before `ai.webSearch.allowedDomains` gets
  any domain.
- The code comments that say `ai.permissions` and `ai.connectors.consent` are "off everywhere by
  default" are corrected (`permissions.ts`, `connectors.ts`; the flags are on from launch).
- `apps/academorix/docs/src/internal/runbooks/ai-provider-per-environment.md` and the AI sign pack part B (on
  `feat/decided-policy-packs-2026-11-26`) are updated: both still say Bedrock is off in production.

## 11. Questions for counsel

1. Which PDPL transfer basis applies to (a) inference in Sweden, (b) inference in the US, and
   (c) hosting in Qatar? Is explicit guardian consent needed for a child's data on top of it?
2. Does the Saudi transfer regulation need a transfer risk assessment before a KSA academy turns AI on?
3. Is the academy the controller and Figentra the processor for AI outputs too, such as briefs,
   summaries and report drafts (FIG-81)?
4. Is the per-child AI consent valid consent under the PDPL for a minor? Who may give it when two
   guardians disagree?
5. May athletes aged 13 to 17 use AI directly (section 5)? If yes, on what conditions? Or is an age
   gate, or a UAE or EU inference region, required?
6. Do the existing notice acceptances and guardian yes answers stay valid now that Bedrock is the
   default (section 8)? Or must both be re-asked?
7. Can "not used to train AI models" stand before both providers' terms are confirmed in writing?
8. Must the DPA's 30-day sub-processor notice run again for academies onboarded before 26 Nov?
9. When a guardian connects their own outside assistant, is that a transfer by Figentra or a
   disclosure the user directs?
10. Does the jurisdiction of the licence "Figentra Technologies FZ-LLC" holds change which data protection law applies?
11. Does a family weekly summary sent to a guardian without a coach's review need extra notice or a
    human-review step (if it is turned on)?

## 12. Sign-off

| Role | Name | Result (approved / approved with changes / not approved) | Changes required | Date | Signature |
| --- | --- | --- | --- | --- | --- |
| Privacy (Layla), facts checked | | | | | |
| Outside counsel | | | | | |
| DPO (FIG-84) | | | | | |
| Owner | | | | | |

Follow-ups counsel requires (age gate, inference region, re-consent, other):

| # | Change | Owner decision | Linear row |
| --- | --- | --- | --- |
| 1 | | | |
| 2 | | | |
