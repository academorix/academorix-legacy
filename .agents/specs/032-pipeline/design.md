# Design Document

## Overview

`@stackra/pipeline` is a small, dependency-free, async-first onion runner. A Pipeline Author
calls `createPipeline<P, R>([...stages])` once. That call copies the list, flattens any nested
Pipelines, validates every entry, checks the Stage Count against the Stage Limit, and returns a
frozen `Pipeline<P, R>`. A Pipeline Caller then calls `pipeline.run(passable, destination,
options?)` as many times as needed. Each Run allocates its own small state object, hands each
Stage `(passable, context, next)`, and settles with whatever the outermost Stage returns.

The runner adds nothing to a value on its way through. A value thrown or rejected by a Stage or
by the Destination reaches the caller by reference. There is no `try`/wrap/rethrow of a foreign
value anywhere in the package. The package raises its own errors only for its own contract
violations, and every one of those carries a stable `code`. Next is a per-Stage-invocation
capability that works at most once, only while its Stage is unsettled, and only from inside its
own Run.

Container integration is kept at arm's length. A Stage Token is an ordinary
`Token<StageFunction<P, R>>` from `@stackra/contracts`. The root entry recognises it but never
resolves it. The `./container` subpath publishes `definePipelineProvider`, which turns a
Pipeline that holds Stage Tokens into a `ProviderDefinition` built on the Container Package's
existing `defineFactory`. Code that imports only the root entry therefore loads no Container
Package module (criterion 8.7).

**Approach:** An immutable, list-declared, flattened Pipeline, run by index-based dispatch with
one Next closure per invoked Stage, identity-preserving error flow, and a separate `./container`
subpath for Stage Tokens.

**Key trade-off:** Stages are flattened at declaration, so nesting costs nothing at run time and
Stage Positions and counts are known up front. In exchange, a nested Pipeline is a copy taken at
declaration, not a live reference, which is exactly what criterion 1.3 asks for. Detecting a
foreign Next across `await` boundaries uses `AsyncLocalStorage` where the runtime provides it.
That gives full coverage of 9.4 on Node 24 (the pinned runtime) at a cost of two context
switches per Run. Runtimes without it get synchronous-window detection only (Open Question 2).

**Research summary:**

- **What discovery established:** see `requirements.md` `## Discovery` (the reference's five
  defects, the consumers, and the constraining ADRs). It is not restated here. Three corrections
  and gaps:
  1. **Host construction is not built yet.** `createRootResolver` is named in
     `packages/os/container/src/errors/unresolved-dependency.error.ts` and in four other error
     files, but no source file defines it. `packages/os/application/src/index.ts` exports types,
     `LifecyclePhase` and `installShutdownHooks` only, with no `defineApplication`. Criteria
     8.2, 8.3 and 8.5 can only be exercised end-to-end once specs 003 and 004 land (Open
     Question 3).
  2. **Assumption 11 (scope validation) is not confirmed.** No captive-dependency or
     lifetime-mismatch check exists in `packages/os/container/src` or
     `packages/os/application/src`. The one scope error, `RequestScopeRequiredError`
     (`STACKRA_CONTAINER_REQUEST_SCOPE_REQUIRED`), rejects a request-scoped Token resolved
     directly from the root. It does not reject a singleton that injects one (Open Question 4).
  3. **Discovery did not reach the prior art or the feasibility of 9.4.** Both are covered
     below.
- **Existing code this design builds on (read, not assumed):**
  - `Token<T>` (`packages/os/contracts/src/token/token.class.ts`) is a class with
    `declare readonly __resolves?: T` and `toString()` returning the description. Because `T`
    appears covariantly, `Token<StageFunction<A, B>>` is checked against
    `Token<StageFunction<P, R>>`. Criterion 7.7 falls out of this. `defineToken<T>(description)`
    rejects an empty description with `EmptyTokenDescriptionError`.
  - `defineFactory(token: Token<T>, options: FactoryOptions<T, TInject>): ProviderDefinition<T>`,
    generic over `T` and `const TInject extends readonly InjectionRef[]`
    (`packages/os/container/src/definition/define-factory.ts`). `FactoryOptions` carries
    `inject?`, `scope?`, `useFactory: (...args: unknown[]) => T` and `dispose?`. The definition
    is deep-frozen, and its structural half (`token`, `kind`, `inject`, `scope`, `durable`,
    `aliasOf`) is serializable. `definePipelineProvider` is a thin, typed wrapper over it.
  - Missing dependencies are rejected at resolver creation with `UnresolvedDependencyError`
    (`STACKRA_CONTAINER_UNRESOLVED_DEPENDENCY`), naming the dependency's identity, the
    dependent and the boundary. Invisible ones are rejected with `TokenNotVisibleError`. Placing
    every Stage Token in the provider's `inject` list is what makes 8.3 name the Stage Token,
    with no new code here.
  - Interception (`packages/os/container/src/interception/`, spec 006) uses
    `WrapFunction<T> = (instance: T, context: WrapContext) => unknown`, invoked **once per
    produced instance**. A Pipeline runs **on every call**. That is the boundary 11.1 asks the
    ADR to record. Nothing in this package wraps a resolved instance.
  - Error convention: `DefinitionError` (`packages/os/container/src/errors/definition.error.ts`)
    is an abstract `Error` subclass with an abstract `code` typed as the template literal
    `STACKRA_CONTAINER_` plus a string. `ContractsError` does the same with
    `STACKRA_CONTRACTS_`. This package follows it as `PipelineError` with `STACKRA_PIPELINE_`
    codes.
  - Member shape: `packages/os/container` (`package.json` scripts, `turbo.jsonc` with
    `tags: ["tier:lib"]`, `src/__tests__/member-conformance.test.ts`, `test-placement.test.ts`,
    `entry-point.test.ts`, `suite-self-contained.test.ts`) and the scaffold template
    `tools/scaffold/templates/packages/ts-platform` (`manifest.json` `archetype: "platform"`,
    `exports` `.` and `./core`, `tsdown.config.ts` `library({ index, core })`).
- **Prior art, versions from `npm view` on 2026-09-25:**
  - **`koa-compose` 4.1.0** (no dependencies, last published 2022-06-19). This is the canonical
    onion, read in source. It uses index-based `dispatch(i)` with a shared `let index = -1`
    guard: `if (i <= index) return Promise.reject(new Error('next() called multiple times'))`.
    Errors are identity-preserving (`try { Promise.resolve(fn(ctx, dispatch.bind(null, i + 1)))
} catch (err) { Promise.reject(err) }`). Why it is not adopted:
    - It is a **context-mutation** model. `next()` takes no argument and resolves `undefined`,
      so there is no Passable replacement (2.2) and no typed Result (2.5, 2.8).
    - Its guard is an untyped `Error`, so a caller cannot branch on it (4.7, 5.1).
    - It detects neither a **late** Next nor a **foreign** Next. A Stage that short-circuits and
      later calls `next()` has `index < i`, so the call passes the guard and runs everything
      downstream. That is the exact double-send 5.4 forbids.
    - `dispatch.bind` allocates per Stage anyway.
    - There is no cancellation and no cleanup.

    **Adopted from it:** the index-based dispatch shape and the "reject, don't throw" handling
    of synchronous Stage throws.

  - **`middleware-io` 2.8.1** (last published 2022-09-20, read in source). It is the same
    algorithm as koa-compose with TypeScript types. Its
    `Middleware<T> = (context: T, next: NextMiddleware) => unknown` and `NextMiddleware = () =>
Promise<unknown>` erase the Result type. It carries the same untyped `'next() called multiple
times'` guard. Its `Composer` class is a mutable fluent builder, which is the reference's
    defect 4 and ADR-0039 Decision 5's rejected shape. Not adopted.
  - **Hono 4.13.9 `compose`.** It is the koa algorithm specialised to Hono's `Context`. Errors
    are routed to an `onError` handler that writes `context.error`, which is exactly the rewrap
    Requirement 4 forbids. Adopting it would bring a web framework into a `tier:lib` member. Not
    adopted.
  - **`effect` 3.22.2.** It has typed errors, interruption and scoped finalisers: the right
    semantics. But it replaces `Promise` as the programming model for every Stage and every
    consumer, and spec 031 already rejected `@effect/platform` for the same reason. Not
    adopted.

  **Decision: build in-house.** The runtime needs are about 200 lines: zero runtime npm
  dependencies (11.3), identity-preserving errors (Requirement 4), typed Passable and Result
  with invariant checks (Requirement 7), typed Token Stages (Requirement 8), and a Next that
  detects double, late and foreign calls (Requirements 5 and 9). No candidate provides more
  than two of these, and each would need wrapping in the code this package has to write
  anyway.

- **How each reference defect is fixed:**

  | Reference defect                                         | Fix in this design                                                                                                                                                                                                                                                                           | Property   |
  | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
  | 1. Errors rewrapped, inconsistently for sync and async   | No foreign value is ever caught-and-rethrown in a new shape. A synchronous throw becomes `Promise.reject(sameValue)`, and a rejection passes through `.then(ok, e => { mark; throw e })`. Zero Stages and N Stages take the same path, because the Destination is dispatched like index `n`. | 8          |
  | 2. `finally` fires before async completion or not at all | Cleanup is chained on the settled Run promise, not called after a synchronous return. The Run settles only after Cleanup's own promise settles.                                                                                                                                              | 13         |
  | 3. Untyped string pipes, `via(method)`, tuple params     | Stages are `StageFunction<P, R>`, `Token<StageFunction<P, R>>` or `Pipeline<P, R>`. The `Pipeline` interface has invariant `in out` variance annotations. There is no string resolution, no method selection and no tuple parameters.                                                        | 3, 17      |
  | 4. Fluent builder shares state between calls             | There is no builder. `createPipeline` returns a frozen value, and each Run has a fresh `RunState`.                                                                                                                                                                                           | 1, 14      |
  | 5. Nothing stops a second `next`                         | Each Next carries `called` and `settled` flags for its Stage invocation, plus the owning Run's identity. A second, late or foreign call rejects with a coded error and dispatches nothing.                                                                                                   | 11, 12, 15 |

- **Consumer fit (spec 031 design, spec 033 Requirement 9):**
  - **Spec 031 connector.** It declares **two** Pipelines per Send.
    - The request chain is `Pipeline<TransportRequest, TransportResponse>` over
      `[...connector.mw.request, ...def.mw.request]`. Its Destination is authenticate, then
      `HttpTransport` call. This keeps 031's 3.3 ("auth after the last request middleware")
      structural.
    - The response chain is `Pipeline<TransportResponse, TransportResponse>` over
      `[...def.mw.response, ...connector.mw.response]`. Each Stage transforms before calling
      Next, and the Destination is the identity. Its forward order is declaration order (3.1),
      which is 031's Property 4, and the unwind is not relied on.
    - Identity (Property 8) is what 031's Property 6 needs: `TransportError` and status errors
      survive middleware.

    031's pseudo-code (`req = runRequestMiddleware(...)`, then `auth.apply(...)` as a separate
    step) is equivalent. Open Question 10 asks its author to align the wording.

  - **Spec 033 http.**
    - 9.1 is 3.1. 9.2 holds because http calls `run` once per Exchange and follows redirects
      inside its Destination.
    - 9.3 is Property 11: the second Next dispatches nothing, so no second Wire Request is
      sent.
    - 9.5 is Property 8. 9.6 is Short-circuit (2.7).
    - 9.4 (origin change) is http's own check, placed first in its Destination. The Destination
      receives exactly the Passable the last Stage handed to Next (2.3), so the check sees the
      final request before any Wire Request.
    - 10.6 is satisfied by the driver wrapper calling the same Pipeline.

    The Destination receives the Run Context, so the driver gets `context.signal`.

## Applicable Standards

