# App Store and Google Play answers for AI (draft for the owner)

Status: draft, 2026-11-12. Scope item 11 in `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` §10. This page
lists only the answers that **change** when AI features reach the mobile app. Everything else stays as
written in `apps/academorix/mobile/src/content/store/app-privacy.md` (App Store) and `apps/academorix/mobile/src/content/store/play-console.md`
(Google Play). When the owner accepts this page, copy the rows into those two files in the same change,
so they stay the one source a person types from.

Store policy texts change often. Every rule quoted here is marked **verify**: re-read the current text in
App Store Connect and Play Console when filling in the forms.

## 1. What the app does with AI (facts the answers rest on)

- Academorix AI is **off by default**. An academy owner turns it on in the web console after reading a
  notice and accepting it (recorded and audited).
- In the app it is used by **guardians, coaches, staff and athletes aged 18 or over**. Under-18 athletes
  never use AI directly (owner decision).
- A child's data is sent to AI only with a current guardian "yes" for AI (Consent Centre kind `ai`).
  No decision means no.
- Never sent: safeguarding records, medical records, message text, identity documents.
- Requests go from our server to the Claude API (Anthropic), with inference in the United States. The
  app has **no AI SDK**: it talks only to our own API. Inputs and outputs are not used for training.
- AI drafts and suggests. A person approves every write (booking, message, saved note) on a card that
  shows exactly what will happen.
- Every AI answer is labelled as AI. Each answer has thumbs up / down and a "wrong" report that reaches
  Figentra's operator review.
- Saved conversations are kept 90 days after the last message; the person can delete one at any time
  (`apps/academorix/help/src/internal/policies/ai-retention.md`).
- Planned (phase 4, not built): dictation on mobile, on-device speech to text; only the text is sent.

## 2. App Store (App Store Connect)

### 2.1 App Privacy (nutrition label): rows that change

| Apple data type | Before AI | With AI | Linked? | Tracking? | Purposes | Why |
| --- | --- | --- | --- | --- | --- | --- |
| User Content → Other User Content | Yes | **Yes** (add: questions typed to Academorix AI, saved conversations, feedback on answers) | Yes | No | App Functionality | stored for the person under their account |
| User Content → Audio Data | No | **No**, as long as dictation runs on the device only | — | — | — | Apple counts data processed only on the device as not collected. If dictation ever uses a server or Apple's server-based recognition, change to Yes |
| Usage Data → Product Interaction | Yes, if PostHog is on | **unchanged**; the new AI events (`cbc6fc6270:docs/plans/ai-analytics-events.md`) are catalogued product events, not linked | No | No | Analytics | no new identifier |
| Health & Fitness, Sensitive Info, Contacts, Location | as today | **unchanged** | — | — | — | AI never reads medical records and adds no new data type |

No new third-party SDK, so the Diagnostics and Identifiers rows stay as they are.

### 2.2 Review guidelines that apply

| Guideline (verify the current text) | What it asks | Our answer |
| --- | --- | --- |
| 5.1.2(i), personal data shared with third-party AI | say clearly where personal data goes to a third-party AI, and get the person's explicit permission first | **Gap to close before submitting:** the app needs a one-time AI notice for each member before their first question: what is sent, to whom (Anthropic, United States), no training, with **Continue** and **Not now**. The academy notice (console) and the per-child guardian consent exist; a member-level notice in the app does not yet. Text in §5 |
| 1.2, user-generated content (applied to generated content) | filter objectionable content, a way to report it, act on reports | output checks hold a draft that brings in health or safeguarding words or rates a child; the model's refusals are shown as "can't help"; "wrong" report on every answer; operator feedback review |
| 1.4.1, medical | no medical advice that could cause harm | AI never reads medical records and refuses health questions without a model call |
| 5.1.4, kids | extra care with children's data | children are not account holders for AI; guardian consent per child; not in the Kids Category (`kidsAgeBand: null`, unchanged) |
| 2.1, app completeness | the reviewer can reach every feature | the review academy has AI on (§4) |

### 2.3 Age rating

