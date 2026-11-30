# Requirements Document

## Intake

**Problem:** A cross-cutting concern — logging, tracing, metrics, a tenancy assertion —
has nowhere to attach to a resolved dependency. The only way to add one today is to edit
each provider that needs it, which spreads the same concern across every package and makes
removing it a migration. Neither the dependency-injection vocabulary this repository has
built nor the engine chosen to sit behind it offers a way to wrap a produced instance.

**Risk class:** critical — three reasons, each sufficient on its own. (a) A wrap sits
between a produced instance and each consumer of that instance, so every argument and
return value of an intercepted dependency passes through it; credentials and personal data
are therefore on the interception path by construction, and the repository's secrets rule
forbids a value of that kind reaching a log. (b) A wrapping defect on a request-lifetime
dependency shares one instance across two request scopes, which is a cross-request data
leak rather than a functional bug — the consolidation plan's own appendix names
request-scope isolation as a tenancy-security property. (c) The interception surface is a
published contract of a platform-tier member, so its shape is externally visible and
becomes a breaking change for each consumer once a second package compiles against it.

**Lifecycle path:** full spec, both review gates. The port-versus-capability placement
decision and the ordering semantics are exactly the class of decision the design gate
exists to settle before code encodes an accidental answer, and the sequencing constraint
below has a one-way door in it: once a consumer holds a reference to an unwrapped
instance, wrapping that dependency later cannot reach the reference already held.

## Discovery

**Current behaviour:** Nothing in this repository intercepts, wraps or decorates a
resolved dependency, and nothing resolves a dependency at all. `packages/os/` holds three
members — `contracts`, `metadata`, `testing` — and no container. A container package
existed for eight minutes: commit `8646ab6` added `packages/os/container` parked pending
its dependency closure, and commit `c654b95` removed it along with `support` in a change
deleting 190 files; both commits are ancestors of `HEAD`. No file in the working tree
mentions DI interception: the only matches for "interceptor" are an unrelated Angular
guidance CSV under `.agents/skills/`, the consolidation plan, and ADR-0009's follow-up
list. The only paths ever added to this repository's history carrying "interception" are
Next.js build manifests belonging to apps that are not present here.

What does exist is the vocabulary interception must fit into. `@stackra/contracts`
declares `IContainerResolver` with three resolution operations — `get`, `resolve` and
`find`, the third asynchronous — plus `Scope` with the load-bearing numeric values
`DEFAULT = 0`, `TRANSIENT = 1`, `REQUEST = 2`, the five lifecycle hook interfaces, the
five provider descriptor forms unioned as `Provider<T>`, and `defineToken`, which
validates a non-empty description and returns a `Token` whose identity is that string.
`@stackra/contracts` declares types and that one factory; it resolves nothing, and no
member implements `IContainerResolver`. Awilix, the engine ADR-0009 selected, is absent
from `pnpm-workspace.yaml`, from every member manifest and from the lockfile — it appears
only in prose.

**Repository topology:** The capability lands in the platform-primitives tier,
`packages/os/*`, scope `@stackra/*`, tier tag `tier:lib` — the same root and tag
`packages/os/contracts` already carries in its own `turbo.jsonc`. Which member holds the
interception surface is a placement question this document does not answer: ADR-0007 gives
`container` "DI abstraction, `defineProvider`; Awilix behind an adapter" and `application`
"module graph, composition, bootstrap", and an interceptor attached at a module or
application declaration touches both rows. The ambiguity is recorded here; the decision
belongs to design and to the architecture reviewer.

**Dependencies:** Two specs that do not yet exist, plus one member that does.
`002-definition-primitives` supplies the definition factories and the boundary between the
serializable half of a definition and its implementation half;
`003-container-runtime` supplies registration, resolution, scopes and disposal — the
machinery an interceptor wraps. `@stackra/contracts@0.0.0` (`packages/os/contracts`,
private, no runtime dependencies) supplies the resolver interface, `Scope`, the provider
descriptor forms and `Token`. No third-party package is required by this capability;
`awilix` is not pinned in any catalog and, per the consolidation plan, offers no hook for
interception in any case.

