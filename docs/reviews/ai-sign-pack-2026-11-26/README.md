# Academorix AI sign pack (DRAFT for counsel, then the owner)

Status: **DRAFT. Not signed. Nothing in this pack is sent anywhere or switched on.** Prepared on
26 Nov 2026 for ACA-1419 (row AI-D22, AI-8) on the CTO's instruction of 26 Nov ("apply all
recommendations"): one pack holding everything the owner signs before Academorix AI runs on real
academy data in production. Counsel reviews it first; then the owner signs each part.

**Amendment, 30 Nov 2026 (ACA-2872 r6 and r7, owner-approved).** The in-product notice and the consent
descriptions this pack quotes ("Amazon Bedrock ... in the EU (Sweden), if Academorix switches to it", and
"running the GLM-5 model") no longer say that: they name no model and drop the "if Academorix switches to
it" clause, everything else word for word (`docs/policies/ai-consent-texts.md`; versions
`AI_NOTICE_VERSION` and `AI_CONSENT_TEXT_VERSION` 2026-11-30.1). The rows and questions below are kept as
the record of what the pack asked on 26 Nov, including the check asked of counsel after B6 whether the "if
Academorix switches to it" wording is adequate: the clause has been removed.

The pack does not replace the documents it names. Each part says which file is the source text,
what that text now contains, what the reviewer is asked to check, and carries its own sign-off
block. Where this pack and a source file differ, the source file is the text being signed and this
pack is the reading guide.

## How to use this pack

1. **Counsel** reads parts A to E against the source files and fills each "Counsel review" block:
   approved, approved with changes (listed), or not approved (with the reason).
2. **The owner** then signs each part's "Owner signature" block. Each part can be signed on its own;
   part A is needed before any AI flag goes on in production, the others only before the features
   they name.
3. **After signing**, the launch session (not this pack) carries the signed choices into code and
   settings in the order of the addendum's section 4. Signing turns nothing on by itself.

## Contents

| Part | What is signed | Source file | Needed before |
| --- | --- | --- | --- |
| A | The AI agent addendum to the signed AI privacy assessment, with the 18 Nov 2026 amendments (and the 19 Nov AI-D13 note) | `docs/policies/dpia-ai-agent-addendum.md` | Any AI agent flag on in production |
| B | The 25 Nov 2026 US-inference addendum: which provider, model and place runs in each environment | This pack, part B (from `docs/runbooks/ai-provider-per-environment.md`) | `ai.engine` on in production |
| C | Consent wording A10 (phase 4 additions to the guardian's and adult athlete's AI consent) and the "Ask about this match" passage | `docs/policies/ai-consent-texts.md` A10; `docs/policies/draft-video-ask-consent-wording-2026-11-17.md` | The phase 4 flags and `ai.video.ask.outsideUs` |
| D | The processor table for AI: Anthropic (US), Amazon Bedrock GLM-5 (eu-north-1), Gemini, Brave, TurboPuffer, context.dev | This pack, part D | Each provider's first real call |
| E | The video analysis assessment (phase 5 and the wave 2 additions) | `docs/policies/dpia-video-analysis.md` | Any camera, stream, GPU job or video provider going live |

Sources read for this pack: the files above, `docs/AI.md`, `docs/policies/sub-processors.md`
(ACA-105), `docs/plans/ai-day1-providers-2026-11-19.md` (on `feat/ai-day1-2026-11-18`),
`docs/plans/aca-2132-ai-provider-default-2026-11-24.md`, the AI switch-on flag table on
`feat/ai-day1-2026-11-18` (rows 66 and 67, web search), and the PII table in the root `AGENTS.md`.

---

## Part A. The AI agent addendum, with the 18 Nov amendments

**Source:** `docs/policies/dpia-ai-agent-addendum.md`. On this branch the file carries the
amendments written on `feat/ai-day1-2026-11-18` word for word, so the two copies merge cleanly when
that branch lands:

- **18 Nov 2026, section 1a and row 12:** "Ask about this match" (`ai.video.ask`) is offered to an
  academy outside the US only while the operator's exception switch `ai.video.ask.outsideUs` is on
  for that academy. The switch is off in every environment. An unknown region is refused whatever
  the switch says. The model reads event lists and numbers only, never a frame. The same amendment
  is mirrored in `docs/policies/dpia-video-analysis.md` section 13 (part E).