- Expected rating unchanged (4+; 9+ on Apple's 2025 scale).
- In the newer questionnaire answered by hand, check whether there is a question about AI chat or
  generated content (**verify**). If there is: answer that the app has an AI assistant for adults, whose
  answers come from the academy's own records, with filters and reporting. Under-18 athletes have no access.
- "Messaging and chat" stays **Yes** (it already is, for academy messaging).

### 2.4 Permissions (only when dictation ships)

- iOS: `NSSpeechRecognitionUsageDescription` and `NSMicrophoneUsageDescription`, with on-device recognition
  required. Today `microphonePermission` is `false` in `apps/academorix/mobile/app.json`; dictation changes that.
- Suggested purpose string: "Academorix uses the microphone to turn your spoken question into text on this
  device. The recording never leaves your phone."

## 3. Google Play (Play Console)

### 3.1 AI-generated content policy (verify)

Google requires apps that generate content with AI to let people report or flag offensive content
**inside the app**, without leaving it, and to prevent restricted content.

- Our answer: every AI answer has thumbs down and "wrong", sent to the operator review in the app. Output
  checks and the model's refusals block restricted content. Answers come from the academy's own records.
- If Play Console asks whether the app has generative AI features (**verify** the current form): **Yes**,
  "AI assistant that drafts text from the user's academy records".

### 3.2 Data safety: rows that change

| Google data type | Before AI | With AI | Optional? | Purposes |
| --- | --- | --- | --- | --- |
| App activity → Other user-generated content | Yes | **Yes** (add: questions to Academorix AI, saved conversations, answer feedback) | Optional | App functionality |
| Audio → Voice or sound recordings | No | **No** while dictation stays on the device; Yes if audio ever leaves it | — | — |
| Data shared with third parties | No | **No.** Anthropic processes requests on our behalf as a service provider, which Google does not count as sharing (the same reading as hosting, Stripe and PostHog today) | — | — |
| Data encrypted in transit | Yes | Yes | — | — |
| Users can request deletion | Yes | Yes; a person can also delete a saved conversation at any time | — | — |

### 3.3 Families policy and target audience

- The target-audience choice in `PLAY-CONSOLE.md` §5 is still the owner's. AI does not change it.
- If the owner keeps the under-13 age groups (Families policy applies): AI is not offered to child
  accounts; under-18 athletes never use AI; a child's data reaches AI only with a guardian's consent. The
  app adds **no SDK** for AI, so the Families SDK check (`scripts/check-families-sdks.mjs`) is unchanged.
  Re-read the Families policy section on AI and generative content before submitting (**verify**).
- `RECORD_AUDIO` must be declared when dictation ships; check `scripts/check-android-permissions.mjs` and
  the merged manifest then.

### 3.4 Content rating (IARC)

- Unchanged result expected (Everyone / PEGI 3 / 4+, "Users Interact").
- If the questionnaire asks about AI-generated content (**verify**), answer as in §2.3.

## 4. Review notes (add to `apps/academorix/mobile/store.config.json` `apple.review.notes` and Play App access)

Add one section to the existing notes, in English:

> ACADEMORIX AI (AI ASSISTANT)
> The test academy has Academorix AI turned on. Tap the AI button in the screen header to ask a question such as
> "What does my child have this week?". Answers come only from the academy's own records shown in the app.
> Before the first question the app explains what is sent and asks for permission. Requests are processed
> by our AI provider, Anthropic, in the United States; data is not used to train models. AI never reads
> medical or safeguarding records or messages, and children under 18 cannot use it. A child's data is used
> only with a guardian's consent; the fictional children in this academy have consent recorded. Every
> answer is labelled as AI and can be reported with the thumbs-down button. Any action the AI suggests
> (for example booking a session) only happens after the user presses Approve.


Review academy setup (`POST /ops/seed-demo` mode `review`, `apps/academorix/help/src/internal/blueprints/mobile-app-publishing.md` §5.7):

1. AI on for the review academy, notice accepted by its owner account.
2. AI consent "yes" recorded for each fictional child.
3. Credits: enough for a review (the default 1,000 is plenty; `cbc6fc6270:docs/plans/ai-credits-proposal.md`).
4. Production flags for the AI features shown (`ai.agent`, `ai.threads`) on for that academy only
   (tenant override), if they are still off for everyone else.

## 5. Member AI notice (needed for 5.1.2(i))

English, for the owner's review. Arabic and Russian versions are to be written as **DRAFTS for the owner's
native read**; they are not included here.

> **Before you use Academorix AI**
> To answer, Academorix sends your question and the academy information it needs to our AI provider,
> Anthropic, in the United States. It never sends medical or safeguarding records or your messages.
> Your data is not used to train AI models. Saved conversations are kept for 90 days.
> [Continue] [Not now]

The choice is stored per member (with who and when) and can be changed in Settings. "Not now" hides AI
until the member opens it again.

## 6. Before submitting a build with AI

1. Member AI notice built and shown before the first question (§5).
2. `APP-PRIVACY.md` and `PLAY-CONSOLE.md` updated from §2.1 and §3.2.
3. Review academy set up (§4) and the notes pasted.
4. Each **verify** item re-read in App Store Connect and Play Console.
5. If dictation is in the build: permissions and purpose strings (§2.4, §3.3), and on-device recognition
   confirmed on a real device.
