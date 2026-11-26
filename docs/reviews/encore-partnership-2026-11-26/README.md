# Encore partnership scoping: the note and the email (ACA-188, row 14.9)

| | |
| --- | --- |
| Who reviews it | 1. The owner: reads this note and the email, edits, and sends the email from his own address. 2. Encore (their founders or partnerships team): they answer the questions. |
| What we need back | From the owner: "OK to send" (or edits), and answers to the "TO CONFIRM (owner)" lines. From Encore: a written answer to each of the five questions in [`email.md`](email.md). Paste each answer into the table at the end of this note, with its date. |
| By when | TO SET |
| Linear | ACA-188 (row 14.9). Related rows: 14.14 (tier 3 with Encore), 14.15 (workflows), 14.20 (event versions), 14.22 (manifest additions), 14.13 (publish the hooks generator). |

**What this is not.** No commitment, no money and no terms are offered or accepted. The email asks questions only.
Nothing is built upstream before Encore answers (REMAINING-TASKS section 14: "core changes … only agreed with Encore
upstream").

## Why we are asking

Academorix runs on Encore.ts. Every fact below comes from the repository on the `development` branch, 26 Nov 2026.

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

Each of these exists because Encore does not offer it today, as far as we know. If Encore has it, or plans it, we
would rather use theirs. That is what the five questions find out.

## The five questions (the email asks the same, in plain words)

### 1. An extension or plugin API for code generation

- **Our need.** We generate literal Encore files from one declaration per service (ADR 0050). The plan behind
  row 14.22 also wanted the generator to emit app-level files: `encore.app` (gateway and CORS) and an endpoint registry
  `endpoints.json` (method, path, auth, resource, invalidations, idempotency, permission, audit action, AI tool
  exposure; `docs/plans/define-app.md`).
- **The ask.** Is there, or will there be, a supported way to run our own code-generation step inside Encore's build
  (a plugin hook, a pre-parse step, or a metadata extension), so the generated files are not a second source next to
  Encore's parser? Can an endpoint carry our own metadata (the fields above) that Encore keeps in its app metadata?
- **What changes for us.** If yes, `gen-service` becomes a plugin and the committed generated files may go away.

### 2. Durable workflows

- **Our need.** Multi-step work that survives a crash: retries with backoff, timers ("wait 10 minutes, then send an
  SMS"), compensation, an outbox that publishes only after commit (ADR 0016, row 14.15). We built it as a library:
  runs in each service's own Postgres, a `workflow-tick` topic and a one-minute `CronJob` per service.
- **The ask.** Are durable workflows on Encore's roadmap, and roughly when? If not, is our pattern (a tick topic plus
  cron, `FOR UPDATE SKIP LOCKED` step claims) one Encore would endorse, and is there a better primitive (for example a
  delayed Pub/Sub message, or an ack deadline long enough for a long job)?
- **What changes for us.** ADR 0016's revival trigger: "if Encore ships durable workflows natively, adopt theirs
  behind the same `createStep` API".

### 3. Assembling one app from several packages

- **Our need.** Shared platform logic (tenancy, audit, IAM, settings, workflows) lives in `packages/figentra/*`. Each
  product keeps exactly one Encore app (ADR 0026 rule 4). Today a shared package cannot declare an Encore resource; the
  product's service must declare it with a literal name and pass it in.
- **The ask.** Can an Encore app include services, or resource declarations, that live in a workspace package (for
  example `node_modules/@figentra/…`) rather than under the app root? Is that planned?
- **What changes for us.** ADR 0026's revival trigger: "Revisit if Encore ships multi-package app assembly (row 14.9)".

### 4. Generating the client and React hooks from the app's metadata

- **Our need.** Encore generates a typed client. We generate TanStack Query hooks, query keys and typed fixtures on
  top of it (ADR 0018). The generator reads no product names, so it could be published as `@figentra/encore-query`
  (row 14.13).
- **The ask.** Are TanStack Query hooks (or a resource registry) on Encore's roadmap? Is the app metadata
  (`encore gen` output or the metadata API) a stable input we may build a published generator on?
- **What changes for us.** ADR 0018: "Revisit if Encore ships TanStack hooks or a resource registry itself (confirm
  under 14.9 before publishing 14.13)".

### 5. Licence terms

- **Our position.** Our policy lists `encore.dev` as MPL-2.0, "used unmodified" (`policy/licenses.yaml`).
- **The asks.**
  - Are files our generator writes (which call `encore.dev` APIs but contain no Encore source) our own work, outside
    MPL-2.0's file-level copyleft?
  - If we contribute upstream (a plugin, a workflow primitive), under which licence and which contributor agreement?
  - May we publish packages named `@figentra/encore-*` and say "for Encore" in their description? What trademark
    rules apply?
- TO CONFIRM (owner): counsel reads Encore's answer to question 5 before anything is published (rows 14.11 to 14.13).

## Optional questions (the owner may add or drop them)

- **Preview environments.** Do Encore preview environments per pull request fit our plan and its cost? (`docs/TESTING.md`
  and `docs/plans/provider-fakes.md` both point here.)
- **Regions.** We run one Encore environment per data region (ADR 0046), with personal data in the UAE. Which cloud
  regions can an Encore Cloud environment use on our own AWS account? TO CONFIRM (owner): include this, or keep the email
  to the five questions.

## TO CONFIRM (owner)

- Who at Encore receives this (a named contact, or their general partnerships address)?
- Do we say how far Academorix is (pilot academy, launch date)? The draft says only "one Encore app with 45
  services".
- Do we offer to share the generator or the workflow library as an example? The draft offers to show them, with no
  promise to publish.

## Encore's answers

| Question | Answer (paste) | Date |
| --- | --- | --- |
| 1. Extension / plugin API for code generation | | |
| 2. Durable workflows | | |
| 3. Multi-package app assembly | | |
| 4. Client and hooks from metadata | | |
| 5. Licence and trademark | | |
| Optional: preview environments | | |
| Optional: regions | | |
