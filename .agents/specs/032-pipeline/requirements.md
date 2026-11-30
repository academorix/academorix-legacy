# Requirements Document

## Intake

**Problem:** Two members are about to need the same thing, and nothing here provides it: an
ordered chain of steps that wraps one operation. Spec 031's `@stackra/connector` runs request
and response middleware around each Exchange. The planned spec 033 `@stackra/http` runs
transport-level middleware. `logger` is next, with its `enrichers → formatters → reporters`
chain. Without a shared primitive, each member writes its own composition. Each would then get
the same three things subtly wrong in its own way:

- whether a typed error thrown inside a step reaches the caller intact;
- whether cleanup runs after an asynchronous failure;
- whether two concurrent calls share state.

The reference `@stackra/ts-pipeline` shows all three failures. Connector retry decisions for
payment calls branch on error kind, so a composition layer that rewraps errors breaks those
decisions without anyone noticing.

**Risk class:** standard. This is a new member with a published surface that other members
inherit, and it holds no money, credentials or personal data itself. It is not critical, but
two of its guarantees carry a critical consumer's safety. Spec 031's retry and error
classification depend on error identity (Requirement 4) and on the at-most-one-Next rule
(Requirement 5). The design gate should review those two requirements at critical weight.

**Lifecycle path:** full spec, both review gates. Every future middleware chain in the
workspace inherits this surface, and the design gate has to settle one open decision. That
decision is how a runtime composition primitive fits ADR-0039 Decision 5 and ADR-0037's verb
families. It should be settled once, before any consumer compiles against an accidental answer.

**Placement and build order (decided by the user, 2026-09-25):** a separate member,
`@stackra/pipeline`, at `packages/os/pipeline` (`tier:lib`, platform archetype). The build
order is 032 pipeline, then 033 http, then 031 connector. Stages are typed functions or
container-resolved providers identified by a typed Token. There is no NestJS and no
string-token pipe resolution.

**Numbering:** 032 is the next number after 031. It is outside the 014–029 range that
`apps/academorix/docs/src/plans/os-package-roadmap.mdx` reserves. Spec 031's `tasks.md` task 1 already
refers to this spec as 032.

## Discovery

**Current behaviour:** Nothing in this workspace composes middleware.

- `packages/os/` holds `application`, `cache`, `console`, `container`, `contracts`, `ir`,
  `metadata`, `registry`, `schema` and `testing`. A search of their TypeScript sources for
  `middleware` and `pipeline` finds nothing.
- The nearest mechanism is the container's interception (`packages/os/container/src/interception/`,
  spec 006). It wraps the methods of a resolved instance, which is a different job from
  threading a value through ordered steps.
- Spec 031's design already writes `runRequestMiddleware(connector.mw.request ++ def.mw.request, req)`
  and `runResponseMiddleware(def.mw.response ++ connector.mw.response, response)`. Its task 6.1
  types that middleware "as `@stackra/pipeline` stages", so the dependency is already
  committed.

**Finding about spec 031's criterion 3.4.** Criterion 3.4 requires response middleware to run
"Request Definition middleware, then Connector middleware, **each in declaration order**". An
onion's unwinding runs the after-Next halves in _reverse_ declaration order, so running both
groups as the after-Next halves of one onion would reverse the order inside each group. The
connector therefore needs two Pipelines: one for requests, and one for responses whose Stages
are declared in the order `[definition…, connector…]`. This spec satisfies 031's ordering
through Requirement 3's declaration order, not through the unwind.

The reference is at `/Users/akouta/Projects/old/!New Folder With Items/New Folder With Items/pipeline`.
That path is one level deeper than the one given in the request. It holds 980 lines, of which
`src/services/pipeline.service.ts` is 381. It provides:

- a Laravel-style `Pipeline` with `send`, `through`, `pipe`, `via`, `finally`, `then` and
  `thenReturn`, built as a `reduceRight` onion;
- four pipe kinds: function, string (container-resolved), object with a method name, and
  tuple `[pipe, ...params]`;
- a `PipelineHub` of named pipelines with a default;
- a Nest-shaped `PipelineModule.forRoot()` that exports the hub and a `PIPELINE_FACTORY`.

Its two test files each assert only `expect(true).toBe(true)`. Five defects, each read in
source:

1. **Typed errors are destroyed, and inconsistently.** `carry()` (lines 232–272) wraps every
   synchronously thrown non-`PipelineError` in `PipelineError('PIPE_EXECUTION_FAILED')`. Because
   the wrap is a synchronous `try`, a rejected promise from an `async` pipe passes through
   unwrapped. The same failure therefore reaches the caller as two different types, depending
   on whether the pipe was `async`. A destination that throws with zero pipes is not wrapped;
   with one or more pipes it is.
2. **`finally` is wrong for asynchronous work and for failure.** `then()` (lines 171–185) calls
   `finallyCallback` straight after `pipeline(this.passable)` returns. With an `async` pipe that
   return value is a pending promise, so the callback fires before the work completes. On a
   synchronous throw the callback line is never reached, so the callback does not run.