| Standard                                                                                  | Governs                                                                                                                                                                                                  | Enforced by                                                                                   |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                             | Admitting `pipeline` to the list, with the wave heading and total amended in the same edit (11.1)                                                                                                        | review (Open Question 1); `pnpm validate` `checkAdrIndex` covers the ADR index only           |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` Decisions 1–3                   | `definePipelineProvider` as a DI verb owned by `@stackra/pipeline`. `createPipeline`/`extendPipeline` are imported pure functions (D2). The container is reached only through a provider definition (D3) | review (Open Question 1)                                                                      |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decisions 5–6            | List declaration, not a fluent chain. `onDiagnostic` allocates nothing when absent                                                                                                                       | review; Property 13's test asserts the callback-absent path allocates no event                |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`                 | No string-keyed Stage lookup                                                                                                                                                                             | review; Property 3's generator includes strings and expects `InvalidStageError`               |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`                               | Platform archetype: `src/core/` plus one top-level directory per ecosystem subpath (`src/container/`), no `presentation/`                                                                                | `pnpm validate` (`checkSourceLayout`, `PRESENTATION_WITHOUT_LAYERS`), `pnpm scaffold:check`   |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                                     | `tier:lib` depends only on `tier:lib`/`tier:config` (`@stackra/contracts`, `@stackra/container`)                                                                                                         | Turborepo `boundaries` via `turbo.jsonc` tags; `pnpm validate` `checkTurboTag`                |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                                        | Deliberate subpaths `.`, `./core`, `./container`; root re-exports `core` only                                                                                                                            | review; member `entry-point.test.ts`                                                          |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`                             | One exported symbol per file, `<kebab-symbol>.<kind>.ts`, named barrels with no `export *`                                                                                                               | `pnpm validate` (`STRUCT_*`, `checkSourceStructure`)                                          |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`                     | File header (`@module`, Purpose, Boundary, Runtime, Governing contract) and TSDoc on every export                                                                                                        | `tools/scripts/doc-standard.mjs` (tested by `pnpm test:tools`); review for TSDoc completeness |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                                           | Every test in a `__tests__/` beside the code it tests (11.7)                                                                                                                                             | member `test-placement.test.ts`                                                               |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                                        | Import specifiers inside the member                                                                                                                                                                      | `pnpm imports:check`                                                                          |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md` (Excluded-Framework List)            | No Nest or other DI framework dependency (11.9)                                                                                                                                                          | `pnpm validate` (`checkManifestStructure`); member conformance test                           |
| `apps/academorix/docs/src/adr/0033-one-encore-application-per-product.md` (requirements Amendment 1) | A Pipeline is not a second server-side request-middleware layer                                                                                                                                          | review                                                                                        |
| `.agents/rules/versions.md`                                                               | Dev dependencies by `catalog:`/`catalog:<name>`; `workspace:*` for members                                                                                                                               | `pnpm validate` (`checkPackageJson`)                                                          |
| `.agents/rules/task-vocabulary.md`                                                        | The seven script names (11.2)                                                                                                                                                                            | member conformance test; `turbo run` in `pnpm verify`                                         |
| `.agents/rules/workspace-layout.md`                                                       | `packages/os/pipeline`, `@stackra` scope, `tier:lib`, created with `pnpm scaffold packages/ts-platform pipeline --root=packages/os`                                                                      | `pnpm validate`, `pnpm scaffold:check`                                                        |
| `.agents/rules/secrets.md`                                                                | The member holds no secret; the suite runs with no credentials (12.7)                                                                                                                                    | member `suite-self-contained.test.ts`                                                         |

**Unenforced and checkable:** two rows above say "review" for something a machine could check.
The brand-literal rule (11.8) has no workspace gate at all; `PLATFORM_IMPORTS_PRODUCT` checks
dependency names, not source strings. Open Questions 1 and 8 name the checks that should exist.

## Glossary

Inherits every term from `requirements.md` unchanged. Adds:

| Term                 | Definition                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stage Declaration    | One entry of the list passed to `createPipeline`/`extendPipeline`: a Stage, or a Labelled Stage.                                                                                                     |
| Labelled Stage       | A declaration record `{ label, stage }` that attaches a Stage Label to a Stage Function or Stage Token. A Pipeline entry cannot carry a label. Its inner Stages keep their own labels.               |
| Compiled Stage List  | The frozen, flattened array a Pipeline holds, one entry per Stage Function or Stage Token, in execution order. Each entry carries its Stage Position and Stage Label. Its length is the Stage Count. |
| Stage Descriptor     | The read-only, serializable view of one Compiled Stage List entry (`position`, `label`, `kind`, `token`), exposed as `pipeline.stages` so a reader can inspect the order without running it.         |
| Stage Ref            | The `{ position, label }` pair every Pipeline Error concerning a Stage carries.                                                                                                                      |
| Bound Pipeline       | The Pipeline a Pipeline Provider produces: the same Compiled Stage List with every Stage Token replaced by its resolved Stage Function.                                                              |
| Run State            | The per-Run object holding the Compiled Stage List reference, the Destination, the Run Context and the Run's owner identity. It is never shared between Runs.                                        |
| Stage Frame          | The per-Stage-invocation pair of flags `called` and `settled`, captured by that invocation's Next.                                                                                                   |
| Run Tracker          | The internal component that answers "which Run is executing the caller of this Next". It uses `AsyncLocalStorage` where available and the synchronous invocation window otherwise.                   |
| Never Signal         | A module-level `AbortSignal` whose controller is unreachable, given to Runs that supply no Cancellation Signal (10.6).                                                                               |
| Declaration Snapshot | The invariant that a Pipeline's Compiled Stage List never changes after `createPipeline`/`extendPipeline` returns.                                                                                   |
| Identity Flow        | The invariant that every value thrown or rejected by a Stage, Destination or Cleanup leaves the package by reference, never replaced, wrapped or mutated.                                            |

## Architecture

The member is `packages/os/pipeline` (`@stackra/pipeline`, `tier:lib`, platform archetype),
placed there by the user's decision recorded in the requirements Intake. It has two source
trees:

- **`src/core/`** is the runtime-neutral capability: types, declaration, execution and errors.
  Its only workspace import is `@stackra/contracts`, for the `Token` class used to recognise
  Stage Tokens.
- **`src/container/`** is the `./container` ecosystem subpath. It is the only place that
  imports `@stackra/container`, and it reaches `core` internals (`bindStageTokens`) by relative
  import.

Under ADR-0036, a platform package's ecosystem integration is one top-level directory per
subpath. That is the shape `@stackra/testing` uses for `./react`, `./native` and `./orm`.

```mermaid
graph TD
    subgraph "@stackra/pipeline"
        ROOT["src/index.ts ('.')"] --> CORE["src/core ('./core')"]
        CORE --> DECL["declaration: createPipeline, extendPipeline, compileStages, bindStageTokens"]
        CORE --> EXEC["execution: runPipeline, dispatch, RunTracker, Never Signal"]
        CORE --> ERR["errors: PipelineError hierarchy"]
        CONT["src/container ('./container'): definePipelineProvider"] -->|relative import| DECL
    end
    DECL -->|"instanceof Token"| CONTRACTS["@stackra/contracts"]
    CONT -->|defineFactory, ProviderDefinition| CONTAINER["@stackra/container"]
    CONTAINER --> CONTRACTS
    CONNECTOR["@stackra/connector (spec 031)"] -->|"createPipeline x2, run"| ROOT
    HTTP["@stackra/http (spec 033)"] -->|"createPipeline, run"| ROOT
    HTTP -.->|"optional: definePipelineProvider"| CONT
```

One Run of a two-Stage Pipeline with a Cancellation Signal and a Cleanup:

```mermaid
sequenceDiagram
    participant Caller as Pipeline Caller
    participant Run as runPipeline
    participant S0 as Stage 0
    participant S1 as Stage 1
    participant D as Destination
    participant C as Cleanup
    Caller->>Run: run(p, destination, {signal, cleanup})
    Run->>Run: unresolved Stage Token? then reject UnresolvedStageError
    Run->>Run: signal.aborted? then reject signal.reason
    Run->>S0: S0(p, ctx, next0)
    S0->>Run: next0(p1)
    Run->>Run: foreign? late? called? aborted?
    Run->>S1: S1(p1, ctx, next1)
    S1->>Run: next1(p2)
    Run->>D: D(p2, ctx)
    D-->>S1: r (settles next1)
    S1-->>S0: r1 (settles next0)
    S0-->>Run: r0 (mark settled)
    Run->>C: cleanup()
    C-->>Run: settled
    Run-->>Caller: resolve r0 (or reject per the Cleanup table)
```

### Dependency direction

- `@stackra/pipeline` (root, `./core`) depends on `@stackra/contracts` only.
- `@stackra/pipeline/container` depends on `@stackra/container` (optional peer) and
  `@stackra/contracts`.
- `src/core/**` never imports `@stackra/container` or anything under `src/container/**`. A
  member test enforces this (`src/__tests__/import-boundary.test.ts`), and so does the runtime
  proof in `entry-point.test.ts` (8.7). An `.oxlintrc.jsonc` `no-restricted-imports` override
  scoped to `packages/os/pipeline/src/core/**` is the mechanical form of the same rule. Adding
  it is a root config change, which Open Question 8 records for `package-steward`.
- `@stackra/container` and `@stackra/contracts` never depend on `@stackra/pipeline`. Turborepo
  `boundaries` (tier tags) and the absence of any edge enforce this.
- Consumers (`connector`, `http`, later `logger`, `queue`, `events`) depend on
  `@stackra/pipeline`. The package depends on none of them.

## Components

### Package layout

**Responsibility:** hold the member's files in the platform-archetype shape.

**Location:** `packages/os/pipeline/`, created by
`pnpm scaffold packages/ts-platform pipeline --root=packages/os` and then edited. The
`./container` subpath is added using the template's three-part diff (exports, peer dependency,
peer meta).

**Folder structure:**

