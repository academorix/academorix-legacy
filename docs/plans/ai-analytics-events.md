# AI product analytics events (draft for the owner)

Status: partly built. Scope item 13 in `docs/plans/ai-full-scope-2026-11-11.md` §10. Built: the hint events and
`ai_settings_changed` (`packages/figentra/analytics/src/core/events.ts:360-363`; hint properties `hint_kind`, `surface`,
`place` [inbox|todo|home], so the property names in §4.1 are drafted, not built). Not built: `ai_run_*`,
`ai_credits_warning`, `ai_feedback_given`, `ai_ui_action`, `ai_board_draft`. When accepted, the remaining events go into `ACADEMORIX_EVENTS` in
`packages/figentra/analytics/src/core/events.ts` in one reviewed change, with the catalogue tests.

## 1. How the catalogue works (and why it keeps these events safe)

The product analytics catalogue is `@academorix/analytics` (`packages/figentra/analytics`). Its rules
apply to every event below:

- Only catalogued events with declared properties leave the device (`defineEvents`, `p`). Anything else is
  dropped.
- A property is an enum, a number, a boolean, an opaque public id, a short scrubbed label or a route path.
  There is no free-text type.
- `defineEvents` refuses, at start-up and in tests, any property name that looks like personal data
  (`PII_KEY_PATTERN`: name, email, phone, note, message, text, child, athlete, token, image, card and
  more). So the AI events cannot have a `prompt`, `answer_text` or `token_count` property even by mistake.
- `sanitizeProps` redacts person ids (`ath_`, `per_`, `usr_`, `stf_`, `enr_`, `doc_`, `dcs_`, `gdn_`) even
  when declared, and scrubs emails, phone numbers and dates from labels.
- Events are sent only after the person's analytics consent (PostHog on console and mobile; the debug
  adapter locally). The mobile app never calls `identify()`.

## 2. What AI events never carry

- The question, the answer, a draft, a tool's arguments or results, a search query, a dictated phrase.
- Any id. The catalogue allows public ids, but AI analytics need none, so these events have no id
  property at all (no draft, thread, record, member or academy id). Adding one later is a reviewed change
  and may only be a non-person public id.
- A name of a person, an academy, a team or a record.
- Token counts or money. Credits are a count and are allowed; provider cost stays in the operator view.
- Anything from medical, safeguarding or emergency screens (hints never appear there; replay is already
  off on those routes).

## 3. Shared properties

| Property | Type | Values |
| --- | --- | --- |
| `capability` | enum | the capability ids in `services/insights/assistant/capabilities.ts`: `coach.brief`, `coach.player-summary`, `coach.session-notes`, `coach.assessment-wording`, `athlete.progress`, `athlete.drill`, `family.week`, `family.thread-summary`, `family.translate`, `family.billing`, `onboarding.structure`, `onboarding.guide`, `assistant.ask`, plus `studio.board` for Coach Studio proposals. Kept as a constant `AI_CAPABILITY_KEYS` in `events.ts`; a test in the assistant service checks every capability is listed |
| `surface` | enum | `console`, `mobile` (later `landing` for the public help chat) |
| `persona` | enum | `coach`, `family`, `athlete`, `staff` (the same enum as `onboarding_step`; `athlete` here is always 18 or over, because under-18 athletes have no AI) |

## 4. Events

### 4.1 Hints ("Let AI draft this", scope §5)

Built with different properties: `hint_kind`, `surface`, `place` (events.ts:380-385); the property names in this table are as drafted, not built.

| Event | Properties | Sent when |
| --- | --- | --- |
| `ai_hint_shown` | `capability`, `surface`, `persona`, `source`: enum `notification` · `task` · `screen` | the hint link is on screen (once per showing; the frequency rules decide whether it shows) |
| `ai_hint_used` | `capability`, `surface`, `persona`, `source` | the person presses the hint and the AI panel opens prefilled |
| `ai_hint_dismissed` | `capability`, `surface`, `persona`, `reason`: enum `not_now` · `dont_suggest` | the person closes the hint or chooses "Don't suggest this" |

### 4.2 Runs (one question or one draft)