- **19 Nov 2026, section 1 (AI-D13):** describes code that is on `feat/ai-day1-2026-11-18` and **not
  yet on `main`**: the operator flag `ai.provider.bedrock` and the code check of the notice version
  are replaced by the Ops list `ai.provider.allowed` (default `anthropic` only). Until that branch
  lands, the code on `main` still has the flag and the check; either way Bedrock stays off in
  production (part B).

**Recommendations applied (CTO, 26 Nov).** The recommended answers in the addendum are taken as the
decision; counsel is asked to confirm they are lawful and adequately described:

| Item | Decision taken |
| --- | --- |
| D1 | Build the family access-log line for AI reads before `ai.agent` goes live (built on `main`: `safety.recordAiAccess`, see the root `AGENTS.md` PII table). |
| D2 | Family weekly summary goes straight to the guardian, for their own consented children only, labelled "AI-generated", after the output checks. |
| D3 | Academies that already have AI on accept the new notice on the next AI request from an owner or admin (applied 2026-11-13). |
| D4 | Saved conversations: 90-day purge after a member leaves; deleted at once on account erasure. |
| D5 | The Live Board AI draft layer lives only while the AI session runs; deleted on Keep, Stop or session end. |
| D6 | Credits: 1,000 per academy and 150 per member each month; the owner may change them. |
| Row 12, Q1 | An operator may turn on `ai.video.ask.outsideUs` per academy, after the consent passage in part C is live. |
| Row 12, Q2 | Add the passage to the existing "Academorix AI" consent with a new text version (no new consent kind); see part C. |
| Row 12, Q3 | The video summaries stay under the general section 1a exception (no extra switch). |

**Counsel is asked to check:**

1. That section 1a's processing-location exception (processing in the US, or in the EU on Bedrock;
   storage stays in the UAE) is a lawful transfer under the UAE PDPL and, for EU-resident data
   subjects, the GDPR, given the transfer terms named there (Anthropic's DPA with SCCs or the PDPL
   equivalent; the AWS DPA).
2. That the controls in section 2 (per-child opt-in consent, no direct AI for under-18 athletes, no
   special-category data to any model, redaction, denylist) are described accurately enough for an
   assessment.
3. That the residual-risk ratings in section 3 are reasonable, in particular row 7 (web search,
   Medium until names in a web question are caught) and row 12 (video questions, Low).
4. That section 4 lists every condition counsel would want before each flag goes on.
5. The open item in section 1: Anthropic's retention for API inputs and outputs. Zero data
   retention is requested; until it is granted, the standard period applies and must be written
   into the privacy policy.

### Part A sign-off

**Counsel review**

| | |
| --- | --- |
| Reviewer and firm | |
| Date | |
| Result (approved / approved with changes / not approved) | |
| Changes required | |

**Owner signature** (this also fills section 7 of the addendum)

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Rows approved (1 to 16, or a list) | |
| Amendments accepted (18 Nov row 12 and section 1a; 19 Nov AI-D13) | |
| Conditions or changes | |

---

## Part B. The 25 Nov 2026 US-inference addendum

**What it records.** The owner's ruling of 25 Nov 2026, confirmed by the CTO, on which AI provider
runs where. It narrows the 12 Nov decision in part A section 1a (two providers, processing outside
the UAE as a recorded exception) to a concrete arrangement per environment. It is written here
because no other policy file states it; the operational steps are in
`docs/runbooks/ai-provider-per-environment.md` (ACA-2132).

**B1. Production.** Academorix AI in production runs on **the Anthropic Claude API only**, called
directly (AI SDK, no gateway), with inference pinned to **the United States** (`inference_geo`
"us", `services/platform/ai/inference-geo.ts`). Main model `claude-sonnet-5-5`, small model
`claude-haiku-5-5`. Amazon Bedrock (Z.ai GLM-5, eu-north-1) is **off in production**. Any later use
of Bedrock in production for real academy data needs this part re-signed with Bedrock named, and
the consent texts already name it (A9).

**B2. Staging, development and previews.** These environments default to Amazon Bedrock running
Z.ai GLM-5 in eu-north-1 (Stockholm, in-region only), with the Claude API second. They hold the
seeded demo world, not academy data. **Condition:** no real academy, family or athlete data is put
into a non-production environment while its default provider differs from production's; if that
ever changes, this part is re-signed first.

