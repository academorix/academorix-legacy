# 0083 — The shared Assistant widget: one package `@academorix/assistant`, the page-context contract (ids only, re-checked by the server), signed-out answers from public pages on Cloudflare AI Search

- Status: Proposed (ACA-2942, wave e2). Nothing is built by this ADR; the build waves follow the e3 plan, every
  flag off in production.
- Date: 2026-11-30
- Deciders: owner (30 Nov 2026: "do all"; yes to public-page search on Cloudflare), CTO (addendum ~23:45Z); drafted
  by Claude
- Builds on: ADR 0037 (client UI tools, the typed route registry), ADR 0054 (writes behind approval cards, tools a
  closed list, never special-category), ADR 0014 (tenant from the session and the host, never the client), ADR 0021
  (academy sites), ADR 0050 (Turnstile exception), ADR 0067 (the landing's styling layer), `docs/standards/ui.md`
  "The shared Assistant widget (ACA-2942)" and the boards in `docs/design/ai-widget` (wave e1)

## Context

Academorix AI has six separate front ends today: the console's pill and docked panel
(`apps/console/src/components/dashboard/assistant`), the phone's button and sheet (`apps/mobile/components/ai`),
the landing's help chat (`apps/web/components/land/help-chat`), the Help Centre's "Ask the Assistant", the
Oversight panel (`apps/oversight/src/lib/assistant.tsx`) and the Ops screen. Academy sites have none. The brain is
one service (`services/insights/assistant`) that runs as the signed-in person and reads only what their role and
grants allow.

The owner wants one widget on the landing, every app and the academy sites, answering by role and permission (plan
items 2 to 6 of ACA-2942). Wave e1 drew the widget: one launcher per host, one panel anatomy, seven states, the
signed-out rules (ui.md). This ADR decides where the code lives, how the web and native builds render, what a page
may tell the widget, how the server re-checks it, and how the signed-out mode answers.

Three things already exist and are kept:

- the console's context registry (`createAssistantContextRegistry`, `sanitizeAssistantContext` in
  `@academorix/api`): pages register what they show, innermost wins, denied kinds and routes are dropped;
- the typed route registry `UI_ROUTES` in `@academorix/domain` (ADR 0037): stable route ids, never paths;
- the chat wire `AssistantChatContext` (`route`, `kind`, `recordId`, `uiActions`, `app`), which already carries no
  label.

## Decision

### 1. One package, platform subpaths

A new package **`@academorix/assistant`** at `packages/academorix/assistant`, laid out per
`docs/standards/package.md`. One package with platform subpaths, as `@academorix/ui` already does (`.` platform
free, `./web` for the browser); peers optional, so a host installs only what its subpath needs.

| Export | Runtime | What lives there |
| --- | --- | --- |
| `@academorix/assistant` | any (no React) | the widget's state machine (closed, open, page context, streaming, approve in the app, error, offline), the turn and block models, the offline rule (never queue), the send guard, the catalogue keys `ai.widget.*`, the `AssistantTransport` and `AssistantHost` ports |
| `@academorix/assistant/react` | React only (no `react-dom`, no `react-native`) | `AssistantWidgetProvider`, `usePageContext()` (the registration hook), `useAssistantWidget()`, `useAssistantTurn()`: hooks over the core, shared by both builds |
| `@academorix/assistant/web` | browser | the web build on HeroUI v3 and brand tokens: launcher (floating and top-bar), panel shell, the "Looking at" chip, log, composer, the error, offline and handoff states, the bot-check slot |
| `@academorix/assistant/web/pro` | browser, loaded on first open | the signed-in parts on HeroUI Pro: conversations, `ApprovalCard`, attachments, answer blocks with charts |
| `@academorix/assistant/native` | React Native | the native build on HeroUI Native and Native Pro: the header button, the `formSheet` panel (detents 60 % and 92 %), the same states |
| `@academorix/assistant/testing` | tests | a fake transport and host, state builders |

Strings: `assets/lang/<locale>/ai-widget.json` in the package, all fifteen languages, keys `ai.widget.*`; each host
loads them into its own i18n. No host keeps its own copy of a widget string (ui.md).

What stays outside the package:

