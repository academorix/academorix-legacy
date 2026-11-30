# Academorix AI outside the hosting region: one-page summary for counsel (ACA-2253)

**Draft for counsel review. Not legal advice. Not sent.**

| | |
| --- | --- |
| Who reviews | Layla (privacy), then outside counsel. The DPO (FIG-84) and the owner sign the full addendum after. |
| What we need back | A short answer to each of the six decisions below, and any change you require. |
| By when | TO SET |
| Full text | `docs/policies/dpia-ai-us-inference-addendum-2026-11-25.md` |
| Amendment, 30 Nov 2026 (ACA-2872 r7) | Decision 2 below quotes "Bedrock ... if Academorix switches to it". The words people accept now name no model and no longer say that (`docs/policies/ai-consent-texts.md`; both versions 2026-11-30.1). Kept below as the record of what was asked. |
| Proposed public wording | `docs/reviews/ai-privacy-notice-2026-11-26/` (ACA-1444) |

## The situation in five lines

1. Academy data is stored on Google Cloud in Doha, Qatar. A move to AWS in the UAE is planned.
2. Academorix AI sends the minimum facts a request needs to an AI provider outside Qatar. Nothing is
   stored there by us.
3. Since 26 Nov the production default is **Amazon Bedrock (Z.ai GLM-5) in Stockholm, Sweden**. The
   **Claude API (Anthropic) in the United States** is the second provider: an academy can choose it,
   and web search uses it.
4. On 25 Nov the owner chose to enable all AI from day 1, including for athletes under 18.
5. The code still refuses AI to an athlete under 18 using it directly. Children's data reaches a
   model only when a guardian or coach asks, and only with the child's AI "yes".

## Controls already in the code

- Four switches, all needed: platform, academy (with an accepted notice), the child's consent (a
  guardian decides; from 18 the athlete), and the person's own AI permissions.
- Medical, safeguarding, injury, incident and clearance records never reach a model. Health or
  safeguarding questions get a fixed local answer. Medical and safeguarding staff get no AI.
- Email addresses, IBANs and long numbers are redacted. **Names are not.**
- Each AI read of a child's record shows in the family's access log.
- Drafts and saved conversations are kept 90 days. Usage rows hold counts only.

## Six decisions we need from you

| # | Question | Our recommendation, for you to confirm or change |
| --- | --- | --- |
| 1 | Which UAE PDPL transfer basis covers inference in Sweden and in the US? Is a KSA transfer risk assessment needed? | Appropriate safeguards (AWS DPA; Anthropic DPA) plus the academy's instruction and the guardian's consent for each child. |
| 2 | Do existing notice acceptances and guardian consents stay valid now that Bedrock is the default? The words said "Bedrock ... if Academorix switches to it". | Issue a new notice and consent version that names Bedrock first. Academies re-accept (built). Guardians see the new words at their next visit; earlier yes answers stay unless you say re-ask. |
| 3 | May athletes aged 13 to 17 use AI directly? | Not before your answer. If yes: guardian consent per child, plus a child-facing notice. Tell us whether an age gate or a UAE or EU-only region is required. |
| 4 | Can we say "not used to train AI models" now? | Only after both providers' terms are on file in writing. Until then: "Our contracts do not allow them to use it to train their models", once confirmed. |
| 5 | Must the 30-day sub-processor notice in the DPA run again? | Both providers are already listed in DPA v1.0 Annex C. A notice of the changed default is still good practice. |
| 6 | A family connecting its own outside assistant to billing tools: our transfer, or the user's disclosure? | The user's disclosure, made through a consent screen we show. |

## What we still have to confirm (not for you to answer)

- Anthropic's and AWS Bedrock's retention of prompts and outputs, and their training terms.
- That AWS's Bedrock data terms cover the new `bedrock-mantle` endpoint.
- Which real academies have turned AI on, and the production flags in effect.
- Whether the owner's 25 Nov decision was meant to remove the under-18 guard.

## Sign-off of this summary

| Role | Name | Result | Date |
| --- | --- | --- | --- |
| Privacy (Layla) | | | |
| Outside counsel | | | |
