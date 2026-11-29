# Store privacy labels: what Academorix AI changes (ACA-1444, task row 7.4)

**Draft for counsel review. Not legal advice. Nothing is submitted to Apple or Google from this file.**

| | |
| --- | --- |
| Who reviews | 1. Outside counsel (whether the answers are right in law and under the store rules). 2. Layla (privacy) checks each answer against the code. 3. The owner approves; the release lead enters the answers in App Store Connect and the Play Console. |
| What we need back | For each row: OK, or the answer to use instead. Answers to questions S1 to S5. |
| By when | TO SET (before the next store submission of the mobile app with AI on) |
| Base answers | The full 1.1.0 answers, `.claude/launch-store/privacy-labels-1.1.0.md` (Layla, 25 Nov; kept in the launch session's folder, not in the repo). This file covers only the rows AI touches. |

Facts are from the code on `development` at `8b099f243c`. The base file assumed "AI is phase-2"
(its rule A-1 and §5 row "AI on for an academy"). The owner's 25 Nov decision turns AI on from day 1,
so the AI rows are now live answers, not future ones.

## 1. What the mobile app sends when AI is on

| What | Leaves the phone? | Goes to | Source |
| --- | --- | --- | --- |
| The question a person types (up to 2,000 characters) | Yes | Our server, then Amazon Bedrock in Sweden (default) or Anthropic in the US | `assistant.ts:40` (`ASSISTANT_MAX_PROMPT`); ACA-2391 |
| Records the answer needs (first names, ages, teams, attendance, results, balances) | Yes, from our server, not from the phone | As above | `docs/policies/dpia-ai-agent-addendum.md` §3 |
| Speech for dictation | **No.** Speech becomes text on the phone (`requiresOnDeviceRecognition: true`); no audio is kept or sent | — | `apps/mobile/components/ai/dictation/dictation.ts:1-15` |
| Saved conversations and drafts | Stored on our server, linked to the account, 90 days. Saved conversations exist only while `ai.threads` is on (off in production on `development`; turned on by the unmerged `feat/ai-day1-prod-defaults-2026-11-25`) | Hosting region (Doha) | `docs/policies/ai-retention.md`; `flags.ts:901` |
| Thumbs up or down and a "wrong" note on a draft | Yes | Our server, deleted with the draft | `services/insights/assistant/AGENTS.md` (`ai_feedback`) |
| Medical, safeguarding, injury or incident data | Never sent to a model | — | `assistant.ts:5-37` |
| An athlete under 18 using AI | Refused by the server; the app reads the server's answer and offers no AI | — | `services/insights/assistant/minors-rule.ts`; `apps/mobile/components/ai/assistant.tsx:69` |

## 2. Apple App Privacy: AI rows

| Apple data type | Base 1.1.0 answer | Answer with AI on | Linked | Tracking | Purposes | Why |
| --- | --- | --- | --- | --- | --- | --- |
| User Content → **Other User Content** | Yes ("AI prompts only if an academy turns AI on, phase-2") | **Yes. Add: AI questions and saved conversations.** | Yes | No | App Functionality | The typed question is collected and kept 90 days with the account. |
| User Content → **Audio Data** | No for AI (dictation on device) | **No change for AI.** Audio is never sent. (Voice notes in messages are a separate row; see the base file's 25 Nov decisions.) | — | — | — | `dictation.ts` |
| Search History → **Search History** | No (A-4) | **No.** An AI question is not a search of the app's content; it is answered and kept as a conversation, counted under Other User Content. | — | — | — | For counsel (S2) |
| Health & Fitness → **Health** | Yes (medical card) | **No change.** AI never receives health data. | — | — | — | `assistant.ts:5-37` |
| Usage Data → **Product Interaction** | Yes | **No change.** AI usage rows hold counts only and are covered here. | Yes | No | Analytics, App Functionality | `services/platform/ai/AGENTS.md` (PII table) |
| Contact Info → Name, Other Data (date of birth) | Yes | **No change.** A child's first name and age can be sent to a provider. That is the same data, used for App Functionality. | Yes | No | App Functionality | — |

**Third-party partners.** Apple counts data that a partner collects for us as "collected". Bedrock and
Anthropic process for us, so their use sits inside the rows above. No new row, no tracking.

**App Review guideline 5.1.2 (personal data shared with third-party AI).** **TO CONFIRM (counsel):**
Apple's current guideline text asks apps to disclose where personal data goes to a third-party AI
and to get the person's explicit permission first. What we have in the code:

- the academy's owner or admin accepts the AI notice before AI runs;
- a guardian gives a per-child AI "yes" before a child's records are used;
- a person's own AI permissions setting (`ai.permissions`, on from launch).

**TO CONFIRM (engineering):** whether the mobile app shows each member (a coach or a guardian asking
their own question) a disclosure naming the provider before their first question. No first-use
disclosure was found in `apps/mobile/components/ai/`. If Apple's rule needs one, it is a build item.

## 3. Google Play Data safety: AI rows

| Play data type | Base 1.1.0 answer | Answer with AI on | Shared | Optional | Purposes | Why |
| --- | --- | --- | --- | --- | --- | --- |
| App activity → **Other user-generated content** | Yes (support requests, concerns, consents …) | **Yes. Add: AI questions and saved conversations.** | **No** (service providers act for us; Google does not count that as sharing) | Optional | App functionality | Same as Apple. |
| Audio files → **Voice or sound recordings** | No for AI | **No change for AI.** Dictation stays on the phone. | — | — | — | `dictation.ts` |
| App activity → **In-app search history** | No (A-4) | **No.** As Apple. | — | — | — | S2 |
| Personal info → **Name**, **Other info** | Yes | **No change.** | No | — | App functionality | — |
| Overview → "Data shared with third parties?" | No for every type (A-8) | **No**, on the same basis: Bedrock and Anthropic are service providers. | — | — | — | For counsel (S1) |
| Overview → "Is data encrypted in transit?" | Yes | **Yes.** Both provider calls use HTTPS (`https://bedrock-mantle.eu-north-1.api.aws/v1`; the Claude API). | — | — | — | `services/platform/ai/AGENTS.md` |
| Overview → deletion | Yes | **Yes.** Saved conversations and drafts are deleted with the account. | — | — | — | `docs/policies/ai-retention.md` |

**Play policy on AI-generated content.** **TO CONFIRM (counsel):** Google Play's policy for apps that
generate content with AI asks for a way to report or flag offensive output. What we have: a thumbs
down and a "wrong" note on each draft (`ai_feedback`), and a support contact form. Counsel confirms
whether that is enough or whether a "report" action on chat answers is needed.

## 4. Children and age

- Play target audience stays **13 and over** (base file OD-1). Apple Kids category stays **No**.
- Athletes under 18 cannot use AI. The owner chose on 25 Nov to enable AI for them; the code still
  refuses them (`minors-rule.ts`). **If that guard is removed**, re-check:
  - the Play target audience and Families policy answers (AI used by 13 to 17 year olds);
  - Apple's age rating questions about AI or chat features (**TO CONFIRM** the current questions);
  - the base file's §3 answers.

## 5. Questions for counsel

| # | Question | Our proposed answer |
| --- | --- | --- |
| S1 | Are Bedrock and Anthropic "service providers" (Play) and "third-party partners collecting for us" (Apple), so no data is "shared"? | Yes for both. |
| S2 | Is a typed AI question "Search History" (Apple) or "In-app search history" (Play)? | No. It is user content. |
| S3 | Does Apple guideline 5.1.2 need a per-person disclosure before a member's first AI question, beyond the academy's notice and the guardian's per-child consent? | TO CONFIRM. If yes, engineering builds a one-time disclosure naming the provider. |
| S4 | Is the thumbs down and "wrong" note enough for Play's AI-generated content rule? | TO CONFIRM. |
| S5 | Must the store listing text (not the labels) name the AI providers? | No; the privacy policy linked from the listing names them (privacy text section C). |

## 6. Approval

| Part | Counsel | Layla, facts checked | Owner | Date |
| --- | --- | --- | --- | --- |
| Apple rows (§2) | | | | |
| Play rows (§3) | | | | |
| Children (§4) | | | | |
