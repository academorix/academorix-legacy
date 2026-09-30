# Implementation Plan

## Overview

This plan adds one subject folder — `interception/` — and seven error classes to the
`@stackra/container` member, then lands six additive deltas on the `boundary/`, `plan/`,
`runtime/` and entry-point files that specs 002 and 003 leave behind. Nothing here creates a
workspace member: `packages/os/container` does not exist in the tree today, and this plan
depends on the container's _behaviour_ — a Provider Definition of `{ structure, implementation }`
with a serializability guard (spec 002), and boundary-partitioned registration, a validation
pipeline, a Construct Closure, a Construction Ledger and disposal (spec 003) — never on either
spec's task numbering.

The order is the design's one-way dependency direction read backwards: the interception value
types and the error set first (tasks 1 and 2), because every later file names one of them; then
the surface a Composition Author calls (task 3); then the two pure computations that carry most
of Requirements 5 and 6 with no resolver in existence — Attachment Order and the Wrap Plan
(task 5) — and the wrap application and the Underlying Register (task 6), which are pure over
their arguments; then the six deltas that connect all of it to a live container (task 8); and
last the behavioural corpus above the Engine Port and the type-level containment proof
(task 10). Task 3.1 is the first task producing something a consumer can call — after it
`defineInterceptor` exists and returns a frozen pair, inert until attached. Task 8.3 is the
moment interception becomes observable at all, because it is the one that puts the wrap inside
the Construct Closure.

The graph has 10 waves. Waves 5 and 7 hold one task each — `plan/build-plan.ts` and
`runtime/create-root-resolver.ts` are each a single file that every task after them reads and
that no task beside them may edit concurrently. Wave 8 is the widest, because every behavioural
file becomes writable at the same moment: once `createRootResolver` accepts `onDiagnostic` and
returns `interception`, there is a target.

**Source documents:** `requirements.md`, `design.md` (both in this spec directory)

**Total leaf tasks:** 33 · **Optional leaf tasks:** 14 · **Waves:** 10

## Tasks