| Event | Properties | Sent when |
| --- | --- | --- |
| `ai_run_started` | `capability`, `surface`, `persona`, `entry`: enum `panel` · `hint` · `screen_card` · `board` · `regenerate`; `mode`: enum `records` · `web`; `new_thread`: boolean; `dictated`: boolean | the client sends the question (or a card asks for a draft) |
| `ai_run_finished` | `capability`, `surface`, `outcome`: enum `answered` · `stopped` · `failed` · `held`; `steps`: number (1–6); `asks`: number (question-picker questions in this run); `approval`: enum `none` · `approved` · `edited` · `cancelled` · `expired`; `credits`: number; `duration_ms`: number; `model_tier`: enum `main` · `small` | the run ends for any reason other than a refusal |
| `ai_run_refused` | `capability`, `surface`, `reason`: enum (below) | the server refuses before or during the run |

`ai_run_refused.reason`, mapped from the server's stable errors:

| Value | Server cause |
| --- | --- |
| `no_consent` | the athlete has no guardian "yes" for AI (`noConsent`) |
| `minor` | the minors rules refuse the request |
| `sensitive_topic` | a health or safeguarding question, answered locally with no model call |
| `engine_off` | the platform kill switch (`ai.engine`) or the provider is unavailable |
| `academy_off` | the academy has AI turned off (`AI_OFF`) |
| `credits_used_up` | the academy allowance and top-ups are spent (`AI_CAP_REACHED`) |
| `member_cap` | the member's monthly cap is reached (proposed, `docs/plans/ai-credits-proposal.md`) |
| `rate_limited` | the per-member or per-academy limit |
| `question_budget` | the question used its token budget ("This question used its AI budget") |
| `model_refusal` | the model declined (`AI_REFUSED`) |

The enum value names avoid words the catalogue blocks (`sensitive_topic`, not `medical`). Property names
are checked by `defineEvents`; enum values are not, but they follow the same rule.

### 4.3 Credits

| Event | Properties | Sent when |
| --- | --- | --- |
| `ai_credits_warning` | `scope`: enum `academy` · `member`; `threshold`: enum `80` · `100`; `placement`: enum `reply_line` · `banner` · `pause_screen` · `notification`; `action`: enum `shown` · `add_credits` · `ask_admin` · `dismissed`; `surface` | a credits warning is shown, and again when the person acts on it |

### 4.4 Also recommended (phase 4 features)

| Event | Properties | Sent when |
| --- | --- | --- |
| `ai_feedback_given` | `capability`, `surface`, `verdict`: enum `up` · `down` · `wrong` | thumbs or the "wrong" report (the report's own free text never goes to analytics) |
| `ai_ui_action` | `action`: enum `navigate` · `open_drawer` · `open_record` · `set_filter` · `spotlight` · `open_create` · `theme_mode` · `density` · `sidebar` · `language` · `switch_scope`; `tier`: enum `automatic` · `with_undo` · `ask_first`; `outcome`: enum `done` · `undone` · `declined` · `failed`; `surface` | AI drives the interface (scope §6) |
| `ai_board_draft` | `outcome`: enum `kept` · `discarded` · `changed_by_person`; `elements`: number; `surface` | Coach Studio / Live Boards AI draft layer (scope §7) |

## 5. Questions these events answer

- Which capabilities people use, by persona and surface, and how often a run ends in an answer.
- Whether hints help (used ÷ shown) and which hint kinds people turn off.
- Why runs are refused: consent, credits, limits or the model, so we fix the right thing.
- How many steps and credits a typical question takes, and how small-model routing changes that.
- How often approvals are approved, edited or cancelled.
- Whether credits warnings lead to top-ups or to "ask your admin".

## 6. Other rules

- **Replay:** the AI panel (console) and sheet (mobile) are excluded from session replay, because answers
  can name a child. Replay is off on mobile today and masked on the web; add the panel's container to the
  masked elements.
- **Server metrics are separate.** Credit and cost totals for dashboards come from `ai_usage` on the server,
  not from these client events. `docs/standards/AI.md` §4.4 plans two metrics for `docs/specs/ANALYTICS.md` (rename them to
  `ai.credits_used` and `ai.credits_remaining` with the new credit unit), added there first under its rule 6.
- **Tests to add with the change:** the catalogue still loads (`defineEvents` accepts every new property
  name); `sanitizeProps` drops an undeclared `prompt` property; every capability id in the assistant
  service is in `AI_CAPABILITY_KEYS`.

## 7. Decisions for the owner

| Decision | [default] |
| --- | --- |
| Hint events: three events or one event with an outcome | three events (`ai_hint_shown` / `_used` / `_dismissed`), matching the scope's wording |
| Credits used per run in analytics | yes, as a count (no money, no tokens) |
| Any id on AI events | none |
| Feedback, UI-action and board-draft events | add with their phase 4 features |