```
packages/os/pipeline/
├── AGENTS.md                      ← purpose, tier, invariants, tasks; PII: none; Secrets: none
├── CHANGELOG.md
├── LICENSE
├── README.md                      ← usage: createPipeline, run, Stage Tokens via ./container
├── manifest.json                  ← archetype: "platform" (11.6), from the template
├── package.json                   ← exports ".", "./core", "./container"; seven scripts (11.2)
├── tsconfig.json
├── tsdown.config.ts               ← library({ index, core, "container/index" })
├── turbo.jsonc                    ← tags: ["tier:lib"] (11.5)
├── vitest.config.ts               ← include src/**/__tests__/**/*.test.ts
└── src/
    ├── index.ts                   ← "." barrel: re-exports the core barrel's named symbols
    ├── __tests__/
    │   ├── member-conformance.test.ts     ← 11.2, 11.3, 11.4, 11.5, 11.6, 11.9
    │   ├── test-placement.test.ts         ← 11.7
    │   ├── no-product-literal.test.ts     ← 11.8
    │   ├── entry-point.test.ts            ← 8.7, ADR-0022 subpaths
    │   ├── import-boundary.test.ts        ← core never imports @stackra/container
    │   ├── suite-self-contained.test.ts   ← 12.7
    │   ├── coverage-index.test.ts         ← 12.2, 12.3, 12.4 (criterion tags, numRuns floor)
    │   └── adr-precondition.test.ts       ← 11.1 (ADR present and lists pipeline)
    ├── core/
    │   ├── index.ts               ← "./core" barrel
    │   ├── types/
    │   │   ├── stage-function.type.ts
    │   │   ├── next.type.ts
    │   │   ├── destination.type.ts
    │   │   ├── stage-token.type.ts
    │   │   ├── stage.type.ts
    │   │   ├── labelled-stage.interface.ts
    │   │   ├── stage-declaration.type.ts
    │   │   ├── stage-descriptor.interface.ts
    │   │   ├── pipeline.interface.ts
    │   │   ├── run-context.interface.ts
    │   │   ├── cleanup.type.ts
    │   │   ├── pipeline-diagnostic.type.ts
    │   │   ├── run-options.interface.ts
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   │       └── pipeline.types.test-d.ts   ← 7.3–7.8, compiled by the typecheck task
    │   ├── declaration/
    │   │   ├── stage-limit.ts                 ← export const STAGE_LIMIT = 256
    │   │   ├── compiled-stage.interface.ts    ← internal
    │   │   ├── compiled-pipeline.interface.ts ← internal
    │   │   ├── pipeline-registry.ts           ← internal WeakMap<Pipeline, CompiledPipeline>
    │   │   ├── compile-stages.ts              ← internal: copy, flatten, validate, count
    │   │   ├── seal-pipeline.ts               ← internal: CompiledPipeline → frozen Pipeline
    │   │   ├── create-pipeline.ts
    │   │   ├── extend-pipeline.ts
    │   │   ├── bind-stage-tokens.ts           ← internal; imported only by src/container
    │   │   ├── index.ts                       ← exports createPipeline, extendPipeline, STAGE_LIMIT
    │   │   └── __tests__/
    │   │       ├── create-pipeline.test.ts
    │   │       ├── extend-pipeline.test.ts
    │   │       ├── declaration.property.test.ts  ← Properties 1–5
    │   │       └── bind-stage-tokens.property.test.ts ← Properties 17, 18
    │   ├── execution/
    │   │   ├── never-signal.ts                ← internal
    │   │   ├── run-tracker.interface.ts       ← internal
    │   │   ├── create-run-tracker.ts          ← internal: ALS if available, else sync window
    │   │   ├── run-state.class.ts             ← internal
    │   │   ├── dispatch.ts                    ← internal: index-based dispatch + Next
    │   │   ├── settle-with-cleanup.ts         ← internal: Requirement 6 table
    │   │   ├── run-pipeline.ts                ← internal: the body of Pipeline.run
    │   │   ├── index.ts                       ← internal barrel (not re-exported by core)
    │   │   └── __tests__/
    │   │       ├── fixtures/
    │   │       │   ├── stage-plan.arbitrary.ts      ← fast-check generators
    │   │       │   ├── reference-model.ts           ← sequential model of a Run
    │   │       │   └── property-runs.ts             ← export const PROPERTY_RUNS = 100
    │   │       ├── onion.property.test.ts           ← Properties 6, 7, 9
    │   │       ├── error-identity.property.test.ts  ← Properties 8, 10
    │   │       ├── next-discipline.property.test.ts ← Properties 11, 12, 15
    │   │       ├── cleanup.property.test.ts         ← Property 13
    │   │       ├── isolation.property.test.ts       ← Property 14
    │   │       ├── cancellation.property.test.ts    ← Property 16
    │   │       ├── run.examples.test.ts             ← example cases
    │   │       ├── determinism.test.ts              ← 12.6
    │   │       └── overhead.test.ts                 ← 12.5
    │   └── errors/
    │       ├── pipeline-error-code.type.ts
    │       ├── stage-ref.interface.ts
    │       ├── pipeline.error.ts
    │       ├── pipeline-declaration.error.ts
    │       ├── invalid-stage.error.ts
    │       ├── stage-limit.error.ts
    │       ├── next-misuse.error.ts
    │       ├── multiple-next.error.ts
    │       ├── late-next.error.ts
    │       ├── foreign-next.error.ts
    │       ├── unresolved-stage.error.ts
    │       ├── index.ts
    │       └── __tests__/
    │           └── errors.test.ts
    └── container/
        ├── index.ts                       ← "./container" barrel
        ├── pipeline-provider-options.interface.ts
        ├── define-pipeline-provider.ts
        └── __tests__/
            ├── define-pipeline-provider.test.ts
            └── host-construction.test.ts  ← 8.2, 8.3, 8.5 end-to-end; needs specs 003/004 (Open Question 3)
```

`package.json` deltas from the template:

- `"dependencies": { "@stackra/contracts": "workspace:*" }`
- `"peerDependencies": { "@stackra/container": "workspace:*" }`,
  `"peerDependenciesMeta": { "@stackra/container": { "optional": true } }`
- `devDependencies` adds `"@stackra/container": "workspace:*"` and
  `"fast-check": "catalog:quality"`. The container member already references it that way.

### Public types — `src/core/types/`

**Responsibility:** the Stage, Next, Destination, Pipeline and Run contracts every consumer
compiles against.

**Location:** `packages/os/pipeline/src/core/types/`. They are types only, one per file
(ADR-0010).

**Interface:**

```typescript
import type { Token } from "@stackra/contracts";

/**
 * Continues the Run with a Passable and settles with the Result of the rest of the chain.
 *
 * @remarks
 * One Next is created per Stage invocation. It may be called at most once, only while the
 * Stage that received it is unsettled, and only from within its own Run.
 *
 * @param passable - the value handed to the following Stage, or to the Destination.
 * @returns a promise of the following Stage's (or the Destination's) Result. It rejects with
 *   the identical value that Stage or Destination threw.
 * @throws never synchronously. Misuse is reported as a rejected promise:
 *   {@link MultipleNextError} on a second call, {@link LateNextError} after the Stage settled,
 *   {@link ForeignNextError} when called from another Run, or the Cancellation Signal's
 *   `reason` (identical) after the signal fired.
 */
export type Next<P, R> = (passable: P) => Promise<R>;

/**
 * One step of a Pipeline, written as a function.
 *
 * @remarks
 * It may act before calling `next`, after it settles, both, or neither (a Short-circuit, by
 * returning without calling `next`). It returns the Result handed to the preceding Stage, or
 * to the caller for the first Stage. A reusable cross-cutting Stage is written generically
 * (`<P, R>(p: P, c: RunContext, n: Next<P, R>) => ...`) because a Pipeline's types are
 * invariant.
 *
 * @param passable - the value this Stage receives.
 * @param context - the Run Context, shared by every Stage of this Run only.
 * @param next - this invocation's Next.
 * @returns the Result, directly or as a promise-like.
 */
export type StageFunction<P, R> = (
  passable: P,
  context: RunContext,
  next: Next<P, R>,
) => R | PromiseLike<R>;

/**
 * The innermost step of a Run, supplied per Run.
 *
 * @param passable - the Passable the last Stage handed to Next, or the Run's Passable when
 *   the Pipeline has zero Stages.
 * @param context - the Run Context. A transport reads `context.signal` from it.
 * @returns the Result, directly or as a promise-like.
 */
export type Destination<P, R> = (passable: P, context: RunContext) => R | PromiseLike<R>;

/** A container Token whose provider supplies a Stage Function. Create it with `defineToken`. */
export type StageToken<P, R> = Token<StageFunction<P, R>>;

/** Anything a Pipeline accepts as a step. */
export type Stage<P, R> = StageFunction<P, R> | StageToken<P, R> | Pipeline<P, R>;

/**
 * Attaches a Stage Label to a Stage Function or Stage Token.
 *
 * @remarks A nested Pipeline cannot be labelled; its own Stages carry their own labels.
 */
export interface LabelledStage<P, R> {
  /** The human-readable name used in each Pipeline Error concerning this Stage. Non-empty. */
  readonly label: string;
  /** The Stage being labelled. */
  readonly stage: StageFunction<P, R> | StageToken<P, R>;
}

/** One entry of a declaration list. */
export type StageDeclaration<P, R> = Stage<P, R> | LabelledStage<P, R>;

/** The read-only view of one flattened Stage, in execution order. Serializable. */
export interface StageDescriptor {
  /** Dot-joined Stage Position, for example `"2"` or `"2.0"`. */
  readonly position: string;
  /** The declared Stage Label, or `undefined`. */
  readonly label: string | undefined;
  /** `"token"` while unbound; `"function"` for a Stage Function or a bound token. */
  readonly kind: "function" | "token";
  /** The Stage Token's identity (its description), or `undefined` for a Stage Function. */
  readonly token: string | undefined;
}

/**
 * An immutable, ordered list of Stages, declared once and run many times.
 *
 * @remarks
 * Invariant in both type parameters (`in out`), so a nested Pipeline or Stage with different
 * Passable or Result types is a compile error (7.4, 7.8). Frozen. Running it never changes it.
 *
 * @typeParam P - the Passable type.
 * @typeParam R - the Result type.
 */
export interface Pipeline<in out P, in out R> {
  /** The Compiled Stage List as descriptors, in execution order. Frozen. */
  readonly stages: readonly StageDescriptor[];
  /** The Stage Count, nested Stages included. At most {@link STAGE_LIMIT}. */
  readonly stageCount: number;
  /**
   * Runs the Pipeline once.
   *
   * @param passable - the Run's Passable.
   * @param destination - the innermost step for this Run.
   * @param options - Cancellation Signal, Cleanup and Diagnostic Callback for this Run.
   * @returns a promise of the first Stage's Result (or the Destination's, for zero Stages).
   * @throws never synchronously. The promise rejects with:
   *   - the identical value a Stage, the Destination or the Cleanup threw (Requirements 4, 6);
   *   - {@link UnresolvedStageError} when a Stage Token is unbound (8.4);
   *   - the identical `signal.reason` when the signal fired before the Run (10.2).
   */
  run(passable: P, destination: Destination<P, R>, options?: RunOptions): Promise<R>;
}

/** The per-Run value every Stage and the Destination receive. One object per Run. */
export interface RunContext {
  /** The caller's Cancellation Signal, or the Never Signal when none was supplied. */
  readonly signal: AbortSignal;
}

/** Invoked once after a Run's outcome is known. Its own failure is handled per Requirement 6. */
export type Cleanup = () => void | PromiseLike<void>;

/**
 * A failure the package cannot report through the Run's own outcome.
 *
 * @remarks A closed union. Today it has one member, forced by criterion 6.6.
 */
export type PipelineDiagnostic = {
  readonly code: "STACKRA_PIPELINE_CLEANUP_FAILED";
  /** The identical value the Cleanup threw or rejected with. */
  readonly cleanupError: unknown;
  /** The identical rejection reason the Run settled with instead. */
  readonly runError: unknown;
};

/** Per-Run options. Each is a decided requirement; none exists "because it may be useful". */
export interface RunOptions {
  /** The Cancellation Signal (Requirement 10). */
  readonly signal?: AbortSignal;
  /** The Cleanup (Requirement 6). */
  readonly cleanup?: Cleanup;
  /**
   * The Diagnostic Callback (6.6, ADR-0039 Decision 6). When absent, no event object is
   * allocated. A throw from the callback is swallowed and never changes the Run's outcome.
   */
  readonly onDiagnostic?: (diagnostic: PipelineDiagnostic) => void;
}
```

**Behaviour:** these are type declarations only. The `in out` annotations on `Pipeline` make
`Pipeline<A, B>` assignable to `Pipeline<P, R>` only when the types are mutually assignable.
`StageFunction<P, R>` is already invariant in `P`, because `P` appears as a parameter and as
`Next`'s parameter. It is invariant in `R` too, because `R` is returned and appears inside
`Next`'s returned promise, which the Stage receives.

**Failure modes:** none at run time.

### Declaration — `createPipeline`, `extendPipeline`

**Responsibility:** turn a declaration list into a frozen, flattened, validated Pipeline.

**Location:** `packages/os/pipeline/src/core/declaration/`.

**Interface:**

````typescript
/** The largest Stage Count a Pipeline may have. */
export const STAGE_LIMIT = 256;

