# Privacy notice: Academorix AI providers, proposed text (ACA-1444)

**Draft for counsel review. Not legal advice. Not published, not sent.** No legal page is changed by
this file. After approval, an engineer copies the approved text into the legal source.

| | |
| --- | --- |
| Who reviews | 1. Outside counsel (the law and the final words). 2. Layla (privacy) checks each fact against the code. 3. The owner approves the final text and sends it back to engineering. |
| What we need back | For each section A to F: "approved", "approved with changes" (mark the changes in the text), or "not approved" (with the reason). Answers to the questions in section H. |
| By when | TO SET |
| Linked pack | DPIA addendum `docs/policies/dpia-ai-us-inference-addendum-2026-11-25.md` (ACA-2253) and its one-page summary `docs/reviews/ai-inference-counsel-2026-11-26/counsel-summary.md` |
| Sheets in this folder | `live-ai-wording.csv` (every live product string about AI providers, in English, Arabic and Russian, made by `make.mjs`); `store-privacy-labels-ai.md` (App Store and Google Play answers for AI) |

Prepared 26 Nov 2026 from the code on `development` at `8b099f243c`. Each fact names its source.
Where a fact is not known, the text says **TO CONFIRM**. Where the law decides, it says **for counsel**.

## 0. The facts this text rests on