| Concern | Home | Why |
| --- | --- | --- |
| The page-context contract: types, `parsePageContext`, the id and route checks, the denied kinds | `@academorix/domain` (`src/assistant-page-context.ts`, beside `assistant.ts` and `ui-routes.ts`) | pure rules that the clients, the assistant service and the public Worker all need (package standard, "Where code goes") |
| The signed-in wire types and hooks (`useAssistantChat`, approvals) | `@academorix/api` and `@academorix/api/react` | AGENTS rule 1: screens use hooks from `@academorix/api/react`; the widget never calls `fetch` |
| Oversight's wire | `@academorix/oversight-api` | ADR 0060; Oversight plugs in its own transport |
| The host's adapter (its routes, its session, its transport, where the launcher sits) | each app, one file `assistant-host.ts` | the widget knows nothing about a host's router or session |
| Tools, context builders, scope checks | `services/insights/assistant` | the brain stays one service |
| The signed-out answer path | `workers/assistant-public` (section 6) | runs at the edge beside Turnstile and AI Search |

Guards (built with the package): a check that `.` and `./react` import neither `react-dom` nor `react-native`,
that `./web` never imports `react-native` and `./native` never imports `react-dom`, and that no app imports a
widget file by path. A host that moves onto the widget deletes its old build in the same change: never two
launchers on one page (ui.md).

### 2. Web and native rendering

- **One model, two renderers.** The state machine, the turn model, the offline rule and the catalogue are shared;
  only the drawing differs. Each state on the boards is one render function per platform over the same state
  value, so a state cannot exist on one platform and not the other.