**Ownership:** `architecture-guardian` owns the placement decision — which member exposes
the surface, and the port-versus-capability call that ADR-0016 governs — and can block.
`package-steward` owns the export subpath the surface is published at. `test-engineer`
owns what a green suite proves about the sequencing and scope-isolation criteria below.
`docs-governance` owns ADR-0009's follow-up list, which names this capability. The
consolidation plan under `apps/academorix/docs/src/plans/` is the research this spec draws on and has
no separate owner.

**Constraints:** ADR-0009 (Accepted) decides the `define*` surface, the single adapter,
the structure/implementation split in a definition, and stable string token identity, and
its follow-up list names provider interception as new capability to be designed before
consumers hold direct instance references. ADR-0016 decides that a port is owned by the
layer that calls it and lives in `application/ports/`, never `infrastructure/` — the
decision this capability must be distinguished from rather than filed under. ADR-0007
(the `packages/os/*` member list), ADR-0024 (root and scope), ADR-0021 (tier tags and the
boundary direction), ADR-0004 (the four-layer package shape), ADR-0010 (one exported
symbol per file, kebab-case, named re-exports), ADR-0032 (extensionless relative
specifiers), ADR-0034 (`__tests__/` beside the subject), ADR-0011 (file contract block and
TSDoc), ADR-0035 (the membership test for a contracts package) and the repository rules
for secrets, versions, task vocabulary and workspace layout all apply unchanged.

**Sources:**

