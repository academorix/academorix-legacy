# Encore partnership scoping: the note and the email (ACA-188, row 14.9), DRAFT for the owner

Status: **DRAFT. Not sent. It commits Academorix to nothing.** Prepared on 26 Nov 2026 for ACA-188
(row 14.9) on the CTO's instruction of 26 Nov ("apply all recommendations"). The owner reads it,
edits it, and sends the email from his own address if he agrees. Nobody else sends it, and no code
or upstream work starts because of it.

| | |
| --- | --- |
| Who reviews it | 1. The owner: reads this note and the email, edits, and sends the email from his own address. 2. Encore (their founders or partnerships team): they answer the questions. |
| What we need back | From the owner: "OK to send" (or edits), a choice between the two email drafts (see part 2), and answers to the "TO CONFIRM (owner)" lines. From Encore: a written answer to each question in the email that is sent. Paste each answer into the table in part 3, with its date. |
| By when | TO SET |
| Linear | ACA-188 (row 14.9). Related rows: 14.14 (tier 3 with Encore), 14.15 (workflows), 14.20 (event versions), 14.22 (manifest additions), 14.13 (publish the hooks generator), 14.11 to 14.13 (`@figentra/encore-*` packages). |

**Two drafts, one pack.** Two drafts of this pack were written on 26 Nov 2026 for ACA-188: one with
the facts table, the five questions and [`email.md`](email.md) (five questions plus two optional
ones), and one with the scoping note in part 1 and the six-question email in part 2. Both are kept
here in full. Where they say the same thing, it appears once. Where they differ, both are kept, and
the section "Where the two drafts differ" lists the points the owner should check. Nothing in this
file is decided.