3. **Pipes are untyped.** String pipes resolve through `container.get(name)` (lines 317–350).
   `via(method)` selects a handler by a string method name (lines 140–143 and 362–380). Tuple
   parameters are `unknown[]`. `PipelineDefinition` and `PipelineHub.pipe()` are typed
   `unknown`.
4. **The fluent builder shares state between calls.** `passable`, `pipes`, `method` and
   `finallyCallback` are instance fields (lines 63–73) that `send`, `through`, `pipe`, `via` and
   `finally` mutate and return `this` (lines 101–157). Consider two callers using one instance.
   If caller A calls `send(x)`, then caller B calls `send(y)`, and then A calls `then()`, A's
   Run receives `y`.
5. **Nothing stops a pipe calling `next` twice.** Each call re-runs every downstream pipe and
   the destination.

**Repository topology:**

- **New member:** `packages/os/pipeline` (`@stackra/pipeline`, `tier:lib`, platform
  archetype).
- **Known consumers:** `packages/os/connector` (spec 031, not yet built),
  `packages/os/http` (spec 033, not yet written) and, later, `packages/os/logger` (roadmap spec
  014).
- **Container integration:** sits beside `packages/os/container`'s `defineProvider` family.

**Dependencies:**

- `@stackra/contracts`: present (`Token`, `defineToken`, `Scope`).
- `@stackra/container`: present (`defineValue`, `defineClass`, `defineFactory`,
  `defineProvider`). It is Awilix-backed; Awilix appears only as a dependency of the container
  member.
- `@stackra/application` (the Host, spec 004): present in part.
- Node 24 (`mise.toml`) provides `AbortSignal`, `AbortSignal.any` and `SuppressedError`.
- The catalog has `vitest` `^5.0.1` and `fast-check` `^4.10.2` for tests. No
  middleware or compose library is catalogued, and none is needed at runtime.
- `pnpm install` is currently broken by an uncommitted catalog change in another session. That
  does not affect this document, but it will affect scaffolding.

**Ownership:**

- `architecture-guardian`: the ADR that adds `pipeline` to ADR-0007, the verb families, and
  the ADR-0039 Decision 5 reading.
- `package-steward`: the member's shape and subpaths.
- `test-engineer`: the property and type-level tests, and the overhead benchmark.
- `dependency-steward`: any dev-only catalog use.
- The authors of specs 031 and 033: consumer fit.

**Constraints:**

- `apps/academorix/docs/src/adr/0007-os-package-family.md`, with Amendment 1: `pipeline` is not a listed
  member. Adding one amends the list, the wave heading and the total in the same edit.
- `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`:
  - Decision 1: a new verb names its family and owning member.
  - Decision 2: a pure function is imported, not registered.
  - Decision 3: the container is reached through a module, never directly.
