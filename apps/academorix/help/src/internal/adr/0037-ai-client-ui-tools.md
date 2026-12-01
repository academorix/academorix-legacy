# 0037 — AI moves around the app: client UI tools in four tiers, a typed route and drawer registry, the person's own session

- Status: Proposed; accepted as built (ADR 0054)
- See: accepted as built by ADR 0054, 2026-11-16
- Date: 2026-11-12
- Deciders: the owner (pending); drafted by Claude
- Builds on: ADR 0007 (AI engine, `ai.step` amendment), `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md` §6,
  `cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md` (C11, C15, `ask_user`, answer blocks)

## Context

- People ask the Sidekick things like "show me Omar's invoices" or "where do I change the session
  time?". Today the agent can answer and add record links (`record_list` blocks), but it cannot open a
  page, a drawer or a filter for the person.
- Links already go through code, not free text. The console maps a record type to a path in
  `apps/console/src/components/platform/records/record-links.ts` (`recordHref`). Mobile maps a block
  kind to an expo-router pathname in `apps/mobile/components/ai/chat/blocks-model.ts` (`blockRoute`).
  An unknown kind gets no link.
- The model never sees record ids. Tools return per-turn handles (`r1`, `r2`, …) and the server maps
  them back to ids (C15). The Studio proposal already works through the client: the assistant returns
  an action block, and the editor opens with the AI sheet filled in (C11).
- Rule 3 of the AI scope holds: AI drafts and suggests; people decide. A write needs a server-built
  preview and the person's press. Rule 4 holds: untrusted content never shares a turn with tools that
  act.

## Decision

1. **One catalogue of UI actions, in `@academorix/domain`** (`ui-actions.ts`). Each action has a name,
   a tier, and a zod schema for its arguments. The model can call only actions in this catalogue.
   There is no "run any URL" or "click this element" action.

   | Tier | Actions | What happens |
   | --- | --- | --- |
   | Automatic | `navigate` (route id), `open_drawer` / `close_drawer` (drawer kind), `open_record` (handle), `set_filter` / `set_search` (list id + allowed values), `spotlight` (element id: scroll to it and highlight it, "show me where"), `open_create` (a create flow prefilled, not submitted) | runs at once; the reply lists it as a step ("Opened Invoices") |
   | Automatic with Undo | `set_colour_mode` (light / dark / system), `set_density`, `set_sidebar` | runs at once; the reply has an Undo button that restores the previous value |
   | Ask first | `set_language`, `switch_academy`, `switch_scope`, `start_device_sign_in` | the server sends an `ask_user` yes / no first; the action runs only on "yes" |
   | Never | submit a form, pay, delete, change permissions, change a setting that affects other people | not in the catalogue. The agent uses `spotlight` with a "Press here" label, and the person presses |

2. **A typed registry of routes and drawers.** Route ids are stable names (`finance.invoices`,
   `schedule.calendar`, …), not paths. Drawer kinds are the record types from `RECORD_TYPES` plus a
   short list of named sheets. Each app maps ids to its own router: the console to react-router paths
   (an extension of `recordHref`), mobile to expo-router pathnames (an extension of `blockRoute`). A
   test checks that every id in the catalogue has a target in both apps, or is marked as one app only.
3. **The page says what it supports.** The chat `ask` frame already carries `context` (route, kind,
   record id). It gains `uiActions`: the action names the current screen can run now. The server
   offers the model only the actions that are in the catalogue, in that list, and allowed for this
   turn. A web-mode turn gets none: the engine already refuses function tools in web mode, so rule 4
   holds.
4. **The server checks the arguments; the client runs the action with the person's own session.** When
   the model calls a UI action, the agent loop (in `services/insights/assistant`) parses the
   arguments against the schema, resolves handles to ids from the turn state, and sends a `ui` frame
   to the client. The client runs it through its normal router, hooks and settings, as the person.
   Any data the new page loads comes from the person's own reads, so the server's permission checks
   apply as for a tap.
5. **A client result is a status, never a permission.** The client answers `done`, `undone`,
   `declined` or `unavailable`. The server passes that word back to the model as the tool result. It
   never treats it as proof of access, and it never puts page content from the client into the turn.