- **Web** (`./web`): HeroUI v3 with the brand tokens; one floating launcher on the landing, the Help Centre and
  academy sites (the landing's Night launcher alone may glow), the top-bar `AssistantPill` in the console and Ops
  with the docked 460 px slot. The landing, the Help Centre and the sites take the OSS shell only; `./web/pro` loads
  on first open and only for a signed-in host, so the public bundles carry no HeroUI Pro code. On the landing the
  widget uses tokens only, inside ADR 0067's styling layer.
- **Native** (`./native`): HeroUI Native and Native Pro, the header AI button on the tab screens and a native
  `formSheet`; `expo-haptics` on a confirmation; the platform's own sheet motion. Metro reads the subpath exports
  as it already does for `@academorix/ui/feedback`.
- **Hosts** pass an `AssistantHost`: `app` (the page-context app id), `signedIn`, `canApprove` (false on the
  landing, the Help Centre and the sites), `approveUrl(id)` (the console's approval page, opened in a new tab) or
  `openApp()` on the phone, `launcher` placement, and the `AssistantTransport`. On a host with `canApprove: false`
  the panel shows "Approve in the console" or "Open the app to approve" and the approval token never reaches it.

### 3. The page-context contract

The page tells the widget what is in view through `usePageContext()`. The registration is the only source: the
widget never reads the URL, the DOM, the screen, a form or the clipboard.

```ts
/** What a page may register (the full contract; nothing else is accepted). */
interface PageContext {
  v: 1;
  /** Which host: "landing" | "help" | "site" | "console" | "ops" | "oversight" | "mobile". */
  app: AssistantApp;
  /** A stable route id from the registry ("people.athletes", "landing.pricing"), never a path or query. */
  route: string;
  /** The record in view: a record type and its prefixed public id ("athlete", "ath_…"). */
  record?: { kind: RecordType; id: string } | null;
  /** The UI actions this screen can run now (catalogue names, ADR 0037). */
  uiActions?: readonly string[];
  /** The interface language (one of the fifteen). */
  locale: string;
}
```

- **May pass:** the host's app id, a route id from `UI_ROUTES` (or, signed out, from the public route list), one
  record as a `RecordType` and a public id whose prefix matches that type (`recordTypeOf`), the screen's UI action
  names, the locale.
- **Never passes:** a name, a label, a contact detail, a date of birth, a free-text field, a search query, a filter
  value, a URL, a path or a query string, a tenant or academy id, a scope or branch id, a role or a permission, any
  medical, safeguarding, incident, injury, clearance, consent or access-log fact. The tenant and the scope come from
  the session (AGENTS rule 10); a page cannot name them.
- **The chip's words stay on the device.** The "Looking at" chip shows a label the page gives
  (`usePageContext(ctx, { chipLabel })`); the label lives only in the client registry and is never serialised:
  `toWire()` has no field for it, and a test fails if one appears.
- **Closed pages name nothing.** A denied kind (`ASSISTANT_DENIED_KINDS`) or a closed route (medical, safeguarding,
  incidents, the access log) registers only `{ v, app, route: "<neutral>", locale }`; the chip is absent.
- **Remove means remove.** "Remove page from question" sends the next question with no record and no UI actions.
- **One parser, both sides.** `parsePageContext` in `@academorix/domain` drops unknown keys, caps sizes (route id
  64 characters, at most 24 UI actions), checks the id's shape and prefix, and returns the neutral context for
  anything it refuses. The client runs it before sending; the server runs it again and never trusts the client's
  result.

The console's registry moves onto this contract: today it keeps a label beside the record and some calls send a
full path as `route` (`AssistantContextRef`). The move keeps the label client-side and sends route ids only.

### 4. How the server re-checks scope

Signed in, before any tool or context builder reads, `services/insights/assistant` takes the context through these
steps, in order, and a failure at any step makes the context neutral (the question still runs, with no page):

1. **Parse** with `parsePageContext` (section 3).
2. **Tenant and scope from the session.** `AuthData` gives the academy and the caller's active scope
   (`resolveActiveScope`, ADR 0014). Nothing in the context can change them.
3. **The app and the route.** The route id must exist in `UI_ROUTES` for that app; the app must match the realm
   of the session (an Ops route on a console session is refused).
4. **The record, read as the caller.** The context builder reads the record through the owning service's client
   with the caller's `AuthData`, exactly as the screen did. Not found, out of scope and forbidden all look the same:
   no record, and the answer says it cannot see that record. Nothing tells the caller whether it exists (no
   existence leak).
5. **Denied kinds again.** A record whose type or owning module is special category never reaches the model, even
   if the client sent it (ADR 0054; medical, safeguarding and clinical notes never reach the model).
6. **UI actions.** The client's list is intersected with the server's catalogue for that app and the caller's
   role (ADR 0037); a name the client claims grants nothing.
7. **Writes** stay behind an approval card (ADR 0054); on a host with `canApprove: false` the server returns the
   approval id only, never the token, and the person approves in the console or the app.

Signed out, the public path (section 6) accepts only `{ v, app, route, locale }` with `app` in landing, help or
site and `route` in the public route list; a record or a UI action is refused. On an academy site the academy is
read from the host name by the Worker (ADR 0014, ADR 0021), never from the request.

### 5. Personal data, analytics and audit

The AGENTS.md rules apply unchanged:

- **Analytics** (`@academorix/analytics`) gets catalogued props only: the event (`assistant_widget_opened`,
  `assistant_widget_sent`, `assistant_widget_state`), the app id, the route id, the record type and the state.
  Never the record id, the question, the answer, a label or a chip's words; ids that slip through are redacted by
  the existing scrubber. Replay stays masked and off on medical and safeguarding routes.
- **Errors** (Sentry): value-free codes only, as today.
- **Audit**: the assistant's audit keeps ids and counts (route id, record type, record id, how many records the
  context drew from), never the text of a question or an answer.
- **Signed out**: the question is not stored, not logged and not sent to analytics; the Worker keeps counters
  only (section 6). The privacy line "Answers come from our public pages only. Don't share personal details. For
  anything about a child, contact the academy." is always under the composer.

### 6. Signed out: public pages only, on Cloudflare AI Search

**Choice.** The signed-out answers (landing, Help Centre, later academy sites) run on **Cloudflare AI Search**
(Workers AI and Vectorize) on the Academorix Cloudflare account (`8c6048c0…`), paid from its startup credits
(owner, 30 Nov 2026). Embeddings use EmbeddingGemma (100+ languages), so all fifteen languages share one index.
Answers carry links to their sources. The existing Encore path (`POST /assistant/public/help` on Bedrock) stays
until the new path is switched on, then is retired.

**Where it runs.** A Worker, `workers/assistant-public`, bound to the AI Search instance, a Workers rate-limiting
binding, a Durable Object for the monthly counter and the Turnstile secret. The landing's `/api/help` route and the
Help Centre call it through a service binding; the browser never reaches AI Search directly.

**The data boundary.**

- The index holds **public pages only**: the landing (every published page, fifteen languages) and the Help Centre
  (`apps/docs`). Its source is an R2 bucket that a build script fills from an allow-list of those two sources; no
  crawler, so no signed-in page, no app host and no academy site can be followed into the index.
- The script refuses a file outside the allow-list and a file carrying an email address, a phone number or a
  prefixed person id (`ath_`, `per_`, `usr_` …) before upload.
- **No academy data, no signed-in page, nothing personal** in the index or the prompt. The prompt is the visitor's
  question, the retrieved public chunks and a fixed system line; no tools.
- **Academy sites later**: each academy's own public pages only, in its own folder of the index (or its own
  instance), with the filter set by the Worker from the host name, never from the request; the academy switches it
  on and it is paid from the academy's AI credits (plan item 5).
- Query logs: the instance's request logging (AI Gateway) is off, or kept at the shortest retention Cloudflare
  allows if it cannot be off; the visitor's question is never written to our logs.