| Source                                                                         | What it established                                                                                                                             |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `ls packages/os/`                                                              | The tier holds `contracts`, `metadata`, `testing` and a README — no `container`, no `application`.                                              |
| `ls packages/os/container`                                                     | No such file or directory.                                                                                                                      |
| `git show -s --format=… 8646ab6` / `c654b95`, `git merge-base --is-ancestor`   | The container was added 08:28 and dropped 08:36 the same day; both commits are ancestors of `HEAD`; the drop deleted 190 files.                 |
| `grep -rniI "interceptor"` across the tree excluding `node_modules` and `dist` | Three matches only: an Angular skills CSV, the consolidation plan, ADR-0009's follow-up list. No implementation, no test, no type.              |
| `git log --all --diff-filter=A --name-only \| grep -i intercept`               | The only such paths ever added are Next.js build manifests from apps absent from this repository.                                               |
| `packages/os/contracts/src/container/container-resolver.interface.ts`          | `IContainerResolver` exposes exactly three resolution operations: `get`, `resolve`, `find`; `find` is asynchronous; `get` may be optional.      |
| `packages/os/contracts/src/di/scope.enum.ts`                                   | `Scope.DEFAULT = 0`, `TRANSIENT = 1`, `REQUEST = 2`; the file states the numeric values are load-bearing and must not be renumbered.            |
| `packages/os/contracts/src/di/provider.type.ts`, `src/di/index.ts`             | Five production forms — bare class, class, value, factory, existing — and the module-metadata, forward-reference and scope-option types.        |
| `packages/os/contracts/src/token/define-token.ts`                              | `defineToken` validates a non-empty description and returns a `Token` whose identity is that string.                                            |
| `packages/os/contracts/package.json`, `turbo.jsonc`                            | `@stackra/contracts@0.0.0`, private, no runtime dependencies, `tier:lib`, root entry point only.                                                |
| `grep -rn "awilix"` over `pnpm-workspace.yaml`, member manifests, `pnpm-lock`  | Awilix is pinned nowhere; it appears only in plan and ADR prose.                                                                                |
| `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Part 11         | Interception exists in neither the previous engine nor Awilix; the archived `interceptors/`/`middleware/` folders were HTTP middleware.         |
| Same plan, Part 11 design notes                                                | The shape `defineInterceptor({ match, wrap })`, attached at module or application level; a wrap is a function and stays out of any IR.          |
| Same plan, Part 11 conclusion and §A.3                                         | Interception is worth designing at Rung 1 because retrofitting it after consumers hold direct instance references is expensive; depends on 003. |
| Same plan, Part 0 increment ladder                                             | Current position is Rung 0; Rung 1 is one projection — the runtime — with no IR and no compiler.                                                |
| Same plan, Part 6                                                              | The target API: `defineToken`/`define*`, `IContainerResolver` behind one adapter, `createHost`/`createScope`, a lazy injector proxy.            |
| Same plan, Appendix question 2                                                 | Request-scope isolation is framed as a tenancy-security property — a leaked request-scoped instance is a cross-request data leak.               |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                           | Status Accepted; D4 structure/implementation split; D5 string token identity; the follow-up list names `defineInterceptor` as new capability.   |
| `apps/academorix/docs/src/adr/0016-ports-and-adapters.md`                                 | A port is declared by the calling layer in `application/ports/`; enforcement is one-directional and the rest is review convention.              |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                  | Wave 1 rows for `container` and `application`, and the note that `packages/os/application` is not a package's own `src/application/`.           |
| `apps/academorix/docs/src/adr/0024-…`, `0021-…`, `0004-…`, `0010-…`, `0032-…`, `0034-…`   | Root and scope by member kind; tier tags and denied edges; layer shape; file naming and barrels; import specifiers; test placement.             |
| `.agents/rules/secrets.md`                                                     | No secret value reaches a file, test, fixture, log line or message — the constraint behind the diagnostics requirement below.                   |
| `node tools/spec/spec-status.mjs --json`                                       | The specs root is `.agents/specs`; `006-provider-interception` exists and is empty; `001` is at stage `tasks`.                                  |

## Introduction

A dependency-injection container hands a consumer an instance. Some concerns belong to
none of those instances in particular and to every one of them in general: recording that
a method was called, propagating a trace span, counting a failure, asserting that a
tenant-scoped repository was resolved inside a request scope. Today the only way to add
such a concern is to write it into each provider that needs it, so the concern is
duplicated once per provider, and removing it is a change to every one of them.

This spec adds one capability: a declaration that names which produced instances it
applies to and how each of those instances is wrapped before any consumer receives it.
The declaration lives beside a module or application declaration, not inside a provider —
a provider says what it is, and the interceptor says how what it produces is wrapped.

Two properties make this capability worth a full spec rather than a helper function.

The first is where it belongs. An interceptor is **not a port**. ADR-0016 defines a port
as an interface declared by the layer that calls it, owned by `application/ports/`, and
implemented downstream — the shape used when a consuming layer needs an abstraction over
something it must not depend on concretely. Interception is the opposite arrangement: the
container is the thing that has the instance at the moment it can still be wrapped, so
the container is the only component that can offer the capability, and there is exactly
one implementation of it forever. Modelling it as a port would oblige each consuming
package to declare an interface with a single implementation, place that interface in a
layer that has no way to satisfy it, and add an indirection that hides which component is
actually doing the wrapping. The capability is therefore supplied by the container and
consumed directly, and the requirements below are written so that a package can attach an
interceptor while declaring no abstraction of its own.

The second is when it can be built at all. Wrapping works only while the container still
mediates access to an instance. The moment a consumer holds a reference to an unwrapped
instance — captured at construction, closed over in a module-level constant, handed to a
framework — wrapping that dependency later changes nothing for the reference already
held, and the concern silently applies to some call sites and not others. The plan's
instruction to design this "before consumers hold direct instance references" is
therefore a real constraint with a real cost, and this document declines to leave it as
advice: the criteria below require that each route by which an instance reaches a
consumer yields the wrapped value, that interceptor registration completes before the
first instance is produced, and that an attachment arriving after that point fails loudly
by naming what it arrived too late for, rather than succeeding and doing nothing.

**Users:** the Composition Author, who attaches an Interceptor Definition to a Composition
Declaration; the Provider Author, whose Provider Definitions must be unchanged by
interception; the Container Author, who implements the Interception Surface; the
Architecture Reviewer, who decides the placement question Discovery recorded and who is
the roster agent `architecture-guardian`.

**Business outcome:** a cross-cutting concern attaches once, at the composition point,
and reaches each consumer of the matched dependencies — and it does so while the
container still mediates every access, which is the only window in which that is
achievable without revisiting every consumer.

**In scope:** declaring an interceptor from a Match Predicate and a Wrap Function;
attaching interceptors at module and application Composition Declarations; evaluating
matches against Provider Definitions rather than instances; wrapping on each route an
instance reaches a consumer by, including injection into another provider and deferred
resolution; the order in which several matching Wrap Functions compose; fidelity of scope,
lifecycle-hook order and disposal under interception; the failure behaviour when a Match
Predicate or a Wrap Function raises; and the bounds on what the Container's own
diagnostics may carry.

**Out of scope:**

- HTTP or request-pipeline middleware — a delivery-surface concern, not dependency
  injection; the plan records that the archived folders of that name were exactly this
  confusion.
- A method-selection vocabulary that picks individual methods of an instance — a Wrap
  Function already receives the instance and can compose whatever dispatch it needs, and a
  second matching vocabulary would have no consumer asking for it.
- The logging, tracing and metrics interceptors themselves — those are consumers of this
  capability, each with its own dependencies and its own spec if warranted.
- A serialized or compiled representation of an interceptor — ADR-0009 D4 keeps functions
  on the implementation side of a definition, so there is nothing here to compile.
- Provider registration, resolution, scope creation and disposal mechanics — owned by the
  container-runtime spec; this spec constrains how interception behaves with respect to
  them and defines none of them.
- A second container engine — ADR-0009 D2 requires its own ADR and a consumer that needs
  it.

**Measurable success:** a module Composition Declaration attaches one Interceptor
Definition, and a test observes the Intercepted Instance through each Resolution Operation
the Container exposes, through injection into a second Provider Definition, and through a
deferred resolution, while each Provider Definition in that Composition Declaration is
byte-identical to the version written before the interceptor existed — criteria 3.1, 3.2,
3.3, 3.5 and 1.2. Separately, an Interceptor Definition attached after Bootstrap completes
fails with an error naming the Interceptor Identity rather than being accepted and having
no effect — criterion 4.2. Those criteria are authoritative; this paragraph names them and
states no measure of its own.

## Glossary

| Term                      | Definition                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container                 | The platform-primitive member that registers Provider Definitions, produces instances from them, and hands those instances to consumers. Subject of most criteria below.                                                              |
| Interception Surface      | The part of the Container's public surface through which an Interceptor Definition is created and attached to a Composition Declaration.                                                                                              |
| Interceptor Definition    | A declaration pairing one Match Predicate with one Wrap Function, produced by the Interception Surface and attached to a Composition Declaration.                                                                                     |
| Match Predicate           | The function an Interceptor Definition carries that receives the Structural Half of a Provider Definition and reports whether the Interceptor Definition applies to that Provider Definition.                                         |
| Wrap Function             | The function an Interceptor Definition carries that receives a produced instance and returns the value handed to consumers in place of that instance.                                                                                 |
| Provider Definition       | A declaration of how one dependency is produced, in any of the production forms the dependency-injection vocabulary declares.                                                                                                         |
| Structural Half           | The serializable part of a Provider Definition — its production kind, its token, its declared dependency list and its declared lifetime — as distinguished from the implementation half by the accepted container-direction decision. |
| Implementation Half       | The runtime-only part of a definition: factory functions, class references, disposal functions, Match Predicates and Wrap Functions.                                                                                                  |
| Composition Declaration   | A module declaration or an application declaration: the place where Provider Definitions are registered and Interceptor Definitions are attached.                                                                                     |
| Bootstrap                 | The step that registers the Provider Definitions and Interceptor Definitions of a Composition Declaration and makes Resolution Operations available.                                                                                  |
| Resolution Operation      | Any operation of the Container's resolution surface that returns a value for a token, including the synchronous forms, the asynchronous form, and resolution performed within a Request Scope.                                        |
| Underlying Instance       | The value a Provider Definition produced, before any Wrap Function has been applied to that value.                                                                                                                                    |
| Intercepted Instance      | The value returned by the last Wrap Function applied to an Underlying Instance for a matched Provider Definition.                                                                                                                     |
| Direct Instance Reference | A reference to an Underlying Instance held by a consumer outside the Container's mediation, such that a later Wrap Function cannot reach the reference already held.                                                                  |
| Request Scope             | A child resolution context that holds its own instances of Provider Definitions declaring the request lifetime, and is disposed independently of the Container instance that created it.                                              |
| Container Instance        | One configured Container produced by Bootstrap from one Composition Declaration, holding the instances of Provider Definitions that declare the default lifetime.                                                                     |
| Interceptor Identity      | The value by which one Interceptor Definition is named in an error or a Diagnostic Record, distinguishing that Interceptor Definition from the others attached to the same Composition Declaration.                                   |
| Diagnostic Record         | An entry the Container emits for an operator or a reviewer describing what the Container did, as distinct from a value returned to a caller or an error raised at a caller.                                                           |
| Application-Layer Port    | An interface declared by the layer that calls it and placed in that layer's `application/ports/` directory, per the accepted ports-and-adapters decision — the arrangement this capability is deliberately not.                       |
| Composition Author        | The engineer who writes a Composition Declaration and attaches Interceptor Definitions to it.                                                                                                                                         |
| Provider Author           | The engineer who writes a Provider Definition.                                                                                                                                                                                        |
| Container Author          | The engineer who implements the Container and the Interception Surface.                                                                                                                                                               |
| Architecture Reviewer     | The roster role that owns placement and recorded decisions, and that can block a change on either.                                                                                                                                    |

## Requirements

### Requirement 1: Declare interception apart from the providers it wraps

**User Story:** As a Composition Author, I want to declare a cross-cutting wrapping in one
place, so that logging, tracing and metrics attach to the dependencies that need them
without a single Provider Definition being edited.

#### Acceptance Criteria

1. THE Interception Surface SHALL produce an Interceptor Definition from a declaration supplying a Match Predicate and a Wrap Function.
2. WHEN a Composition Author attaches an Interceptor Definition to a Composition Declaration, THE Container SHALL leave the Structural Half of each Provider Definition registered by that Composition Declaration unchanged.
3. THE Interceptor Definition SHALL carry the Match Predicate and the Wrap Function in the Implementation Half.
4. WHERE an Interceptor Definition is attached to a module Composition Declaration, THE Container SHALL evaluate the Match Predicate against the Provider Definitions that module Composition Declaration registers.
5. WHERE an Interceptor Definition is attached to an application Composition Declaration, THE Container SHALL evaluate the Match Predicate against the Provider Definitions of each module Composition Declaration that application Composition Declaration composes.
6. IF a declaration supplied to the Interception Surface omits the Match Predicate, THEN THE Interception Surface SHALL reject the declaration with an error naming the omitted field.
7. IF a declaration supplied to the Interception Surface omits the Wrap Function, THEN THE Interception Surface SHALL reject the declaration with an error naming the omitted field.

### Requirement 2: Supply interception as a Container capability rather than an Application-Layer Port

**User Story:** As a Composition Author, I want the Container to supply interception
directly, so that my package attaches a cross-cutting concern without declaring an
abstraction that has one implementation and cannot be satisfied from the layer that
declares it.

#### Acceptance Criteria

1. THE Container SHALL expose the Interception Surface at the same public entry point at which the Container exposes its Resolution Operations.
2. WHEN a consuming package that declares no Application-Layer Port attaches an Interceptor Definition, THE Container SHALL accept that Interceptor Definition.
3. WHEN a Match Predicate matches a Provider Definition that declares no interception-specific field, THE Container SHALL apply the Wrap Function to the instance that Provider Definition produces.
4. THE Container SHALL leave the declared dependency list of a Provider Definition unchanged when an Interceptor Definition matches that Provider Definition.
5. IF an Interceptor Definition is registered as a Provider Definition, THEN THE Container SHALL reject the registration with an error naming the Interceptor Identity and stating that an Interceptor Definition carries no resolvable token.
6. IF a Resolution Operation requests a token whose only declaration is an Interceptor Definition, THEN THE Container SHALL fail the Resolution Operation with an error naming the requested token identity.

### Requirement 3: Yield the Intercepted Instance on each route to an instance

**User Story:** As a Composition Author, I want the wrapped value returned on each route by
which an instance reaches a consumer, so that a cross-cutting concern cannot be bypassed
by the route a particular consumer happens to use.

#### Acceptance Criteria

1. WHEN a Resolution Operation returns a value for a token whose Provider Definition a Match Predicate matched, THE Container SHALL return the Intercepted Instance.
2. WHEN the Container supplies a matched Provider Definition's instance as a declared dependency of another Provider Definition, THE Container SHALL supply the Intercepted Instance.
3. WHILE at least one Match Predicate matches a Provider Definition, THE Container SHALL return the Intercepted Instance for that Provider Definition's token from each Resolution Operation the Container exposes.
4. WHEN a Resolution Operation returns a value for a token that no Match Predicate matched, THE Container SHALL return the Underlying Instance.
5. WHEN a consumer obtains a value through a deferred resolution form that resolves on first use, THE Container SHALL resolve that value to the Intercepted Instance.
6. WHEN a matched Provider Definition produces the Underlying Instance asynchronously, THE Container SHALL invoke the Wrap Function with the settled Underlying Instance.
7. IF a Wrap Function raises an error while the Container produces an instance, THEN THE Container SHALL fail the Resolution Operation with an error naming the Interceptor Identity, naming the token identity, and carrying the raised error as the cause of the failure.

### Requirement 4: Establish interception before the first instance is produced

**User Story:** As a Container Author, I want an Interceptor Definition that arrives after
an instance has been produced to be refused, so that an interceptor which cannot reach the
references already held fails loudly instead of appearing to work.

#### Acceptance Criteria

1. WHEN Bootstrap registers a Composition Declaration, THE Container SHALL register each Interceptor Definition attached to that Composition Declaration before the Container produces the first instance of any Provider Definition that Composition Declaration registers.
2. WHILE Bootstrap has completed for a Composition Declaration, THE Container SHALL reject an attachment of a further Interceptor Definition to that Composition Declaration with an error naming the Interceptor Identity and the Composition Declaration.
3. WHEN a module Composition Declaration is loaded after Bootstrap has completed, THE Container SHALL evaluate each registered Match Predicate against each Provider Definition that module Composition Declaration registers before producing an instance of any Provider Definition that module Composition Declaration registers.
4. WHEN a module Composition Declaration loaded after Bootstrap registers a Provider Definition that a registered Match Predicate matches, THE Container SHALL apply the matching Wrap Function to the instances that Provider Definition produces.
5. IF the Container reaches production of an instance for a Provider Definition against which a registered Match Predicate has not been evaluated, THEN THE Container SHALL fail the Resolution Operation with an error naming the token identity and the Interceptor Identity of the unevaluated Match Predicate.
6. WHEN Bootstrap completes, THE Container SHALL report the count of Provider Definitions each registered Interceptor Definition matched.

### Requirement 5: Compose several matching interceptors in a stated order

**User Story:** As a Composition Author, I want the order in which several matching Wrap
Functions apply to be stated and repeatable, so that a tracing wrap and a metrics wrap
produce the same nesting on every run and on every machine.

#### Acceptance Criteria

1. WHERE two or more Interceptor Definitions match one Provider Definition, THE Container SHALL apply the Wrap Function of the first-attached Interceptor Definition to the Underlying Instance.
2. WHERE two or more Interceptor Definitions match one Provider Definition, THE Container SHALL pass the value returned by each Wrap Function to the next Wrap Function in attachment order.
3. WHERE a module Composition Declaration and the application Composition Declaration composing that module both attach a matching Interceptor Definition, THE Container SHALL apply the module Composition Declaration's Wrap Function before the application Composition Declaration's Wrap Function.
4. WHEN one Composition Declaration is bootstrapped a second time within one process, THE Container SHALL apply the matching Wrap Functions in the same order as during the first Bootstrap.
5. IF a Wrap Function returns no value, THEN THE Container SHALL fail the Resolution Operation with an error naming the Interceptor Identity and the token identity.

### Requirement 6: Match against declarations, and report what matched

**User Story:** As a Composition Author, I want matching decided from what a Provider
Definition declares and the outcome reported at Bootstrap, so that an interceptor written
against a token that no longer exists is visible at startup rather than at the incident
that needed the trace.

#### Acceptance Criteria

1. WHEN the Container evaluates a Match Predicate, THE Container SHALL supply the Structural Half of the Provider Definition under evaluation.
2. WHEN the Container registers a Provider Definition, THE Container SHALL evaluate each registered Match Predicate against that Provider Definition.
3. THE Container SHALL evaluate a Match Predicate against a Provider Definition declaring any one of the production forms the dependency-injection vocabulary declares.
4. WHEN a Composition Declaration replaces a Provider Definition for a test run, THE Container SHALL evaluate each registered Match Predicate against the replacing Provider Definition.
5. WHEN Bootstrap completes and a registered Interceptor Definition matched no Provider Definition, THE Container SHALL emit a Diagnostic Record naming that Interceptor Identity.
6. THE Container SHALL evaluate one Match Predicate at most once per Provider Definition per Container Instance.
7. IF a Match Predicate raises an error, THEN THE Container SHALL fail Bootstrap with an error naming the Interceptor Identity, naming the token identity under evaluation, and carrying the raised error as the cause of the failure.

### Requirement 7: Preserve scope, lifecycle and disposal under interception

**User Story:** As a Provider Author, I want a wrapped dependency to keep the lifetime,
lifecycle-hook order and disposal behaviour it declared, so that attaching a tracing
interceptor cannot turn a request-lifetime repository into one shared across requests.

#### Acceptance Criteria

1. WHILE a matched Provider Definition declares the default lifetime, THE Container SHALL invoke each matching Wrap Function once per Container Instance for that Provider Definition.
2. WHILE a matched Provider Definition declares the transient lifetime, THE Container SHALL invoke each matching Wrap Function once per Resolution Operation that produces an Underlying Instance of that Provider Definition.
3. WHILE a matched Provider Definition declares the request lifetime, THE Container SHALL invoke each matching Wrap Function once per Request Scope that produces an Underlying Instance of that Provider Definition.
4. WHEN two Request Scopes each resolve a matched Provider Definition declaring the request lifetime, THE Container SHALL return a distinct Intercepted Instance to each of the two Request Scopes.
5. WHEN a Container Instance or a Request Scope disposes a matched Provider Definition, THE Container SHALL invoke that Provider Definition's declared disposal against the Underlying Instance.
6. WHEN a matched Provider Definition declares a lifecycle hook, THE Container SHALL invoke that lifecycle hook at the same position in the startup and shutdown order as for an unmatched Provider Definition declaring the same lifecycle hook.
7. IF disposal of a matched Provider Definition raises an error, THEN THE Container SHALL report the error naming the token identity of that Provider Definition.
8. IF disposal of a matched Provider Definition raises an error, THEN THE Container SHALL continue disposing the remaining Provider Definitions of the Container Instance or Request Scope performing the disposal.

## Non-Functional Requirements

### Requirement 8: Security — the Container's own diagnostics carry no intercepted data

**User Story:** As an Architecture Reviewer responsible for secret handling, I want the
Container's own records about interception to carry identities rather than values, so that
attaching a tracing interceptor cannot cause the Container itself to write a credential or
a personal-data field into a log.

#### Acceptance Criteria

1. WHEN the Container emits a Diagnostic Record about interception, THE Container SHALL limit that Diagnostic Record to the Interceptor Identity, the token identity and the Composition Declaration name.
2. WHEN the Container composes an error message about a Wrap Function failure, THE Container SHALL limit that error message to the Interceptor Identity and the token identity.
3. WHILE the Container emits Diagnostic Records about interception, THE Container SHALL exclude the Underlying Instance and the Intercepted Instance from each such Diagnostic Record.
4. IF a Match Predicate or a Wrap Function raises an error carrying a value produced by a Provider Definition, THEN THE Container SHALL report the raised error as the cause of the failure without copying that value into the error message the Container composes.

### Requirement 9: Performance — an unmatched dependency resolves unchanged

**User Story:** As a Provider Author, I want a dependency that no Interceptor Definition
matches to resolve exactly as that dependency resolved before interception existed, so
that adding the capability imposes no cost on a package that attaches no Interceptor
Definition.

#### Acceptance Criteria

1. WHEN a Resolution Operation returns a value for a token that no Match Predicate matched, THE Container SHALL return the same object reference the Provider Definition produced.
2. WHEN a Container Instance resolves a matched Provider Definition declaring the default lifetime more than once, THE Container SHALL invoke each matching Wrap Function once for that Provider Definition.
3. WHEN a Container Instance resolves a matched Provider Definition declaring the default lifetime more than once, THE Container SHALL return the same Intercepted Instance from each of the resolutions of that Provider Definition.
4. WHEN Bootstrap registers a Composition Declaration holding P Provider Definitions and I Interceptor Definitions, THE Container SHALL perform at most P multiplied by I Match Predicate evaluations.
5. IF two Resolution Operations request a matched Provider Definition declaring the default lifetime before the first Underlying Instance has settled, THEN THE Container SHALL return the same Intercepted Instance to both Resolution Operations.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| Active voice                | The system is the subject and it acts. Not "the record is updated".             |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient". |
| No pronouns                 | Repeat the noun. "it", "they", "this" are ambiguous under review.               |
| Consistent terminology      | One name per concept, matching the Glossary, every time.                        |
| Explicit conditions         | Triggers and states are stated, never implied.                                  |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                  |
| One thought per requirement | No compound behaviour behind a single number.                                   |
| No escape clauses           | No "where possible", "if feasible", "as appropriate", "if practical".           |
| No absolutes                | No "never", "always", "all", "100%", "every conceivable".                       |
| Solution-free               | What the system does, not the class, table, queue or library that does it.      |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                               |

### Worked examples

| Defect           | Rejected                                                                                            | Accepted                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vague            | The system shall quickly process requests                                                           | WHEN a request is received, THE System SHALL process it within 200ms                                                                    |
| Vague            | The interface shall be user-friendly                                                                | WHEN a validation error occurs, THE Console SHALL display the failing field name and the correction required                            |
| Passive          | Records shall be archived nightly                                                                   | WHILE the archive window is open, THE Archiver SHALL move records older than 90 days to cold storage                                    |
| Pronoun          | WHEN the job finishes, THE Runner SHALL notify it                                                   | WHEN a job finishes, THE Runner SHALL publish a `job.completed` event to the Notification Service                                       |
| Escape clause    | THE System SHALL retry the payment where possible                                                   | IF a payment attempt returns a retryable error, THEN THE Payment Service SHALL retry the attempt up to 3 times with exponential backoff |
| Absolute         | THE System SHALL never lose a message                                                               | IF the broker acknowledgement is not received within 5s, THEN THE Publisher SHALL re-enqueue the message with the same idempotency key  |
| Compound         | WHEN a user signs up, THE System SHALL create an account and send a welcome email and start a trial | Three criteria, one per behaviour                                                                                                       |
| Solution-bearing | THE System SHALL store sessions in Redis with a 30-minute TTL                                       | WHILE a session has been idle for less than 30 minutes, THE Session Service SHALL treat the session as active                           |
| Negative         | THE System SHALL NOT accept an expired token                                                        | IF a presented token has passed its expiry timestamp, THEN THE Gateway SHALL reject the request with status 401                         |
