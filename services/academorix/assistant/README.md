# assistant

The Academorix Assistant's capabilities (product tier of the AI engine, apps/academorix/docs/src/internal/adr/0007-ai-engine.md):
what each AI entry point may know, and the console chat. Model calls go to `services/platform/ai`.

| Endpoint                   | Contract method      | Who                                          |
| -------------------------- | -------------------- | -------------------------------------------- |
| `POST /assistant/run`      | `assistantRun`       | anyone who can read the subject record       |
| `/assistant/chat` (stream) | `assistantChat`      | any member of the tenant (console Assistant) |
| `POST /assistant/interest` | `assistantInterest`  | any member of the tenant (saved prompts)     |
| `GET /assistant/waitlist`  | `assistantWaitlist`  | the caller (own row)                         |
| `GET /assistant/requests`  | `assistantRequests`  | the caller (own rows)                        |
| `GET /assistant/drafts/:id` | `assistantDraft` | the asker (own draft + check results)        |
| `POST /assistant/drafts/:id/feedback` | `assistantDraftFeedback` | the asker (useful / wrong / not_needed / tone) |
| `GET /assistant/threads` | `assistantThreads` | the caller (own saved conversations; empty with `ai.threads` off) |
| `GET /assistant/threads/:id` | `assistantThread` | the owner (anyone else: `not_found`) |
| `PATCH /assistant/threads/:id` | `renameAssistantThread` | the owner (1–80 characters, no health / safeguarding words) |
| `DELETE /assistant/threads/:id` | `deleteAssistantThread` | the owner (works whatever the flag says) |
| `GET /assistant/workflows` | `assistantWorkflows` | the caller (each workflow: available here for them, opted in) |
| `GET /assistant/jobs` | `myAssistantJobs` | the caller (their own runs, newest 50; empty while every workflow flag is off) — the Activity panel's Jobs tab |
| `PUT /assistant/workflows/:kind` | `setAssistantWorkflow` | the caller (opt in only while available; opt out always) |
| `GET /assistant/permissions` | `aiPermissions` | the caller (`ai.permissions`; the effective view: groups by role, counts, rows the academy locked) |
| `PUT /assistant/permissions` | `setAiPermissions` | the caller (preset + Custom switches; `Idempotency-Key`; audited, ids + counts) |
| `GET` / `PUT /assistant/academy-features` | `academyAiFeatures` / `setAcademyAiFeatures` | owners / admins (`ai.permissions`; the academy's AI ceiling; audited) |
| `GET /assistant/connectors/consent?client=&name=&catalogue=` | `connectorConsent` | the caller (`legacy`: `ai.connectors.consent`; `area`: either side's flag; the scopes in force for them in the session academy now, the academy and the expiry) |
| `POST /assistant/connectors/grants` | `createConnectorGrant` | `legacy`: a guardian (scopes ⊂ billing.read, bookings.with_confirmation); `area`: anyone the four layers offer every chosen scope (a staff scope makes a `staff` grant and needs the staff switch); returns the token once |
| `GET /assistant/connectors/grants` | `connectorGrants` | the caller (own live grants in this academy, each with `kind` and `scopesInEffect`) |
| `DELETE /assistant/connectors/grants/:id` | `revokeConnectorGrant` | the grant's owner (anyone else, or another academy's grant: `not_found`) |
| `GET /assistant/connectors/staff-switch` | `connectorStaffSwitch` | owners / admins (`ai.connectors.staff`; not_found while off; `canChange` = the academy's owner) |
| `PUT /assistant/connectors/staff-switch` | `setConnectorStaffSwitch` | the academy's owner only (an `owner` grant on the academy root + `settings.tenant.edit`; `Idempotency-Key`; audited `assistant.connectors_staff_changed`) |
| `GET /internal/assistant/connectors/scopes` | `connectorScopesNow` | internal: identity's OAuth server, as the grant's member in the grant's academy (the area scopes in force now) |
| `GET /assistant/guides?app=` | `savedGuides` | academy members (`ai.guides`; each guide narrowed to the steps the caller may follow) |
| `POST /assistant/guides` | `saveGuide` | owners / admins (`settings.tenant.edit`; anchors checked against the manifest) |

Capabilities (`capabilities.ts`): `coach.brief`, `coach.player-summary`, `coach.session-notes`,
`coach.assessment-wording`, `athlete.progress`, `athlete.drill`, `family.week`,
`family.thread-summary`, `family.translate`, `family.billing` (spec 058 E.42: the payer's session
units, reservations and invoices from commerce's family endpoints, explained read-only — any
change is the app's own button and endpoint). Each reads the owning services as the caller
(`context.ts`, field allow-lists) and returns an AI-labelled draft; assessment suggestions are
validated against the sport's attribute set. `run` is idempotent (`Idempotency-Key`).

- Safeguarding and medical record kinds are refused (`invalid_argument`); thread capabilities
  need thread membership.
- Every `run` answer is stored in `ai_drafts` with its output-check results (`checks.ts`); a
  draft that fails twice is held (kept without text) and the call answers `failed_precondition`.
  Drafts are purged after 90 days (`jobs.ts`).
- Chat protocol v2 (`ask` with `v: 2`; `ai.agent` on in staging; production waits for the owner's signature on the AI addendum): the tool-calling agent
  (`chat-agent.ts`, loop core `agent/turn.ts`). Read tools wrap the `context.ts` builders and the
  owning services as the caller (`agent/tools/`); `ask_user` pauses on a server-built question
  (≤ 2 per question; record options listed and re-checked as the caller); write tools
  (`book_session`, `cancel_booking`, `ai.agent.writeTools`) pause on a server-built approval card
  with a single-use token (`confirmations.ts`, shared with MCP); `show_blocks` returns catalogue
  blocks resolved from the tools' raw results (`blocks.ts`). Frames: `step`, `ask`, `approval`,
  `delta`, `blocks`, `done`, `error` out; `answer`, `approve`, `deny`, `cancel`, `regenerate` in.
  Every model step goes through `ai.step` (engine-side switches, budget, redaction, metering;
  one credit per question). Each answer is an `ai_drafts` row (`assistant.chat`) for feedback.
  With `ai.agent` off a v2 `ask` gets the v1 answer and the other frames are ignored.
- Saved conversations (`ai.threads`, on in staging; production waits for the owner's signature on the AI addendum; `threads.ts`, rules in `thread-turns.ts`):
  a v2 `ask` without `threadId` opens a thread titled with the question's first 60 characters
  (`title.ts`) and sends `thread` first; with `threadId` it continues the caller's own thread and
  the model's history is the thread's last 12 answered messages (not the client's). `regenerate`
  with `threadId` re-runs the last question and replaces the answer. Stored: the question, the
  checked answer with its resolved blocks, asks + answers, tool names, draft / call ids; a
  health / safeguarding question is an empty `refused` placeholder (no model call, never a
  title). `done` carries `threadId` + `messageId`. Purged 90 days after the last message
  (`thread-retention.ts`, cron `assistant-thread-retention`); deleted with the member and the
  academy. With the flag off nothing is stored and the frames are as before.
- Model-written titles (`ai.routing.smallModel`, on from launch): after a new conversation's first answer,
  one more step of the same question on the small tier (`assistant.title`, no tools, no extra
  credit) names it; refused when empty, markup-like or holding health / safeguarding words; a
  rename by the owner always wins. Off: no title step.
- Help answers (`ai.helpDocs`, off, tenant-overridable): a question that looks like a how-to
  (`help-corpus-build.ts` `looksLikeHowTo`, EN / AR / RU) carries the public in-product help of the
  person's language (`generated/help-corpus.ts`, from the `help.page.*` / `help.field.*` catalog
  keys and the Help Centre articles in `apps/academorix/docs/src/content/docs`, the single source of
  help.academorix.com; special-category lines left out) as the engine's cached reference block.
  Regenerate with `pnpm --filter @academorix/backend help-corpus:gen` after changing either;
  `help-corpus.test.ts` (and `pnpm --filter @academorix/docs test`) fails when stale. The engine's
  120 000-character limit is kept and the cut is deliberate: the in-product help, then the articles
  in `HELP_ARTICLE_PRIORITY` order (the Help Centre editor's Popular list first), each whole, until
  the next would cross the limit; the articles left out are named in `HELP_CORPUS_LEFT_OUT`, and
  the generator and the test fail when the cut moves. Nothing is sliced mid-article.
- Web questions (`ai.webSearch`, off, tenant-overridable; `ai.webSearch.allowedDomains`, global,
  seeded with the rule and federation sites, ACA-1423): a v2 `ask` with `mode: "web"` runs `agent/web-turn.ts` — the question alone (no page
  record, no history, no tool) in the engine's web mode (`capability = assistant.web`), the output
  checks (held after one more try), an `ai_drafts` row, the answer and one `source` block of web
  links (`kind: "web"`, the id is the URL). Never kept in a saved conversation; its fingerprint
  (`assistant/web-answers/…`, 24 h) drops it from a later question's client-kept history. Off (or
  no domains): `mode` is ignored and the question is answered exactly as before.
  `GET /assistant/availability` answers `features.webSearch: true` only while it is on.
- Coach Studio proposals (`ai.studio.agent`, off, tenant-overridable; staff only): the agent gets
  the read tool `my_boards` (`agent/tools/studio.ts`, `GET /studio/boards` as the coach; the model
  reads title, team, mode and last update by handle, `agent/studio-boards.ts`; a title with
  health / safeguarding words is left out) and one instruction line. A `studio_proposal` action
  block resolves only while the flag is on, for a board handle from this question's `my_boards`,
  with an instruction of at most 500 characters that passes `specialTerms` (`blocks.ts`
  `studioInstruction`). The app opens the board in Coach Studio with the instruction filled in;
  the editor calls `POST /studio/ai/proposals` itself when the coach presses Send, and the coach
  applies or rejects. Nothing here calls the proposal endpoint (`agent/studio.test.ts` checks the
  source). `GET /assistant/availability` answers `features.studio: true` only while it is on.
- Availability (`GET /assistant/availability`, `api.ts`): `role_excluded` for a member whose only
  roles are medical or safeguarding staff (`role-rule.ts`; `assertNotMinorAthlete` refuses them on
  every AI entry point too), `minor_athlete` for an athlete under 18, else the engine's switches.
  While available, `features` lists every optional feature as a boolean, read in one call from the
  capability flags (`config.capabilityFlags`): agent, threads, webSearch, studio, credits,
  preferences, hints, dictation, permissions, connectors, uiTools, guides, liveBoard, studioV2
  (those two staff only), matchDay, stories, video. All false by default
  (`availability-features.test.ts`).
- Scheduled workflows (`workflows/`, flags `ai.workflows.coachBrief` / `ai.workflows.familyWeekly`,
  on in staging; production waits for the owner's signature on the AI addendum): the coach morning brief (cron `assistant-coach-brief`, 04:00 UTC) and the family
  weekly summary (cron `assistant-family-weekly`, Sundays 15:00 UTC) for members who opted in
  (`assistant_workflow_optins`). Per academy with the flag on, per opted-in member: claim the
  period's row in `assistant_workflow_runs` (a re-run sends nothing), the member's own AuthData
  from `identity.memberAuthData` (C10), eligibility from their grants, no athlete under 18, AI on,
  the allow-listed facts as them (consented children only), one engine call metered as
  `workflow.coach-brief` / `workflow.family-weekly`, the output checks, an `ai_drafts` row, then
  an in-app inbox row with the text and a push that only says it is ready (no child named).
  Run rows kept 90 days (cron `assistant-workflow-run-retention`). Term-report drafts are not built.
- Auto stories (`stories/`, plan ai-full-scope §17; `stories.auto` on in staging; production waits for the owner's signature on the AI addendum): subscribers on
  `competition.match-events` (kickoff → line-up, our goal, the first period's end → half time, the
  confirmed full time with the Victory frame on a win; a voided entry discards its open draft) and
  `development.award-issued` (celebrated match milestones) draft one branded story per moment; a
  coach starts the rest (`POST /assistant/stories/drafts`: player of the match, swimming PB,
  athletics time, belt grading, gymnastics medal, tournament win, a training highlight from their own
  media, the Studio drill of the week). The card is the academy's colour inside the Academorix frame
  with a set illustration (`@academorix/domain` stories/templates.ts). Photo consent for every child
  (`safety.photoConsents`): left out, or the photo dropped; named only with it. Captions are the
  template's words in en / ar / ru; with `ai.stories.captions` on, `stories.caption` (metered by
  platform/ai, `checkDraft`) writes them in the families' languages, and an answer naming the
  opponent (from `competition.matchFacts`, never sent) or a left-out child is held. A child-free
  score card auto-posts when the academy turns on `stories.autoPublishScoreCards` (tenant setting,
  off); everything else waits in the queue (`GET /assistant/stories/drafts`, `PATCH …/:id`,
  `POST …/:id/approve` / `…/discard`) for the team's coach or a media admin. Approved stories go to
  community through the typed contract (`services/platform/service-kit/contracts/community.ts`, 24-hour expiry,
  audience team or academy, never public); until the community service exists nothing is wired
  (approve answers `failed_precondition`; tests use `community-fake.ts`). Posted full-time stories
  tell the team's families (no child named), milestones the child's own guardians, one notice per
  person per match. Drafts are purged after 90 days (cron `assistant-story-draft-retention`).
- Tables: `assistant_requests`, `assistant_waitlist`, `ai_drafts`, `ai_feedback`,
  `assistant_threads`, `assistant_messages`, `assistant_workflow_optins`,
  `assistant_workflow_runs`, `match_report_drafts` (approved reports kept 7 years from approval when they concern an under-18, else 2: `retain_until`), `assistant_story_drafts` — tenant-owned, RLS ENABLE + FORCE; `known_tenants` is global (ids
  only).

```bash
encore test ./assistant/...
```

## Client UI tools and AI guides (ADR 0037, plan ai-full-scope §§6, 15)

- `ai.uiTools` (on in staging; production waits for the owner's signature on the AI addendum): chat v2 reads `ask.context.uiActions` (and `context.app`);
  `agent/tools/ui.ts` offers the model only the domain catalogue ∩ that list ∩ the person's App
  control permissions, never in a web turn. The tier comes from the catalogue. `turn.ts` pauses on a
  `ui` frame (ask-first actions behind a server-built yes / no in the same turn), takes the client's
  `uiResult` as a status word only, at most 5 per question, one per step.
- `ai.guides` (on from launch): `agent/tools/guide.ts` `compose_guide` plans steps from the
  build-time anchor manifest (`@academorix/domain` `GUIDE_MANIFEST`, `packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs`),
  dropping unknown anchors, other-app steps and steps the caller's IAM grants don't allow; write
  controls always wait for the person's press. The plan goes out as a `guide` block. Saved guides:
  `guides.ts`, `9_saved_guides.up.sql`.

## AI permissions and outside assistants (plan ai-full-scope §14)

- `ai.permissions` (on from launch): three layers, each only narrowing — the academy's ceiling
  (tenant setting `ai.academy.features`: chat and page drafts, family billing help, Studio drafts,
  scheduled briefs, web search, UI tools, guides), the caller's grants (the AI runs as them), and
  their own choice (user setting `ai.permissions`: Read only, Ask before acting (default), Custom).
  The catalogue and the tool / capability / action / UI-action map live in `@academorix/domain`
  `ai-permissions.ts`. `aiPermissionsFor` (permissions.ts) filters the chat agent's tools before
  the model sees one, refuses a card capability (`permission_denied`), skips a scheduled brief
  (`not_permitted`), and turns web search and Studio proposals off. Paying, deleting, sending for
  the person and changing permissions are never a permission. Off: the tool list and every answer
  are exactly as before.
- `ai.connectors.consent` (on from launch): a guardian allows an outside assistant (an MCP client)
  with scopes (billing.read, bookings.with_confirmation; paying is never a scope) for 90 days; the
  connector token is returned once and stored as its SHA-256. With the flag on the MCP server
  (`POST /assistant/mcp`) needs that token in `X-Academorix-Connector` for every message but
  `ping`, lists only the tools the scopes cover and refuses the rest; each grant, use and revoke is
  audited. Grants are deleted 30 days after expiry or revocation (cron
  `assistant-connector-expiry`), with the member (`identity.account-erased`) and with the academy.
- `ai.mcp.server` (off everywhere; production also dark in code, `mcp/resource.ts` `MCP_SERVER_ON`): the
  MCP server for outside assistants (ACA-2725, `mcp/`), at `https://mcp.<apex>/mcp` and `<api>/mcp`.
  Streamable HTTP, one JSON answer per POST (GET and DELETE answer 405), protocol 2025-06-18 and
  2025-11-25. OAuth only: `GET /.well-known/oauth-protected-resource/mcp` is the RFC 9728 metadata
  (authorization server `auth.<apex>`), a request without a token gets 401 with
  `WWW-Authenticate: Bearer resource_metadata=…, scope=…`, and a token must be identity's, for exactly
  this resource, live for its own academy (introspection). `tools/list` is the caller's tools by the
  grant's scopes, their grants, their AI permissions and the academy's `ai.academy.tools` switch; a call
  outside the grant's scopes answers 403 `insufficient_scope` (step-up). `prompts/list` / `prompts/get`
  serve the playbooks the caller can run. The session endpoint `POST /assistant/mcp` (`mcp/legacy.ts`)
  stays on the billing tools. Where OAuth is on it is retired with the pasted token (ACA-2726,
  `connectors/retirement.ts`): no new token, an old one only through its live grant until it expires or is
  revoked, never the session alone; the phone sheet is the OAuth consent screen instead.
- `ai.mcp.apps` (off everywhere; needs `ai.mcp.server`): cards inside outside assistants (MCP Apps,
  ACA-2727, `mcp/apps/`). The opted-in reads (`@academorix/domain` `MCP_CARD_TOOLS`) and every write name a
  card (`ui://academorix/kpis`, `table`, `chart`, `approval`) in `tools/list`, visible to the model only;
  `resources/list` / `resources/read` serve the four single-file bundles the console builds from the Stackra
  parts (`apps/academorix/console/src/styles/mcp-apps`, `pnpm --filter @academorix/console mcp-apps:gen`, generated into
  `mcp/apps/generated/bundles.ts`); a result carries its card model in `_meta` only when the result backs every
  value and the card holds no record id. Each bundle allows only its own inline script and style by hash (no
  network, no form, no base) and the frame policy names no domain. The approval preview has no control: the
  person approves in Academorix. Off: nothing names a card, the list is empty, a read is "Resource not found".
- `ai.connectors.staff` (off everywhere, in no all-on list; ACA-2716, connector grants v2): staff
  (coaches, owners and admins, finance and front desk) may connect an outside assistant with the
  staff area scopes (attendance.write, people.read, finance.read, finance.remind, reports.read,
  drafts.write) only while this flag AND the academy owner's switch (`connectors/staff-switch.ts`,
  off by default) are on. Effective access is the overlap of four layers read on every use
  (`connectors/layers.ts`: the academy's ceiling incl. its data region, the person's role and iam
  grants, their AI permissions, the grant's scopes); the decision is pure in `@academorix/domain`
  `ai-connector-scopes.ts`. Off: every staff grant stops at once and the staff-switch endpoints
  answer not_found; family grants never depend on it. A grant is for one academy, the session's.