**B3. Local and automated tests.** `encore test` and CI use the fake provider only; no real
provider is called (root `AGENTS.md` rule 8).

**B4. Place of processing and storage.** Only the request a model needs leaves the UAE, for the
length of the call. Records, AI drafts, saved conversations, usage rows and the audit stay in the
UAE region. Nothing is used to train a model (Anthropic's commercial terms; on Bedrock the model
provider never receives requests, part D).

**B5. Spend.** One ledger counts both providers against the platform cap (US$200 a month on the
platform's own keys, `ai.platform.monthlyCapUsd`; the cap code is on `feat/ai-day1-2026-11-18`, not
yet on `main`). An academy's own key, if ever allowed, does not count against that cap.

**B6. What it does not change.** Per-child AI consent (opt-in), no direct AI for athletes under 18,
no special-category data to any model, the default-off switches until part A is signed.

**Counsel is asked to check** that B1 to B4 match the transfer basis in part A section 1a and the
wording guardians see (A9: "Anthropic (the Claude API) in the United States, or Amazon Bedrock ...
in the EU (Sweden), if Academorix switches to it"), and whether the "if Academorix switches to it"
wording is still adequate now that non-production environments default to Bedrock with demo data
only.

### Part B sign-off

**Counsel review**

| | |
| --- | --- |
| Reviewer and firm | |
| Date | |
| Result | |
| Changes required | |

**Owner signature**

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Conditions or changes | |

---

## Part C. Consent wording A10 and the "Ask about this match" passage

**Sources:** `docs/policies/ai-consent-texts.md` section A10 (now with Arabic and Russian drafts)
and `docs/policies/draft-video-ask-consent-wording-2026-11-17.md`.

**C1. What A10 adds.** Phase 4 sends children's data that the current guardian consent (A2) does not
name: match minutes, goals and assists (half-time talk points and match reports) and a first name in
a team story caption written by AI (only with photo consent as well). Each feature already sends a
child's data only with that child's AI yes, and each flag is off everywhere. The addition goes into
A2 (guardian) and A2a (adult athlete) after "assessment results,". The three languages are in A10;
the English is final, the Arabic and Russian are drafts for a native read (Qossai) before they ship.

**C2. The "Ask about this match" passage.** One passage added to the same "Academorix AI" consent
(guardian and adult athlete), in English, Arabic and Russian, in the draft file's section 2.
Recommendation taken: no new consent kind.

**C3. Versioning (recommendation taken).** A10 and the passage ship together as **one** new consent
text version, proposed `AI_CONSENT_TEXT_VERSION = "2026-11-26.1"` (superseding the draft's
`2026-11-18.1`). Existing yes answers stay in force (option 1 of the draft file, section 1): the
new words are shown at the family's next Consent Centre visit, and every new decision is recorded
against the new version (A9). The AI notice an owner accepts (`AI_NOTICE_VERSION`) is bumped in the
same change only if the notice text itself changes (addendum section 5).

**Counsel is asked to check:**

1. Whether keeping earlier yes answers is acceptable, or whether either addition is a new purpose
   that needs a fresh yes (option 2 in the draft file: re-ask before the feature is used for that
   child). If counsel says re-ask, the features wait for that build.
2. Whether a coach's Studio session draft that names a child on a board token (listed in A10's
   finding but not in the proposed words) needs naming too. Proposed: it is covered by "teams, squad
   role" only if the draft carries no more than that; otherwise add "a coach's session plan that
   names them".
3. That the texts are clear for a guardian, and that "never medical, safeguarding or message
   records" still holds for every phase 4 feature.

### Part C sign-off

**Counsel review**

| | |
| --- | --- |
| Reviewer and firm | |
| Date | |
| Result | |
| Changes required (including re-ask: yes / no) | |

**Native read (Arabic and Russian)**

| | |
| --- | --- |
| Reader | |
| Date | |
| Changes made | |

**Owner signature**

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Texts approved (A10 guardian, A10 adult, passage guardian, passage adult) | |
| Version string | |

---

## Part D. Processor table for Academorix AI