- `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decision 5: no fluent
  extension chain for application configuration, because "options is data; a chain is code".
- `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md`: string-keyed
  lookup is replaced by typed keyed bindings (spec 013).
- `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md` (platform archetype),
  `0021-tier-dependency-direction.md` and `0034-test-file-placement.md`.
- `.agents/rules/versions.md`, `task-vocabulary.md`, `workspace-layout.md`.

**Sources:**

| Source                                                                                       | What it established                                                                                                                          |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `node tools/spec/spec-status.mjs --json`                                                     | Highest spec is 031; no spec uses the `pipeline` slug                                                                                        |
| `ls packages/os`; `grep -rln -i "middleware\|pipeline" packages/os --include='*.ts'`         | No pipeline member; no middleware composition in any `os` member                                                                             |
| `ls packages/os/container/src/interception`                                                  | Interception wraps a resolved instance (Wrap Function, Wrap Chain), not a value chain                                                        |
| `packages/os/container/src/index.ts`, `packages/os/container/package.json`                   | Exported DI verbs; container's only npm runtime dependency is `awilix`                                                                       |
| `.agents/specs/031-connector-sdk/requirements.md` Requirement 3                              | Request middleware order Connector → Request Definition; response middleware order Request Definition → Connector, each in declaration order |
| `.agents/specs/031-connector-sdk/design.md` "Send pipeline" (lines 25–35, 533–580)           | Middleware lists are concatenated and run linearly around the transport; typed errors drive retry                                            |
| `.agents/specs/031-connector-sdk/tasks.md` task 1.1, 6.1                                     | Connector depends on `@stackra/pipeline` and builds after specs 032 and 033                                                                  |
| reference `src/services/pipeline.service.ts` lines 63–73, 101–157, 171–185, 232–272, 317–380 | Defects 1–5 above                                                                                                                            |
| reference `src/services/pipeline-hub.service.ts` lines 45–162                                | Hub: string-named registry, default fallback, `unknown`-typed `pipe()`                                                                       |
| reference `src/pipeline.module.ts`, `src/constants/pipeline.constant.ts`, `package.json`     | Nest-shaped `forRoot()`; `PIPELINE_FACTORY` symbol; peer deps on `@nestjs/*` and `@stackra/ts-container`                                     |
| reference `__tests__/unit/example.test.ts`, `__tests__/feature/example.test.ts`              | No behavioural tests                                                                                                                         |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` lines 43–120, 170–205                          | `pipeline` absent; the amendment rule for adding a member                                                                                    |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` lines 84–158                       | Verb families; provider-versus-import test; container reached through modules                                                                |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decision 5                  | The anti-builder rule and the reason for it                                                                                                  |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx` lines 192–195                                   | `logger` adds `enrichers → formatters → reporters`; `http` adds `parsers → interceptors → middleware`                                        |
| `.agents/specs/004-application-split/requirements.md` Glossary                               | Definitions of Host, Export Set, Workspace Quality Gate                                                                                      |
| `pnpm-workspace.yaml`, `mise.toml`                                                           | `vitest` and `fast-check` catalogued; Node 24                                                                                                |

## Introduction

This spec defines `@stackra/pipeline`, the workspace's one way to wrap an operation in ordered
middleware. A Pipeline Author declares an ordered list of Stages once. A Pipeline Caller then
runs the Pipeline many times, each time with a Passable and a Destination. Each Stage may act
before and after the rest of the chain. A Stage may also short-circuit the chain or hand a
replacement Passable onward. The Run's Result is whatever the outermost Stage returns.

The member is async-first. It passes every error a Stage or Destination raises to the caller
as the identical value. It runs cleanup once, after the Run has actually finished. It keeps
concurrent Runs from sharing state, and it rejects a Stage that calls Next twice. A Stage is a
plain typed function, a Pipeline, or a Stage Token whose implementation is injected from the
container. A Stage Token is for Stages that reach outside the process or must be substitutable
in tests, following ADR-0037 Decision 2.

The reference's fluent `send().through().then()` builder is not carried forward. A Pipeline is
declared once from an ordered list, and running it never changes it. This follows ADR-0039
Decision 5's reason (a list is data a reader can inspect) and fixes the reference's
shared-state defect.

**Users:**

- Pipeline Author: a developer declaring a Pipeline inside a platform member, such as the
  Connector Package or the HTTP Package.
- Stage Author: a developer writing one Stage, which may be a Stage Function or an injectable
  Stage provider.
- Pipeline Caller: code that runs a declared Pipeline with a Passable and a Destination.
- Reviewer: the reviewer checking the member against this repository's gates.

**Business outcome:** The connector, http and logger members share one audited composition
primitive instead of three hand-written ones. A typed error raised inside middleware reaches
the code that branches on it, and adding a middleware chain to a member becomes a declaration
rather than a new place for errors to be rewrapped or state to leak between requests.

**In scope:**

- declaring a Pipeline from ordered Stages, and deriving an extended Pipeline;
- onion execution: before and after Next, short-circuit, and replacing the Passable;
- the Destination;
- deterministic ordering;
- composing a Pipeline as a Stage of another Pipeline;
- error propagation by identity;
- the at-most-one-Next rule;
- Cleanup;
- async-first execution with typed Passable and Result;
- Stages resolved from the container by Stage Token;
- per-Run isolation;
- cancellation through a Cancellation Signal in the Run Context;
- the Stage Limit;
- the member's admission to the workspace;
- verification and overhead bounds.

**Out of scope:**

- **Nest module, `forRoot()` and decorators (`@IInjectable`, `@Inject`, `@Optional`):**
  this repository has no Nest layer. Container integration goes through the Container
  Package's own provider verbs (ADR-0037 Decision 3).
- **String pipes resolved by name:** the reference's defect 3. ADR-0038 replaced string-keyed
  lookup with typed keyed bindings, and a Stage Token carries its type.
- **`via(methodName)` handler selection:** a method chosen by string cannot be type-checked. A
  Stage provider exposes one typed Stage.
- **Tuple parameters `[pipe, ...params]`:** positional `unknown[]` parameters are untyped. A
  parameterised Stage is built by a function that closes over its parameters, or configured
  through its own provider.
- **`PipelineHub`, named pipelines and a default pipeline:** a string-named registry repeats
  what the container's typed Tokens and keyed bindings (spec 013) already provide. No named
  consumer needs a default fallback. A named Pipeline is a Pipeline Provider under its own
  Token.
- **`PIPELINE_FACTORY`:** constructing a Pipeline from Stage Functions is pure composition, so
  under ADR-0037 Decision 2 it is imported, not registered.
- **A mutable fluent builder:** the reference's defect 4, and the second configuration mechanism
  ADR-0039 Decision 5 rejects.
- **Stages that change the Passable's type between steps (A → B → C):** no named consumer
  needs one. `logger`'s `enrichers → formatters → reporters` can be separate Pipelines or a
  Destination. Revisit when spec 014 is written.
- **Retry, timeouts, parallel fan-out and rate limiting inside the pipeline:** these are the
  consumers' policies. Spec 031 owns retry, and `rate-limit` is a separate ADR-0007 member.
- **Method interception on resolved instances:** the container's interception (spec 006)
  already does this.
- **Per-Stage tracing spans and metrics:** these belong to `logger` and `metrics` (roadmap
  spec 014).
- **A synchronous Run:** no named consumer needs one, and a second calling convention doubles
  the error and Cleanup rules.

**Measurable success:**

- Spec 031 builds its request and response middleware chains on this member and writes no
  composition code of its own. Its tasks 6.1 and 6.4 depend on this member, and the chains
  satisfy 031's criteria 3.2 and 3.4 through this spec's criterion 3.1.
- An error of any type thrown by any Stage, synchronously or asynchronously, or by the
  Destination, reaches the Pipeline Caller as the identical value (criteria 4.1–4.3, proved by
  generated-input tests under criterion 12.4).
- A 10-Stage Pipeline adds at most 50 µs at the 95th percentile (criterion 12.5).

## Glossary

| Term                                                     | Definition                                                                                                                                                     |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pipeline Package                                         | The workspace member `packages/os/pipeline`, published as `@stackra/pipeline`.                                                                                 |
| Container Package                                        | The workspace member `packages/os/container` (`@stackra/container`), which owns provider definitions.                                                          |
| Connector Package                                        | `@stackra/connector`, spec 031. A consumer.                                                                                                                    |
| HTTP Package                                             | `@stackra/http`, spec 033. A consumer.                                                                                                                         |
| Pipeline                                                 | An immutable, ordered list of Stages, declared once and run many times.                                                                                        |
| Outer Pipeline                                           | A Pipeline that has another Pipeline among its Stages.                                                                                                         |
| Stage                                                    | One step of a Pipeline. A Stage is a Stage Function, a Stage Token or a Pipeline.                                                                              |
| Stage Function                                           | A function that receives the Passable, the Run Context and Next, and returns a Result or a promise of a Result.                                                |
| Stage Token                                              | A typed container Token whose provider supplies a Stage Function.                                                                                              |
| Stage Label                                              | An optional human-readable name declared for a Stage and used in Pipeline Errors.                                                                              |
| Stage Position                                           | The zero-based index of a Stage within its Pipeline. For a Stage inside a nested Pipeline, it is the dot-joined path of indices, such as `2.0`.                |
| Stage Count                                              | The number of Stage Functions and Stage Tokens in a Pipeline, including those inside nested Pipelines.                                                         |
| Stage Limit                                              | 256, the largest Stage Count a Pipeline may have.                                                                                                              |
| Pipeline Provider                                        | A provider definition that produces a runnable Pipeline whose Stage Tokens have been replaced by their injected Stage Functions.                               |
| Passable                                                 | The value a Run threads through the Stages to the Destination.                                                                                                 |
| Result                                                   | The value a Destination produces and each Stage returns.                                                                                                       |
| Destination                                              | The function a Run supplies as the innermost step. It receives the Passable from the last Stage and produces the Result.                                       |
| Next                                                     | The function a Stage calls to continue the Run with a Passable, obtaining the Result of the rest of the chain.                                                 |
| Short-circuit                                            | A Stage returning a Result without calling Next.                                                                                                               |
| Run                                                      | One execution of a Pipeline with one Passable and one Destination, producing one Result or one failure.                                                        |
| Run Context                                              | The per-Run value given to each Stage alongside the Passable. It carries the Cancellation Signal.                                                              |
| Cancellation Signal                                      | A standard abort signal supplied for a Run by the Pipeline Caller.                                                                                             |
| Cleanup                                                  | A function supplied for a Run that is invoked once after the Run has succeeded or failed.                                                                      |
| Diagnostic Callback                                      | A caller-supplied function that receives failures the Pipeline Package cannot report through the Run's own outcome (ADR-0039 Decision 6's diagnostic channel). |
| Pipeline Error                                           | The base of each error that the Pipeline Package itself raises, distinguishable by kind from values thrown by Stages or the Destination.                       |
| Identical                                                | The same value by reference (`Object.is`), not a copy, wrapper or re-thrown clone.                                                                             |
| Host                                                     | As in spec 004: the running runtime constructed from an Application Definition.                                                                                |
| Type Checker                                             | The TypeScript compiler run by the `typecheck` task.                                                                                                           |
| Workspace Quality Gate                                   | As in spec 004.                                                                                                                                                |
| Pipeline Author, Stage Author, Pipeline Caller, Reviewer | As in the Introduction.                                                                                                                                        |

## Requirements

### Requirement 1: Declaring a Pipeline

**User Story:** As a Pipeline Author, I want to declare the order of my middleware once as a list, so that the chain a request passes through can be read from one place and cannot change underneath a running call.

#### Acceptance Criteria

1. THE Pipeline Package SHALL produce a Pipeline from an ordered list of Stages.
2. THE Pipeline Package SHALL accept a Stage Function, a Stage Token or a Pipeline as each Stage.
3. WHEN a Pipeline Author changes the list passed to a declaration after the declaration returns, THE Pipeline Package SHALL keep the Pipeline's Stages in the order held at declaration.
4. WHEN a Pipeline Author extends a Pipeline with further Stages, THE Pipeline Package SHALL produce a new Pipeline whose Stages are the original Stages followed by the further Stages.
5. WHEN a Pipeline Author extends a Pipeline, THE Pipeline Package SHALL leave the original Pipeline's Stages unchanged.
6. IF a declared Stage is not a Stage Function, a Stage Token or a Pipeline, THEN THE Pipeline Package SHALL reject the declaration with an invalid-stage Pipeline Error naming the Stage Position.
7. IF a Pipeline's Stage Count exceeds the Stage Limit, THEN THE Pipeline Package SHALL reject the declaration with a stage-limit Pipeline Error naming the Stage Count and the Stage Limit.
8. WHERE a Stage declares a Stage Label, THE Pipeline Package SHALL identify the Stage by the Stage Label in each Pipeline Error concerning the Stage.
9. WHEN a Stage declares no Stage Label, THE Pipeline Package SHALL identify the Stage by the Stage Position in each Pipeline Error concerning the Stage.

### Requirement 2: Onion execution

**User Story:** As a Stage Author, I want my Stage to act before and after the rest of the chain, to stop the chain, or to hand on a different value, so that one Stage can express guarding, transforming and wrapping.

#### Acceptance Criteria

1. WHEN a Run starts, THE Pipeline Package SHALL invoke the first Stage with the Run's Passable, the Run Context and Next.
2. WHEN a Stage calls Next with a Passable, THE Pipeline Package SHALL invoke the following Stage with the Passable given to Next.
3. WHEN the last Stage calls Next with a Passable, THE Pipeline Package SHALL invoke the Destination with the Passable given to Next.
4. WHEN a Run's Pipeline has zero Stages, THE Pipeline Package SHALL invoke the Destination with the Run's Passable.
5. WHEN the following Stage or the Destination produces a Result, THE Pipeline Package SHALL settle the calling Stage's Next call with that Result.
6. WHEN the first Stage returns a Result, THE Pipeline Package SHALL settle the Run with the Result the first Stage returned.
7. WHEN a Stage Short-circuits, THE Pipeline Package SHALL invoke 0 later Stages and 0 Destinations for that Run.
8. WHEN a Stage returns a Result different from the Result its Next call settled with, THE Pipeline Package SHALL pass the Stage's returned Result to the preceding Stage.

### Requirement 3: Deterministic ordering and composition

**User Story:** As a Pipeline Author, I want the order of Stages to follow from the declaration alone, including for nested Pipelines, so that I can predict the exact sequence without running it.

#### Acceptance Criteria

1. THE Pipeline Package SHALL invoke the Stages of a Run in declaration order.
2. THE Pipeline Package SHALL resume the Stages of a Run after their Next calls settle in reverse declaration order.
3. WHEN a Run reaches a Stage that is a Pipeline, THE Pipeline Package SHALL invoke the nested Pipeline's Stages in declaration order at that Stage Position of the Outer Pipeline.
4. WHEN the last Stage of a nested Pipeline calls Next, THE Pipeline Package SHALL continue the Run with the Outer Pipeline's following Stage.
5. WHEN the last Stage of a nested Pipeline that is itself the last Stage of the Outer Pipeline calls Next, THE Pipeline Package SHALL invoke the Run's Destination.
6. THE Pipeline Package SHALL count the Stages of a nested Pipeline toward the Stage Count of the Outer Pipeline.

### Requirement 4: Errors propagate unchanged

**User Story:** As a Pipeline Caller, I want an error thrown anywhere in the chain to reach me as the same value, so that I can branch on its type and fields, and a connector's retry decision sees the error its middleware raised.

#### Acceptance Criteria

1. IF a Stage throws a value synchronously, THEN THE Pipeline Package SHALL reject the Run with the Identical value.
2. IF a promise returned by a Stage rejects, THEN THE Pipeline Package SHALL reject the Run with the Identical rejection reason.
3. IF the Destination throws a value or returns a promise that rejects, THEN THE Pipeline Package SHALL reject the preceding Stage's Next call with the Identical value.
4. IF a thrown value is not an instance of `Error`, THEN THE Pipeline Package SHALL reject the Run with the Identical value.
5. WHEN a Stage catches the rejection of the Stage's Next call and returns a Result, THE Pipeline Package SHALL settle the Run as though no rejection occurred at that Stage.
6. THE Pipeline Package SHALL leave the fields, message and prototype of a value thrown by a Stage or the Destination unmodified.
7. THE Pipeline Package SHALL raise each error originating in the Pipeline Package as a Pipeline Error whose kind is readable as a separate field.

### Requirement 5: Next is called at most once per Stage

**User Story:** As a Pipeline Author, I want a Stage that calls Next twice to be stopped, so that a buggy Stage cannot send one request to the provider twice.

#### Acceptance Criteria

1. IF a Stage calls Next a second time within one Run, THEN THE Pipeline Package SHALL reject the second call with a multiple-next Pipeline Error identifying the Stage.
2. IF a Stage calls Next a second time within one Run, THEN THE Pipeline Package SHALL invoke the following Stage or the Destination 0 additional times.
3. IF a Stage calls Next after the promise the Stage returned has settled, THEN THE Pipeline Package SHALL reject the call with a late-next Pipeline Error identifying the Stage.
4. IF a Stage calls Next after the promise the Stage returned has settled, THEN THE Pipeline Package SHALL invoke the following Stage or the Destination 0 times for that call.

### Requirement 6: Cleanup

**User Story:** As a Pipeline Caller, I want cleanup that runs once, after the work has actually finished or failed, so that resources are released neither too early nor never.

#### Acceptance Criteria

1. WHERE a Run is given a Cleanup, WHEN the Run's outermost Stage settles with a Result, THE Pipeline Package SHALL invoke the Cleanup 1 time.
2. WHERE a Run is given a Cleanup, WHEN the Run's outermost Stage settles with a rejection, THE Pipeline Package SHALL invoke the Cleanup 1 time.
3. WHERE a Run is given a Cleanup, THE Pipeline Package SHALL settle the Run after the Cleanup, including a Cleanup's returned promise, has settled.
4. WHERE a Run is given a Cleanup, IF the Cleanup fails after the Run's Stages produced a Result, THEN THE Pipeline Package SHALL reject the Run with the Identical Cleanup failure.
5. WHERE a Run is given a Cleanup, IF the Cleanup fails after the Run's Stages produced a rejection, THEN THE Pipeline Package SHALL reject the Run with the Identical original rejection reason.
6. WHERE a Diagnostic Callback is supplied, IF the Cleanup fails after the Run's Stages produced a rejection, THEN THE Pipeline Package SHALL deliver the Cleanup failure to the Diagnostic Callback.

### Requirement 7: Async-first execution and types

**User Story:** As a Pipeline Author, I want every Run to be awaitable and every Stage checked against the Pipeline's value types, so that a mismatched Stage is a compile error rather than a runtime surprise.

#### Acceptance Criteria

1. THE Pipeline Package SHALL return a promise of the Result from each Run.
2. THE Pipeline Package SHALL accept a Stage Function or a Destination that returns a Result directly or a promise of a Result.
3. WHEN a Pipeline Caller awaits a Run, THE Type Checker SHALL type the settled value as the Pipeline's Result type.
4. IF a Stage's Passable type or Result type is not assignable to the Pipeline's, THEN THE Type Checker SHALL report an error at the Stage.
5. IF a Stage calls Next with a value not assignable to the Pipeline's Passable type, THEN THE Type Checker SHALL report an error.
6. IF a Pipeline Caller runs a Pipeline with a Passable or a Destination not assignable to the Pipeline's types, THEN THE Type Checker SHALL report an error.
7. IF a Stage Token's Stage type is not assignable to the Pipeline's Stage type, THEN THE Type Checker SHALL report an error at the Stage Token.
8. IF a nested Pipeline's Passable type or Result type differs from the Outer Pipeline's, THEN THE Type Checker SHALL report an error at the nested Pipeline.

### Requirement 8: Stages from the container

**User Story:** As a Stage Author whose Stage calls something outside the process, I want the Stage injected from the container by a typed Token, so that a test can substitute it and the Stage receives its own dependencies.

#### Acceptance Criteria

1. THE Pipeline Package SHALL produce a Pipeline Provider from a Pipeline that contains Stage Tokens.
2. WHEN a Host containing a Pipeline Provider is constructed, THE Pipeline Package SHALL obtain each Stage Token's Stage Function through the Pipeline Provider's injected dependencies.
3. IF a Stage Token has no provider visible to the module that registers the Pipeline Provider, THEN THE Pipeline Package SHALL fail Host construction with an error naming the Stage Token.
4. IF a Pipeline Caller runs a Pipeline that contains a Stage Token without obtaining the Pipeline from a Pipeline Provider, THEN THE Pipeline Package SHALL reject the Run with an unresolved-stage Pipeline Error naming the Stage Token before invoking any Stage.
5. WHEN a test replaces a Stage Token's provider, THE Pipeline Package SHALL invoke the replacement Stage Function at the Stage Token's Stage Position.
6. THE Pipeline Package SHALL run a Pipeline whose Stages are Stage Functions and Pipelines without a Host.
7. WHEN a module imports only the Pipeline Package's surface for Stage Functions and Pipelines, THE Pipeline Package SHALL load 0 modules of the Container Package.

### Requirement 9: Per-Run isolation

**User Story:** As a Pipeline Caller serving concurrent requests, I want each Run independent, so that one request's value cannot appear in another's.

#### Acceptance Criteria

1. WHILE two or more Runs of one Pipeline are in progress, THE Pipeline Package SHALL give each Run its own Passable, Run Context and Next state.
2. WHEN Runs of one Pipeline with deterministic Stages interleave, THE Pipeline Package SHALL settle each Run with the Result a sequential Run of the same Passable produces.
3. WHEN a Run completes, THE Pipeline Package SHALL leave the Pipeline's Stages and Stage order as declared.
4. IF a Stage of one Run calls a Next obtained from a different Run, THEN THE Pipeline Package SHALL reject the call with a foreign-next Pipeline Error identifying the Stage.

### Requirement 10: Cancellation

**User Story:** As a Pipeline Caller, I want to cancel a Run and have the Stages see it, so that a disconnected client stops the chain instead of letting it run to the Destination.

#### Acceptance Criteria

1. WHERE a Run is given a Cancellation Signal, THE Pipeline Package SHALL expose the Cancellation Signal to each Stage through the Run Context.
2. WHERE a Run is given a Cancellation Signal, IF the Cancellation Signal has fired before the Run starts, THEN THE Pipeline Package SHALL reject the Run with the Identical abort reason.
3. WHERE a Run is given a Cancellation Signal, IF the Cancellation Signal has fired before the Run starts, THEN THE Pipeline Package SHALL invoke 0 Stages and 0 Destinations for that Run.
4. WHERE a Run is given a Cancellation Signal, IF a Stage calls Next after the Cancellation Signal has fired, THEN THE Pipeline Package SHALL reject the Next call with the Identical abort reason.
5. WHERE a Run is given a Cancellation Signal, IF a Stage calls Next after the Cancellation Signal has fired, THEN THE Pipeline Package SHALL invoke 0 further Stages and 0 Destinations for that Run.
6. WHEN a Run is given no Cancellation Signal, THE Pipeline Package SHALL expose to each Stage through the Run Context a signal that does not fire during the Run.

### Requirement 11: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want the pipeline member authorised, shaped and checked like every other `os` member, so that no exception is written for it.

#### Acceptance Criteria

1. THE Pipeline Package SHALL publish its declaration surface only after an accepted ADR in `apps/academorix/docs/src/adr/` does four things. It adds `pipeline` to ADR-0007's member list, amending that wave's heading and the total in the same edit. It names each exported `define*` verb's ADR-0037 family and owning member. It records why declaring a Pipeline from an ordered list is consistent with ADR-0039 Decision 5. It records the boundary between the Pipeline Package and the Container Package's interception: a Pipeline carries a Passable through Stages on every call, while interception wraps a resolved provider once at construction, so that per-call chains are built only as Pipelines and cross-cutting service wrappers only as interceptors.
2. THE Pipeline Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean`.
3. THE Pipeline Package SHALL declare runtime dependencies on workspace members only.
4. THE Pipeline Package SHALL reference each external development dependency through a catalog entry declared in `pnpm-workspace.yaml`.
5. THE Pipeline Package SHALL declare the library tier tag in its Turborepo member configuration.
6. THE Pipeline Package SHALL declare the platform archetype in its member manifest.
7. THE Pipeline Package SHALL place each test file in a `__tests__` directory inside the folder holding the code that test exercises.
8. IF a source file of the Pipeline Package contains a product name or a brand literal, THEN THE Workspace Quality Gate SHALL report a failure naming the file.
9. THE Pipeline Package SHALL declare a runtime dependency on no dependency-injection framework other than the Container Package.

## Non-Functional Requirements

### Requirement 12: Verification, determinism and cost

**User Story:** As a Reviewer, I want the ordering, identity and isolation guarantees proved over generated inputs and the per-Stage cost bounded, so that the connector's 2 ms budget and error handling rest on something checked.

#### Acceptance Criteria

1. WHEN the repository's `verify` command runs, THE Workspace Quality Gate SHALL report the Pipeline Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Pipeline Package SHALL carry, for each rejection criterion in Requirements 1 through 10, at least one test asserting the stated rejection.
3. THE Pipeline Package SHALL carry, for each criterion naming the Type Checker, at least one type-level test.
4. THE Pipeline Package SHALL carry generated-input tests for criteria 3.1, 3.2, 4.1, 4.2, 4.3, 5.2 and 9.2, each run over at least 100 generated cases.
5. WHEN a Pipeline of 10 Stage Functions, each calling Next once and returning Next's Result, runs with a Destination that returns immediately, THE Pipeline Package SHALL add at most 50 µs per Run over a direct Destination call at the 95th percentile on the CI runner.
6. WHEN one Pipeline of deterministic Stages is run 1,000 times with one Passable, including interleaved Runs, THE Pipeline Package SHALL record an identical Stage invocation sequence for each Run.
7. WHEN the Pipeline Package's test suite runs, THE Pipeline Package SHALL complete the suite with outbound network access disabled and no credential value present in the environment.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **Risk class is standard, as proposed.** Requirements 4 and 5 are critical for spec 031's
   payments path, so the design review should weigh them as critical. Say so if you want the
   whole spec reclassified.
2. **The Destination is supplied per Run, not at declaration.** This is what lets a Pipeline
   be a Stage of another Pipeline (Requirement 3): the nested Pipeline's "destination" is the
   outer chain's continuation. It also matches the connector, whose Destination is the
   transport call for each Attempt. A consumer wanting a fixed Destination wraps the Run in a
   function.
3. **One Passable type and one Result type per Pipeline.** Type-changing chains are out of
   scope until `logger` (spec 014) needs one.
4. **Spec 031's response-middleware order (its 3.4) is met by a second Pipeline declared in
   `[definition…, connector…]` order, not by onion unwinding.** Unwinding would reverse the
   order inside each group (see the Discovery finding). The connector's design may need a note
   saying so.
5. **Cleanup is supplied per Run.** A Pipeline-wide cleanup is an outermost Stage wrapping
   Next in `try`/`finally`, so a second declaration-level mechanism is not added.
6. **When Cleanup fails after a failed Run, the original error wins (6.5), and the Cleanup
   failure goes to the Diagnostic Callback (6.6).** Without a callback it is lost. The
   alternative is a combined error carrying both, which would break Requirement 4's identity
   guarantee in exactly the double-fault case. Choose the combined error if losing the Cleanup
   failure is worse for you.
7. **A Stage may call Next zero times (Short-circuit) or once.** A second call rejects, and so
   does a call made after the Stage has settled. The first call's outcome is unaffected.
8. **The hub is out of scope.** A named Pipeline is a Pipeline Provider under its own typed
   Token. Say so if a consumer needs runtime lookup by name.
9. **Verb naming and families are the ADR's (11.1).** A Stage-Function-only Pipeline is pure
   composition, so under ADR-0037 Decision 2 it is imported. Its constructor may not warrant a
   `define*` name at all. The Pipeline Provider is a DI verb. ADR-0039 Decision 5 is read as
   forbidding fluent _configuration chains_, not runtime composition. The list-based
   declaration satisfies its "data, not code" reason for the Stage order, though each Stage
   Function is still code. `architecture-guardian` confirms or rejects this reading in the
   ADR.
10. **The numbers are:**
    - a Stage Limit of 256;
    - 50 µs per Run for 10 Stages (about 5 µs per Stage) at p95;
    - 100 generated cases per property;
    - 1,000 determinism Runs.

    The overhead bound is set well under spec 031's 2 ms Send budget. Correct any of these.

11. **Stage scope:** a Pipeline Provider that injects a request-scoped Stage Token must itself
    be request-scoped. This spec assumes the Container Package's existing scope validation
    enforces that, and does not restate it. Design should confirm.
12. **The reference path in the request was one level shallow.** The package is at
    `…/!New Folder With Items/New Folder With Items/pipeline`.
13. **Spec 033 (`@stackra/http`) does not exist yet.** Its transport middleware is assumed to
    fit Requirements 2–5 unchanged. If http's `parsers → interceptors → middleware` needs
    typed stage kinds, that is http's spec, built on this one.

## Amendments

### Amendment 1 — naming, scope and review weight (2026-09-25)

**Decided by:** the user ("fix all and apply all recommendations"), after the discussion
recorded in the session.

- **One member, named `pipeline`.** "Middleware" is the role a consumer gives a Stage (HTTP
  middleware in spec 033, request/response middleware in spec 031), not a second member. No
  `@stackra/middleware` is created. The spec directory is renamed from `032-middleware-pipeline`
  to `032-pipeline` to match; references in specs 031 and 033 are updated.
- **Server-side request middleware stays Encore's.** ADR-0033 makes Encore's gateway the only
  gateway. A Pipeline is not used to build a second request-middleware layer in front of or
  inside Encore endpoints.
- **Criterion 11.1 states the interception rule concretely.** The text was clarified; its
  meaning and number are unchanged.
- **Requirements 4 and 5 are reviewed at critical weight** at the design gate, as the Intake
  already recommends. Spec 031's payments path depends on error identity and on at most one
  call to Next.
- **Known future consumers**, recorded so the design does not close them off:
  - ADR-0027 command and query handling (validation, authorization, transactions, audit);
  - `queue` job middleware (roadmap spec 016);
  - `events` subscriber middleware (spec 019);
  - `capabilities`/`tools` authorization and budgets (spec 025);
  - `logger`'s type-changing chain (spec 014, still out of scope here).

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Active voice                | The system is the subject and it acts.                                                                                                                                                           |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient".                                                                                                                  |
| No pronouns                 | Repeat the noun.                                                                                                                                                                                 |
| Consistent terminology      | One name per concept, matching the Glossary.                                                                                                                                                     |
| Explicit conditions         | Triggers and states are stated, never implied.                                                                                                                                                   |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                                                                                                                                   |
| One thought per requirement | No compound behaviour behind a single number.                                                                                                                                                    |
| No escape clauses           | No "where possible", "if feasible", "as appropriate".                                                                                                                                            |
| No absolutes                | No "never", "always", "all", "100%".                                                                                                                                                             |
| Solution-free               | What the system does, not the class or library that does it. `Error`, abort signals and `Object.is` identity are platform contracts the criteria are stated against, not implementation choices. |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                                                                                                                                                |