- A health or safeguarding question is answered locally with the fixed line and no model call, as the Encore path
  does today (`specialTerms`, moved to `@academorix/domain` so the Worker shares it).

**Before any answer, in this order** (any failure answers before a model is called):

1. the flags: `ai.publicHelp` and `ai.widget.publicSearch` both on (read from the config service, cached at most
   60 seconds, off when it cannot be read);
2. the Turnstile check (siteverify with the secret; invisible unless it needs the visitor, shown in the panel
   above the composer; ADR 0050);
3. the per-visitor limit: 10 questions an hour per visitor, keyed on a salted hash of the address that changes
   every day (the address itself is never stored), and 600 an hour for all visitors;
4. the caps: the existing 200 credits a day (`ai.publicHelp.dailyCapCredits`) and a new **monthly cap of 6,000
   credits (US$60)** (`ai.publicHelp.monthlyCapCredits`, global, 0 = no model call), the daily cap times thirty.
   Each answer reserves its cost before the call and settles after; the reserve per answer is set from the
   measured test run (logged on ACA-2942) and starts at 3 credits. A Cloudflare billing notification on the
   account backs the counter up. Reached: the panel shows its fixed over-the-limit line with Contact us.

**Provisioning** (the AI Search instance, the R2 bucket, the Vectorize index it creates, the bindings, the Turnstile
widget and secret, the billing notification) is a cloud write. The build wave writes `workers/assistant-public/
wrangler.jsonc` and the corpus script and lists the apply steps; the CTO runs them. Box agents make no cloud write.
The Turnstile keys are the owner's.

**Done when** (owner's comment): the widget answers a public question in English, Arabic and one more language,
with a source link, and the cost of the test run is logged on ACA-2942.

### 7. Flags

All off in production until each host's move is verified; staging may turn them on.

| Flag | Turns on |
| --- | --- |
| `ai.widget.console`, `ai.widget.ops`, `ai.widget.mobile`, `ai.widget.oversight`, `ai.widget.help`, `ai.widget.landing` | that host's launcher on the shared widget (its old build is deleted in the same change, so the flag picks between the widget and no launcher) |
| `ai.widget.sites` | the platform switch for academy sites; each academy still switches its own on |
| `ai.widget.publicSearch` | the Cloudflare path for signed-out answers (with `ai.publicHelp`) |
| `ai.publicHelp.monthlyCapCredits` | the monthly cap (6,000 credits; not a switch) |

`ai.publicHelp` itself is not changed here: its code default is on in staging and production (owner, 28 Nov), so
the new path needs its own flag, off in production, before Turnstile and the monthly cap are live.

## Consequences

- Six front ends become one package and one host file per app; a state, a string or an accessibility fix lands
  once. The console moves first (it has the most), then the phone, then the public hosts.
- `@academorix/domain` gains the page-context contract and `specialTerms`; `@academorix/api` keeps the wire. The
  console registry drops the label from anything it sends.
- The Help Centre (`apps/docs`) and academy sites (`apps/sites`) gain `@heroui/react` for the OSS shell only.
- A new Worker and a new Cloudflare bill line (Workers AI, Vectorize, R2), inside the credits and the monthly cap.
  The root AGENTS.md PII table gains a row for signed-out questions on Cloudflare (processed, never stored) in the
  build wave, and the DPIA notes the question passes through Cloudflare.
- Generated read tools stay off until their privacy review (plan item 6); the widget changes nothing about which
  tools run.

## Alternatives considered

- **Two packages (`assistant-web`, `assistant-native`).** Rejected: the state machine and the catalogue would need
  a third package or a copy; one package with subpaths matches `@academorix/ui`.
- **Put the widget in `@academorix/web-ui`.** Rejected: that package is the console and Ops parts on HeroUI Pro;
  the landing, the sites and the phone need the widget too.
- **Let the widget read the URL or the screen.** Rejected: a URL or a screen can carry a name, a search term or a
  special-category word; the registration is the only source.
- **Send the chip's label to the model.** Rejected: names stay on the device; the server reads the record as the
  caller when it needs it.
- **A crawler as the AI Search source.** Rejected: it could follow a link into a signed-in page or an academy site;
  an allow-listed R2 corpus cannot.
- **Keep signed-out answers on Bedrock through Encore.** Rejected by the owner's choice of Cloudflare (credits, the
  edge beside Turnstile); the Encore path remains the fallback until the switch.

## Revival trigger

Revisit if AI Search cannot keep query text out of retained logs, if a host needs page context beyond ids (that
needs a privacy review first), if the monthly cap is reached in two months running, or when academy sites need an
index per academy beyond a folder filter.