/**
 * Declares a Pipeline from an ordered list of Stages.
 *
 * @remarks
 * Pure composition. It is imported, never registered (ADR-0037 Decision 2). The list is
 * copied: later changes to `stages` do not affect the Pipeline (1.3). Nested Pipelines are
 * flattened in place and their Stages count toward the Stage Count (3.3, 3.6). Stage
 * Positions are dot-joined declaration indices (`"2.0"`). State `P` and `R` explicitly when
 * the Stages are inline lambdas.
 *
 * @typeParam P - the Passable type.
 * @typeParam R - the Result type.
 * @param stages - Stage Functions, Stage Tokens, Pipelines or Labelled Stages, in order.
 * @returns a frozen Pipeline.
 * @throws {InvalidStageError} When an entry is not a Stage Function, Stage Token, Pipeline or
 *   Labelled Stage of one. The error names the first such entry's Stage Ref.
 * @throws {StageLimitError} When the flattened Stage Count exceeds {@link STAGE_LIMIT}.
 *
 * @example
 * ```typescript
 * const traced = createPipeline<TransportRequest, TransportResponse>([
 *   { label: "trace", stage: (req, ctx, next) => next(withTraceHeader(req)) },
 *   RETRY_BUDGET_STAGE,            // Token<StageFunction<TransportRequest, TransportResponse>>
 *   commonHeaders,                 // Pipeline<TransportRequest, TransportResponse>, flattened as "2.x"
 * ]);
 * const response = await traced.run(request, (req, ctx) => driver.exchange(req, ctx.signal), {
 *   signal,
 * });
 * ```
 */
export function createPipeline<P, R>(stages: readonly StageDeclaration<P, R>[]): Pipeline<P, R>;

/**
 * Derives a new Pipeline: `base`'s Stages followed by `stages`.
 *
 * @remarks
 * `base` is left unchanged (1.5). Positions of `base`'s Stages are preserved. The appended
 * Stages are numbered from `base`'s top-level entry count onward, so a Stage keeps its
 * position when its Pipeline is extended. A plain function, not a method, so no fluent
 * chain exists (ADR-0039 Decision 5).
 *
 * @throws {InvalidStageError} As for {@link createPipeline}.
 * @throws {StageLimitError} When `base.stageCount` plus the added Stage Count exceeds the limit.
 */
export function extendPipeline<P, R>(
  base: Pipeline<P, R>,
  stages: readonly StageDeclaration<P, R>[],
): Pipeline<P, R>;
````

Internal shapes, which are not exported from any barrel:

```typescript
/** One flattened entry. Frozen. */
interface CompiledStage {
  readonly position: string;
  readonly label: string | undefined;
  /** A Stage Function, or `null` while it is an unbound Stage Token. */
  readonly fn: StageFunction<unknown, unknown> | null;
  readonly token: Token<StageFunction<unknown, unknown>> | null;
}

/** What a Pipeline holds. Frozen; shared read-only by every Run. */
interface CompiledPipeline {
  readonly entries: readonly CompiledStage[];
  /** `entries[i].fn` as a dense array, for index dispatch with no per-Run copy. */
  readonly fns: readonly (StageFunction<unknown, unknown> | null)[];
  /** The number of top-level declaration entries, used to number appended Stages. */
  readonly topLevelCount: number;
  /** The index of the first unbound Stage Token, or -1. Makes 8.4's check O(1) per Run. */
  readonly firstUnresolved: number;
}
```

**Behaviour:** `pipeline-registry.ts` keeps a module-private `WeakMap<Pipeline<unknown,
unknown>, CompiledPipeline>`. A value is a Pipeline if and only if it is a key. A Pipeline
therefore cannot be forged by shape.

```
function compileStages(declarations, prefix, into, topLevelOffset):
    snapshot = copy of declarations                          // 1.3: iterate the copy only
    for index, entry in snapshot:
        position = prefix ++ (topLevelOffset + index)        // "2", or "2.0" when nested
        if entry is a key of PIPELINES:                      // nested Pipeline, flatten (3.3–3.5)
            for inner in PIPELINES[entry].entries:
                into.push({ ...inner, position: position ++ "." ++ inner.position })
        else if typeof entry == "function":
            into.push({ position, label: undefined, fn: entry, token: null })
        else if entry instanceof Token:
            into.push({ position, label: undefined, fn: null, token: entry })
        else if entry is object with own "stage" and "label"
                and label is a non-empty string
                and (typeof entry.stage == "function" or entry.stage instanceof Token):
            push as above with label = entry.label
        else:
            throw InvalidStageError({ position, label: labelIfReadable(entry) }, typeName(entry))   // 1.6
        if into.length > STAGE_LIMIT:
            throw StageLimitError(countAll(snapshot), STAGE_LIMIT)                                 // 1.7
    return into
```

The limit check runs while the list is still being built, so a 10,000-entry list is not copied
in full before it is rejected. `StageLimitError.stageCount` reports the full count, computed by
a second pass that counts without copying. `sealPipeline` freezes `entries`, builds `fns` and
the `stages` descriptors, computes `firstUnresolved`, creates the `run` closure over the
`CompiledPipeline` (one closure per Pipeline, not per Run), and freezes the object.
`extendPipeline` concatenates `PIPELINES[base].entries` with a fresh compile of `stages`,
starting at `topLevelOffset = base's topLevelCount`.

**Failure modes:** declaration throws synchronously, before any Pipeline exists. No partial
Pipeline is ever returned.

### Execution — `run`

**Responsibility:** perform one Run with index dispatch, a guarded Next, cancellation and
Cleanup, preserving identity throughout.

**Location:** `packages/os/pipeline/src/core/execution/`. Nothing here is exported. `run` is
reached through `Pipeline.run`.

**Interface (internal):**

```typescript
/** Answers which Run is executing the caller of a Next. */
interface RunTracker {
  /** Invokes `fn` with `owner` as the current Run for it and all its async continuations. */
  enter<T>(owner: RunState | undefined, fn: () => T): T;
  /** The current Run, or `undefined` when the caller is outside every tracked Run. */
  current(): RunState | undefined;
}

/** Per-Run state. Never shared between Runs. */
class RunState {
  constructor(
    readonly compiled: CompiledPipeline,
    readonly destination: Destination<unknown, unknown>,
    readonly context: RunContext, // { signal } — one object per Run (9.1)
    readonly outer: RunState | undefined, // the Run active when run() was called
  ) {}
}
```

**Behaviour.** Pseudocode for the body. The repository's TypeScript is used where it is
exactly the mechanism.

```
function runPipeline(compiled, passable, destination, options):
    signal = options?.signal ?? NEVER_SIGNAL                                  // 10.1, 10.6
    state  = new RunState(compiled, destination, { signal }, tracker.current())
    if compiled.firstUnresolved >= 0:                                         // 8.4 — checked first
        outcome = Promise.reject(new UnresolvedStageError(refOf(compiled, firstUnresolved)))
    else if signal.aborted:                                                   // 10.2, 10.3
        outcome = Promise.reject(signal.reason)                               // identical reason
    else:
        outcome = tracker.enter(state, () => dispatch(state, 0, passable))
    if options?.cleanup is undefined: return outcome                          // zero extra work
    return settleWithCleanup(outcome, options.cleanup, options.onDiagnostic)

function dispatch(state, i, passable):                                        // returns Promise
    if i == state.compiled.fns.length:                                        // Destination is "index n"
        return tracker.enter(state.outer, () => invoke(state.destination, passable, state.context))
    called = false; settled = false                                           // the Stage Frame
    next = (q) =>                                                             // one closure per invocation
        owner = tracker.current()
        if owner is not undefined and owner is not state:
            return Promise.reject(new ForeignNextError(refOf(state, i)))      // 9.4
        if settled:  return Promise.reject(new LateNextError(refOf(state, i)))        // 5.3, 5.4
        if called:   return Promise.reject(new MultipleNextError(refOf(state, i)))    // 5.1, 5.2
        called = true
        if state.context.signal.aborted: return Promise.reject(state.context.signal.reason)  // 10.4, 10.5
        return dispatch(state, i + 1, q)                                      // 2.2, 2.3
    try:
        r = state.compiled.fns[i](passable, state.context, next)              // 2.1
    catch e:
        settled = true
        return Promise.reject(e)                                              // 4.1: same value
    if r is not thenable:
        settled = true
        return Promise.resolve(r)                                             // 7.2
    return Promise.resolve(r).then(
        v => { settled = true; return v },                                    // 2.5, 2.8
        e => { settled = true; throw e })                                     // 4.2: rethrow the same value

function invoke(destination, passable, context):
    try: return Promise.resolve(destination(passable, context))               // 4.3 via the Stage's next
    catch e: return Promise.reject(e)
```

- **Order of checks inside Next** is foreign, then late, then multiple, then aborted:
  - A foreign call must never touch the owner's flags. That is why the check returns before
    `called` is set.
  - A late second call is reported as late (the more specific fault).
  - `called` is set before the abort check, so a Stage retrying Next after an abort is
    reported as a multiple-next.
- **The Destination runs in the caller's tracker context (`state.outer`), not the Run's.** A
  Stage may run an inner Pipeline whose Destination is its own `next`. That call then comes
  from the outer Run's context and is correctly _not_ foreign.
- **`createRunTracker`**:
  - It reads `globalThis.process?.getBuiltinModule?.("node:async_hooks")?.AsyncLocalStorage`
    once, at module load. There is no static `node:` import, so the core stays isomorphic.
  - When that is present, `enter` is `als.run(owner, fn)` and `current` is `als.getStore()`.
    Node 24 implements `AsyncLocalStorage` on `AsyncContextFrame` by default, so `run` is a
    frame swap and not an async-hooks install.
  - Otherwise, `enter` sets a module variable around the synchronous call and `current` reads
    it. The variable is `undefined` after the first `await`, so a foreign call made after an
    `await` is not detected (Open Question 2).
- **Cost per Run.** For a 10-Stage Pipeline, a Run allocates:
  - one `RunState` and one `RunContext`;
  - ten Next closures, each capturing two booleans;
  - at most two promises per Stage (`Promise.resolve` and the settle-marking `then`), which
    drops to one when a Stage returns synchronously;
  - two tracker frame entries.

  There is no array copy, no `bind` and no per-Run closure over the Stage list. The
  Destination does not get an extra wrapper closure.

**Failure modes:**

- **A Stage that never settles:** the Run never settles. Cancellation is cooperative. The
  package does not race the Run against the signal, because that would settle the Run while a
  Stage still holds resources, and settling before the work finishes is the reference's defect 2. Consumers own timeouts (requirements, out of scope).
- **A thenable whose `then` throws:** `Promise.resolve(r)` adopts it and rejects with the same
  thrown value. Identity is preserved.
- **Late-next observation window:** `settled` is set in the settlement reaction, one microtask
  after an async Stage's promise settles. A microtask the Stage queued _before_ returning can
  therefore run first and be treated as timely (Open Question 7).

### Cleanup — `settleWithCleanup`

**Responsibility:** apply Requirement 6's outcome table exactly once per Run.

**Location:** `packages/os/pipeline/src/core/execution/settle-with-cleanup.ts`.

**Behaviour:**

```
function settleWithCleanup(outcome, cleanup, onDiagnostic):
    return outcome.then(
        value  => callCleanup(cleanup).then(() => value, cleanupError => throw cleanupError),  // 6.1, 6.3, 6.4
        runErr => callCleanup(cleanup).then(
            () => throw runErr,                                                              // 6.2, 6.3
            cleanupError => {
                if onDiagnostic is not undefined:                                            // allocate only here
                    try onDiagnostic({ code: "STACKRA_PIPELINE_CLEANUP_FAILED", cleanupError, runError: runErr })
                    catch: ignore                                                            // 6.6; never alters outcome
                throw runErr                                                                 // 6.5: the original wins
            }))

function callCleanup(cleanup):
    try: return Promise.resolve(cleanup())
    catch e: return Promise.reject(e)
```

Cleanup also runs, once, for a Run rejected before any Stage. That covers an unbound Stage Token
(8.4) and a pre-fired signal (10.2), and follows the Glossary: Cleanup runs "after the Run has
succeeded or failed" (Open Question 6).

**Failure modes:** a throwing Diagnostic Callback is swallowed. The package has no second
channel, and a throw here must not replace the Run's identity-preserved outcome.

### Container integration — `definePipelineProvider` (`./container`)

**Responsibility:** produce a Pipeline Provider, a `ProviderDefinition<Pipeline<P, R>>` whose
factory receives each distinct Stage Token's Stage Function by injection and returns the Bound
Pipeline.