6. **Both sides enforce the tier.** The server sets the tier in the `ui` frame from the catalogue, not
   from the model. The client looks the tier up again in its own copy of the catalogue and refuses a
   frame whose tier does not match. Ask-first actions run only after the person's "yes" in the same
   turn.
7. **Limits.** At most 5 UI actions per turn (proposed), inside the existing turn budget (≤ 6 steps,
   `ai.agent.turnTokenCap`). One `navigate` per step, so the screen does not jump around.
8. **Accessibility.** Every change made by AI is announced to screen readers (a live region on the web,
   `AccessibilityInfo.announceForAccessibility` on mobile). Focus moves to the new page's heading or
   to the opened drawer. `spotlight` never moves focus on its own; it announces the control's name.
   Under reduced motion, no animated scroll.
9. **Records and analytics.** UI actions change no record, so they write no audit row. A setting that
   is stored on the server (colour mode, language) is saved through its normal settings write, which
   keeps its own history. Analytics get catalogued events only (action name, tier, outcome), no
   personal data.
10. **Flag.** `ai.uiTools` (boolean, tenant override; off in production until the safety review). With
    it off, the agent keeps today's links in answer blocks.

## Consequences

- The Sidekick can take people to the right place and set up a view. It cannot finish a task for
  them. The person still presses Submit, Pay or Delete.
- Every new screen that wants AI help must register its route id, its drawers and its filter values.
  This is a small cost per screen, and it keeps the agent away from screens nobody wired.
- Two catalogues must stay in step (server and each app). The shared domain package and the
  coverage test keep them aligned.
- The `ask` frame and the stream gain fields (`uiActions`, `ui`, `ui_result`). Old clients send no
  `uiActions` and get no UI tools.
- The DPIA update for AI (scope §10, item 1) must describe client UI tools. They add no new data
  flow to the provider: action names and handles only.

## Alternatives considered

- **Free URLs from the model.** Simple, but the model can invent paths, send people to the wrong
  academy's link or off the site, and nothing can be checked. Rejected.
- **Browser automation (the model "clicks" elements, computer-use style).** Works on any screen, but it
  is brittle, it needs screenshots or the page tree (personal data to the provider), and it can press
  Submit. Rejected.
- **Links only (today's answer blocks).** Safe and already built, but every step is a tap for the
  person and filters cannot be set. Kept as the fallback when `ai.uiTools` is off.
- **The server drives the UI.** The server has no access to the person's screen state, and Encore
  cannot run client code. Rejected.

## Revival trigger

- A screen needs an action that does not fit a tier. Add it to the catalogue and to
  `apps/academorix/docs/src/internal/standards/ui.md` first, with its tier argued in a short amendment here.
- If people often decline Ask-first actions, review which actions sit in that tier.

## Addendum (2026-11-12): AI permissions and AI guides

Two owner requests extend this decision; the AI scope (`cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md`
sections 14 and 15) has the detail.

**AI permissions.** A Permissions tab in the Sidekick settings lets a person narrow what Academorix AI
may do for them: Read only, Ask before acting (default) or Custom by area. It sits under the academy's
ceiling and the person's own grants, and can never widen them. The UI-tool tiers above become one of its
groups ("App control"). The "never" tier stays out of every preset. Outside assistants connected to the
billing MCP get the same scopes on a consent screen, a Connected apps list with Revoke, an expiry and an
audit row per grant. The server filters the agent's tool list by the person's permissions before the
model sees a tool.

**AI guides.** Guides are built from **guide anchors**, stable names the code puts on key elements
(`guideId`, set in the shared wrappers) and a build-time manifest (route, label key, drawer / tab,
required permission). A new tool, `compose_guide`, returns steps that use manifest anchors and registered
routes only: navigate, spotlight, wait for the person's action. Unknown anchors and steps the person may
not take are dropped, and write steps wait for the person's own press. The page's markup, text and
screenshots are never sent. One guide player replaces the separate welcome tour, coach marks and story
host. A CI check fails when a saved guide names an anchor that no longer exists.