**What this is not.** No commitment, no money and no terms are offered or accepted. The email asks
questions only: no commercial agreement, no support contract, no exclusivity, no change to our
hosting. Any later contribution would go through Encore's normal contribution process. Nothing is
built upstream before Encore answers (REMAINING-TASKS section 14: "core changes … only agreed with
Encore upstream").

Sources: `docs/plans/define-app.md` (endpoint options and the "Manifest additions"),
`docs/plans/workflows.md` (row 14.15), `docs/standards/event-versioning.md` (row 14.20),
`REMAINING-TASKS.md` rows 14.9, 14.14, 14.15, 14.20 and 14.22, ADRs 0016, 0018, 0026, 0046 and 0050,
`policy/licenses.yaml`, and the `encore.dev` package in the repository (version 1.58.8, licence field
`MPL-2.0`).

## How to use this pack

1. The owner reads the scoping note (part 1) and decides whether to ask at all.
2. If yes, he picks one of the two email drafts (part 2), edits it: the bracketed fields, and any
   question he would rather not ask yet. Then he sends it from his own address. The box does not
   send email.
3. When Encore answers, the answers go into this file under part 3, and rows 14.9 and 14.14 are
   updated. Until then rows 14.11 to 14.14 stay library-first in our own repository.

---

## Part 1. Scoping note

**Who we are.** Academorix runs its whole backend on Encore.ts: 45 services, about 120 Pub/Sub
topics, one Postgres database per service with row-level security, and a generated client that feeds
our web and mobile apps.

**Why we are asking now.** We have built five things on top of Encore in our own repository. Each
works, but each sits outside Encore's compiler, so it costs us generated files, `--check` steps and
copied boilerplate. Before we put more time into them, we want to know which of them Encore would
rather own, accept or support, so we do not build twice or against the grain.

### Facts from the repository

Every fact below comes from the repository on the `development` branch, 26 Nov 2026.

| Fact | Where it is |
| --- | --- |
| One Encore app, `academorix-xt52`, TypeScript, 45 services (`encore.service.ts` files) | `services/encore.app`, `services/**/encore.service.ts` |
| Encore version `encore.dev ^1.58.8` | `services/package.json` |
| Encore.dev is MPL-2.0 in our licence policy: "file-level copyleft, used unmodified" | `policy/licenses.yaml` |
| Encore's parser refuses a resource whose name is not a string literal at the `new SQLDatabase(` call, even inside a helper (tested 17 Nov with v1.58.8). So shared code cannot declare databases, topics, keyspaces or cron jobs. | ADR 0050, amendment of 17 Nov 2026 |
| Our answer today: a generator. A service declares itself once (`service.declaration.ts`, `defineService` / `defineAction` / `defineQuery`) and `tools/scripts/gen-service.mjs` writes committed literal Encore files with a `GENERATED` header; `--check` refuses a hand edit. On `development` it runs on test fixtures; no live service is converted yet. | ADR 0050; `tools/scripts/gen-service.mjs`, `tools/scripts/lib/gen-service/fixtures/` |
| Durable workflows: our own Postgres-backed library, a `workflow-tick` topic plus a one-minute cron per service; first user is notifications | ADR 0016; `packages/figentra/workflows`; `services/platform/notifications/workflows.ts` |
| Client hooks: a product-neutral generator writes TanStack Query hooks from the Encore client plus our endpoint registry; 33 hook files generated today | ADR 0018; `tools/scripts/hooks-generator.mjs`; `packages/academorix/api/src/generated/hooks/` |
| Multi-package assembly: a plan ("encore-compose") to write each product's services from shared packages into its own app. It was never built, and ADR 0050 withdrew it. | `docs/plans/define-app.md`; ADR 0026; ADR 0050 decision 2 |
| One Encore environment per data region (regional cells) | ADR 0046 |

Each of these exists because Encore does not offer it today, as far as we know. If Encore has it, or
plans it, we would rather use theirs. That is what the questions find out.

### Areas and questions

| # | Area | What we have today | What we would ask Encore |
| --- | --- | --- | --- |
| 1 | **Extension API for code generation** | Encore reads literal `new X("name", { ... })` calls only, so we generate those literal service files from YAML manifests and a build-time `defineEndpoint()` (`define-app.md`). Endpoint facts Encore does not carry (resource, what a write invalidates, permission key, sensitivity, audit action, idempotency, tool exposure) live in our own `endpoints.json`. | Is there, or will there be, a supported way to attach our own metadata to an `api()` and read it from Encore's parsed app model (a plugin or extension point in the parser or `encore gen`), instead of a second generator that writes the literals for it? |
| 2 | **Durable workflows** | `packages/figentra/workflows` (row 14.15): steps persisted in each service's own Postgres, retries with backoff, timers, compensation, async steps finished by a webhook, a transactional outbox (publish only after commit), a sweeper cron and a console view of stuck runs. | Is a durable workflow or saga primitive on Encore's roadmap? If so, would our design be useful input, and would Encore take it as a contribution, or should we keep it as a separate library? Does Encore plan a "publish after commit" (outbox) guarantee for Pub/Sub inside a database transaction? |
| 3 | **Multi-package app assembly** | Services are meant to live in workspace packages and be assembled into one app (`kind-encore-app` and `kind-encore-service` manifests, row 14.22), including app-wide defaults: middlewares, idempotency, rate limits, delivery guarantees, a workflow tick topic and cron. | Will Encore support an app built from services that live in other workspace packages, with types imported from those packages, and app-level defaults applied to every service? Is there anything planned that would make our generator unnecessary? |
| 4 | **Client and hook generation** | `encore gen client` output plus our own pass that turns it into TanStack Query hooks, query keys and a Refine data provider (rows 14.1 to 14.5). | Would Encore accept a generator target or a client-generation hook point (for example React Query hooks driven by endpoint metadata), or does it prefer that this stays outside? |
| 5 | **Event versioning** | Every cross-service payload carries a literal `version`, and a breaking change is a new topic that names its predecessor (`event-versioning.md`, row 14.20), checked by our own lint. | Is schema versioning for topics planned in Encore itself, so the check could move into the compiler? |
| 6 | **Licence and name** | Encore's npm package carries `MPL-2.0`. We plan to publish some generic pieces as `@figentra/encore-*` packages (rows 14.11 to 14.13). | Please confirm the MPL-2.0 scope: which parts (runtime, compiler / CLI, parser, generated code) it covers, and that code that only imports Encore or is generated by it is not itself MPL-covered. May we use "encore" in package names and descriptions (for example `@figentra/encore-workflows`, "for Encore.ts"), and on what wording? Is there a partner or ecosystem programme we should use? |

Area 5 (event versioning) is a question only in the part 2 email; `email.md` does not ask it.

### The questions in detail

These match areas 1 to 4 and 6 above, and questions 1 to 5 of [`email.md`](email.md).

#### Area 1. An extension or plugin API for code generation

- **Our need.** We generate literal Encore files from one declaration per service (ADR 0050). The
  plan behind row 14.22 also wanted the generator to emit app-level files: `encore.app` (gateway and
  CORS) and an endpoint registry `endpoints.json` (method, path, auth, resource, invalidations,
  idempotency, permission, audit action, AI tool exposure; `docs/plans/define-app.md`).
- **The ask.** Is there, or will there be, a supported way to run our own code-generation step
  inside Encore's build (a plugin hook, a pre-parse step, or a metadata extension), so the generated
  files are not a second source next to Encore's parser? Can an endpoint carry our own metadata (the
  fields above) that Encore keeps in its app metadata?
- **What changes for us.** If yes, `gen-service` becomes a plugin and the committed generated files
  may go away.