**Location:** `packages/os/pipeline/src/container/`. This is the only directory that imports
`@stackra/container`.

**Interface:**

````typescript
import type { Scope, Token } from "@stackra/contracts";
import type { ProviderDefinition } from "@stackra/container";
import type { Pipeline } from "@stackra/pipeline";

/** Options for {@link definePipelineProvider}. */
export interface PipelineProviderOptions {
  /**
   * The Pipeline Provider's lifetime. Defaults to `Scope.DEFAULT`. It must be `Scope.REQUEST`
   * when any Stage Token is request-scoped (Open Question 4: not yet enforced by the container).
   */
  readonly scope?: Scope;
}

/**
 * Declares a Pipeline Provider: a DI verb owned by `@stackra/pipeline` (ADR-0037 Decision 1,
 * subject to the ADR required by criterion 11.1).
 *
 * @remarks
 * Delegates to `defineFactory(token, { inject, scope, useFactory })`:
 * - `inject` is the distinct Stage Tokens of `pipeline`, in first-appearance order. The
 *   container's own creation-time validation therefore rejects a missing or invisible Stage
 *   Token by name (`UnresolvedDependencyError` / `TokenNotVisibleError`, 8.3).
 * - `useFactory` receives the resolved Stage Functions positionally and returns the Bound
 *   Pipeline, a new frozen Pipeline with each token entry's `fn` set (8.2). A replaced
 *   provider in a test is simply what the container resolves (8.5).
 *
 * @param token - the Token the Bound Pipeline is registered under.
 * @param pipeline - a Pipeline from `createPipeline`/`extendPipeline`, typically holding Stage Tokens.
 * @param options - the provider's Scope.
 * @returns a deep-frozen Provider Definition with `kind: "factory"`.
 * @throws {InvalidStageError} From the factory, at Host construction, when a Stage Token
 *   resolves to a value that is not a function. The error names that Stage's Stage Ref.
 * @throws {InvalidStageError} Synchronously, when `pipeline` is not a Pipeline this package created.
 *
 * @example
 * ```typescript
 * const SIGN_REQUEST = defineToken<StageFunction<TransportRequest, TransportResponse>>("SignRequestStage");
 * const OUTBOUND = defineToken<Pipeline<TransportRequest, TransportResponse>>("OutboundPipeline");
 *
 * const outbound = createPipeline<TransportRequest, TransportResponse>([traceStage, SIGN_REQUEST]);
 * export const outboundProvider = definePipelineProvider(OUTBOUND, outbound);
 * // A module lists outboundProvider and a provider for SIGN_REQUEST; consumers inject OUTBOUND.
 * ```
 */
export function definePipelineProvider<P, R>(
  token: Token<Pipeline<P, R>>,
  pipeline: Pipeline<P, R>,
  options?: PipelineProviderOptions,
): ProviderDefinition<Pipeline<P, R>>;
````

`bindStageTokens(pipeline, resolvedByToken): Pipeline` in `core/declaration/` is the pure half.
It maps each entry whose `token` is non-null to `{ ...entry, fn: resolved }`. It checks that
`resolved` is a function, or throws `InvalidStageError` with that entry's Stage Ref. It then
seals a new Pipeline. It never mutates its input, so the unbound Pipeline stays unbound and
keeps failing 8.4 if run directly.

**Failure modes:** a missing or invisible Stage Token fails Host construction inside the
container, before any Pipeline exists. A non-function resolution fails the factory, and
therefore Host construction, with `InvalidStageError`.

## Data Model

There is no persisted data. The in-memory model is the Pipeline value and the per-Run state.

```mermaid
erDiagram
    PIPELINE ||--|| COMPILED_PIPELINE : "keys (WeakMap)"
    COMPILED_PIPELINE ||--|{ COMPILED_STAGE : "entries, in order"
    COMPILED_STAGE }o--o| STAGE_TOKEN : "token (while unbound)"
    PIPELINE ||--o{ RUN_STATE : "one per run() call"
    RUN_STATE ||--|| RUN_CONTEXT : "owns"
    RUN_STATE ||--o{ STAGE_FRAME : "one per invoked Stage"
    COMPILED_STAGE {
        string position
        string label
        function fn
        token token
    }
    RUN_STATE {
        ref compiled
        function destination
        ref outer
    }
    STAGE_FRAME {
        boolean called
        boolean settled
    }
```

| Field                              | Type                    | Nullable | Meaning                                                                  | Mutable after write                                        |
| ---------------------------------- | ----------------------- | -------- | ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `CompiledStage.position`           | `string`                | no       | Dot-joined declaration path, for error identification (1.9)              | no. Frozen at declaration                                  |
| `CompiledStage.label`              | `string \| undefined`   | yes      | The declared Stage Label (1.8)                                           | no                                                         |
| `CompiledStage.fn`                 | `StageFunction \| null` | yes      | What dispatch calls; `null` for an unbound token                         | no. Binding creates a new Compiled Stage in a new Pipeline |
| `CompiledStage.token`              | `Token \| null`         | yes      | The Stage Token, kept after binding for descriptors and errors           | no                                                         |
| `CompiledPipeline.firstUnresolved` | `number`                | no       | The index of the first `fn === null`, or -1                              | no                                                         |
| `RunState.context`                 | `RunContext`            | no       | `{ signal }`, one object per Run (9.1)                                   | no                                                         |
| `RunState.outer`                   | `RunState \| undefined` | yes      | The Run active at the `run()` call, used to invoke the Destination (9.4) | no                                                         |
| Stage Frame `called`               | `boolean`               | no       | Next has been accepted once                                              | yes, once, `false → true`                                  |
| Stage Frame `settled`              | `boolean`               | no       | The Stage's return has settled                                           | yes, once, `false → true`                                  |

### Migrations

None. This is a new member with no storage. Publishing is gated on the ADR in 11.1, not on a
migration.

## Correctness Properties

Property 1: Declaration snapshot
For every declaration list L of 0–64 Stage Functions (with optional labels) and every sequence
of mutations applied to L after `createPipeline(L)` returns (push, splice, reverse, element
replacement), the Pipeline's `stages` descriptors and the order in which a Run invokes its
Stages equal those computed from L as it was at the call. Every Stage Function in the snapshot
is invoked in snapshot order.
**Validates: Requirements 1.1, 1.3**

Property 2: Extension is non-destructive concatenation
For every Pipeline B and every declaration list E whose combined Stage Count is at most 256,
`extendPipeline(B, E)` returns a Pipeline different from B whose invocation order is B's
invocation order followed by E's. B's `stages`, `stageCount` and invocation order are unchanged
before and after, including after Runs of the extension.
**Validates: Requirements 1.4, 1.5**

Property 3: Only the three Stage kinds are accepted
For every declaration list whose entries are drawn from {Stage Functions, Stage Tokens,
Pipelines, Labelled Stages of a function or token, and non-Stage values: strings, numbers,
null, undefined, plain objects, arrays, look-alike `{ run }` objects, Labelled Stages with an
empty label or a Pipeline inside}, the declaration succeeds exactly when every entry is one of
the first four kinds. Otherwise it throws an `InvalidStageError` whose `stage.position` is the
position of the first non-Stage entry.
**Validates: Requirements 1.2, 1.6**

Property 4: Stage Limit over flattened counts
For every tree of nested Pipelines (depth 0–4) whose flattened count of Stage Functions and
Stage Tokens is n in [0, 600], `createPipeline` and `extendPipeline` succeed with
`stageCount === n` exactly when n ≤ 256. Otherwise they throw a `StageLimitError` whose
`stageCount` is n and whose `limit` is 256.
**Validates: Requirements 1.7, 3.6**

Property 5: Errors identify the Stage by label, else by position
For every Pipeline Error concerning a Stage (invalid-stage, multiple-next, late-next,
foreign-next, unresolved-stage), raised against a Stage declared with or without a label at any
position including nested positions, the error's `stage.position` equals that Stage's position
and `stage.label` equals its declared label. The message contains the label when one was
declared, and the position when none was.
**Validates: Requirements 1.8, 1.9**