| Fact | Source |
| --- | --- |
| AI is off until an owner or admin of the academy turns it on and accepts the AI notice (version `2026-11-23.1`). | `services/platform/ai/AGENTS.md`; `packages/academorix/domain/src/assistant.ts:48` |
| Two providers. Amazon Bedrock runs Z.ai GLM-5 in eu-north-1 (Stockholm, Sweden) only; any other region or model is refused. Anthropic's Claude API runs with inference pinned to the United States. | `services/platform/ai/bedrock-policy.ts`; `inference-geo.ts` |
| Since 26 Nov 2026 Bedrock is the production default (`ai.provider.default` = "bedrock"). An academy can choose Anthropic instead. Web search runs on the Claude API only. | ACA-2391; `services/platform/ai/AGENTS.md` (web mode) |
| AI for no academy (our support team's assist, public help on the website) runs on the Claude API only. Both are off in production. | `services/platform/ai/platform-generate.ts`; `flags.ts:1120-1122` |
| Data is hosted on Google Cloud in Doha, Qatar. Only the facts a request needs leave, for the length of the call. | Privacy policy v1.0 §10; `services/platform/ai/AGENTS.md` |
| Medical, safeguarding, injury, incident, concern and clearance records never reach a model. Health or safeguarding questions get a fixed local answer. | `assistant.ts:5-37`; `services/insights/assistant/chat-agent.ts` (`CANT_HELP`) |
| Email addresses, IBANs and runs of 9 or more digits are replaced before sending. Names are not. | `services/platform/ai/redact.ts` |
| A child's records are used only with a current AI "yes" from a guardian (the athlete decides from 18). Without it the child is counted, never named. | `services/insights/assistant/ai-consent-rule.ts` |
| An athlete under 18 cannot use AI. The server reads the age from the date of birth; an unknown age counts as under 18. | `services/insights/assistant/minors-rule.ts`, `minors.ts` |
| Mobile dictation turns speech into text on the phone. No audio leaves the phone. | `apps/mobile/components/ai/dictation/dictation.ts:1-15` |
| We store no prompt or output in the AI engine. Drafts: 90 days. Saved conversations: 90 days after the last message. Usage rows (counts, no text): 13 months, then monthly totals without the user id. | `docs/policies/ai-retention.md`; `services/platform/ai/retention.ts` |
| Each AI read of a child's record by someone other than the guardian shows in the family's access log. | `services/insights/assistant/ai-access-log.ts` |
| A person can narrow what AI does for them ("Read only", "Ask before acting", "Custom"). AI can never pay, delete, send for you or change permissions. | `setting.ai.permissions.description`; `packages/academorix/domain/src/ai-permissions.ts:223` |
| How long each provider keeps prompts and outputs, and whether it may train on them. | **TO CONFIRM** in each provider's signed terms (addendum §6) |

## A. Privacy policy section 16, "Automated decisions and AI" (replaces v1.0 §16)

> ## 16. Automated decisions and AI
>
> We do not make decisions with legal or similarly significant effects about anyone solely by
> automated processing.
>
> **Academorix AI is optional.** It stays off until an owner or administrator of the academy turns it
> on and accepts our AI notice. The academy can turn it off at any time. Everything else keeps
> working.
>
> **Who processes the data.** Academy data stays stored where section 10 says. To answer a request,
> only the facts that request needs are sent to one of our AI sub-processors, and processed outside
> the hosting region for the length of the request:
>
> - Amazon Web Services (Amazon Bedrock, running the Z.ai GLM-5 model), in Stockholm, Sweden. This is
>   the default.
> - Anthropic (the Claude API), in the United States, if the academy chooses it, and for questions
>   that need a web search. A web search sends only the question, never academy records.
>
> We do not store requests or answers with these providers. **[RETENTION LINE: TO CONFIRM per
> provider, for example "Each provider deletes them within [n] days."]**
>
> **What is sent.** Only the facts a request needs, such as sessions, attendance, assessment
> results, a child's first name, age and teams, and balances and invoice lines, plus what the person
> typed. Email addresses, bank account numbers and long numbers are removed first. We never send
> medical, safeguarding, injury, incident or message records. A question about health or
> safeguarding gets a fixed answer and is not sent.
>
> **Children.** A child's records are used by AI only after a guardian says yes to AI for that child.
> From 18, the athlete decides. Without a yes, a child may be counted but is never named. A guardian
> can withdraw the yes at any time in the family app; saved conversation messages that used the
> child's records are then deleted before the conversation is used again. Athletes under 18 cannot use Academorix AI themselves. Each time AI reads
> a child's record for someone other than the guardian, the guardian sees it in the child's access
> log.
>
> **Training.** **[TRAINING LINE: TO CONFIRM.** Proposed once both providers' terms are on file:
> "Our contracts with these providers do not allow them to use academy data to train their AI
> models."**]**
>
> **People stay in charge.** AI writes drafts and answers. A draft for someone else, such as a
> message or a report, is reviewed by a person before it is sent. An answer a person asks for is
> shown to that person. AI can never pay, delete, send something on your behalf, or change
> permissions. Each person can limit what AI may do for them in their settings.
>
> **What we keep.** AI drafts are kept for 90 days. Saved conversations are kept for 90 days after the
> last message, and are deleted at once when the account or the academy is deleted. We keep a record
> of each use (who, which feature, and counts, never the words) for 13 months, then only monthly
> totals without the person.
>
> **Speaking to AI.** In the mobile app, speech is turned into text on your phone. Only the text is
> sent.
>
> **Outside assistants.** A family can connect its own AI assistant to view bills and make bookings
> it confirms. We show a consent screen first. The connection lasts 90 days and can be removed at any
> time. It can never pay.

Notes for the reviewer:

- v1.0 §16 says "A person approves their output before it is used". That is no longer exact: a family
  or staff member reads an answer they asked for directly. The text above says so.
- v1.0 §16 says "no third-party AI provider may train its models on academy data". Keep or drop it
  under question H4.

## B. Privacy policy section 6, "Children and guardians" (adds one bullet)

In the list "Academorix records a guardian's consent separately for each purpose", add after
"sharing data with others, such as a wearables provider;":

> - using the child's records with Academorix AI, if the academy turns it on;

And add at the end of the section:

> Athletes under 18 cannot use Academorix AI themselves.

Source: the per-child consent kind `ai` (`packages/academorix/domain/src/safety/consent.ts:124-147`).

## C. Privacy policy section 8 (sub-processor lines) and DPA Annex C

Replace the two AI lines in privacy policy v1.0 §8 and in DPA v1.0 §17 (Annex C), which today say
Bedrock is used "only if Academorix switches to it":

> - Amazon Web Services (Amazon Bedrock) — Academorix AI, running the Z.ai GLM-5 model, only when an
>   academy turns AI on. This is the default AI provider. Processed in Stockholm, Sweden (eu-north-1).
> - Anthropic — Academorix AI (the Claude API), only when an academy turns AI on and chooses it, and
>   for AI web search. Processed in the United States.

Each line gets the provider's retention and training wording once confirmed (H4, H5).

The sub-processor list draft for ACA-105 (`docs/policies/sub-processors.md`, on branch
`feat/decided-policy-packs-2026-11-26`) shows Bedrock as "No (flag off)". It needs the same change.
That file belongs to ACA-105; see `docs/reviews/pilot-dpia-2026-11-26/review-cover.md`.

**TO CONFIRM:** does Anthropic's web search pass the search words to a search partner of its own? If
yes, name it here or in Anthropic's line.

## D. Privacy policy section 10, "International transfers" (replaces one sentence)

Replace:

> when an academy turns AI on, Anthropic processes AI requests in the United States, or Amazon Bedrock
> in the EU (Sweden);

with:

> when an academy turns AI on, Amazon Web Services processes AI requests in Sweden (Amazon Bedrock,
> the default), or Anthropic processes them in the United States when the academy chooses it or a
> question needs a web search;

The transfer basis paragraph after it stays as it is, unless counsel names a different basis
(addendum §6, question H1).

## E. In-product wording (the notice academies accept, and the guardian's AI consent)

The live strings still say Anthropic first and Bedrock only "if Academorix switches to it". Since
26 Nov Bedrock is the default. Proposed English for each string is in the column "proposed English
(draft for counsel)" of `live-ai-wording.csv`. The four strings that change:

| Key | Where people see it | Proposed English |
| --- | --- | --- |
| `console.assistant.notice.to` | Console → Settings → AI: the notice an owner or admin accepts | "To whom: your data is hosted on Google Cloud in Doha, Qatar. To answer a request, the facts it needs are processed outside Qatar by one of Academorix's two sub-processors: Amazon Bedrock (AWS, running the Z.ai GLM-5 model) in the EU (Sweden), which is the default, or Anthropic (the Claude API) in the United States, which your academy can choose instead and which answers web questions. Nothing is stored there by Academorix." + training line (TO CONFIRM) |
| `mobile.safety.consentKind.ai.description` | Family app → Consent Centre, a guardian's AI consent for a child | See the CSV. Names Bedrock in Sweden first, Anthropic in the US second. Training line TO CONFIRM. |
| `mobile.safety.consentKind.ai.descriptionSelf` | Family app → Consent Centre, an adult athlete's own consent | As above, first person. |
| `console.assistant.settings.offBody` | Console → Settings → AI, while AI is off | "When it's on, staff and families get drafts and answers from your academy's records. It sees only what each person's role can see, never safeguarding or medical records. Staff review drafts before they are sent; answers a person asks for are shown to them directly." |

What changing these words means in the product (engineering, after approval, not part of this
review):

1. The notice version `AI_NOTICE_VERSION` (`assistant.ts:48`) moves to a new value. AI then stops for
   each academy until an owner or admin accepts the new notice (`noticeOutdated`, decision D3).
2. The consent text version `AI_CONSENT_TEXT_VERSION` (`consent.ts:124`) moves to a new value. Each
   new decision records it. Whether earlier "yes" answers stay valid is question H2.
3. The Arabic and Russian strings are translated from the approved English, then read by native
   reviewers in the CSV (columns "Arabic (live)", "Russian (live)", "OK / Fix").

## F. Public website wording (for the website lane, not part of the legal text)

The CTO's 25 Nov ruling removed Bedrock from the website when Anthropic was first. The 26 Nov switch
made Bedrock the default, so the site now names only half the processing. These lines say
"Anthropic in the United States" as the only AI processing:

| File | Line | What it says today |
| --- | --- | --- |
| `apps/web/lib/marketing/content/docs/land/trust.ts` | 192 | turning the Assistant off stops "all AI processing by Anthropic in the United States" |
| same | 250-265 | the data map's only AI location is "United States, Anthropic" |
| `apps/web/lib/marketing/content/docs/land/ai.ts` | 494, 498, 848, 890 | "AI processing … requests go to Anthropic's Claude API in the United States" as "the one exception" |
| `apps/web/lib/marketing/content/docs/safety.ts` | 85, 168-169 | AI region "United States (Anthropic)" |

Proposed replacement idea, once section A is approved: "With AI on, the facts a request needs are
processed by Amazon Bedrock in Sweden (the default) or by Anthropic in the United States (if the
academy chooses it, and for web search). Stored data stays in the hosting region." The Arabic and
Russian copies (`ar/`, `ru/`) change with it.

**TO CONFIRM (CTO):** is Bedrock staying the production default? ACA-2391 records the owner's words
as "set it to Bedrock GLM-5 for now". If it goes back to Anthropic, sections A, C, D and E swap the
order of the two providers and nothing else changes.

## G. Store privacy labels

See `store-privacy-labels-ai.md` in this folder.

## H. Questions for counsel

1. Which transfer basis covers inference in Sweden and in the United States, for UAE and for KSA
   academies? (Addendum §6 and §11, question 1.)
2. Do academies' accepted notices and guardians' AI "yes" answers given against the older wording
   stay valid, or must both be asked again? (Addendum §8.)
3. Is the per-child guardian consent enough for a child's data to go to a provider abroad, or is
   something more needed?
4. May the policy say "not used to train AI models" before both providers' terms are on file in
   writing? If not, what may it say?
5. Must the policy give each provider's retention period, or is "deleted under the provider's terms"
   enough?
6. Does the policy need to say more about athletes aged 13 to 17, given the owner's 25 Nov decision
   to enable AI for them? (The code still refuses them; addendum §5.)
7. Is a family's own outside assistant a disclosure by the user, so it needs no sub-processor line?
8. Must the DPA's 30-day notice of a sub-processor change run for the change of default provider?

## I. Approval

| Section | Counsel result | Changes | Layla, facts checked | Owner approval | Date |
| --- | --- | --- | --- | --- | --- |
| A. §16 | | | | | |
| B. §6 | | | | | |
| C. §8 and Annex C | | | | | |
| D. §10 | | | | | |
| E. In-product wording | | | | | |
| F. Website | | | | | |
| G. Store labels | | | | | |