#### Area 2. Durable workflows

- **Our need.** Multi-step work that survives a crash: retries with backoff, timers ("wait 10
  minutes, then send an SMS"), compensation, an outbox that publishes only after commit (ADR 0016,
  row 14.15). We built it as a library: runs in each service's own Postgres, a `workflow-tick` topic
  and a one-minute `CronJob` per service.
- **The ask.** Are durable workflows on Encore's roadmap, and roughly when? If not, is our pattern (a
  tick topic plus cron, `FOR UPDATE SKIP LOCKED` step claims) one Encore would endorse, and is there a
  better primitive (for example a delayed Pub/Sub message, or an ack deadline long enough for a long
  job)?
- **What changes for us.** ADR 0016's revival trigger: "if Encore ships durable workflows natively,
  adopt theirs behind the same `createStep` API".

#### Area 3. Assembling one app from several packages

- **Our need.** Shared platform logic (tenancy, audit, IAM, settings, workflows) lives in
  `packages/figentra/*`. Each product keeps exactly one Encore app (ADR 0026 rule 4). Today a shared
  package cannot declare an Encore resource; the product's service must declare it with a literal
  name and pass it in.
- **The ask.** Can an Encore app include services, or resource declarations, that live in a
  workspace package (for example `node_modules/@figentra/…`) rather than under the app root? Is that
  planned?
- **What changes for us.** ADR 0026's revival trigger: "Revisit if Encore ships multi-package app
  assembly (row 14.9)".

#### Area 4. Generating the client and React hooks from the app's metadata

- **Our need.** Encore generates a typed client. We generate TanStack Query hooks, query keys and
  typed fixtures on top of it (ADR 0018). The generator reads no product names, so it could be
  published as `@figentra/encore-query` (row 14.13).
- **The ask.** Are TanStack Query hooks (or a resource registry) on Encore's roadmap? Is the app
  metadata (`encore gen` output or the metadata API) a stable input we may build a published
  generator on?
- **What changes for us.** ADR 0018: "Revisit if Encore ships TanStack hooks or a resource registry
  itself (confirm under 14.9 before publishing 14.13)".

#### Area 6. Licence terms

- **Our position.** Our policy lists `encore.dev` as MPL-2.0, "used unmodified"
  (`policy/licenses.yaml`).
- **The asks.**
  - Are files our generator writes (which call `encore.dev` APIs but contain no Encore source) our
    own work, outside MPL-2.0's file-level copyleft?
  - If we contribute upstream (a plugin, a workflow primitive), under which licence and which
    contributor agreement?
  - May we publish packages named `@figentra/encore-*` and say "for Encore" in their description?
    What trademark rules apply?
- TO CONFIRM (owner): counsel reads Encore's answer to the licence question before anything is
  published (rows 14.11 to 14.13).

### Optional questions (the owner may add or drop them)

- **Preview environments.** Do Encore preview environments per pull request fit our plan and its
  cost? (`docs/TESTING.md` and `docs/plans/provider-fakes.md` both point here.)
- **Regions.** We run one Encore environment per data region (ADR 0046), with personal data in the
  UAE. Which cloud regions can an Encore Cloud environment use on our own AWS account? TO CONFIRM
  (owner): include this, or keep the email to the main questions.

`email.md` carries both optional questions; the part 2 email carries neither.

**What we can offer.** Our designs and the working code above as reference, a large real Encore.ts
app for testing new compiler features, and written feedback. `email.md` offers to show the generator
and the workflow library on a call, with no promise to publish.

**Decision we want from the answers.** For each of areas 1 to 5: Encore builds it, Encore accepts
ours upstream, Encore supports an extension point we build on, or we keep it as our own library.
For area 6: the licence and naming position in writing, before we publish any `@figentra/encore-*`
package.

### Where the two drafts differ (check before sending)

Both versions are kept above; neither is marked right. The owner (or whoever edits the email) checks
these against the repository and the plans before sending.

