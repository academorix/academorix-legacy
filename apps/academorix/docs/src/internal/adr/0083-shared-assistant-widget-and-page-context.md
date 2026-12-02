# 0083 — The shared Assistant widget: one package `@academorix/assistant`, the page-context contract (ids only, re-checked by the server), signed-out answers from public pages on Cloudflare AI Search

- Status: Accepted (2026-12-01, CTO, under the owner's 25 Nov "AI day 1, all on"), with the CTO's rulings and the
  S4 addendum below (its A2 outcome, 1 Dec 2026: the embedding model is `@cf/baai/bge-m3`). Nothing is built by this ADR; the build waves follow the e3 plan in the ruled order, every
  flag off in production.
- Date: 2026-11-30; accepted 2026-12-01
- Deciders: owner (30 Nov 2026: "do all"; yes to public-page search on Cloudflare), CTO (addendum ~23:45Z; acceptance
  and rulings 1 Dec ~06:40Z); drafted by Claude
- Amends: ADR 0021 §10 (one line: its Turnstile opt-in covers website forms only, never a public AI answer)
- Builds on: ADR 0037 (client UI tools, the typed route registry), ADR 0054 (writes behind approval cards, tools a
  closed list, never special-category), ADR 0014 (tenant from the session and the host, never the client), ADR 0021
  (academy sites), ADR 0050 (Turnstile exception), ADR 0067 (the landing's styling layer), `apps/academorix/docs/src/internal/standards/ui.md`
  "The shared Assistant widget (ACA-2942)" and the boards in `apps/academorix/docs/src/internal/product/design/ai-widget` (wave e1)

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
| The signed-out answer path | `workers/platform/public-help` (section 6, the S4 addendum) | runs at the edge beside Turnstile and AI Search |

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
  as it already does for `@academorix/ui/feedback`. The phone app and the Oversight mobile app
  (`apps/oversight-mobile`) both take this build; Oversight mobile is a **signed-in host only**, with no public
  widget and no signed-out mode (CTO, 1 Dec).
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
  /** Which host: "landing" | "help" | "site" | "console" | "ops" | "oversight" | "oversight-mobile" | "mobile". */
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
(owner, 30 Nov 2026). All fifteen languages share one index (holding English and Arabic pages only, the A2
corpus rule of 1 Dec 2026); the embedding model is the one the retrieval eval
picks (S4 addendum, A2; the outcome, 1 Dec 2026: `@cf/baai/bge-m3`), and the answer is written by Claude through AI Gateway (A3). Answers carry links to their
sources. The existing Encore path (`POST /assistant/public/help` on Bedrock) stays until the new path is switched
on, then is retired; it answers under the same two-flag gate (CTO rulings, R2).

**Where it runs.** A Worker, `workers/platform/public-help`, bound to the AI Search instance, the AI Gateway route,
the Workers rate-limiting namespaces, a Durable Object for the hourly and monthly counters and the Turnstile secret.
The landing's `/api/help` route and the Help Centre call it through a service binding; the browser never reaches
AI Search or the model directly.

**The data boundary.**

- The index holds **public pages only**: the landing (every published page, fifteen languages) and the Help Centre
  (`apps/docs`); since the A2 corpus rule (1 Dec 2026), only their English and Arabic pages. Its source is an R2 bucket that a build script fills from an allow-list of those two sources; no
  crawler, so no signed-in page, no app host and no academy site can be followed into the index.
- The script refuses a file outside the allow-list and a file carrying an email address, a phone number or a
  prefixed person id (`ath_`, `per_`, `usr_` …) before upload.
- **No academy data, no signed-in page, nothing personal** in the index or the prompt. The prompt is the visitor's
  question, the retrieved public chunks and a fixed system line; no tools.
- **Academy sites later**: each academy's own public pages only, in its own folder of the index (or its own
  instance), with the filter set by the Worker from the host name, never from the request; the academy switches it
  on and it is paid from the academy's AI credits (plan item 5). Turnstile runs before every answer there too,
  whatever the site's form bot-check setting says (R3; ADR 0021 §10 covers forms only).
- Query logs: the instance's request logging (AI Gateway) is off, or kept at the shortest retention Cloudflare
  allows if it cannot be off; the visitor's question is never written to our logs.
- A health or safeguarding question is answered locally with the fixed line and no model call, as the Encore path
  does today (`specialTerms`, moved to `@academorix/domain` so the Worker shares it).

**Before any answer, in this order** (any failure answers before a model is called):

1. the flags: `ai.publicHelp` **and** `ai.publicHelp.turnstile` both on (CTO, 1 Dec; R2), with
   `ai.widget.publicSearch` choosing this path over the Encore fallback; read from the Worker's flag mirror (A5),
   off when it cannot be read;
2. the Turnstile check (siteverify with the secret and the token only, **no `remoteip`**: data minimisation, CTO
   1 Dec; invisible unless it needs the visitor, shown in the panel above the composer; ADR 0050);
3. the edge limits: the Workers rate-limiting namespaces take the burst (per visitor and for all visitors, per
   60 seconds), and the Durable Object keeps 10 questions an hour per visitor and 600 an hour for all visitors,
   keyed on a salted hash of the address that changes every day (the address itself is never stored);
4. the caps: the existing 200 credits a day (`ai.publicHelp.dailyCapCredits`) and a new **monthly cap of 6,000
   credits (US$60)** (`ai.publicHelp.monthlyCapCredits`, global, 0 = no model call), the daily cap times thirty.
   Each answer reserves its cost before the call and settles after; the reserve per answer is set from the
   measured test run (logged on ACA-2942) and starts at 3 credits. A Cloudflare billing notification on the
   account backs the counter up. Reached: the panel shows its fixed over-the-limit line with Contact us.

**Provisioning** (the AI Search instance, the R2 bucket, the Vectorize index it creates, the AI Gateway, the
rate-limit namespaces, the flag mirror, the bindings, the Durable Object migration, the Turnstile widget and secret,
the billing notification) is a cloud write. The build wave writes `workers/platform/public-help/wrangler.jsonc`
(ids as placeholders the CTO fills) and the corpus script and lists the apply steps; the CTO runs them. Box agents
make no cloud write. The Turnstile keys are the owner's.

**Done when** (owner's comment): the widget answers a public question in English, Arabic and one more language,
with a source link, and the cost of the test run is logged on ACA-2942.

### 7. Flags

All off in production until each host's move is verified; staging may turn them on.

| Flag | Turns on |
| --- | --- |
| `ai.widget.console`, `ai.widget.ops`, `ai.widget.mobile`, `ai.widget.oversight`, `ai.widget.oversightMobile`, `ai.widget.help`, `ai.widget.landing` | that host's launcher on the shared widget (its old build is deleted in the same change, so the flag picks between the widget and no launcher); `ai.widget.oversightMobile` is signed in only |
| `ai.widget.sites` | the platform switch for academy sites; each academy still switches its own on |
| `ai.publicHelp` + `ai.publicHelp.turnstile` | together, any signed-out answer at all (R2): either one off, no public answer on any path |
| `ai.widget.publicSearch` | which path answers signed out: on, the Cloudflare Worker; off, the Encore fallback (both behind the two flags above) |
| `ai.publicHelp.monthlyCapCredits` | the monthly cap (6,000 credits; not a switch) |

`ai.publicHelp` itself is not changed here: its code default stays on in staging and production (owner, 28 Nov;
"AI day 1, all on", 25 Nov). What changes is the gate around it (R2): `ai.publicHelp.turnstile` is off in every
environment until Turnstile is live, so the effective state of every signed-out answer is off.

## CTO rulings (1 Dec 2026, on acceptance)

- **R1. The build order** of the e3 scopes: S2a, S3, S2b, S2d, S2c, S2e, S2f, S2g, S4, S5, S6.
- **R2. The public answer needs both flags.** The owner's 25 Nov "AI day 1, all on" holds for `ai.publicHelp`, but
  a signed-out answer runs **only** when `ai.publicHelp.turnstile` is also on. The public answer path, on the
  Worker and on the Encore fallback alike, is off unless both flags are on. Turnstile is not live until billing
  returns, so today the effective state is off. Each path tests the gate (both on answers; either off refuses
  before any model call; an unreadable flag means no public answer, so it fails closed).
- **R3. S5: this ADR wins over ADR 0021.** Turnstile comes before any public AI answer, academy sites included.
  ADR 0021 is amended with one line: its Turnstile opt-in (§10, `sites.forms.botCheck`) covers forms only, not
  public AI answers.
- **R4. S4's Worker lives at `workers/platform/public-help`** (the Window C path, layer then service), and
  `pnpm-workspace.yaml` gains a workers glob that matches it (`workers/*/*`; the existing one-level folders under
  `workers/` keep their own tooling). The S4 build adds the glob.
- **R5. Oversight mobile** (`apps/oversight-mobile`) is in the host list as a **signed-in host only**: the native
  build, no public widget, no signed-out mode.

## Addendum, 1 Dec 2026: S4 amended (the public help Worker)

This addendum amends section 6 for scope S4; where they differ, the addendum holds.

- **A1. Retrieval: AI Search (formerly AutoRAG) over public content only.** The source is the R2 corpus of the
  published landing pages and the Help Centre articles, in all fifteen languages (amended 1 Dec 2026 by the A2
  corpus rule: English and Arabic only), built by the existing help-corpus generator from an allow-list; the legal and privacy pages enter as a title and a link only, never their text, so
  an answer about them always sends the visitor to the page. The Worker uses AI Search for retrieval only; the
  instance's own answer generation is not used.
- **A2. Embeddings: Workers AI, the model picked by a retrieval eval.** The candidates are EmbeddingGemma and
  bge-m3. The eval is a fixed set of 10 queries per language across the fifteen locales (en, ar, hi, ur, bn, ml,
  fil, fa, ru, zh-Hans, fr, es, pt-BR, de, tr), each with its expected document ids from the public corpus, scored
  as recall@5 per model and per locale. **Pass threshold:** recall@5 of at least 0.8 for each of Arabic, Urdu,
  Malayalam and Chinese (zh-Hans), and at least 0.7 for every other locale. The CTO picks among the models that
  pass, the higher mean recall@5 first. If neither passes, nothing is switched on and the revival trigger applies.
  Agents cannot call Workers AI, so the harness and the dataset are committed and the CTO runs it (one command)
  for both models; the scores are logged on ACA-2942. ~~If AI Search cannot take the picked model, the Worker embeds
  the query itself and queries the same Vectorize index.~~ (Retired 1 Dec 2026: AI Search takes the picked model,
  bge-m3, so no Vectorize fallback is built; see the outcome below.)

  **Outcome, 1 Dec 2026 (CTO; scores and every query's top five on ACA-2942).**
  - The eval (10 queries in each of the fifteen locales, 156 public pages, 663 chunks): EmbeddingGemma
    (`@cf/google/embeddinggemma-300m`) mean recall@5 **0.940**, bge-m3 (`@cf/baai/bge-m3`) **0.893**; both passed
    every locale's bar, so the rule above first picked EmbeddingGemma.
  - AI Search then refused `@cf/google/embeddinggemma-300m` for new instances: it is deprecated, pointing to
    `@cf/google/embeddinggemma-2`.
  - The same eval on `@cf/google/embeddinggemma-2`: **0.813** with plain input (Urdu 0.70, under its 0.8 bar) and
    **0.833** with the model's recommended task prefixes (Urdu 0.70 and French 0.60, both under their bars). It
    fails A2.
  - **Pick: `@cf/baai/bge-m3`**, the only model AI Search accepts that passes every locale's bar (lowest: Bengali
    0.70, at its bar). The AI Search instances are created with it; the harness keeps all three candidates
    (`embeddinggemma-2` with an optional `--prefixes`) so the run can be repeated.
  - No Vectorize fallback is needed: the fallback sentence above is retired.
  - Ten queries per locale is a small sample: re-run the eval when the corpus grows or after the native reads of
    the query set.

  **Corpus rule, 1 Dec 2026 (CTO): English and Arabic only, by design.**
  - The corpus indexes only the source-of-truth pages: English (the source) and Arabic (the second launch
    language, with a native reviewer).
  - The other thirteen landing locales are machine translations awaiting native reads, so they are never in the
    corpus and never quoted as fact.
  - The eval measured exactly this: the thirteen locales retrieving the en and ar pages across languages, and
    every bar passed with bge-m3.
  - Answer side: Claude answers in the visitor's language from the en and ar passages. The source link points to
    the visitor's own locale URL when that page is published there, otherwise to the English one (the Arabic one
    for an Arabic visitor), from static lists in the Worker, never a network call.
  - The corpus builder holds an explicit allow-list (`CORPUS_LOCALES = ["en", "ar"]`) and refuses a page in any
    other locale (`locale_not_in_corpus`); retrieval drops a chunk from any other locale.
  - Revisit when a locale has a named native reader in the readiness config: it may then join the corpus, with an
    eval re-run (ACA-2994).
- **A3. Answers: Claude through AI Gateway.** The Worker sends the fixed system line, the visitor's question and the
  retrieved public chunks to Claude through an AI Gateway route, with the gateway's caching, rate limits and cost
  logs on. No tools, no conversation memory beyond the open panel. Claude's tokens count toward the monthly cap
  (section 6) whether or not the Cloudflare credits cover them.
- **A4. Turnstile and the edge limits** run before any retrieval or model call, in the order of section 6
  (flags, Turnstile with no `remoteip`, the rate-limit namespaces and the Durable Object counters, the caps).
- **A5. It works while GCP is down.** The Worker calls nothing on GCP at request time: no Encore service, no config
  service. Its flags come from a mirror in Cloudflare (Workers KV) that the config service writes on every change
  and an operator can set directly in an emergency; a missing or unreadable value means no public answer (R2). The
  corpus is in R2, the counters in the Durable Object. The Worker itself has no GCP dependency; a
  calling host's own hosting is its own.
- **A6. No personal data and no signed-in context.** The Worker reads no `Authorization` header and no cookie,
  accepts no user, member, academy or tenant id, and is never given a session; the S4 tests assert it. Before the
  question leaves the Worker, an email address, a phone number or a prefixed id (`ath_`, `per_`, `usr_` …) in it is
  replaced with a placeholder. A health or safeguarding question gets the fixed line with no model call (section 6).
  The signed-in assistant stays in Encore (`services/insights/assistant`); nothing signed in reaches this path.
- **A7. Data flow and retention.**

| Data | From → to | Kept |
| --- | --- | --- |
| The visitor's question (scrubbed, A6) | browser → Worker → AI Search (query) → AI Gateway → Claude | not stored by us; Worker memory only for the request |
| AI Gateway request logs | AI Gateway | **off**; if it cannot be off for this route, the shortest retention Cloudflare offers |
| AI Gateway cache (question, chunks and answer as one entry) | AI Gateway | the cache TTL, at most 24 hours; a health or safeguarding question never reaches it |
| AI Gateway cost and usage analytics | AI Gateway | counts, tokens, cost and cache hits only, no request or answer text |
| The model call | Anthropic (Claude API) | under Anthropic's commercial API terms, recorded in the DPIA before switch-on |
| The Turnstile token | browser → Worker → Cloudflare siteverify | not stored; no `remoteip` sent |
| The rate-limit key (salted hash of the address, salt changed daily) | Worker → rate-limit namespaces and the Durable Object | the limit window (at most an hour); the address itself never |
| Credit counters (day, month) | Durable Object | the counting period, numbers only |
| The corpus (public pages; legal and privacy as links) | generator → R2 → AI Search / Vectorize | until the next corpus build replaces it |
| The answer and its source links | Claude → Worker → browser | not stored by us |
| Analytics | widget → `@academorix/analytics` | the catalogued events of section 5 only, never the question or the answer |

The root AGENTS.md PII table gains a row for signed-out questions (processed at Cloudflare and Anthropic, never
stored by us) in the S4 build. All cloud resources are apply steps for the CTO or the owner, not agent writes.

## Consequences

- Six front ends become one package and one host file per app; a state, a string or an accessibility fix lands
  once. The console moves first (it has the most), then the phone, then the public hosts.
- `@academorix/domain` gains the page-context contract and `specialTerms`; `@academorix/api` keeps the wire. The
  console registry drops the label from anything it sends.
- The Help Centre (`apps/docs`) and academy sites (`apps/sites`) gain `@heroui/react` for the OSS shell only.
- A new Worker and a new Cloudflare bill line (Workers AI, Vectorize, R2, AI Gateway), inside the credits and the
  monthly cap, plus Claude's tokens through AI Gateway, inside the monthly cap.
  The root AGENTS.md PII table gains a row for signed-out questions on Cloudflare and Anthropic (processed, never
  stored by us) in the build wave, and the DPIA notes the question passes through Cloudflare and Anthropic.
- Today no signed-out answer runs anywhere until Turnstile is live (R2); the Encore fallback takes the same
  two-flag gate.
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
- **Answers from AI Search's own generation (a Workers AI model).** Rejected by the S4 addendum: answers come from
  Claude through AI Gateway, which gives caching, rate limits and cost logs in one place.
- **Fix EmbeddingGemma without measuring.** Rejected by the S4 addendum: Arabic, Urdu, Malayalam and Chinese must
  pass a stated recall@5 before a model is chosen.

## Revival trigger

Revisit if AI Search cannot keep query text out of retained logs, if a host needs page context beyond ids (that
needs a privacy review first), if the monthly cap is reached in two months running, when academy sites need an
index per academy beyond a folder filter, if neither embedding model passes the A2 threshold, if AI Search
deprecates or stops accepting `@cf/baai/bge-m3` (re-run the A2 eval on what it offers), or if AI Gateway
cannot turn its request logs off or keep its cache to 24 hours.