Property 6: Onion order follows declaration
For every tree of nested Pipelines with 0–20 flattened Stages, where every Stage records
`enter(position)`, calls Next once and records `exit(position)`, a Run records the enter events
in flattened declaration order, then exactly one Destination call receiving the Passable the
last Stage handed to Next (or the Run's Passable when there are zero Stages), then the exit
events in the reverse order. Each Stage receives the Passable its predecessor handed to Next.
**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5**

Property 7: Result threading matches the reference model
For every Stage plan in which each Stage is one of {pass-through, transform passable by f_i
then Next, transform Next's Result by g_i, short-circuit with r_i}, returning synchronously or
asynchronously in any mix, and for every Destination returning synchronously or asynchronously,
the Run's promise settles with the value the sequential reference model computes. Each Next
settles with the value of the following Stage or Destination. After the first short-circuiting
Stage, 0 later Stages and 0 Destinations are invoked.
**Validates: Requirements 2.5, 2.6, 2.7, 2.8, 7.1, 7.2**

Property 8: Thrown values reach the caller identically
For every thrown value v (Error, Error subclass with extra own fields, frozen object, plain
object, string, number, symbol, null, undefined, a promise-rejected `AggregateError`) and every
throw site (a Stage throwing synchronously before Next, synchronously after Next, rejecting
asynchronously; or the Destination throwing or rejecting), with 0–10 pass-through Stages, the
Run rejects with a value `Object.is`-equal to v. Every pass-through Stage's Next rejects with
that same value. v's prototype, own property descriptors and `message` are unchanged.
**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.6**

Property 9: A caught rejection is a recovery
For every Stage plan and every Stage k that catches its Next's rejection and returns r_k, where
the rejection is thrown anywhere downstream of k, the Run settles with the value the reference
model computes with Stage k short-circuiting to r_k. Stages upstream of k observe no rejection.
**Validates: Requirements 4.5**

Property 10: Package errors are coded and distinct from Stage errors
For every Run and declaration scenario the generators produce, every value the package itself
raises is an instance of `PipelineError` with `code` in the closed `PipelineErrorCode` set.
Every value a Stage, Destination or Cleanup threw that was not itself a `PipelineError` reaches
the caller without being one.
**Validates: Requirements 4.7**

Property 11: At most one effective Next per Stage invocation
For every Stage position i and every call pattern of k in [2, 5] Next calls (synchronous
back-to-back, concurrent via `Promise.all`, sequential after awaiting the first, or across
timers), while the Stage is unsettled, the following Stage or Destination is invoked exactly
once. Calls 2..k reject with a `MultipleNextError` whose Stage Ref is Stage i's. The first
call's settlement is unaffected.
**Validates: Requirements 5.1, 5.2**

Property 12: Next after settlement is inert
For every Stage i that settles (returning, short-circuiting or throwing) and afterwards calls
its Next m in [1, 3] times from a timer, 0 following Stages and 0 Destinations are invoked by
those calls, and each call rejects with a `LateNextError` whose Stage Ref is Stage i's.
**Validates: Requirements 5.3, 5.4**

Property 13: Cleanup runs once, last, and resolves double faults by the original
For every Run outcome (success; rejection from any Stage or the Destination; unresolved-stage;
pre-aborted signal) and every Cleanup behaviour (returns, resolves after d ms, throws, rejects
after d ms), the Cleanup is invoked exactly once and the Run's promise settles only after the
Cleanup's promise settles. The Run settles with the Stage Result when both succeed. It rejects
with the identical Cleanup failure when the Stages succeeded and the Cleanup failed. It rejects
with the identical original reason when the Stages failed, whatever the Cleanup did. The
Diagnostic Callback, when supplied, receives exactly one `STACKRA_PIPELINE_CLEANUP_FAILED` event
carrying both identical values if and only if both failed, and no event object is allocated
when no callback is supplied.
**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6**

Property 14: Concurrent Runs are indistinguishable from sequential ones
For every Pipeline of deterministic Stages that may await, every set of 2–16 Passables run
concurrently, and every interleaving chosen by fast-check's scheduler, each Run settles with
the Result a sequential Run of the same Passable produces. Every Stage invocation of a Run
receives that Run's single `RunContext` object and no other Run's. The Pipeline's `stages` are
equal before and after all Runs.
**Validates: Requirements 9.1, 9.2, 9.3**

Property 15: A Next used from another Run is refused
For every pair of concurrent Runs A and B of one or two Pipelines, every position i, and every
timing (synchronously inside B's Stage, or after one or more awaits in B's Stage) at which a
Stage of Run B calls Next captured from Run A's Stage i while A's Stage i is unsettled, the call
rejects with a `ForeignNextError` identifying Stage i. Run A's following Stage and Destination
are invoked 0 times by that call, and Run A's own later Next call still proceeds.
**Validates: Requirements 9.4**

Property 16: Cancellation is visible and stops the chain
For every Run given a Cancellation Signal, every abort reason (any value, including `undefined`
defaulting to the platform's `AbortError`), and every abort moment (before `run`, or after
Stage j entered for any j), every Stage receives `context.signal` identical to the given
signal. When the signal fired before `run`, the Run rejects with the identical `signal.reason`
and invokes 0 Stages and 0 Destinations. When it fired after Stage j entered, the first Next
call made afterwards rejects with the identical reason, and 0 Stages after that point and 0
Destinations are invoked.
**Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5**

Property 17: Token Stages bind positionally
For every Pipeline mixing Stage Functions and Stage Tokens (including repeated tokens and tokens
inside nested Pipelines) and every map from those tokens to recording Stage Functions
(originals or replacements), the Pipeline Provider's `structure.inject` equals the distinct
tokens in first-appearance order. Applying its `useFactory` to the mapped functions in that
order yields a Pipeline whose Run invokes, at each token's position, the mapped function, and
at each function position, the declared function.
**Validates: Requirements 8.1, 8.2, 8.5**

Property 18: Unbound tokens fail before any Stage
For every Pipeline containing at least one Stage Token that was not obtained through a Pipeline
Provider, every Run rejects with an `UnresolvedStageError` naming the first unbound token's
identity and Stage Ref. 0 Stages and 0 Destinations are invoked, whatever the signal state.
**Validates: Requirements 8.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                             |
| ----------- | --------- | -------------- | ------------------------------------------------------ |
| 1           | 1.1       | Universal      | Property 1                                             |
| 1           | 1.2       | Universal      | Property 3                                             |
| 1           | 1.3       | Universal      | Property 1                                             |
| 1           | 1.4       | Universal      | Property 2                                             |
| 1           | 1.5       | Universal      | Property 2                                             |
| 1           | 1.6       | Universal      | Property 3                                             |
| 1           | 1.7       | Universal      | Property 4 (plus case `stage-limit-boundary`)          |
| 1           | 1.8       | Universal      | Property 5                                             |
| 1           | 1.9       | Universal      | Property 5                                             |
| 2           | 2.1       | Universal      | Property 6                                             |
| 2           | 2.2       | Universal      | Property 6                                             |
| 2           | 2.3       | Universal      | Property 6                                             |
| 2           | 2.4       | Universal      | Property 6                                             |
| 2           | 2.5       | Universal      | Property 7                                             |
| 2           | 2.6       | Universal      | Property 7                                             |
| 2           | 2.7       | Universal      | Property 7 (plus case `http-short-circuit`)            |
| 2           | 2.8       | Universal      | Property 7                                             |
| 3           | 3.1       | Universal      | Property 6 (plus case `connector-response-order`)      |
| 3           | 3.2       | Universal      | Property 6                                             |
| 3           | 3.3       | Universal      | Property 6                                             |
| 3           | 3.4       | Universal      | Property 6                                             |
| 3           | 3.5       | Universal      | Property 6                                             |
| 3           | 3.6       | Universal      | Property 4                                             |
| 4           | 4.1       | Universal      | Property 8                                             |
| 4           | 4.2       | Universal      | Property 8                                             |
| 4           | 4.3       | Universal      | Property 8                                             |
| 4           | 4.4       | Universal      | Property 8                                             |
| 4           | 4.5       | Universal      | Property 9                                             |
| 4           | 4.6       | Universal      | Property 8                                             |
| 4           | 4.7       | Universal      | Property 10                                            |
| 5           | 5.1       | Universal      | Property 11                                            |
| 5           | 5.2       | Universal      | Property 11 (plus case `double-next-single-send`)      |
| 5           | 5.3       | Universal      | Property 12                                            |
| 5           | 5.4       | Universal      | Property 12                                            |
| 6           | 6.1       | Universal      | Property 13                                            |
| 6           | 6.2       | Universal      | Property 13                                            |
| 6           | 6.3       | Universal      | Property 13 (plus case `cleanup-async-order`)          |
| 6           | 6.4       | Universal      | Property 13                                            |
| 6           | 6.5       | Universal      | Property 13                                            |
| 6           | 6.6       | Universal      | Property 13                                            |
| 7           | 7.1       | Universal      | Property 7                                             |
| 7           | 7.2       | Universal      | Property 7                                             |
| 7           | 7.3       | Example        | Testing Strategy, case `types-await-result`            |
| 7           | 7.4       | Example        | Testing Strategy, case `types-stage-mismatch`          |
| 7           | 7.5       | Example        | Testing Strategy, case `types-next-mismatch`           |
| 7           | 7.6       | Example        | Testing Strategy, case `types-run-mismatch`            |
| 7           | 7.7       | Example        | Testing Strategy, case `types-token-mismatch`          |
| 7           | 7.8       | Example        | Testing Strategy, case `types-nested-mismatch`         |
| 8           | 8.1       | Universal      | Property 17                                            |
| 8           | 8.2       | Universal      | Property 17 (plus case `host-binds-stage-tokens`)      |
| 8           | 8.3       | Example        | Testing Strategy, case `host-missing-stage-token`      |
| 8           | 8.4       | Universal      | Property 18 (plus case `unresolved-before-abort`)      |
| 8           | 8.5       | Universal      | Property 17                                            |
| 8           | 8.6       | Example        | Testing Strategy, case `runs-without-host`             |
| 8           | 8.7       | Example        | Testing Strategy, case `root-entry-loads-no-container` |
| 9           | 9.1       | Universal      | Property 14                                            |
| 9           | 9.2       | Universal      | Property 14                                            |
| 9           | 9.3       | Universal      | Property 14                                            |
| 9           | 9.4       | Universal      | Property 15                                            |
| 10          | 10.1      | Universal      | Property 16                                            |
| 10          | 10.2      | Universal      | Property 16 (plus case `pre-aborted-run`)              |
| 10          | 10.3      | Universal      | Property 16                                            |
| 10          | 10.4      | Universal      | Property 16                                            |
| 10          | 10.5      | Universal      | Property 16                                            |
| 10          | 10.6      | Example        | Testing Strategy, case `no-signal-never-fires`         |
| 11          | 11.1      | Example        | Testing Strategy, case `adr-precondition`              |
| 11          | 11.2      | Example        | Testing Strategy, case `scripts-vocabulary`            |
| 11          | 11.3      | Example        | Testing Strategy, case `runtime-deps-workspace-only`   |
| 11          | 11.4      | Example        | Testing Strategy, case `dev-deps-catalog`              |
| 11          | 11.5      | Example        | Testing Strategy, case `tier-tag`                      |
| 11          | 11.6      | Example        | Testing Strategy, case `archetype-manifest`            |
| 11          | 11.7      | Example        | Testing Strategy, case `test-placement`                |
| 11          | 11.8      | Example        | Testing Strategy, case `no-product-literal`            |
| 11          | 11.9      | Example        | Testing Strategy, case `no-foreign-di`                 |
| 12          | 12.1      | Example        | Testing Strategy, case `verify-green`                  |
| 12          | 12.2      | Example        | Testing Strategy, case `rejection-coverage-index`      |
| 12          | 12.3      | Example        | Testing Strategy, case `type-test-coverage-index`      |
| 12          | 12.4      | Example        | Testing Strategy, case `generated-case-floor`          |
| 12          | 12.5      | Example        | Testing Strategy, case `overhead-10-stages`            |
| 12          | 12.6      | Example        | Testing Strategy, case `determinism-1000`              |
| 12          | 12.7      | Example        | Testing Strategy, case `offline-no-credentials`        |

No criterion is withdrawn. All 81 criteria (55 universal, 26 example) appear once.

## Error Handling

Every value that did not originate in this package passes through by reference. The package
raises only its own contract violations, each a `PipelineError` subclass with a stable `code`.
Nothing is retried, logged or swallowed, with two exceptions: a Cleanup failure that loses to
an earlier rejection is reported through the Diagnostic Callback (6.6), and a throwing
Diagnostic Callback is ignored.

### Error hierarchy

```mermaid
graph TD
    E[Error] --> BASE["PipelineError<br/>code: STACKRA_PIPELINE_*"]
    BASE --> DECL["PipelineDeclarationError (abstract)"]
    DECL --> INV["InvalidStageError<br/>STACKRA_PIPELINE_INVALID_STAGE"]
    DECL --> LIM["StageLimitError<br/>STACKRA_PIPELINE_STAGE_LIMIT"]
    BASE --> MIS["NextMisuseError (abstract)"]
    MIS --> MUL["MultipleNextError<br/>STACKRA_PIPELINE_MULTIPLE_NEXT"]
    MIS --> LATE["LateNextError<br/>STACKRA_PIPELINE_LATE_NEXT"]
    MIS --> FOR["ForeignNextError<br/>STACKRA_PIPELINE_FOREIGN_NEXT"]
    BASE --> UNR["UnresolvedStageError<br/>STACKRA_PIPELINE_UNRESOLVED_STAGE"]
```

```typescript
/** The closed set of codes this package raises. */
export type PipelineErrorCode =
  | "STACKRA_PIPELINE_INVALID_STAGE"
  | "STACKRA_PIPELINE_STAGE_LIMIT"
  | "STACKRA_PIPELINE_MULTIPLE_NEXT"
  | "STACKRA_PIPELINE_LATE_NEXT"
  | "STACKRA_PIPELINE_FOREIGN_NEXT"
  | "STACKRA_PIPELINE_UNRESOLVED_STAGE";

/** Identifies one Stage in a Pipeline Error (1.8, 1.9). */
export interface StageRef {
  /** Dot-joined Stage Position, always present. */
  readonly position: string;
  /** The declared Stage Label, or `undefined`. When present, the message names it. */
  readonly label: string | undefined;
}

/**
 * Base of every error this package raises. A caller branches on `code` (4.7), never on the
 * message. A value thrown by a Stage or Destination is never converted into one of these.
 */
export abstract class PipelineError extends Error {
  abstract readonly code: PipelineErrorCode;
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** Raised synchronously by `createPipeline`, `extendPipeline` or a Pipeline Provider factory. */
export abstract class PipelineDeclarationError extends PipelineError {}

/** An entry is not a Stage Function, Stage Token, Pipeline or Labelled Stage (1.6). */
export class InvalidStageError extends PipelineDeclarationError {
  readonly code = "STACKRA_PIPELINE_INVALID_STAGE" as const;
  /** @param stage - the offending entry's Stage Ref. @param received - `typeof`-style name of the entry. */
  constructor(
    readonly stage: StageRef,
    readonly received: string,
  ) {
    super(/* names label or position */ "");
  }
}

/** The flattened Stage Count exceeds the Stage Limit (1.7, 3.6). */
export class StageLimitError extends PipelineDeclarationError {
  readonly code = "STACKRA_PIPELINE_STAGE_LIMIT" as const;
  constructor(
    readonly stageCount: number,
    readonly limit: number,
  ) {
    super("");
  }
}

/** Base of the three ways to misuse Next. Returned as a rejected promise, never thrown. */
export abstract class NextMisuseError extends PipelineError {
  /** The Stage whose Next was misused. */
  abstract readonly stage: StageRef;
}
export class MultipleNextError extends NextMisuseError {
  readonly code = "STACKRA_PIPELINE_MULTIPLE_NEXT" as const; /* 5.1 */
}
export class LateNextError extends NextMisuseError {
  readonly code = "STACKRA_PIPELINE_LATE_NEXT" as const; /* 5.3 */
}
export class ForeignNextError extends NextMisuseError {
  readonly code = "STACKRA_PIPELINE_FOREIGN_NEXT" as const; /* 9.4 */
}

/** A Run reached a Pipeline holding an unbound Stage Token (8.4). */
export class UnresolvedStageError extends PipelineError {
  readonly code = "STACKRA_PIPELINE_UNRESOLVED_STAGE" as const;
  /** @param token - the Stage Token's identity. @param stage - its Stage Ref. */
  constructor(
    readonly token: string,
    readonly stage: StageRef,
  ) {
    super("");
  }
}
```

Each concrete class lives in its own `*.error.ts` file (ADR-0010). The constructors above are
shown compactly. Each formats its message from the fields it carries.

| Failure                                  | Detection                                                     | Response                                                | Caller sees                                                           | Retryable                        |
| ---------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------- |
| Invalid entry in a declaration           | `compileStages` type test per entry                           | throw before any Pipeline exists                        | `InvalidStageError` (synchronous)                                     | No. It is a programming error    |
| Stage Count > 256                        | running count during compile                                  | throw before any Pipeline exists                        | `StageLimitError` (synchronous)                                       | No                               |
| Stage or Destination throws or rejects   | `try`/`catch` → `Promise.reject(e)`; `.then(_, e => throw e)` | propagate by reference through every upstream Next      | the identical value                                                   | Caller's policy (spec 031 retry) |
| Second Next call                         | Stage Frame `called`                                          | reject that call only; dispatch nothing                 | `MultipleNextError` on the second call's promise                      | No                               |
| Next after the Stage settled             | Stage Frame `settled`                                         | reject that call only; dispatch nothing                 | `LateNextError`                                                       | No                               |
| Next from another Run                    | Run Tracker owner ≠ Run State                                 | reject that call only; owner's flags untouched          | `ForeignNextError`                                                    | No                               |
| Unbound Stage Token at run               | `firstUnresolved >= 0`                                        | reject before any Stage; Cleanup still runs once        | `UnresolvedStageError`                                                | No                               |
| Signal fired before the Run              | `signal.aborted` at entry                                     | reject before any Stage; Cleanup still runs once        | identical `signal.reason`                                             | Caller's policy                  |
| Signal fired mid-Run, then Next called   | `signal.aborted` inside Next                                  | reject that call; dispatch nothing further              | identical `signal.reason` (via the Stage)                             | Caller's policy                  |
| Cleanup fails after success              | Cleanup's promise rejects                                     | reject the Run with it                                  | identical Cleanup failure                                             | Caller's policy                  |
| Cleanup fails after failure              | Cleanup's promise rejects                                     | keep the original; report to `onDiagnostic` if supplied | identical original reason                                             | Caller's policy                  |
| Stage Token missing at Host construction | the container's creation-time validation                      | Host construction fails                                 | `UnresolvedDependencyError` / `TokenNotVisibleError` naming the token | No                               |
| Stage Token resolves to a non-function   | `bindStageTokens` check in the provider factory               | Host construction fails                                 | `InvalidStageError` naming the Stage Ref                              | No                               |

**Partial-failure ordering:** a Run's only side effects are the ones its Stages, Destination
and Cleanup perform, and the package adds none. It guarantees the ordering that makes a prefix
safe:

1. Every pre-run check (unbound token, pre-fired signal) completes before Stage 0 is invoked.
2. Every Next check completes before the following Stage or Destination is invoked, so a
   refused Next has caused no downstream effect.
3. Cleanup starts only after the outermost Stage has settled.
4. The Run's promise settles only after Cleanup has settled.

There is no distributed state to reconcile.

## Testing Strategy

The tests are written with Vitest (`catalog:quality`) and fast-check (`catalog:quality`), in
`__tests__/` beside the code (ADR-0034):

- Property tests live in `*.property.test.ts`.
- Examples live in `*.test.ts`.
- Type-level tests live in `*.test-d.ts`. They use `expectTypeOf` and `// @ts-expect-error`
  and are compiled by the `typecheck` task (`tsc -p tsconfig.json --noEmit`), so an expected
  error that disappears fails the build.

Every property runs with `{ numRuns: PROPERTY_RUNS }`, where `PROPERTY_RUNS = 100` (12.4).
Every test title carries the criterion ids it asserts, as `[5.1]`, which is what the
coverage-index test reads.

- **Reference model** (`execution/__tests__/fixtures/reference-model.ts`): a synchronous,
  recursive interpreter of a Stage plan. It is the oracle for Properties 7, 9 and 14.
- **Stage plan arbitrary** (`stage-plan.arbitrary.ts`): produces
  `{ kind: "pass" | "mapIn" | "mapOut" | "short" | "throwSync" | "reject" | "catch", async: boolean, delayTicks: 0..3 }[]`.
  Nesting trees are built with `fc.letrec`, and Passables and Results are integers with
  `f_i`/`g_i` as seeded affine maps.

### Property-based tests

| Property    | Generator / domain                                                                                                           | Assertion                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Property 1  | `fc.array(recordingStage, 0..64)` plus `fc.array(mutationCommand)` applied after declaration                                 | `stages` and the recorded invocation order equal those of a pre-mutation copy                                                                                              |
| Property 2  | a base pipeline arbitrary plus `fc.array(stageDecl)`, with combined count ≤ 256                                              | extension order = base ++ E; base descriptors deep-equal a snapshot taken before; `ext !== base`                                                                           |
| Property 3  | `fc.array(fc.oneof(validStage, invalidValue))`, where invalid values include strings, `{ run(){} }`, and a labelled pipeline | success iff no invalid entry; otherwise `InvalidStageError` with the first invalid index                                                                                   |
| Property 4  | `fc.letrec` nested tree, 0..600 leaves                                                                                       | success ⇔ n ≤ 256 with `stageCount === n`; otherwise `StageLimitError { stageCount: n, limit: 256 }`                                                                       |
| Property 5  | scenario ∈ {invalid, multiple, late, foreign, unresolved} × labelled? × nested position                                      | `error.stage` equals the declared position and label; the message includes the label, else the position                                                                    |
| Property 6  | nested tree of enter/next/exit recorders, 0..20 leaves                                                                       | trace = enters in flattened order, `dest(p_last)`, exits reversed; per-Stage received passable = predecessor's                                                             |
| Property 7  | stage plan (no throws) × sync/async mix × Destination sync/async                                                             | `await run` equals the reference model; count of Stages after the first `short` = 0; Destination calls = 0 if any short                                                    |
| Property 8  | `fc.anything()` ∪ Error subclasses with fields ∪ symbols, × throw site × 0..10 pass-throughs                                 | `Object.is(caught, v)`; every pass-through saw the same rejection; descriptors and prototype unchanged                                                                     |
| Property 9  | stage plan with one `catch` at k and one throw downstream                                                                    | the result equals the model with k short-circuiting; upstream Stages record no rejection                                                                                   |
| Property 10 | union of the scenarios from Properties 3–5, 8, 11, 12, 15, 18                                                                | package-raised ⇒ `instanceof PipelineError` with code in the set; stage-raised non-PipelineError ⇒ not one                                                                 |
| Property 11 | position i × k ∈ 2..5 × pattern ∈ {sync, `Promise.all`, sequential-await, timers}                                            | downstream invocation count = 1; calls 2..k reject `MultipleNextError` with Stage i's ref                                                                                  |
| Property 12 | position i × settle mode × m ∈ 1..3 late calls via `setTimeout`                                                              | downstream invocations from late calls = 0; each rejects `LateNextError`                                                                                                   |
| Property 13 | outcome kind × cleanup kind × delays, via `fc.scheduler()`; `onDiagnostic` present or absent                                 | cleanup calls = 1; settle after cleanup; outcome per the table; diagnostic events = 1 iff double fault; absent callback ⇒ no event construction (spy on the event factory) |
| Property 14 | 2..16 integer Passables × awaiting deterministic Stages × `fc.scheduler()` interleaving                                      | each result = sequential result; all contexts seen by one Run are `===`, and differ across Runs; `stages` unchanged                                                        |
| Property 15 | two Runs under `fc.scheduler()`; B's Stage calls A's captured Next at a scheduled point (sync or after awaits)               | rejects `ForeignNextError(i)`; A's downstream count unchanged by it; A's own later Next dispatches once                                                                    |
| Property 16 | `fc.anything()` reason × abort moment ∈ {before, after Stage j}                                                              | `ctx.signal === given`; pre-abort: rejection `Object.is` reason and 0 invocations; mid: the next Next rejects with the same reason and no further invocations              |
| Property 17 | mixed function/token pipeline (repeats, nesting) × token→recorder map (original or replacement)                              | `structure.inject` = distinct tokens by first appearance; `useFactory(...mapped)` Run invokes mapped fns at token positions                                                |
| Property 18 | pipelines with ≥ 1 unbound token × signal state                                                                              | rejection `UnresolvedStageError` naming the first unbound token; 0 invocations                                                                                             |

### Example-level test cases

| Case                            | Derived from                    | Setup                                                                                                                                                                                       | Expected                                                                                                                                                                             |
| ------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `types-await-result`            | Requirement 7.3                 | `const r = await createPipeline<Req, Res>([]).run(req, dest)`                                                                                                                               | `expectTypeOf(r).toEqualTypeOf<Res>()`                                                                                                                                               |
| `types-stage-mismatch`          | Requirement 7.4                 | a Stage `(p: Other, c, n) => …` and one returning `Other` in `createPipeline<Req, Res>`                                                                                                     | `@ts-expect-error` on each Stage entry                                                                                                                                               |
| `types-next-mismatch`           | Requirement 7.5                 | a Stage calling `next(42)` in a `Pipeline<Req, Res>`                                                                                                                                        | `@ts-expect-error` at the `next` call                                                                                                                                                |
| `types-run-mismatch`            | Requirement 7.6                 | `run(42, dest)`; `run(req, (p: Other) => res)`                                                                                                                                              | `@ts-expect-error` on each call                                                                                                                                                      |
| `types-token-mismatch`          | Requirement 7.7                 | `defineToken<StageFunction<Other, Res>>("X")` in `createPipeline<Req, Res>`                                                                                                                 | `@ts-expect-error` at the token entry                                                                                                                                                |
| `types-nested-mismatch`         | Requirement 7.8                 | a `Pipeline<Other, Res>` and a `Pipeline<Req, Other>` nested in `createPipeline<Req, Res>`                                                                                                  | `@ts-expect-error` at each nested entry                                                                                                                                              |
| `host-binds-stage-tokens`       | Requirement 8.2                 | a module with `definePipelineProvider(OUT, p)` plus a provider for `SIGN`; construct the Host; resolve `OUT`; run                                                                           | `SIGN`'s function invoked at its position                                                                                                                                            |
| `host-missing-stage-token`      | Requirement 8.3                 | the same module without a provider for `SIGN`                                                                                                                                               | Host construction rejects with an error whose identity field / message names `SignRequestStage`                                                                                      |
| `runs-without-host`             | Requirement 8.6                 | a Pipeline of functions and a nested Pipeline, run in a test importing only `@stackra/pipeline`                                                                                             | settles with the expected Result; no container module in `import.meta` graph                                                                                                         |
| `root-entry-loads-no-container` | Requirement 8.7                 | `vi.doMock("@stackra/container", () => { loaded = true; return {} })`, then `await import("../index")` and `../core/index`                                                                  | `loaded === false`; additionally, the built `dist/index.mjs` import graph contains no `@stackra/container` specifier                                                                 |
| `no-signal-never-fires`         | Requirement 10.6                | a Run with no `signal`; Stages record `ctx.signal.aborted` before and after awaiting timers                                                                                                 | every record is `false`; every Run gets a signal with `aborted === false`                                                                                                            |
| `adr-precondition`              | Requirement 11.1                | read `apps/academorix/docs/src/adr/`                                                                                                                                                                   | an accepted ADR exists naming `pipeline` in ADR-0007's list, `definePipelineProvider`'s family, the ADR-0039 D5 reading and the interception boundary; the test fails until it lands |
| `scripts-vocabulary`            | Requirement 11.2                | read `package.json`                                                                                                                                                                         | scripts are exactly the seven names                                                                                                                                                  |
| `runtime-deps-workspace-only`   | Requirement 11.3                | read `dependencies`, `peerDependencies`                                                                                                                                                     | every specifier starts `workspace:`                                                                                                                                                  |
| `dev-deps-catalog`              | Requirement 11.4                | read `devDependencies`                                                                                                                                                                      | every non-workspace specifier starts `catalog:`                                                                                                                                      |
| `tier-tag`                      | Requirement 11.5                | read `turbo.jsonc`                                                                                                                                                                          | `tags` deep-equals `["tier:lib"]`                                                                                                                                                    |
| `archetype-manifest`            | Requirement 11.6                | read `manifest.json`                                                                                                                                                                        | `archetype === "platform"`                                                                                                                                                           |
| `test-placement`                | Requirement 11.7                | walk `src/`                                                                                                                                                                                 | every `*.test.ts`/`*.test-d.ts` has a `__tests__` path segment                                                                                                                       |
| `no-product-literal`            | Requirement 11.8                | scan `src/**` (tests excluded) for `figentra`, `academorix` and brand URLs, case-insensitive; plus a fixture file containing one                                                            | clean tree passes; the fixture run reports a failure naming the fixture's path                                                                                                       |
| `no-foreign-di`                 | Requirement 11.9                | read all dependency fields                                                                                                                                                                  | no `@nestjs/*`, `awilix`, `inversify`, `tsyringe`, `typedi`; the only DI member is `@stackra/container`                                                                              |
| `verify-green`                  | Requirement 12.1                | CI `pnpm verify`                                                                                                                                                                            | the member's `format:check`, `lint`, `typecheck`, `test`, `build` pass                                                                                                               |
| `rejection-coverage-index`      | Requirement 12.2                | collect test titles; the list of rejection criteria 1.6, 1.7, 4.1, 4.2, 4.3, 4.4, 5.1, 5.3, 6.4, 6.5, 8.3, 8.4, 9.4, 10.2, 10.4                                                             | every id appears in at least one title                                                                                                                                               |
| `type-test-coverage-index`      | Requirement 12.3                | scan `*.test-d.ts` titles for 7.3–7.8                                                                                                                                                       | each id present                                                                                                                                                                      |
| `generated-case-floor`          | Requirement 12.4                | scan the property tests for 3.1, 3.2, 4.1, 4.2, 4.3, 5.2, 9.2                                                                                                                               | each is tagged in a `fc.assert` using `PROPERTY_RUNS` ≥ 100                                                                                                                          |
| `overhead-10-stages`            | Requirement 12.5                | 10 Stages `(p, c, n) => n(p)`, Destination `(p) => p`. Warm up 2,000 Runs. Then 10,000 samples each of `await run(1, d)` and `await d(1)`, alternated, timed with `process.hrtime.bigint()` | p95(pipeline) − p95(direct) ≤ 50 µs; the measured p95s are printed for trend                                                                                                         |
| `determinism-1000`              | Requirement 12.6                | one recording Pipeline, 1,000 Runs of one Passable: 500 sequential and 500 in 50 concurrent batches with random `setTimeout(0)` awaits                                                      | every Run's recorded sequence equals the first's                                                                                                                                     |
| `offline-no-credentials`        | Requirement 12.7                | the suite with `globalThis.fetch` and `net.connect` stubbed to throw and a scrubbed env                                                                                                     | the suite passes; the stubs record 0 calls                                                                                                                                           |
| `stage-limit-boundary`          | Requirement 1.7 (illustration)  | 256 flat Stages; 257 flat; 200 + a nested 57                                                                                                                                                | ok; `StageLimitError(257, 256)`; `StageLimitError(257, 256)`                                                                                                                         |
| `http-short-circuit`            | Requirement 2.7 (033 9.6 fit)   | a Stage returns a cached response without Next; the Destination is a spy                                                                                                                    | Result is the cached response; Destination calls = 0                                                                                                                                 |
| `connector-response-order`      | Requirement 3.1 (031 3.4 fit)   | response Pipeline `[defA, defB, conA, conB]`, each appending its name before Next; Destination is the identity                                                                              | order `defA, defB, conA, conB`                                                                                                                                                       |
| `double-next-single-send`       | Requirement 5.2 (033 9.3 fit)   | a Stage calls `next(req)` twice; the Destination counts sends                                                                                                                               | sends = 1; the second call rejects `MultipleNextError`                                                                                                                               |
| `cleanup-async-order`           | Requirement 6.3 (illustration)  | Cleanup resolves after 20 ms; record when the Run settles                                                                                                                                   | the Run settles after Cleanup's resolution                                                                                                                                           |
| `pre-aborted-run`               | Requirement 10.2 (illustration) | `AbortSignal.abort(reason)` with a unique object reason                                                                                                                                     | rejects `Object.is(reason)`; 0 Stages; Cleanup invoked once                                                                                                                          |
| `unresolved-before-abort`       | Requirement 8.4 (illustration)  | an unbound token and a pre-aborted signal                                                                                                                                                   | rejects `UnresolvedStageError`, not the abort reason                                                                                                                                 |

In total there are 34 example cases. Twenty-six are bound to Example criteria, and eight
illustrate Universal criteria with the specific numbers or consumer shapes they carry.

### Out of scope for automated testing

- **The p95 bound on the real CI runner is inherently noisy.** The case measures it every run
  and fails on breach. A breach that does not reproduce locally is triaged by `test-engineer`,
  not retried automatically (Open Question 9).
- **Foreign-next detection in a runtime without `AsyncLocalStorage`.** The browser and workerd
  are not in CI. The synchronous-window fallback is unit-tested by forcing the fallback
  tracker. Real-runtime coverage waits for a consumer in such a runtime (Open Question 2).

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Blocking?                                                                                                                                                                                                                              | Assumed for now                                                                                                                                                                                                                                                           | Resolved by                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| 1   | The ADR required by 11.1 must settle four things. (a) ADR-0007 placement: proposed **Wave 2 — runtime primitives**, heading 11 → 12, total 39 → 40 (35 backend). (b) Verb families: `definePipelineProvider` as a **DI verb** owned by `@stackra/pipeline`; `createPipeline`/`extendPipeline` as imported pure functions outside the `define*` families (ADR-0037 D2; the `create*` spelling matches `createSdk`, `createTestClock`, `createRegistry`). (c) The ADR-0039 D5 reading: D5 forbids fluent _configuration_ chains, and a runtime list is data a reader inspects via `pipeline.stages`. (d) The interception boundary: a Pipeline runs per call; interception wraps once per produced instance. Should the ADR also add an oxlint `no-restricted-imports` rule for `src/core/**` → `@stackra/container`? | **Resolved** by ADR-0052 (Accepted 2026-09-25, amended the same day to these verb names). ADR-0007 now lists `pipeline` in Wave 2; the Wave 2 heading and total were set with `console` and `connector` together (ADR-0051, ADR-0053). | As proposed in (a)–(d). The `adr-precondition` case fails until the ADR is accepted.                                                                                                                                                                                      | `architecture-guardian`: done                 |
| 2   | Criterion 9.4 across `await` boundaries needs async-context propagation. The design uses `AsyncLocalStorage` via `process.getBuiltinModule("node:async_hooks")` where present, and a synchronous-window fallback elsewhere. The fallback detects a foreign Next only when it is called before the calling Stage's first `await`. Is that acceptable for non-Node runtimes until TC39 `AsyncContext` ships?                                                                                                                                                                                                                                                                                                                                                                                                          | No                                                                                                                                                                                                                                     | Node 24 (`mise.toml`) is the only runtime any named consumer (connector, http, Encore services) runs on, so 9.4 is fully met there. The fallback is documented in the README.                                                                                             | `architecture-guardian`, `test-engineer`      |
| 3   | Host construction does not exist yet: `createRootResolver` (spec 003) and `defineApplication` (spec 004) are referenced but not implemented. When is it available?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **Yes**, for cases `host-binds-stage-tokens` and `host-missing-stage-token` only                                                                                                                                                       | Properties 17 and 18 are verified against the Provider Definition's structure and `useFactory` directly. The two Host cases are written and marked pending on specs 003/004. 8.3 relies on the container's documented `UnresolvedDependencyError`.                        | `delivery-orchestrator` (specs 003/004 order) |
| 4   | Requirements Assumption 11 says the container's existing scope validation stops a singleton Pipeline Provider injecting a request-scoped Stage Token. No such check exists in `packages/os/container/src`. Only `RequestScopeRequiredError` exists, for direct root resolution.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | No                                                                                                                                                                                                                                     | `PipelineProviderOptions.scope` is explicit, and the README states the rule. Enforcing it (a captive-dependency check) belongs to the container, not here.                                                                                                                | container owner / spec 003 author             |
| 5   | When a Run has both an unbound Stage Token (8.4) and a pre-fired signal (10.2), both criteria say "reject". Which wins?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | No                                                                                                                                                                                                                                     | `UnresolvedStageError` wins. It is a deterministic programming error that must not hide behind a cancellation (case `unresolved-before-abort`).                                                                                                                           | `spec-new` author (requirements amendment)    |
| 6   | Criteria 6.1/6.2 trigger Cleanup when "the outermost Stage settles". A Run rejected before any Stage (8.4, 10.2) has no settling Stage. Should Cleanup run?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | No                                                                                                                                                                                                                                     | Yes, once, per the Glossary's "invoked once after the Run has succeeded or failed". The alternative would leak whatever the caller acquired for the Run.                                                                                                                  | `spec-new` author                             |
| 7   | Late-next (5.3/5.4) is detected in the settlement reaction. A microtask an `async` Stage queued _before_ returning can call Next before the reaction runs and be treated as timely. Is that window acceptable for the payments path?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | No                                                                                                                                                                                                                                     | Yes. It requires a Stage to deliberately schedule Next and then return without awaiting it. Property 12 tests Next from timers, outside the window. Closing it would require wrapping every Stage return in a synchronous settle hook the language does not offer.        | `test-engineer`, spec 031 author              |
| 8   | 11.8 names the Workspace Quality Gate, but no workspace check scans source for product or brand literals (`PLATFORM_IMPORTS_PRODUCT` checks dependency names only). The core→container import rule is likewise only a member test.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | No                                                                                                                                                                                                                                     | Member tests `no-product-literal.test.ts` and `import-boundary.test.ts` run under `pnpm verify`'s `test` task, which is part of the gate. Proposed follow-ups: a `pnpm validate` literal scan over `packages/os/**/src`, and an `.oxlintrc.jsonc` override.                | `package-steward`                             |
| 9   | Is a timing assertion (12.5) acceptable inside the `test` task on a shared CI runner, or should it move to a dedicated, non-cached `bench` task?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | No                                                                                                                                                                                                                                     | It stays in `test`: 10,000 samples, warm-up, and a bound roughly 10× the expected overhead. A new task name would need `turbo.jsonc` cache and outputs decisions (`task-vocabulary.md`).                                                                                  | `test-engineer`                               |
| 10  | Spec 031's design pseudo-code runs request middleware and then `auth.apply` as separate steps, and spec 033's 9.4 origin check is not a Pipeline feature. Should both designs name the Destination explicitly?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No                                                                                                                                                                                                                                     | 031: the request Pipeline's Destination is authenticate plus transport, and the response Pipeline is declared `[definition…, connector…]` with an identity Destination. 033: the origin check is the first statement of its Destination. Both work unchanged on this API. | spec 031 and 033 authors                      |