Every party that may receive a request from Academorix AI, with what it receives and where. "In
production" is the state after part B. A cell marked **to confirm** must be read from the
provider's own published page (link and date read) before that provider's first real call; nothing
here was read live on 26 Nov. The general list is `docs/policies/sub-processors.md`; on signature,
the rows marked "add" go into it.

| Party | Role | Purpose | Data it receives | Location | Terms and transfer basis | In production | Action on signature |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Anthropic PBC (Claude API) | Sub-processor | Academorix AI: chat, drafts, summaries, Studio proposals, web questions | The minimum each request needs (part A section 2): first names, ages, teams, squad role, shirt number, attendance, assessment results, balances and invoice lines, match facts, what the person typed; never special-category, message or medical records | United States (`inference_geo` "us") | Anthropic commercial terms with its DPA incorporated; SCCs or the PDPL-accepted equivalent on file before the first production call; zero data retention requested, standard retention period **to confirm** and written into the privacy policy | Yes, the only provider (B1) | Already listed; add the retention period |
| Amazon Web Services (Amazon Bedrock, Z.ai GLM-5 `zai.glm-5`) | Sub-processor | Academorix AI, text only (no web search, no images, no prompt caching) | As Anthropic, text only | eu-north-1 (Stockholm, Sweden), in-region only (GLM-5 has no cross-region inference on Bedrock) | AWS DPA (already covers AWS hosting); Bedrock data retention mode `none` if GLM-5 allows it, else `default` (**to confirm**) | No (off; staging and previews default to it with demo data, B2) | Add before it is used for academy data |
| Z.ai (model developer of GLM-5) | Not a sub-processor | — | Nothing: AWS runs the model in AWS-owned accounts; model providers have no access to prompts, completions or logs (AWS Bedrock data protection page) | — | — | — | None; counsel to confirm the basis |
| Gemini (Google's model), via Amazon Bedrock | Not used | Owner's instruction of 19 Nov: a third model reached through the same Bedrock access, no Google key or account | Nothing today | Not configured; whether a Gemini model is offered on Bedrock, in which region, is **to confirm** (the read-only Bedrock listing in `docs/plans/ai-day1-providers-2026-11-19.md` has not been run) | If served by AWS like GLM-5, the AWS DPA, and Google is not a sub-processor on the same basis as Z.ai (**to confirm**); if it were ever reached directly from Google, a separate DPA, row and re-signature of parts A, B and C would be needed | No | None until the listing confirms it; then this row is completed and re-signed |
| Brave Software (Brave Search API) | Anthropic's sub-processor (sub-sub-processor to us) | Runs the search behind Anthropic's web search tool (row 7 of the addendum) | The search query the model writes from the person's web question only; no record data ever shares a web turn | United States (**to confirm** from Anthropic's sub-processor list) | Covered by Anthropic's DPA and its flow-down terms; ZDR coverage of web search **to confirm** | No (`ai.webSearch` off; `ai.webSearch.allowedDomains` empty) | List for transparency in the AI notice and public sub-processor page before `ai.webSearch` goes on |
| TurboPuffer | Anthropic's sub-processor (sub-sub-processor to us) | Named with Brave as a web search sub-processor of Anthropic (flag table row 66); its exact role (index or cache of search results) is **to confirm** | **To confirm**: expected the search query or retrieved page content, never academy records | **To confirm** | Covered by Anthropic's DPA and its flow-down terms (**to confirm**) | No (web search off) | As Brave |
| context.dev (formerly Brand.dev) | Sub-processor | Brand import: reads the public logo, colours and fonts of an academy's own website when an owner asks | The website's domain name only | **To confirm** from its DPA | Its DPA on file; DRAFT assessment `docs/policies/dpia-brand-import-context-dev.md` signed first | No (`branding.import.contextDev` off everywhere) | Add only when its own assessment is signed |

**Counsel is asked to check** that the roles are right (in particular that Z.ai, and Google if
Gemini is served by AWS, are not sub-processors), that listing Anthropic's own sub-processors (Brave,
TurboPuffer) in our notice is sufficient for web search, and that each row's transfer basis is
adequate.

### Part D sign-off

**Counsel review**

| | |
| --- | --- |
| Reviewer and firm | |
| Date | |
| Result | |
| Changes required | |

**Owner signature**

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Rows approved for use (list) | |
| Conditions or changes | |

---

## Part E. The video analysis assessment