| Point | Facts table, detail sections and `email.md` | Areas table and part 2 email |
| --- | --- | --- |
| How the service generator works | One declaration per service (`service.declaration.ts`, `defineService` / `defineAction` / `defineQuery`), written out by `tools/scripts/gen-service.mjs`; on `development` it runs on test fixtures and no live service is converted yet (ADR 0050). | Literal service files generated from YAML manifests and a build-time `defineEndpoint()` (`define-app.md`). |
| Multi-package assembly | The "encore-compose" plan was never built, and ADR 0050 decision 2 withdrew it. | Services are meant to live in workspace packages and be assembled into one app (`kind-encore-app` / `kind-encore-service` manifests, row 14.22). |
| Hook generator output | TanStack Query hooks, query keys and typed fixtures; 33 hook files today; a candidate for `@figentra/encore-query` (row 14.13). | TanStack Query hooks, query keys and a Refine data provider (rows 14.1 to 14.5). |
| Number of questions | Five, plus two optional (preview environments, regions). | Six, including event versioning; no optional questions. |
| Licence question | Generated files outside MPL-2.0; licence and contributor agreement for upstream contributions; `@figentra/encore-*` names and "for Encore". | Which parts MPL-2.0 covers (runtime, compiler / CLI, parser, generated code); imported or generated code not covered; "encore" in names and descriptions, preferred wording; partner or ecosystem programme. |
| Subject line | "Academorix on Encore.ts: five questions before we build anything upstream" | "Academorix on Encore.ts: extension points, workflows and licence questions" |
| Signature | "Academorix (Figentra Technologies FZ-LLC)" | "Academorix" |

---

## Part 2. Email (for the owner to edit and send)

There are two drafts. The owner sends one of them, or combines them; neither is approved yet.

- **Email A**: [`email.md`](email.md). Five questions plus two optional ones.
- **Email B**: below. Six questions, including event versioning.

### Email B

> **To:** [Encore contact or partnerships address, chosen by the owner]
> **From:** [the owner's own address]
> **Subject:** Academorix on Encore.ts: extension points, workflows and licence questions
>
> Hello [name],
>
> I lead Academorix, a platform for sports academies. Our whole backend runs on Encore.ts: 45
> services, about 120 Pub/Sub topics and a Postgres database per service, with the generated client
> feeding our web and mobile apps.
>
> Over the past months we have built a few things on top of Encore in our own repository. Before we
> invest more in them, we would like to understand where Encore is heading, so that we build with you
> rather than next to you. Could you or the right person on your team tell us:
>
> 1. **Extension API for code generation.** Is there, or will there be, a supported way to attach our
>    own metadata to an `api()` (resource, permission, idempotency, audit action) and read it from
>    Encore's parsed app model, rather than generating the literal service files ourselves?
> 2. **Durable workflows.** Is a workflow or saga primitive on your roadmap (persisted steps, retries,
>    timers, compensation)? And is a "publish only after the transaction commits" guarantee for
>    Pub/Sub planned? We have a working library and would happily share the design.
> 3. **Multi-package apps.** Will an Encore app be able to assemble services that live in other
>    workspace packages, with app-wide defaults (middleware, rate limits, delivery guarantees)?
> 4. **Client and hook generation.** Would you consider a generator target or extension point for
>    framework hooks (for example React Query hooks), or should that stay outside Encore?
> 5. **Event versioning.** Is schema versioning for topics planned in the compiler?
> 6. **Licence and name.** We see `encore.dev` is MPL-2.0. Could you confirm which parts that covers,
>    and that code which only imports Encore, or which Encore generates, is not itself covered? We
>    may publish some generic helpers as open-source packages; may we use "encore" in their names
>    and descriptions (for example "for Encore.ts"), and is there wording you prefer or a partner
>    programme we should join?
>
> This is an exploratory question only; we are not proposing an agreement at this stage. A short
> call or a written answer would both be very welcome.
>
> Thank you,
> [owner's name]
> Academorix

---

## Part 3. Encore's answers (filled when Encore replies)

| Area | Question in email A (`email.md`) | Question in email B | Encore's answer (paste) | Date | What we do next |
| --- | --- | --- | --- | --- | --- |
| Extension / plugin API for code generation | 1 | 1 | | | |
| Durable workflows | 2 | 2 | | | |
| Multi-package app assembly | 3 | 3 | | | |
| Client and hooks from metadata | 4 | 4 | | | |
| Event versioning | not asked | 5 | | | |
| Licence and name (trademark) | 5 | 6 | | | |
| Optional: preview environments | 6 (optional) | not asked | | | |
| Optional: regions | 7 (optional) | not asked | | | |

## TO CONFIRM (owner)

- Which email to send: A (`email.md`), B (part 2), or a combination of the two.
- Who at Encore receives this (a named contact, or their general partnerships address)?
- Do we say how far Academorix is (pilot academy, launch date)? Both drafts say only how large the
  app is (45 services; email B adds about 120 Pub/Sub topics and a database per service).
- Do we offer to share the generator or the workflow library as an example? Email A offers to show
  them on a call, with no promise to publish; email B offers to share the workflow design.
- The points in "Where the two drafts differ" above.

## Owner sign-off

- [ ] Note read; email chosen and edited
- [ ] Email sent from the owner's address on: ____________
- [ ] Answers recorded above; rows 14.9 and 14.14 updated