- [ ] 1. Write the interception vocabulary the rest of the subject compiles against
  - [x] 1.1 Write `src/interception/interceptor-declaration.interface.ts` (`InterceptorDeclaration` — optional `name`, required `match`, required `wrap`), `interceptor-structure.interface.ts` (`InterceptorStructure` — `id` and the literal `kind: "interceptor"`, and no function-valued field), `interceptor-implementation.interface.ts` (`InterceptorImplementation` — `match` and `wrap`), `interceptor-definition.interface.ts` (`InterceptorDefinition` — the two halves and nothing else, carrying no token and no Registration Key), `match-predicate.type.ts` (`MatchPredicate`, declared over spec 002's `DefinitionStructure` so an implementation half is unreachable from its parameter), `wrap-function.type.ts` (`WrapFunction`) and `wrap-context.interface.ts` (`WrapContext` — `token`, `boundary`, `interceptor`, every field a string); write no barrel here — `src/interception/index.ts` is written once, in task 6.3 _Requirements: 1.3, 6.1_
  - [x] 1.2 Write `src/interception/wrap-chain-entry.interface.ts` (`WrapChainEntry` — a copied Interceptor Identity and the Wrap Function, never a reference back to the Interceptor Definition), `wrap-chain.type.ts` (`WrapChain` — a readonly ordered list of entries, possibly empty), `wrap-plan.interface.ts` (`WrapPlan` — `chainFor(key)` returning `WrapChain | undefined` and a `report`, with the TSDoc stating that an absent key means "not evaluated" and an empty chain means "evaluated, nothing matched", because the two are never conflated) and `registered-interceptor.interface.ts` (`RegisteredInterceptor` — the identity, the two functions and the reach the attachment fixes) _Requirements: 4.5, 6.6_
  - [x] 1.3 Write `src/interception/interception-diagnostic.interface.ts` (`InterceptionDiagnostic` — `event` as the three string literals, `interceptor`, `declaration`, optional `token`, optional `matchCount`, every field typed `string` or `number` and none typed `unknown`, `any`, `object` or a function) and `interception-report.interface.ts` (`InterceptionReport` — `matches` as a `ReadonlyMap<string, number>` and `unmatched` as a readonly string list) _Requirements: 4.6, 8.1, 8.3_

- [x] 2. Write the seven interception errors
  - [x] 2.1 Write one file per class under ADR-0010's `<kebab-symbol>.error.ts` rule — `interceptor-field-missing.error.ts` extending spec 002's `DefinitionError` and carrying `field: "match" | "wrap"`; and `interceptor-not-a-provider.error.ts` (`interceptor`, `boundary`, `position`), `interceptor-attachment-sealed.error.ts` (`interceptor`, `declaration`), `match-predicate-failed.error.ts` (`interceptor`, `token`, `cause`), `wrap-failed.error.ts` (`interceptor`, `token`, `cause`), `wrap-returned-nothing.error.ts` (`interceptor`, `token`) and `interception-not-evaluated.error.ts` (`token`, `interceptor`) extending spec 003's `ResolutionError` — each declaring a unique `STACKRA_CONTAINER_` code, declaring only string fields beside `cause`, composing its message from those fields alone so no produced value can reach it, and extend `src/errors/index.ts` with explicit named re-exports of the seven beside the existing trees, adding no declaration and no wildcard _Requirements: 1.6, 1.7, 2.5, 3.7, 4.2, 4.5, 5.5, 6.7, 8.2, 8.4_
  - [x] 2.2* Write `src/errors/__tests__/interception-errors.test.ts`: each of the seven extends the tree its Defect Catalogue row assigns it, every `code` is unique across all three error trees, and each composed message contains exactly the identities its criterion requires it to name and no other interpolation — the message half of Property 20, paired with the type-level half in task 10.5* _Requirements: 8.2, 8.4_

- [ ] 3. Build the Interception Surface — creation, recognition, sealing and attachment
  - [ ] 3.1 Write `src/interception/define-interceptor.ts`: reject a non-function `match` before a non-function `wrap` so a declaration missing both names `match`, derive the Interceptor Identity from `declaration.name` when it is a non-empty string and otherwise from `"<wrap.name or \"anonymous\">#<ordinal>"` off a module-scoped counter (design Open Question 2 — `identityFor` is an internal helper, not a second export), run spec 002's `assertSerializable` over the two-field structure, and return a value frozen at both halves and at the whole; call neither supplied function and read no state _Requirements: 1.1, 1.3, 1.6, 1.7_
  - [ ] 3.2 Write `src/interception/is-interceptor-definition.ts` (a predicate over an `unknown` value keying on `structure.kind === "interceptor"`, the instrument the boundary rejection of task 8.1 uses), and the sealing pair `seal-declaration.ts` and `is-sealed-declaration.ts` over one module-level `WeakSet` keyed on the declaration object — so nothing is written onto a value spec 004 requires to be inert data and a declaration going out of scope is not retained _Requirements: 2.5, 4.2_
  - [ ] 3.3 Write `src/interception/attach-interceptor.ts`, appending the Interceptor Definition at the end of the declaration's `interceptors` array in Attachment Order and refusing a Sealed Declaration with `InterceptorAttachmentSealedError` naming both the Interceptor Identity and the declaration name; document in its TSDoc that a direct `push` onto a sealed declaration's frozen array raises a `TypeError` naming neither identity, which is the backstop rather than the supported route (design Open Question 7) _Requirements: 4.2_
  - [ ] 3.4* Write `src/interception/__tests__/define-interceptor.test.ts` — Property 2 over the complete declaration space and over `match`/`wrap` each absent, `undefined` and a non-function: complete declarations yield a frozen pair whose Structural Half holds no function-valued field, incomplete ones throw naming exactly the omitted field and return nothing, and two definitions created from one declaration value carry distinct derived identities _Requirements: 1.1, 1.3, 1.6, 1.7_
  - [ ] 3.5* Write `src/interception/__tests__/attach-interceptor.test.ts` — an attachment to an open declaration appends at the end and leaves earlier entries in place; an attachment to a Sealed Declaration throws naming the Interceptor Identity and the declaration, leaves the array unchanged, and a second attempt throws equally _Requirements: 4.2_

- [ ] 4. Checkpoint: ensure all tests pass

- [ ] 5. Compute the Wrap Plan at registration
  - [ ] 5.1 Write `src/interception/collect-interceptors.ts`, reducing a boundary record set to Attachment Order — module-attached first in the order the boundaries were supplied and within each boundary in the order the author wrote them, application-attached last in written order — recording each entry's reach as it goes, and deriving the order from the declaration values alone with no clock, no identity-keyed set and no iteration over object keys, so two Bootstraps of one declaration within one process produce the identical sequence _Requirements: 5.1, 5.2, 5.3, 5.4_
  - [ ] 5.2 Write `src/interception/build-wrap-plan.ts` — a nested walk over each boundary record's surviving registrations in declared order and each collected interceptor in Attachment Order, skipping a registration outside that interceptor's reach so a module-attached interceptor can never match a sibling module's Provider Definition, passing `registration.definition.structure` and nothing else so no factory is reachable from what a predicate is handed, wrapping each invocation in a `try` that rethrows `MatchPredicateFailedError` naming the Interceptor Identity, the Token Identity under evaluation and the raised error as `cause`, setting a frozen chain for every registration visited whether or not anything matched, never recomputing a key, and returning the plan frozen alongside an `InterceptionReport` whose per-identity counts and zero-count identities are accumulated in the same traversal — total evaluations bounded by P multiplied by I, each pair visited once _Requirements: 1.4, 1.5, 4.1, 4.6, 6.1, 6.2, 6.3, 6.4, 6.6, 6.7, 9.4_
  - [ ] 5.3 Write `src/interception/extend-wrap-plan.ts`, admitting one boundary record into an existing plan: evaluate every already-registered Match Predicate in reach against each of that record's Provider Definitions and set the new keys, leaving every existing entry byte-identical so criterion 6.6's "at most once per Provider Definition per Container Instance" survives a late admission; a key already present is never re-evaluated and never rewritten _Requirements: 4.3, 4.4_
  - [ ] 5.4* Write `src/interception/__tests__/collect-interceptors.test.ts` — Property 8's order half over random mixes of one application and 2–5 modules each attaching 0–3 interceptors: the produced order is module-attached before application-attached and written order within each, and two runs over one declaration set produce identical sequences function for function and position for position _Requirements: 5.1, 5.2, 5.3, 5.4_
  - [ ] 5.5* Write `src/interception/__tests__/build-wrap-plan.test.ts` — Property 3 with recording predicates asserting the invoked-argument multiset equals an independently computed reach and every argument is a Structural Half with no implementation reachable from it; Property 4 over random P ∈ [1,12] and I ∈ [0,5] across every production form, asserting no pair twice and at most P × I; Property 5's two definitions sharing one Token Identity where only the survivor's structure is seen; Property 15's throwing predicate, asserting the named identities, the `cause` and every factory counter at 0; and Property 18's counts against an independently computed expectation — with every `inject` fixture written in the entry form `{ token: string | null; optional: boolean }` fixed by the ADR-0009 D4 amendment, not the positional `string[]` two of the upstream designs still declare _Requirements: 1.4, 1.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 9.4_

- [ ] 6. Apply the wrap, and keep the Underlying Instance reachable to the Container alone
  - [ ] 6.1 Write `src/interception/apply-wrap-chain.ts` — fold the chain over the value in Attachment Order, passing each Wrap Function's return to the next; when the value is a thenable apply the chain to the settled value and return a thenable, never applying a wrap to the promise itself; raise `WrapFailedError` naming the Interceptor Identity and the Token Identity with the raised error as `cause` and no copy of it in the composed message; raise `WrapReturnedNothingError` for a return of `undefined` while accepting `null` as a deliberately returned value (design Open Question 10); and leave every later entry uninvoked on either failure _Requirements: 3.6, 3.7, 5.1, 5.2, 5.5, 8.2, 8.4_
  - [ ] 6.2 Write `src/interception/underlying-register.class.ts` — a resolver-owned map from Registration Key to the Underlying Instance behind one in-flight construction, with `record(key, underlying)` written inside the Construct Closure and `take(key)` returning `{ present, underlying }` and removing the entry, where a `take` for a key never recorded returns `{ present: false }` rather than raising, because that is exactly the Transient case; the class is never re-exported from the member's entry point, since publishing it would hand a consumer a Direct Instance Reference _Requirements: 7.5_
  - [ ] 6.3 Write `src/interception/index.ts` as an explicit barrel naming each symbol of the subject — the published `defineInterceptor`, `attachInterceptor` and `isInterceptorDefinition`, the `InterceptorDefinition`, `InterceptionReport`, `InterceptionDiagnostic`, `MatchPredicate`, `WrapFunction` and `WrapContext` types a caller reads, and the in-member-only `buildWrapPlan`, `extendWrapPlan`, `collectInterceptors`, `applyWrapChain`, `WrapPlan`, `WrapChain` and `UnderlyingRegister` — with no declaration of its own and no wildcard re-export _Requirements: 2.1_
  - [ ] 6.4* Write `src/interception/__tests__/apply-wrap-chain.test.ts` — Property 7 over implementations returning a thenable that settles after a random delay (each wrap invoked once, with a non-thenable argument); Property 8's composition half over random chains of 2–5 each tagging its output; and Property 14's chain half with one entry throwing or returning `undefined` at a random position, asserting the named identity is that entry's, later entries are uninvoked, and a repeat produces an error equal in class, named identities and cause _Requirements: 3.6, 3.7, 5.1, 5.2, 5.5_
  - [ ] 6.5* Write `src/interception/__tests__/underlying-register.test.ts` — a recorded key is taken exactly once and is absent afterwards, a take for an unrecorded key reports `present: false` and raises nothing, and one key holds at most one entry at a time _Requirements: 7.5_

- [ ] 7. Checkpoint: ensure all tests pass

- [ ] 8. Land the six deltas that connect interception to a live container
  - [ ] 8.1 Extend `src/boundary/resolution-boundary.interface.ts` with an optional `interceptors` field and `boundary-record.interface.ts` with the normalised list, and extend `src/boundary/build-boundary-records.ts` to reject an `InterceptorDefinition` found among a declaration's `providers` with `InterceptorNotAProviderError` naming the Interceptor Identity, the boundary and the position — raised at normalisation, which is upstream of every assertion, so the untokened-definition check never reaches it first and reports "a Provider Definition carries no Token Identity" instead; no Registration Key can then name an Interceptor Definition, so a request for a token an author believes an interceptor declares is answered by the container's existing unregistered-token failure naming the requested identity, unchanged; write nothing into any Provider Definition's Structural Half and leave every declared dependency list untouched _Requirements: 1.2, 2.4, 2.5, 2.6_
  - [ ] 8.2 Extend `src/plan/resolution-plan.interface.ts` with `wraps` and the Interception Report, and `src/plan/build-plan.ts` with one stage placed after cycle detection and before the plan is frozen and the engine is created — collect interceptors, seal each declaration whose `interceptors` were read and freeze that array, then build the Wrap Plan — so a predicate is never evaluated against a boundary set a later assertion rejects, and a failure after sealing leaves declarations sealed with no Container Instance built, which refuses a further attachment rather than silently accepting one _Requirements: 4.1, 6.2, 6.5, 6.7_
  - [ ] 8.3 Extend `src/runtime/container-runtime.class.ts` to own one `UnderlyingRegister`, and `src/runtime/resolve-node.ts` to build its Construct Closure from the Wrap Plan: look up `chainFor(key)` before construction and raise `InterceptionNotEvaluatedError` naming the Token Identity and an unevaluated Interceptor Identity when the entry is absent; install the registration's own closure unchanged when the chain is empty, so an unmatched token yields the identical object reference the Provider Definition produced by the absence of code rather than by an identity wrapper; otherwise construct, record the Underlying Instance for a non-Transient lifetime, and return `applyWrapChain`'s result so the engine caches the Intercepted Instance and the wrap count follows the declared lifetime with nothing counted; and make the ledger append take the register entry where one is present so every Container-invoked callback — disposal, and every declared lifecycle hook discovered from the ledger — targets the Underlying Instance while every value handed to a consumer is the Intercepted Instance _Requirements: 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 4.5, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 9.1, 9.2, 9.3, 9.5_
  - [ ] 8.4 Extend `src/runtime/root-resolver-options.interface.ts` with an optional `onDiagnostic` sink defaulting to a no-op so a caller wanting none writes nothing and the container holds no logger of its own, `src/runtime/root-resolver.interface.ts` with a readonly `interception` report, and `src/runtime/create-root-resolver.ts` to emit one `bootstrap-complete` record per registered Interceptor Definition carrying its match count and one `unmatched` record for each whose count is zero, both computed during Wrap Plan construction rather than by a second traversal, and to invoke the sink inside a `try` whose `catch` discards — a diagnostic sink must not fail a Bootstrap that otherwise succeeded; accept an Interceptor Definition from a consuming package that declares no interface of its own, requiring no registration of an abstraction anywhere _Requirements: 2.2, 4.6, 6.5, 8.1, 8.3_
  - [ ] 8.5 Write `src/runtime/admit-boundary-record.ts`, the seam through which a boundary registered after Bootstrap enters a live Container Instance: call `extendWrapPlan` for that record before any of its registrations is registered with the engine, so every already-registered Match Predicate has been evaluated against each of its Provider Definitions before an instance of any of them can be produced and a matching Wrap Function applies under the same Attachment Order; the module-loading trigger that calls this seam is `@stackra/application`'s, not this member's — see `## Notes` _Requirements: 4.3, 4.4, 4.5_
  - [ ] 8.6 Extend `src/index.ts` with explicit named re-exports of `defineInterceptor`, `attachInterceptor` and `isInterceptorDefinition` beside the existing resolution surface, and of the `InterceptorDefinition`, `InterceptionReport`, `InterceptionDiagnostic`, `MatchPredicate`, `WrapFunction` and `WrapContext` types, keeping `WrapPlan`, `WrapChain`, `buildWrapPlan`, `extendWrapPlan`, `collectInterceptors`, `applyWrapChain` and `UnderlyingRegister` off the Public Entry Point, with the ADR-0011 contract block intact and a TSDoc block on every newly exported symbol _Requirements: 2.1_

- [ ] 9. Checkpoint: ensure all tests pass

- [ ] 10. Prove the behaviour above the Engine Port, and prove the containment at the type level
  - [ ] 10.1* Write `src/runtime/__tests__/interception-routes.test.ts` — Property 6 over random matched and unmatched token sets across 0–3 scope depths and all six routes (`get`, `resolve`, `find`, each issued from a Child Scope, a position in another Provider Definition's Injection List, and a Deferred Reference read on first use): a matched token yields the same Intercepted Instance on every route and the Underlying Instance on none, an unmatched token yields the producer's own reference on every route, and a Provider Definition declaring no interception-specific field is wrapped exactly as one that could have declared one _Requirements: 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 9.1_
  - [ ] 10.2* Write `src/runtime/__tests__/interception-lifetimes.test.ts` — Property 9's invocation counters across the three lifetimes over random request sequences on 0–4 scopes; Property 10's two Request Scopes yielding pairwise distinct Intercepted and Underlying Instances with neither wrap seeing the other scope's value; Property 11's 2–20 concurrent first resolutions of one Default-lifetime matched definition settling to one reference with the counter at 1; Property 12's instrumented disposer receiving the Underlying Instance and its hook position index equalling an unmatched copy's; and Property 13's random failing disposal subset, asserting the reported identities equal that subset and every other disposer still runs once — the hook-position half is bounded by design Open Question 8, recorded in `## Notes` _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 9.2, 9.3, 9.5_
  - [ ] 10.3* Write `src/runtime/__tests__/interception-sequencing.test.ts` — Property 16's pre-Bootstrap attachments all registered before the first construction and the post-Bootstrap attachment throwing and changing nothing; Property 17's late-admitted modules matched before produced, plus a plan with one key deliberately withheld failing at production naming the token and an unevaluated interceptor; Property 18's report and unmatched records; and Property 19's Interceptor Definition placed among `providers` at a random position alongside another creation defect, asserting the interceptor error is raised in preference and that a request for the identity an author believed it declared fails naming that identity _Requirements: 2.5, 2.6, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 6.5_
  - [ ] 10.4* Extend the container's `src/runtime/__tests__/behaviour-suite.ts` factory with the interception cases that live above the Engine Port — one matched Default, Transient and Request definition each observed through every Resolution Operation, and a two-interceptor chain asserting Attachment Order — so the existing Bare Engine run covers them and the wrapping is demonstrably this member's rather than the third-party engine's; add no assertion to the suite that names an engine type _Requirements: 3.1, 3.3, 5.1, 5.2, 7.1, 7.2, 7.3_
  - [ ] 10.5* Write `src/interception/__tests__/diagnostic-containment.test.ts` and `src/interception/__tests__/interception.test-d.ts` — Property 20 in both halves: at runtime, wraps and predicates raising errors that carry a produced value, asserting the value is reachable only through the container's error `cause` and appears in no message the container composed; at the type level, that every declared field of `InterceptionDiagnostic` and of each of the seven interception errors admits only `string` or `number`, so an instance value cannot be placed in one without a type error rather than being caught by a grep over messages a test happens to produce _Requirements: 8.1, 8.2, 8.3, 8.4_
  - [ ] 10.6* Extend `src/__tests__/entry-point.test.ts` with the `entry-point-surface` case — `defineInterceptor` and `attachInterceptor` are present on the same root entry point as `createRootResolver`, and the Wrap Plan, the Underlying Register and `applyWrapChain` are not — and write `src/__tests__/port-free-attachment.test.ts`, a fixture declaring no `application/ports/` directory and no interface of its own that attaches one interceptor, asserting Bootstrap succeeds and the Wrap Chain is recorded with no abstraction declared to make it work _Requirements: 2.1, 2.2_
  - [ ] 10.7* Write `src/runtime/__tests__/interception-failures.test.ts` — Property 14 end to end through a real Root Resolver: a wrap that throws or returns `undefined` at a random chain position fails the Resolution Operation naming that entry's Interceptor Identity and the Token Identity, leaves `isCached` false for the Registration Key, appends no Construction Ledger entry, and a subsequent identical Resolution Operation fails with an error equal in class, named identities and cause _Requirements: 3.7, 5.5_

- [ ] 11. Checkpoint: ensure all tests pass

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.1", "6.2"] },
    { "id": 1, "tasks": ["2.2", "3.1", "3.2", "5.1", "6.1", "6.5"] },
    { "id": 2, "tasks": ["3.3", "3.4", "5.2", "6.4"] },
    { "id": 3, "tasks": ["3.5", "5.3", "5.4", "5.5"] },
    { "id": 4, "tasks": ["6.3", "8.1"] },
    { "id": 5, "tasks": ["8.2"] },
    { "id": 6, "tasks": ["8.3", "8.5"] },
    { "id": 7, "tasks": ["8.4"] },
    { "id": 8, "tasks": ["8.6", "10.1", "10.2", "10.3", "10.4", "10.5", "10.7"] },
    { "id": 9, "tasks": ["10.6"] }
  ]
}
```

## Execution Log

| Task | Criteria                                         | Command                                            | Exit | Evidence                                                                                                                                                                                                                                                                                                  |
| ---- | ------------------------------------------------ | -------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1  | 1.3, 6.1                                         | pnpm test src/interception/**tests**/types.test.ts | 0    | Created 7 interface/type files for interception vocabulary: `InterceptorDeclaration`, `InterceptorStructure`, `InterceptorImplementation`, `InterceptorDefinition`, `MatchPredicate`, `WrapFunction`, `WrapContext`. All compile and pass type tests. Validated against Spec 002's `DefinitionStructure`. |
| 1.2  | 4.5, 6.6                                         | pnpm test src/interception/**tests**/types.test.ts | 0    | Created 4 interface/type files for wrap-chain: `WrapChainEntry`, `WrapChain`, `WrapPlan`, `RegisteredInterceptor`. All compile and pass type tests.                                                                                                                                                       |
| 1.3  | 4.6, 8.1, 8.3                                    | pnpm test src/interception/**tests**/types.test.ts | 0    | Created 2 interface files for diagnostics: `InterceptionDiagnostic`, `InterceptionReport`. All fields are string or number (Requirement 8 type-level invariant). All compile and pass type tests.                                                                                                         |
| 2.1  | 1.6, 1.7, 2.5, 3.7, 4.2, 4.5, 5.5, 6.7, 8.2, 8.4 | pnpm test src/errors/__tests__/interception-errors.test.ts | 0    | Created 7 interception error classes: InterceptorFieldMissingError (extends DefinitionError), InterceptorNotAProviderError, InterceptorAttachmentSealedError, MatchPredicateFailedError, WrapFailedError, WrapReturnedNothingError, InterceptionNotEvaluatedError (all extend ResolutionError). All have unique STACKRA_CONTAINER_ codes, named fields per criteria, and match ADR-0010 naming. |
| 2.2  | 8.2, 8.4                                         | pnpm test src/errors/__tests__/interception-errors.test.ts | 0    | Test verifies hierarchy (7 errors extend correct base), unique codes across all three error trees, and each message names exactly its carried identities with no other interpolation. All 15 tests pass. Requirement 8 message-containment half satisfied.                                                |
| 6.2  | 7.5                                              | BLOCKED — Spec 003 Wave 4 missing                  | N/A  | Blocked: requires `runtime/` folder from Spec 003 Wave 4+.                                                                                                                                                                                                                                                |

`Evidence` is the commit sha on success. On a failure row it carries the one-line
diagnosis after `no commit — `, so a twice-failed task is distinguishable from one
nobody attempted.

## Notes

### This plan builds nothing until two other specs have

`packages/os/` holds `contracts`, `metadata` and `testing`. There is no `container` member and
no file this plan edits exists yet. Every task here depends on _behaviour_, never on another
spec's task numbering:

| Needed from                                | Behaviour this plan compiles against                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Spec 002** (`002-definition-primitives`) | the `@stackra/container` member itself; `ProviderDefinition` as `{ structure, implementation }`; `DefinitionStructure`; `assertSerializable`; the `DefinitionError` tree and `src/errors/index.ts`; `src/index.ts`                                                                                                                                                                                                      |
| **Spec 003** (`003-container-runtime`)     | `ResolutionBoundary`, `BoundaryRecord` and `buildBoundaryRecords`; the Registration Key `"<boundary>#<identity>"`; the validation pipeline in `build-plan.ts`; `EngineRegistration.construct` and the Construct Closure; the Construction Ledger and the disposal walk; `createRootResolver`, `IRootResolver` and the Child Scope; the `ResolutionError` tree; the `behaviour-suite.ts` factory and its Bare Engine run |

Task 8 is the whole of design Open Question 6 — six additive deltas on files spec 003 writes.
If spec 003 absorbs them into its own design before it implements, tasks 8.1–8.4 shrink to
their interception-specific bodies; if it does not, they are edits this plan makes, and they
are planned here for exactly that reason. **None of the six removes an existing signature.**
Tasks 8.1 and 8.2 must not run concurrently with a spec-003 task editing the same file.

### `defineInterceptor` is proposed, not decided — and no task here assumes otherwise

ADR-0037's verb registry records `defineInterceptor` as **"proposed, not decided"**, and records
that an earlier draft wrongly promoted it to decided. ADR-0009 names it only in its Follow-up,
as capability that "does not exist in either the current engine or Awilix" and "should be
designed". This spec is that design; accepting it is the decision the registry is waiting for.

No task in this plan reads a decision record for the verb's shape — every task cites
`requirements.md` criteria and `design.md` components. **The ADR-0037 amendment that flips the
registry row to decided is `docs-governance`'s and is not a coding task**, so it does not appear
above; it is design Open Question 9. A task here that edited the ADR would be recording a
decision the review gate has not yet made.

The verb's _family_ is already settled and is not re-decided here: ADR-0037 places
`defineInterceptor` among the DI verbs owned by `@stackra/container`, which is the placement
`design.md` argues for on its own grounds and the reason this plan creates no new
`packages/os/*` member and needs no ADR-0007 amendment.

### `defineHost` is gone; the attachment point is a module or the application

ADR-0039 removed `defineHost`: `defineApplication(rootModule, options)` constructs through
`ApplicationFactory`, and `start()` / `close()` own the lifecycle. Spec 004's requirements carry
the mapping in an appended amendment. Two consequences for this plan:

1. `design.md`'s Testing Strategy calls lifecycle-hook sequencing "the Host's, and the Host is
   spec 004's". Read **application** for **Host** throughout: the sequences belong to the value
   `defineApplication` returns. Nothing in task 8.3 or 10.2\* changes as a result — this member
   contributes the Underlying-Facing Callback Rule and nothing else to hook ordering — but the
   design's wording predates the ADR and should not be quoted back as current.
2. ADR-0039's `options` holds exactly `onDiagnostic` and `enableShutdownHooks`. Task 8.4's
   `onDiagnostic` on `RootResolverOptions` is the container-level sink of the same name; the
   application's is the one a consumer supplies. They must carry the same record type, and the
   application's must forward to the container's rather than declare a second one — confirm at
   the implementation review with `architecture-guardian`.

### The `inject` encoding is decided, and two upstream designs are stale against it

ADR-0009 D4's amendment fixes the Structural Half at exactly `token`, `kind`, `inject`, `scope`,
`durable`, `aliasOf`, with `inject` as one entry per dependency of the shape
`readonly { token: string | null; optional: boolean }[]` — explicitly in preference to a
positional `string[]` paired with a separate `optional: number[]`. Spec 002's design still
declares `inject: readonly string[]`; spec 003's Open Question 1 proposed the two-array form.

This plan depends on no particular structural field. The one place the encoding is load-bearing
is **task 5.5\***, whose Match Predicate fixtures match on `inject`: they are written against the
entry form, and a predicate reading a `null` token treats that position as deferred. If a
conformance pass has not yet reconciled specs 002 and 003 to the ADR when task 5.5\* runs, the
fixtures still compile against the ADR's shape and the mismatch surfaces there rather than
silently. This is design Open Question 5, inherited rather than re-raised.

### Interception versus keyed binding — the boundary spec 013 depends on is not addressed here

ADR-0038 Decision 4 and spec 013's Requirement 8 both fix the axis separation: `defineKeyed`
selects _which_ implementation answers, `defineInterceptor` decides what happens _around_
whichever one did, and **a keyed entry must be interceptable exactly like any other provider**.
Spec 013's design already draws its resolution sequence with "apply every Interceptor Definition
matching the driver's Structural Half" and has `keyed-runtime/` importing `interception/`.

**Neither `requirements.md` nor `design.md` for this spec mentions keying anywhere.** That is a
gap in the upstream documents, not a task, and no task above invents a keyed-aware code path —
inventing one would encode an accidental answer to exactly the class of question the design gate
exists to settle. What this plan does do is leave the boundary satisfiable rather than closed:

- Task 5.2 matches over `record.registrations` and passes `registration.definition.structure`,
  so any binding kind that reaches the registry as a Provider Definition is matched by the same
  code with no kind-specific branch.
- Task 6.3 keeps `applyWrapChain` and `WrapPlan` in the subject barrel for in-member relative
  import, which is the route spec 013's design already assumes and which task 8.6 deliberately
  keeps off the Public Entry Point.

What is unanswered and belongs to `architecture-guardian` before either spec implements: a
Driver inside a Key Table is not a `record.registrations` entry under its own Token Identity, so
whether `buildWrapPlan` walks Key Table entries, or spec 013's keyed runtime calls
`applyWrapChain` itself with a chain it looked up, is undecided. Spec 013's design assumes the
second. **This plan is written so the second works and forecloses neither.**

### Files this plan adds beyond the design's folder tree, and why

ADR-0010 admits exactly one exported symbol per file. The design's interface blocks declare
several symbols in files its tree shows as one, so five files are added. This is a placement
consequence of a binding ADR, not a design change — confirm at the implementation review:

| Design's file            | Also declares                    | This plan writes it at                                           |
| ------------------------ | -------------------------------- | ---------------------------------------------------------------- |
| `wrap-function.type.ts`  | `WrapContext`                    | `wrap-context.interface.ts` (task 1.1)                           |
| `wrap-plan.interface.ts` | `WrapChain`, `WrapChainEntry`    | `wrap-chain.type.ts`, `wrap-chain-entry.interface.ts` (task 1.2) |
| `build-wrap-plan.ts`     | `RegisteredInterceptor`          | `registered-interceptor.interface.ts` (task 1.2)                 |
| `sealed-declarations.ts` | a seal and an is-sealed function | `seal-declaration.ts`, `is-sealed-declaration.ts` (task 3.2)     |

One count in the design is also wrong and is planned from the tree rather than the prose:
**Architecture says `errors/` gains six classes; the folder tree and the error hierarchy both
list seven.** Task 2.1 writes seven. `docs-governance` should correct the sentence.

### Criteria 4.3 and 4.4 have no trigger inside this member

Both criteria describe a module Composition Declaration "loaded after Bootstrap". Nothing in
spec 003 loads one: lazy module loading is assigned to `@stackra/application` by ADR-0009
Decision 7. The design supplies `extendWrapPlan` and names no caller.

Task 8.5 therefore writes the **seam and nothing else** — a function that admits one boundary
record into a live Container Instance, extending the Wrap Plan before any of its registrations
becomes resolvable. The module-loading trigger that calls it is spec 004's, and this plan does
not write it. Task 10.3\*'s late-admission property drives the seam directly. If spec 004's
loader reaches the registry by some route other than this seam, criterion 4.5's guard is what
catches it: a Registration Key reaching production with no plan entry fails rather than
resolving unwrapped.

### Enforcement gaps this plan does not close, and must not be claimed to

- **`pnpm validate` does not enforce ADR-0010 here.** `STRUCT_SCOPE` in
  `tools/scripts/validate-repository.mjs` lists `packages/os/contracts`, `packages/os/metadata`
  and `packages/os/testing`; both structure checks return early outside it, so not one file this
  plan adds is seen by a `STRUCT_*` diagnostic. Widening that list is spec 002's deliverable and
  is **not replanned here**. Until it lands, one-export-per-file, the kind suffixes, the explicit
  barrels and the absence of wildcard re-exports are written into the tasks because the ADR
  binds, not because a gate catches them.
- **ADR-0011 _is_ enforced** — `tools/scripts/doc-standard.mjs` reads
  `ENFORCED_SCOPES = ["packages/os"]`, so the file contract block and TSDoc checks apply the day
  these files exist. Tasks 1.1–1.3, 2.1 and 8.6 are the ones that fail without them.
- **ADR-0034 has no check anywhere in `tools/`.** Every test file above is placed in a
  `__tests__/` directory beside its subject by the task text alone.
- **`.agents/rules/secrets.md` is enforced by nothing mechanical**, which is why Requirement 8 is
  the reason this spec is classed critical. Task 10.5\*'s type-level half is the substitute: a
  field set that admits only `string` and `number` makes a value placement a compile error
  rather than something a message grep might or might not notice.

### Criteria whose position is worth stating

- **2.2** is carried solely by an optional task (10.6\*). It is an Example criterion asserting
  an _absence_ — a consuming package that declares no Application-Layer Port attaches an
  interceptor and it is accepted — so there is nothing to build for it; the fixture is the whole
  of the evidence. Task 8.4 must not add a registration step that would make it false.
- **7.6**'s second clause is not verifiable in this member. Hook sequencing belongs to the
  application spec 004 constructs; this member's contribution is the Underlying-Facing Callback
  Rule, which makes hook position independent of matching **only if** the application discovers
  hooks from Construction Ledger entries rather than from resolved values. Task 10.2\* tests the
  half that is testable here (disposal targets the Underlying Instance) and the hook-position
  half against whatever ledger walk exists. Design Open Question 8 owns the rest, and it is
  blocking for that criterion's verification alone.
- **7.7 and 7.8** describe disposal behaviour this spec does not change. They are cited on task
  8.3 because the ledger append is what makes the container's existing disposal walk name the
  right Token Identity — had the append kept the Intercepted Instance, both criteria would still
  pass while disposing the wrong value.
- **3.3**'s literal reading and a Seeded Value disagree: a Token seeded into a Child Scope is
  answered before a registration is consulted and is therefore never wrapped. A seed is not
  produced by a Provider Definition, so no Match Predicate matched one; a `defineValue` binding
  _is_ a Provider Definition and _is_ wrapped. Task 10.1\*'s route enumeration must not assert a
  seeded identity is wrapped. Design Open Question 3, `architecture-guardian`'s to confirm.
- **An Underlying Instance orphaned by a throwing Wrap Function is never disposed.** Task 6.1
  and task 8.3 leave it, following the container's "a failed construction leaves nothing" rule.
  The leak is one instance per failed resolution of a definition whose wrap throws. Design Open
  Question 4 records it as a known cost; no task disposes it, because that would put an `await`
  in the synchronous resolution path for behaviour no criterion asks for.

Nothing is deferred out of this plan. All 55 criteria in `requirements.md` appear in at least
one leaf trailer.

### Checkbox states

| Marker | Meaning                                               | Who sets it                                                   |
| ------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| `[ ]`  | Not started                                           | initial state, written by `spec-tasks`                        |
| `[~]`  | Queued — selected for the current wave, not yet begun | the orchestrator (`spec-run`), before dispatching the wave    |
| `[-]`  | In progress                                           | the executing agent, on starting the task                     |
| `[x]`  | Completed                                             | the executing agent, after the task's own verification passes |

The file is the single source of truth for progress. Do not track progress anywhere else, and
do not reformat the task lines — the parser regex is exact.

### Optional tasks

A `*` marks a task the plan can ship without: unit tests, property-based tests, extra fixtures,
nice-to-haves. It sits after the task id in every line above. Optional tasks are still real work
and still carry a `_Requirements:_` trailer.

**A top-level task is never optional.**

### Traceability

Every leaf task ends with `_Requirements: <n>.<m>, …_`, referring to numbered acceptance
criteria in `requirements.md`. Numeric references only. The union of every leaf trailer covers
all 55 criteria.

### Checkpoints

Tasks 4, 7, 9 and 11 are checkpoints. They have no sub-tasks, no `_Requirements:_` trailer, and
no entry in the dependency graph.

### What is NOT in this plan

This plan contains coding tasks only. The following are out of scope by rule and never appear:

- user acceptance testing, sign-off sessions, stakeholder demos
- deployment, release, environment provisioning, rollout, feature-flag flips
- gathering performance metrics, load testing in a live environment, benchmarking runs
- manual end-to-end runs, manual QA passes, exploratory testing
- training, onboarding, writing user documentation, runbooks or ADRs
- business process changes, policy updates, vendor negotiation
- marketing, launch communication, pricing

Four items the design names that are therefore absent: the ADR-0037 amendment flipping
`defineInterceptor` from proposed to decided (Open Question 9, `docs-governance`); the
`STRUCT_SCOPE` widening that would make ADR-0010 enforced for this member (spec 002's); the
reconciliation of specs 002 and 003 to ADR-0009 D4's amended `inject` encoding (Open Question 5,
`architecture-guardian`); and the declarative match descriptor of Open Question 1 — the last is
an unresolved design question that must be settled **before the surface is published**, because
it is a breaking change to every attached interceptor afterwards, and no criterion in
`requirements.md` covers it.