> **Superseded (28 Nov 2026) — read before signing.** This part was written on 26 Nov 2026 for the
> UAE plan and no longer describes the processing. Children's video is now **stored in Qatar (Doha,
> GCP me-central1)** and processed either there (the CPU Cloud Run job) or, only with the owner's
> assessments, on the GPU Cloud Run job in the EU (europe-west4); the us-central1 fallback is off.
> No AWS region (me-central-1 or eu-west-1) is used. The current record is
> [ADR 0073](../../adr/0073-video-analysis-cpu-doha.md) and its EU GPU addendum, and the v2.2 DPIA
> addendum in `docs/policies/dpia-video-analysis.md` (section 7, the register in section 17 and the
> EU GPU addendum in section 17a). The text below is kept as history; sign the assessment as those
> files state it.

**Source:** `docs/policies/dpia-video-analysis.md` (sections 1 to 17; read section 17, the
consolidated register finished for this pack under ACA-866, first; section 18 is its sign-off,
mirrored below), with the 18 Nov amendment in
section 13 (part A). Consent texts: `docs/policies/ai-consent-texts.md` part B (B1 to B11). Models:
`docs/policies/third-party-models.md`.

**What is signed.** Video analysis for coaching: private video storage in the UAE (me-central-1);
GPU processing in me-central-1 if suitable GPUs are offered there, otherwise transiently in eu-west-1
(Ireland) with nothing kept outside the UAE; open, Apache-licensed detectors only (no Ultralytics or
other AGPL code); no faces, no face recognition, no audio; a separate opt-in `video_analysis` consent
per child alongside `video`; raw video kept 30 days; and the wave 2 additions (real detector, venue
calibration and player stats, Coach Studio moments, highlight reels, trial-day video, skills
challenges), each behind its own flag.

**Recommendations applied (CTO, 26 Nov).** The recommended default in brackets for each of the 17
open decisions in section 11 is taken as the decision (UAE storage; 30 days; Apache detector; no
audio; both consents; adults decide for themselves; delete clips and numbers on withdrawal; no
keyframes to Claude vision; evaluation footage only with a separate opt-in; no training on academy
footage; raw video for team coaches and holders of `video.raw.view` only; no family downloads;
safeguarding hold by the DSL rota; a recording line in match invitations; no vendor cloud holds
footage; verify AWS services in me-central-1 first; under-18 athletes see their numbers through the
guardian). Section 15 (trial-day video) and consent B10 are signed together (decision 11 of the
consent texts).

**Not covered by this signature** (each needs this assessment updated and re-signed): any real
runner on a cloud (today only the local fake, and the RF-DETR runner on a developer machine), the
camera partner, the ingest service choice, and keyframes to any vision model.

**Counsel is asked to check** (the checklist in section 18 of the assessment) that the assessment
meets the DPIA requirement for systematic monitoring of children, the residual risk and whether prior
consultation is needed (section 17.8), the pre-production gaps (section 17.7), that the consent design (two opt-ins, guardian for a minor, adult for
themselves) is adequate, the transient-processing design for eu-west-1, and the retention periods.

### Part E sign-off

**Counsel review**

| | |
| --- | --- |
| Reviewer and firm | |
| Date | |
| Result | |
| Changes required | |

**Privacy contact (DPO)**

| | |
| --- | --- |
| Name | |
| Date | |
| Result | |

**Owner signature**

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Sections approved (1 to 17, or a list) | |
| Conditions or changes | |

---

## What happens after signing (not part of the signature)

In this order, by the lanes that own the code; none of it is in this pack:

1. Part A signed: the launch session turns on the approved rows for every academy, each after its
   section 4 condition.
2. Part B signed: production `ai.engine` goes on with the Claude API, after the owner's key, sync
   and credit steps in `docs/runbooks/ai-provider-per-environment.md` section 2.
3. Part C signed and read natively: the consent lane changes `consent.ts`, the mobile strings and
   `AI_CONSENT_TEXT_VERSION` in one change, and adds the texts to part A of
   `docs/policies/ai-consent-texts.md` (A11); only then may `ai.video.ask.outsideUs` or a phase 4
   flag go on.
4. Part D signed: the approved rows go into `docs/policies/sub-processors.md`, the AI notice and the
   public sub-processor page.
5. Part E signed: phase 5 build and provider choices proceed under it.
