# Design Document

## Overview

Spec 003 reduced the resolution engine to five operations and put every behaviour a reviewer
would notice above that line. This spec adds one more behaviour above the same line, and it
adds it in the one place where it can be added without a second way in: the closure the
Container Runtime hands the engine as `EngineRegistration.construct`. Every value a consumer
ever receives for a Provider Definition passes through that closure exactly once per cache
slot — `get`, `resolve`, `find`, a position in another definition's Injection List, a Deferred
Reference read late, a resolution from any Child Scope. Wrapping there is therefore not one
route among several; it is the only route, and the criteria of Requirement 3 are satisfied by
construction rather than by enumerating the surfaces and remembering to cover each.

Matching, by contrast, does not belong at resolution at all. Requirement 6 fixes it at
registration (6.2), bounds it at one evaluation per Provider Definition per Container Instance
(6.6) and at P × I in total (9.4), and Requirement 4 requires it to have happened before the
first instance exists (4.1, 4.5). So the design computes a **Wrap Plan** during spec 003's
creation pipeline — a side table from Registration Key to an ordered Wrap Chain — and the
construct closure does a map lookup rather than a predicate evaluation. Nothing is written into
a Provider Definition, which is what makes criteria 1.2 and 2.4 structural facts rather than
promises: interception is a table beside the registry, never a mutation of it.

**The decision this design turns on is whether `match` and `wrap` may live in the serializable
Structural Half.** They may not, and the argument is worth stating rather than asserting.
A Wrap Function is a closure over whatever the author had in scope — a tracer, a logger, a
metrics registry — and spec 002's `assertSerializable` rejects a function-valued structural
field outright with `UnserializableStructureFieldError`; there is no encoding of a closure it
would accept. ADR-0037 Decision 1 says the same thing from the other direction: a DI verb's
structural half is serializable and its implementation half is runtime-only. `wrap` is
Implementation Half, unarguably.

`match` is the interesting half, because the question it answers — _which providers does this
interceptor apply to?_ — is exactly what a Definition Reader would want to know without running
anything, and a predicate cannot tell it. A function is not readable; it is only callable, and
calling it requires a Provider Definition to feed it. The requirements settle the placement —
criterion 1.3 puts both in the Implementation Half, criterion 6.1 defines the predicate by what
it is _passed_, and the Out of Scope list rules out a compiled representation of an interceptor
on exactly ADR-0009 D4's ground — but settling the placement does not dissolve the cost, and
this design states it plainly: **an Interceptor Definition's reach is not statically readable,
and no Rung-2 IR built from Structural Halves can carry it.** What the design buys back is a
runtime substitute at the earliest moment the answer exists: the **Interception Report** (4.6)
and the zero-match Diagnostic Record (6.5) make the reach observable at Bootstrap, which is
what Requirement 6's user story asks for — visible at startup rather than at the incident.

If a build-time answer is ever required, `match` must become declarative — a token list, a
Binding Kind list, a Scope list, a tag — because a descriptor compiles down into a predicate
and a predicate does not decompile into a descriptor. That is a breaking change to every
attached interceptor, so the cheap insurance is taken now: an Interceptor Definition is given
**the same two halves a Provider Definition has** (criterion 1.3 presupposes this by naming an
Implementation Half at all), with a Structural Half carrying the Interceptor Identity and the
kind today and room for a match descriptor later. Adding one is then additive. Open Question 1
puts the choice to the repository owner before the surface is published, because after
publication it is not a choice.

**Approach:** a frozen Wrap Plan computed at registration from predicates evaluated against
Structural Halves, applied inside spec 003's `construct` closure, with the Underlying Instance
kept beside the Construction Ledger so every Container-invoked callback still targets it.

**Key trade-off:** interception is expressive — a predicate can match on `kind`, `scope`,
`durable`, `aliasOf`, arity, or any token pattern — and in exchange it is invisible to any
reader that does not execute it. The alternative, a declarative match descriptor, is readable
by a compiler and cannot express three of those five. The requirements chose expressiveness;
this design makes the cost visible at Bootstrap instead of pretending it is not paid.

**Research summary:**

- **ADR-0009 D4 was amended while this design was being written, and the amendment changes the
  value a Match Predicate is handed.** The clause now enumerates the Structural Half as exactly
  `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`, and fixes `inject` as one entry per
  dependency of the shape `{ token: string | null; optional: boolean }`, explicitly in
  preference to "a positional `string[]` paired with a separate `optional: number[]`". That is
  spec 003's Open Question 1 answered — and answered _against_ the form 003's design proposed.
  Spec 002's design (`inject: readonly string[]`) and spec 003's Open Question 1 (the two-array
  form) are both now stale against an Accepted ADR. This design assumes the ADR's element shape
  and depends on nothing else about the field set; see Open Question 5.
- **An `InterceptorStructure` is not a `DefinitionStructure`, so D4's "exactly" is not
  violated.** D4 enumerates the structural half of a _provider_ definition and says adding to
  that set is a spec-level change. This spec adds nothing to it. The two-field structural half
  introduced here belongs to a different value, produced by a different verb, carrying no token
  and registered under no key.
- **ADR-0037 records `defineInterceptor` as "proposed, not decided"**, in a table that also
  records an earlier draft wrongly promoting it to decided. This spec is the decision the ADR
  is waiting for; the ADR needs an amendment when the spec is accepted (Open Question 9). The
  verb's family is already assigned — DI verb, owned by `@stackra/container`.
- **The attachment point already exists in spec 003's seam and needs one optional field.**
  `ResolutionBoundary` is declared by `packages/os/container/src/boundary/` as
  `{ name, providers, imports?, exports?, global? }` and described there as "the seam spec 004
  fills". An interceptor attaches by a sixth optional field, `interceptors?`, which
  `@stackra/application`'s `defineModule` and `defineApplication` pass through without owning
  any interception semantics. This is what settles the placement ambiguity `requirements.md`
  Discovery recorded between ADR-0007's `container` and `application` rows: the capability is
  the container's, because the container is the component holding the instance at the moment it
  can still be wrapped; the _attachment_ is a field on a declaration, and a field is not
  ownership.
- **Spec 003's construct closure is the single gateway, and its Seeded Value path is the one
  documented bypass.** `resolveNode` answers a seeded identity _before_ `visibleSource` is
  consulted, so a Token seeded into a Child Scope never reaches a registration and is never
  wrapped. A Seeded Value has no Provider Definition, so no Match Predicate can have matched
  one; a `defineValue` binding, by contrast, is a Provider Definition and is wrapped like any
  other. The distinction is sharp and is recorded in Open Question 3 because a literal reading
  of criterion 3.3 can be argued the other way.
- **Spec 003 evicts the Registration Key on any throw after construction begins and appends no
  ledger entry.** That is the mechanism criterion 3.7's "does not corrupt the cache" needs, and
  it already exists: a Wrap Function that throws is a throw inside `construct`, which is the
  case 003's rule was written for. What 003 did not anticipate is that the Underlying Instance
  in that case _has_ been built and is now unreachable — Open Question 4.
- **The Construction Ledger already holds the value disposal targets**, so criterion 7.5 is a
  statement about what goes _into_ the ledger rather than a new mechanism. This design keeps the
  Underlying Instance there and generalises the rule: every callback the Container invokes on an
  instance targets the Underlying Instance; every value handed to a consumer is the Intercepted
  Instance. Criterion 7.6's lifecycle-hook position then follows without a second rule, because
  hook discovery walks the same ledger in the same order whether or not a definition matched.
- **`STRUCT_SCOPE` still excludes this member.** `tools/scripts/validate-repository.mjs:521`
  reads `["packages/os/contracts", "packages/os/metadata", "packages/os/testing"]` and both
  structure checks return early outside it, so ADR-0010's `STRUCT_*` diagnostics do not see a
  single file this spec adds. `tools/scripts/doc-standard.mjs:120` is different —
  `ENFORCED_SCOPES = ["packages/os"]` — so ADR-0011's docblock and TSDoc checks _do_ apply the
  day the files exist. This design inherits spec 003's Open Question 5 rather than re-raising it.
- **Prior art, and why none of it transfers cleanly.** InversifyJS `.onActivation(binding, fn)`
  is per-binding and therefore not cross-cutting; its `onActivation` on the container is
  cross-cutting but matches by service identifier only — the declarative form Open Question 1
  asks about, with exactly the expressiveness limit that argues for a predicate. Awilix's
  `asClass(...).disposer()` has no analogue for construction and no wrapper at all, which is
  what makes this new capability rather than a port (the plan's Part 11 conclusion). NestJS
  interceptors are request-pipeline middleware over a controller method, not DI interception —
  the confusion `requirements.md` Out of Scope names and the archived `interceptors/` folder
  embodied. Spring's BeanPostProcessor is the closest genuine relative: it receives the bean and
  its name after construction and returns the object to be used in its place, which is the shape
  here, and it has the same invisibility cost — a Spring reader cannot tell from a bean
  definition what post-processed it either.
- **No new dependency.** The capability is closures and a map. `pnpm-workspace.yaml` needs no
  catalog entry for this spec, and the member's dependency closure is unchanged from spec 003's.
- **`fast-check` is still absent** from every catalog and every member. Spec 002's Open Question
  4 owns that decision; the generators below assume it lands, and degrade to table-driven cases
  over the same fixed domains if it does not.

## Applicable Standards

Referenced, not restated. Each row names what the standard governs _in this change_.

| Standard                                                              | Governs here                                                                                                                    | Enforced by                                                                       |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                  | D4's structure/implementation split — the placement of `match` and `wrap`; the Follow-up clause that authorises this capability | Properties 2, 20 · review                                                         |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`             | `defineInterceptor` is a DI verb owned by `@stackra/container`; D3 — no consumer reaches a container instance to attach one     | review · Property 16 · Open Question 9 (the ADR still records the verb undecided) |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | `container` owns resolution and therefore interception; no new `packages/os/*` member is created                                | review                                                                            |
| `apps/academorix/docs/src/adr/0016-ports-and-adapters.md`                        | the arrangement this capability is deliberately _not_ — no consuming package declares a port to attach an interceptor           | review · case `port-free-attachment`                                              |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | one new subject folder `src/interception/` under the platform archetype, never a layer directory                                | `pnpm validate` `UNKNOWN_SRC_LAYER` · `PRESENTATION_WITHOUT_LAYERS`               |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | one export per file, `<kebab-symbol>.<kind>.ts`, explicit barrels, no wildcard re-export                                        | `pnpm validate` `STRUCT_*` — **blind to this member until `STRUCT_SCOPE` grows**  |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | the five-field file contract block and TSDoc on every new export                                                                | `pnpm validate` → `doc-standard.mjs`, `ENFORCED_SCOPES = ["packages/os"]`         |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | criterion 2.1 — the Interception Surface sits on the one root entry point beside the Resolution Operations                      | case `entry-point-surface`                                                        |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | relative specifiers carry no extension and no trailing `/index`                                                                 | `pnpm imports:check`                                                              |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | every new test in `__tests__/` beside its subject                                                                               | no repository check exists — spec 003's Property 27 covers the member             |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | `tier:lib`; nothing here imports a service, an app or product code                                                              | `turbo.jsonc` `boundaries`                                                        |
| `.agents/rules/secrets.md`                                            | the whole of Requirement 8 — a credential or a personal-data field must not reach a log through the Container's own records     | **review only** — see below · Property 20                                         |
| `.agents/rules/workspace-layout.md`                                   | `packages/os/<name>` ⇒ `@stackra/*`, no product or brand literal                                                                | `pnpm validate` tier-tag check · review                                           |

**Unenforced standards are a finding, not a footnote.** Three rows above name a gap:

1. ADR-0010's `STRUCT_*` codes skip `packages/os/container` entirely
   (`validate-repository.mjs:521`). Spec 003's Open Question 5 already proposes the one-line
   fix; this spec inherits it rather than raising a second.
2. ADR-0034 has no enforcement anywhere in `tools/`.
3. **`.agents/rules/secrets.md` is enforced by nothing mechanical here, and Requirement 8 is
   the reason this spec is classed critical.** The check that should exist is type-level and
   cheap: `InterceptionDiagnostic` and every interception error's field set declare no member
   typed `unknown`, `any`, `object` or a function — so a value _cannot_ be placed in one without
   a type error. Property 20's assertion is written that way rather than as a message-content
   grep, because a grep over messages passes for every message a test happens to produce.

## Glossary

Inherits every term from `requirements.md` and contradicts none, and inherits spec 002's and
spec 003's design vocabulary verbatim: a **Provider Definition** is `{ structure, implementation }`;
**Registration Key** is `"<boundary>#<Token Identity>"`; **Resolution Boundary**, **Boundary
Record**, **Resolution Plan**, **Visible Source**, **Construction Ledger**, **Engine Port**,
**Construction-completion Order** and **Creation Defect / Resolution Defect** are spec 003's.
`requirements.md`'s **Composition Declaration** is realised as a Resolution Boundary — a module
declaration and an application declaration both reach the container as one. Terms this design
adds:

| Term                            | Definition                                                                                                                                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Interception Subject            | `packages/os/container/src/interception/` — every file this spec adds except the error classes, which join the member's flat `errors/`.                                                                                       |
| Interceptor Structure           | The Structural Half of an Interceptor Definition: the Interceptor Identity and the kind discriminant. Serializable, and validated as such at creation by spec 002's `assertSerializable`.                                     |
| Interceptor Implementation      | The Implementation Half of an Interceptor Definition: the Match Predicate and the Wrap Function. Never serialized, never entered into any compiled representation.                                                            |
| Attachment Order                | The total order over the Interceptor Definitions registered in one Container Instance: module-attached before application-attached, and within one Composition Declaration the order the author wrote them.                   |
| Wrap Chain                      | The ordered list of Wrap Functions whose Match Predicates matched one Registration Key, in Attachment Order. Possibly empty.                                                                                                  |
| Wrap Plan                       | The map from Registration Key to Wrap Chain. An entry's **presence** records that every registered Match Predicate has been evaluated against that Registration Key; an empty chain is a different fact from an absent entry. |
| Construct Closure               | The `EngineRegistration.construct` function spec 003 stages arguments for. The single point at which an Underlying Instance becomes an Intercepted Instance.                                                                  |
| Underlying Register             | A resolver-owned map from Registration Key to the Underlying Instance of the cached instance that resolver constructed. Read only by the Container, never published; the source of what a Container-invoked callback targets. |
| Sealed Declaration              | A Composition Declaration whose Interceptor Definitions have been read into a Wrap Plan. A further attachment to a Sealed Declaration is refused; a second Bootstrap of one is not.                                           |
| Interception Report             | The per-Bootstrap record of how many Provider Definitions each registered Interceptor Definition matched. Criterion 4.6's "report".                                                                                           |
| Interception Diagnostic         | One Diagnostic Record about interception, carrying identities only — Interceptor Identity, token identity, Composition Declaration name — and declaring no field able to hold a produced value.                               |
| Underlying-Facing Callback Rule | The invariant that every callback the Container invokes on an instance — disposal, and every declared lifecycle hook — targets the Underlying Instance, while every value handed to a consumer is the Intercepted Instance.   |

## Architecture

One new subject folder in an existing member. `src/interception/` holds the verb, the two
halves, the Attachment Order collector, the Wrap Plan builder, the wrap application and the
Underlying Register; `errors/` gains six classes; `plan/` calls the Wrap Plan builder at the end
of spec 003's validation pipeline; `runtime/` calls the wrap application from inside the
Construct Closure and reads the Underlying Register when it appends to the Construction Ledger.
No file moves and no existing public signature is removed — three are widened, and those three
deltas on spec 003's design are named in Open Question 6.

Placement is ADR-0007's `container` row, and the argument is `requirements.md`'s own: the
container is the component holding the instance at the moment it can still be wrapped, and
there is exactly one implementation of the capability forever. `@stackra/application` owns where
an interceptor is _written_ — a module or application declaration — and passes the array through
to a field the container reads. That is why this spec creates no new `packages/os/*` member and
needs no ADR-0007 amendment.

```mermaid
graph TD
    subgraph app["@stackra/application — spec 004"]
        MOD["defineModule / defineApplication<br/>pass interceptors[] through"]
    end
    subgraph cn["@stackra/container — packages/os/container"]
        DEF["definition/ · identity/ · structure/<br/>spec 002 — ProviderDefinition, assertSerializable"]
        INT["interception/<br/>defineInterceptor · attachInterceptor<br/>collectInterceptors · buildWrapPlan<br/>applyWrapChain · UnderlyingRegister"]
        BND["boundary/<br/>BoundaryRecord + interceptors field"]
        PLAN["plan/<br/>buildPlan — calls buildWrapPlan last"]
        RT["runtime/<br/>ContainerRuntime · resolveNode<br/>Construct Closure · ConstructionLedger"]
        ENG["engine/<br/>IResolutionEngine"]
        ERR["errors/<br/>+ 6 interception errors"]
    end
    MOD -->|"interceptors on the declaration"| BND
    PLAN --> INT
    INT --> DEF
    INT --> ERR
    RT --> INT
    RT --> PLAN
    RT --> ENG
    BND --> DEF
```

One intercepted resolution, showing the three points that carry the design: the Wrap Plan
lookup precedes any predicate evaluation (there is none at resolution), the wrap happens inside
the Construct Closure so the engine caches the Intercepted Instance, and the ledger is appended
with the Underlying Instance read back from the Underlying Register.

```mermaid
sequenceDiagram
    participant C as Caller
    participant S as Resolver
    participant P as Wrap Plan
    participant E as Engine Port
    participant F as Definition implementation
    participant W as Wrap Chain
    participant U as Underlying Register
    participant L as Construction Ledger
    C->>S: resolve(REPOSITORY)
    S->>S: visibleSource → key core#Repository
    S->>E: isCached(core#Repository)
    E-->>S: false
    S->>P: chainFor(core#Repository)
    P-->>S: [traceWrap, meterWrap] — entry present
    S->>E: resolve(core#Repository), arguments staged
    E->>F: construct()
    F-->>E: Underlying Instance
    E->>W: applyWrapChain(underlying, chain)
    W->>W: traceWrap(underlying) → t
    W->>W: meterWrap(t) → m
    W->>U: record(core#Repository, underlying)
    W-->>E: m — the Intercepted Instance
    E-->>S: m, cached by lifetime
    S->>U: take(core#Repository)
    U-->>S: underlying
    S->>L: append { key, instance: underlying, dispose }
    S-->>C: m
```

A Composition Declaration's own life is two states, and the transition is one-way per Container
Instance rather than per declaration — which is the distinction criterion 5.4 depends on.

```mermaid
stateDiagram-v2
    [*] --> Open: the declaration value is written
    Open --> Open: attachInterceptor(declaration, i) — appended in Attachment Order
    Open --> Sealed: createRootResolver reads interceptors into a Wrap Plan
    Sealed --> Sealed: attachInterceptor → InterceptorAttachmentSealedError
    Sealed --> Sealed: createRootResolver again — permitted, same Attachment Order
    note right of Sealed
        Sealing refuses a further attachment.
        It does not refuse a second Bootstrap:
        criterion 5.4 requires that to succeed
        and to produce the identical order.
    end note
```

### Dependency direction

- `interception/` reads `definition/` (for `DefinitionStructure` and `assertSerializable`),
  `identity/` (for nothing today — it derives no Token Identity) and `errors/`. It reads
  neither `runtime/`, `plan/`, `boundary/` nor `engine/`, so the Wrap Plan can be built and
  asserted with no resolver in existence and no engine constructed. That is the same property
  spec 003 bought by keeping `boundary/` pure, and it is what keeps criterion 9.6's stub-engine
  run honest for interception too.
- `plan/` → `interception/` and `runtime/` → `interception/`, never the reverse.
- The member's published surface gains exactly three symbols: `defineInterceptor`,
  `attachInterceptor` and the `InterceptorDefinition` type, plus the `InterceptionReport` and
  `InterceptionDiagnostic` types a caller reads. The Wrap Plan, the Underlying Register and
  `applyWrapChain` are internal and reachable only by relative import inside the member.
- Nothing here imports a product package, an app or a service; no file holds a product or brand
  literal (`.agents/rules/workspace-layout.md`).

## Components

### Interception Surface

**Responsibility:** produce an Interceptor Definition from a declaration, attach one to a
Composition Declaration, and refuse both when they are malformed or too late.

**Location:** `packages/os/container/src/interception/`. It is a subject of the container
rather than a member of its own because there is one implementation of the capability forever
and the component that can perform it is the one holding the instance — `requirements.md`'s
Requirement 2 argument, applied to placement.

**Folder structure:** what this spec adds to the member spec 003 leaves behind.
**Bold-marked** lines are new; unmarked lines are spec 002's or spec 003's, shown only where
this spec touches them.

```
packages/os/container/
├── src/
│   ├── interception/                                                                ← NEW
│   │   ├── interceptor-declaration.interface.ts     InterceptorDeclaration — what an author writes
│   │   ├── interceptor-structure.interface.ts       InterceptorStructure — serializable half
│   │   ├── interceptor-implementation.interface.ts  InterceptorImplementation — match + wrap
│   │   ├── interceptor-definition.interface.ts      InterceptorDefinition — the frozen pair
│   │   ├── match-predicate.type.ts                  MatchPredicate
│   │   ├── wrap-function.type.ts                    WrapFunction
│   │   ├── define-interceptor.ts                    defineInterceptor — published
│   │   ├── attach-interceptor.ts                    attachInterceptor — published
│   │   ├── is-interceptor-definition.ts             predicate over an unknown value (criterion 2.5)
│   │   ├── sealed-declarations.ts                   module-level WeakSet + seal/isSealed
│   │   ├── collect-interceptors.ts                  Attachment Order over a boundary set
│   │   ├── wrap-plan.interface.ts                   WrapPlan
│   │   ├── build-wrap-plan.ts                       P × I evaluation, once per key
│   │   ├── extend-wrap-plan.ts                      the late-module path (criteria 4.3, 4.4)
│   │   ├── apply-wrap-chain.ts                      sync and thenable forms (criteria 3.6, 3.7, 5.5)
│   │   ├── underlying-register.class.ts             UnderlyingRegister — record / take
│   │   ├── interception-diagnostic.interface.ts     InterceptionDiagnostic — identities only
│   │   ├── interception-report.interface.ts         InterceptionReport
│   │   ├── __tests__/
│   │   │   ├── define-interceptor.test.ts           Requirement 1 — creation and rejection
│   │   │   ├── attach-interceptor.test.ts           criteria 4.2, 5.1–5.3
│   │   │   ├── collect-interceptors.test.ts         Attachment Order determinism (5.4)
│   │   │   ├── build-wrap-plan.test.ts              Requirement 6 without a resolver
│   │   │   ├── apply-wrap-chain.test.ts             3.6, 3.7, 5.5 without a resolver
│   │   │   ├── underlying-register.test.ts          record / take / one entry per key
│   │   │   ├── diagnostic-containment.test.ts       Requirement 8 — message and field audit
│   │   │   └── interception.test-d.ts               type-level: no diagnostic field holds a value
│   │   └── index.ts
│   ├── boundary/
│   │   ├── resolution-boundary.interface.ts         ← DELTA: + `interceptors?`
│   │   ├── build-boundary-records.ts                ← DELTA: rejects an InterceptorDefinition in `providers`
│   │   ├── boundary-record.interface.ts             ← DELTA: + normalised `interceptors`
│   │   └── … spec 003's files
│   ├── plan/
│   │   ├── build-plan.ts                            ← DELTA: seals declarations, calls buildWrapPlan last
│   │   ├── resolution-plan.interface.ts             ← DELTA: + `wraps: WrapPlan`, + `report`
│   │   └── … spec 003's files
│   ├── runtime/
│   │   ├── container-runtime.class.ts               ← DELTA: owns an UnderlyingRegister
│   │   ├── resolve-node.ts                          ← DELTA: ledger append reads the register
│   │   ├── create-root-resolver.ts                  ← DELTA: options.onDiagnostic, resolver.interception
│   │   ├── __tests__/
│   │   │   ├── interception-routes.test.ts          Requirement 3 — every route                    ← NEW
│   │   │   ├── interception-lifetimes.test.ts       Requirement 7, Requirement 9                   ← NEW
│   │   │   └── interception-sequencing.test.ts      Requirement 4                                  ← NEW
│   │   └── … spec 003's files
│   ├── errors/
│   │   ├── interceptor-field-missing.error.ts       1.6, 1.7 — extends DefinitionError             ← NEW
│   │   ├── interceptor-not-a-provider.error.ts      2.5                                            ← NEW
│   │   ├── interceptor-attachment-sealed.error.ts   4.2                                            ← NEW
│   │   ├── interception-not-evaluated.error.ts      4.5                                            ← NEW
│   │   ├── match-predicate-failed.error.ts          6.7                                            ← NEW
│   │   ├── wrap-failed.error.ts                     3.7                                            ← NEW
│   │   ├── wrap-returned-nothing.error.ts           5.5                                            ← NEW
│   │   └── … spec 002's and spec 003's files
│   └── index.ts                                     ← DELTA: + 3 values, + 4 types
└── … manifest and member files unchanged — no new dependency
```

**Interface:**

```typescript
/**
 * Decides whether an Interceptor Definition applies to one Provider Definition.
 *
 * Receives the Structural Half and nothing else (criterion 6.1): the production kind, the
 * Token Identity, the Injection List, the lifetime, `durable` and `aliasOf`. It is handed the
 * frozen object spec 002 produced, so a predicate cannot alter what it is shown.
 *
 * Called at registration, at most once per Provider Definition per Container Instance
 * (criterion 6.6). It must not depend on when it is called, and it must not throw — a throw
 * fails Bootstrap (criterion 6.7).
 */
export type MatchPredicate = (structure: DefinitionStructure) => boolean;

/**
 * Produces the value handed to consumers in place of one Underlying Instance.
 *
 * Invoked once per instance the matched Provider Definition produces, with the settled value
 * when the definition produces asynchronously (criterion 3.6), and with the previous Wrap
 * Function's return value when several matched (criterion 5.2).
 *
 * Returning `undefined` fails the resolution (criterion 5.5); there is no "decline to wrap"
 * — a Match Predicate that returned `false` is how an interceptor declines.
 *
 * @param instance - the Underlying Instance, or the previous Wrap Function's result
 * @param context - identities only; carries no produced value (Requirement 8)
 */
export type WrapFunction<T = unknown> = (instance: T, context: WrapContext) => unknown;

/** What a Wrap Function is told about what it is wrapping. Identities, never values. */
export interface WrapContext {
  /** The Token Identity of the Provider Definition that produced the Underlying Instance. */
  readonly token: string;
  /** The Resolution Boundary that declares that Provider Definition. */
  readonly boundary: string;
  /** This Interceptor Definition's own identity, so a wrap can label its own output. */
  readonly interceptor: string;
}

/** What an author writes. `name` is optional; `match` and `wrap` are not. */
export interface InterceptorDeclaration<T = unknown> {
  /**
   * The Interceptor Identity, when the author supplies one. Omitting it is permitted — no
   * criterion rejects it — and a derived identity is used instead, which is weaker in every
   * Diagnostic Record. See Open Question 2.
   */
  readonly name?: string;
  readonly match: MatchPredicate;
  readonly wrap: WrapFunction<T>;
}

/** The Structural Half of an Interceptor Definition: serializable, and carrying no function. */
export interface InterceptorStructure {
  /** The Interceptor Identity — the only handle an error or a Diagnostic Record may use. */
  readonly id: string;
  /** Discriminates this value from a Provider Definition's structure without a type guard. */
  readonly kind: "interceptor";
}

/** The Implementation Half: runtime-only, never serialized, never entered into any IR. */
export interface InterceptorImplementation<T = unknown> {
  readonly match: MatchPredicate;
  readonly wrap: WrapFunction<T>;
}

/**
 * One cross-cutting wrapping, described.
 *
 * Shaped as a Provider Definition is — a Structural Half and an Implementation Half — because
 * criterion 1.3 names an Implementation Half, and because a match descriptor, if one is ever
 * wanted, must then be an addition to `structure` rather than a reshaping of the value.
 *
 * **Invariant:** frozen on return, both halves and the whole. It carries no Token, is
 * registered under no Registration Key, and resolves to nothing.
 */
export interface InterceptorDefinition<T = unknown> {
  readonly structure: InterceptorStructure;
  readonly implementation: InterceptorImplementation<T>;
}

/**
 * Describe a cross-cutting wrapping, apart from the Provider Definitions it will wrap.
 *
 * Nothing is matched here and nothing is wrapped here: the returned value is inert until it is
 * attached to a Composition Declaration and that declaration is bootstrapped.
 *
 * @param declaration - a Match Predicate, a Wrap Function, and optionally a name
 * @returns a frozen Interceptor Definition
 * @throws {InterceptorFieldMissingError} When `match` is absent or is not a function, or when
 * `wrap` is absent or is not a function. The error names the field (criteria 1.6, 1.7).
 */
export function defineInterceptor<T = unknown>(
  declaration: InterceptorDeclaration<T>,
): InterceptorDefinition<T>;

/**
 * Attach an Interceptor Definition to a Composition Declaration after the declaration literal
 * has been written — the supported alternative to listing it in `interceptors`.
 *
 * This function exists so that criterion 4.2 has something to refuse. Mutating the
 * declaration's own array is not a supported route and is additionally a `TypeError` after
 * Bootstrap, because sealing freezes that array.
 *
 * @param declaration - the module or application Composition Declaration
 * @param interceptor - appended at the end of that declaration's Attachment Order
 * @throws {InterceptorAttachmentSealedError} When the declaration has been bootstrapped. Names
 * the Interceptor Identity and the declaration name (criterion 4.2).
 */
export function attachInterceptor(
  declaration: ResolutionBoundary,
  interceptor: InterceptorDefinition,
): void;

/** Recognises an Interceptor Definition among values an author supplied as providers. */
export function isInterceptorDefinition(value: unknown): value is InterceptorDefinition;
```

The two records the Container emits, and the one field spec 003's options gain:

```typescript
/**
 * One record about interception, for an operator or a reviewer.
 *
 * **Invariant:** every field is a string or a number. No field can hold an Underlying Instance,
 * an Intercepted Instance, or anything derived from either — which is asserted at the type
 * level rather than by inspecting messages (Requirement 8, Property 20).
 */
export interface InterceptionDiagnostic {
  readonly event: "matched" | "unmatched" | "bootstrap-complete";
  readonly interceptor: string;
  readonly declaration: string;
  /** Present for `matched`; the Token Identity matched. Absent for the other two events. */
  readonly token?: string;
  /** Present for `bootstrap-complete`; the count criterion 4.6 requires. */
  readonly matchCount?: number;
}

/** What Bootstrap reports about interception. Criterion 4.6's "report", as data. */
export interface InterceptionReport {
  /** Interceptor Identity → the number of Provider Definitions its Match Predicate matched. */
  readonly matches: ReadonlyMap<string, number>;
  /** The identities whose count is zero — criterion 6.5's subjects, already computed. */
  readonly unmatched: readonly string[];
}
```

**Behaviour:** `defineInterceptor` is four steps and the ordering of the first two is criteria
1.6 and 1.7's, taken in field order so a declaration missing both names `match`.

```
function defineInterceptor(declaration):
    if declaration.match is not a function:   throw InterceptorFieldMissingError("match")    # 1.6
    if declaration.wrap is not a function:    throw InterceptorFieldMissingError("wrap")     # 1.7
    structure = { id: identityFor(declaration), kind: "interceptor" }
    assertSerializable(structure)                                   # spec 002's guard, unchanged
    return freeze({ structure, implementation: freeze({ match, wrap }) })
```

`identityFor` is `declaration.name` when the author supplied a non-empty one, and otherwise
`"<wrap.name or \"anonymous\">#<creation ordinal>"` from a module-scoped counter. The ordinal is
stable for a given import graph and therefore stable across the two Bootstraps criterion 5.4
names, because the definition is created once and bootstrapped twice — but it is not stable
across a change in import order, which is why the derived form is a fallback and not the
recommendation. Open Question 2.

**Failure modes:** none beyond the two rejections. `defineInterceptor` reads no state, calls
neither function it is given, and allocates two frozen objects.

### Attachment Order and the Wrap Plan

**Responsibility:** decide, once per Container Instance, which Wrap Functions apply to which
Registration Key and in what order — and record that the decision was made.

**Location:** `packages/os/container/src/interception/`, called from
`plan/build-plan.ts` as the last step of spec 003's creation pipeline.

**Interface:**

```typescript
/**
 * Registration Key → the ordered Wrap Chain for it.
 *
 * **The presence of a key is itself a fact**: it records that every registered Match Predicate
 * has been evaluated against that Registration Key. An empty chain means "evaluated, nothing
 * matched"; an absent key means "not evaluated", which criterion 4.5 makes a failure rather
 * than an empty result. The two are never conflated.
 */
export interface WrapPlan {
  chainFor(key: string): WrapChain | undefined;
  readonly report: InterceptionReport;
}

/** One entry of a Wrap Chain: a Wrap Function and the identity that answers for it. */
export interface WrapChainEntry {
  readonly interceptor: string;
  readonly wrap: WrapFunction;
}

export type WrapChain = readonly WrapChainEntry[];

/**
 * Collect every attached Interceptor Definition of a boundary set into Attachment Order.
 *
 * Module-attached first, in the order the boundaries were supplied and within each boundary in
 * the order the author wrote them; application-attached last, in the order the author wrote
 * them. The order is a function of the declaration values alone — no clock, no identity-keyed
 * set, no iteration over object keys — which is the whole of criterion 5.4.
 */
export function collectInterceptors(
  records: readonly BoundaryRecord[],
): readonly RegisteredInterceptor[];

/**
 * Evaluate every registered Match Predicate against every Provider Definition in its reach and
 * freeze the result.
 *
 * @throws {MatchPredicateFailedError} When a Match Predicate raises; names the Interceptor
 * Identity, the Token Identity under evaluation, and carries the raised error as `cause`
 * (criterion 6.7).
 */
export function buildWrapPlan(
  records: readonly BoundaryRecord[],
  interceptors: readonly RegisteredInterceptor[],
): WrapPlan;

/**
 * Admit a boundary registered after Bootstrap: evaluate every already-registered Match
 * Predicate against its Provider Definitions and add the keys to the plan.
 *
 * Existing entries are never recomputed — criterion 6.6's "at most once per Provider Definition
 * per Container Instance" — so the plan is frozen per entry and open for new keys.
 */
export function extendWrapPlan(plan: WrapPlan, record: BoundaryRecord): void;
```

**Behaviour:**

```
function buildWrapPlan(records, interceptors):
    plan = empty map ; counts = each interceptor identity → 0
    for each record in records, in supplied order:
        for each registration in record.registrations, in declared order:
            chain = []
            for each i in interceptors, in Attachment Order:
                if registration is not in reach(i):    continue          # 1.4, 1.5
                try:    matched = i.match(registration.definition.structure)   # 6.1
                catch e: throw MatchPredicateFailedError(i.id, registration.identity, e)  # 6.7
                if matched:
                    chain.append({ interceptor: i.id, wrap: i.wrap })
                    counts[i.id] += 1
            plan.set(registration.key, freeze(chain))                     # 6.2 — presence is the fact
    return freeze({ plan, report: { matches: counts, unmatched: identities where count is 0 } })
```

Four facts in that body carry the requirements and are easy to lose:

- **`reach(i)`** is the whole of criteria 1.4 and 1.5: a module-attached interceptor reaches the
  registrations of the boundary that attached it and no other; an application-attached one
  reaches every registration of every boundary the application composes. A consequence worth
  stating because it removes a question this design would otherwise have to answer: **a
  module-attached interceptor can never match another module's Provider Definition**, so there
  is no ordering question between two sibling modules' interceptors, and Attachment Order only
  ever has to rank one module's list against the application's.
- **The loop runs over `record.registrations`, which spec 003 already reduced to survivors** —
  one entry per Token Identity, the last Provider Definition supplied for it. Criterion 6.4 is
  therefore satisfied by construction: a replacing definition is the one in the map, and the
  replaced one is not retained to be evaluated.
- **The evaluation count is exactly `Σ over registrations |reach⁻¹|`, bounded by P × I**
  (criterion 9.4), and each pair is visited once (criterion 6.6), because the iteration is a
  nested loop over two finite lists with no re-entry and the plan is never recomputed for a key.
- **Matching never sees an implementation.** `registration.definition.structure` is passed;
  `implementation` is not reachable from it. A predicate therefore cannot invoke a factory,
  which is what keeps criterion 4.1's "before the Container produces the first instance" true
  during matching itself rather than only around it.

Sealing happens in `build-plan.ts`, between collection and evaluation: each Composition
Declaration whose `interceptors` were read is added to the Sealed set and its `interceptors`
array is frozen. Sealing is keyed on the declaration object in a `WeakSet`, so nothing is
written onto a value spec 004 requires to be inert data, and a declaration that goes out of
scope is not retained.

**Failure modes:** one — a Match Predicate that raises, which is a Creation Defect and leaves no
Container Instance, no engine and no Wrap Plan.

### Wrap Application and the Underlying Register

**Responsibility:** turn an Underlying Instance into an Intercepted Instance at the one moment
both exist, and keep the Underlying Instance reachable to the Container alone.

**Location:** `packages/os/container/src/interception/`, called from spec 003's Construct
Closure in `runtime/`.

**Interface:**

```typescript
/**
 * Apply a Wrap Chain to one Underlying Instance.
 *
 * When `underlying` is a thenable, the chain is applied to the settled value and a thenable is
 * returned (criterion 3.6) — the chain is never applied to the promise itself.
 *
 * @throws {WrapFailedError} When a Wrap Function raises; names the Interceptor Identity and the
 * Token Identity, and carries the raised error as `cause` (criterion 3.7).
 * @throws {WrapReturnedNothingError} When a Wrap Function returns `undefined`; names the
 * Interceptor Identity and the Token Identity (criterion 5.5).
 */
export function applyWrapChain(
  underlying: unknown,
  chain: WrapChain,
  context: WrapContext,
): unknown;

/**
 * One resolver's record of the Underlying Instance behind each cached instance it constructed.
 *
 * Internal and unexported from the member's entry point. Publishing it would hand a consumer a
 * Direct Instance Reference and make criterion 3.3 false by a route no test enumerates.
 */
export class UnderlyingRegister {
  /** Called from inside the Construct Closure, before the constructed value is returned. */
  record(key: string, underlying: unknown): void;
  /** Read once, by the ledger append that follows the construction. Removes the entry. */
  take(key: string): { readonly present: boolean; readonly underlying: unknown };
}
```

**Behaviour:** the Construct Closure spec 003 registers becomes four lines longer, and the
ordering inside it is the design.

```
function constructorFor(registration, runtime):
    chain = plan.wraps.chainFor(registration.key)
    if chain is absent:                throw InterceptionNotEvaluatedError(
                                             registration.identity, firstUnevaluatedInterceptorId)   # 4.5
    if chain is empty:                 return registration.construct        # 9.1 — the plain closure
    return function construct():
        underlying = registration.construct()
        if underlying is a thenable:
            return underlying.then(settled => finish(settled))              # 3.6
        return finish(underlying)
        where finish(value):
            if registration.scope is not TRANSIENT:
                runtime.underlying.record(registration.key, value)          # 7.5's input
            return applyWrapChain(value, chain, contextFor(registration))   # 3.7, 5.1, 5.2, 5.5
```

and spec 003's ledger append reads the register rather than the returned instance:

```
    instance = engine.resolve(key)                 # the Intercepted Instance, cached by lifetime
    …
    if definition.scope is not TRANSIENT:
        taken = runtime.underlying.take(key)
        ledger.append({ key, instance: taken.present ? taken.underlying : instance, dispose })
```

Five consequences, each answering a criterion that would otherwise need its own mechanism:

- **The engine caches the Intercepted Instance, so the wrap count follows the lifetime for
  free.** The Construct Closure runs exactly once per cache slot, and spec 003's Engine
  Conformance Suite already pins what a cache slot is per lifetime: one per root for Default,
  one per scope for Request, none for Transient. Criteria 7.1, 7.2, 7.3, 9.2 and 9.3 are
  therefore consequences of where the wrap sits rather than of counting anything.
- **Concurrency needs no lock.** Spec 003 records that the engine caches the _promise_ for an
  asynchronous construction, so two resolutions arriving before the first settles await one
  thenable — and that thenable is `underlying.then(finish)`, a single `finish` call. Criterion
  9.5 follows from the same fact that gives 003 its Property 8.
- **`record` is skipped for a Transient definition** because spec 003 appends no ledger entry
  for one; recording would accumulate entries nothing ever takes. The register therefore holds
  at most one entry per Registration Key per resolver, written and taken inside one construction.
- **An empty chain installs the original closure**, not an identity wrapper. Criterion 9.1's
  "the same object reference the Provider Definition produced" is then true by the absence of
  code rather than by a wrapper that happens to return its argument.
- **A throw inside `finish` is a throw inside `construct`**, which spec 003 already handles by
  evicting the Registration Key and appending no ledger entry. That is criterion 3.7's
  cache-integrity half, inherited rather than invented. What is _not_ inherited is the fate of
  the Underlying Instance that was built and never handed out — Open Question 4.

**Failure modes:** `applyWrapChain` is pure over its arguments and throws only the two errors
above. `UnderlyingRegister` is a `Map` with two methods and no failure of its own; a `take` for
a key never recorded returns `{ present: false }`, which is exactly the Transient case and is
not an error.

### Interception Report and Diagnostics

**Responsibility:** make an interceptor's reach observable at the earliest moment it exists,
carrying identities and no produced value.

**Location:** `packages/os/container/src/interception/`, surfaced through spec 003's
`createRootResolver` options and its returned resolver.

**Interface:** two deltas on spec 003's published shapes, named in Open Question 6.

```typescript
export interface RootResolverOptions {
  readonly boundaries: readonly ResolutionBoundary[];
  readonly id?: string;
  /**
   * Where Interception Diagnostics go. Defaults to a no-op, so a caller that wants none writes
   * nothing and the Container holds no logger of its own.
   */
  readonly onDiagnostic?: (record: InterceptionDiagnostic) => void;
}

export interface IRootResolver extends IContainerResolver {
  /** What each registered Interceptor Definition matched during Bootstrap (criterion 4.6). */
  readonly interception: InterceptionReport;
}
```

**Behaviour:** at the end of Bootstrap, one `bootstrap-complete` record per registered
Interceptor Definition carrying its `matchCount`, and one `unmatched` record for each whose
count is zero (criterion 6.5). The report is also returned as data, because criterion 4.6 says
"report the count" and a sink the caller did not supply reports nothing. Both are computed
during `buildWrapPlan`, so neither costs a second traversal.

**Failure modes:** a caller-supplied `onDiagnostic` that throws is the caller's defect. It is
invoked inside a `try` whose `catch` discards — a diagnostic sink must not be able to fail a
Bootstrap that otherwise succeeded, and the alternative would make Requirement 4's sequencing
depend on a log.

## Data Model

Nothing is persisted. The model is what one Container Instance holds for its lifetime: the Wrap
Plan, frozen per entry at registration, and one Underlying Register per resolver holding at most
one entry per in-flight construction.

```mermaid
erDiagram
    RESOLUTION_PLAN ||--|| WRAP_PLAN : "carries"
    WRAP_PLAN ||--o{ WRAP_CHAIN : "one per Registration Key"
    WRAP_CHAIN ||--o{ WRAP_CHAIN_ENTRY : "ordered"
    WRAP_CHAIN_ENTRY }o--|| INTERCEPTOR_DEFINITION : "names"
    INTERCEPTOR_DEFINITION ||--|| INTERCEPTOR_STRUCTURE : "has"
    INTERCEPTOR_DEFINITION ||--|| INTERCEPTOR_IMPLEMENTATION : "has"
    BOUNDARY_RECORD ||--o{ INTERCEPTOR_DEFINITION : "attaches"
    BOUNDARY_RECORD ||--o{ REGISTRATION : "declares"
    REGISTRATION ||--|| WRAP_CHAIN : "keyed by"
    CONTAINER_RUNTIME ||--|| UNDERLYING_REGISTER : "owns"
    CONTAINER_RUNTIME ||--|| CONSTRUCTION_LEDGER : "owns"
    WRAP_PLAN ||--|| INTERCEPTION_REPORT : "produces"
    INTERCEPTOR_STRUCTURE {
        string id PK "Interceptor Identity"
        string kind "always the literal interceptor"
    }
    INTERCEPTOR_IMPLEMENTATION {
        string match "MatchPredicate — never serialized"
        string wrap "WrapFunction — never serialized"
    }
    WRAP_CHAIN_ENTRY {
        number position "index in Attachment Order"
        string interceptor "Interceptor Identity"
    }
    UNDERLYING_REGISTER {
        string key PK "Registration Key, at most one entry in flight"
    }
    INTERCEPTION_REPORT {
        string interceptor PK "Interceptor Identity"
        number matchCount "Provider Definitions matched"
    }
```

| Field                             | Type                               | Nullable | Meaning                                                                            | Mutable after write                                                              |
| --------------------------------- | ---------------------------------- | -------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `InterceptorStructure.id`         | `string`                           | no       | The Interceptor Identity — the only handle an error or a Diagnostic Record may use | No — frozen at creation; a Wrap Chain entry copies it rather than referencing it |
| `InterceptorStructure.kind`       | `"interceptor"`                    | no       | Distinguishes this value from a Provider Definition without a structural guess     | No                                                                               |
| `InterceptorImplementation.match` | `MatchPredicate`                   | no       | Decides applicability from a Structural Half                                       | No — frozen; never serialized, never entered into an IR                          |
| `InterceptorImplementation.wrap`  | `WrapFunction`                     | no       | Produces the value handed to consumers                                             | No — frozen; never serialized                                                    |
| `ResolutionBoundary.interceptors` | `readonly InterceptorDefinition[]` | yes      | What this Composition Declaration attaches; absent means none                      | **Until sealed** — `attachInterceptor` appends; sealing freezes the array        |
| `WrapChainEntry.interceptor`      | `string`                           | no       | Which interceptor an error or a Diagnostic Record names for this position          | No                                                                               |
| `WrapChain` (per key)             | `readonly WrapChainEntry[]`        | no       | The Wrap Functions applying to one Registration Key, in Attachment Order           | No — frozen when the key is first evaluated; never recomputed (criterion 6.6)    |
| `WrapPlan` (the map)              | `Map<string, WrapChain>`           | no       | Which keys have been evaluated, and to what                                        | **Keys only** — a late module adds keys; an existing key is never rewritten      |
| `UnderlyingRegister` entry        | `unknown`                          | no       | The Underlying Instance behind one cached instance, awaiting the ledger append     | No — written once inside a construction, taken once immediately after            |
| `InterceptionReport.matches`      | `ReadonlyMap<string,number>`       | no       | Per-interceptor match count at Bootstrap (criterion 4.6)                           | No — computed during `buildWrapPlan` and frozen with the plan                    |
| `InterceptionDiagnostic.*`        | `string \| number`                 | —        | Identities and a count; no field can hold a produced value (Requirement 8)         | No — records are frozen on emission                                              |

**What deliberately is not in the model.** There is no per-instance record pairing an
Intercepted Instance with its Underlying Instance beyond the in-flight register entry. A
`WeakMap<intercepted, underlying>` was considered and rejected: a Wrap Function may legitimately
return a primitive, or return its argument unchanged, and neither is a usable `WeakMap` key —
so the structure would be correct for some wraps and silently absent for others, which is worse
than not having it. The register is keyed by Registration Key and read exactly once, inside the
construction that wrote it, which needs no assumption about what a wrap returns.

### Migrations

None. No schema exists and nothing this spec produces is written anywhere. The first migration
concern is the one Open Question 1 names: if a match descriptor is ever added to
`InterceptorStructure`, it is an additive field on a value that already has a Structural Half,
which is why the Structural Half exists today rather than being added then.

## Worked Example

The surface whose intended use is not obvious from its signature is the pair of a predicate
over a Structural Half and a wrap over an instance, so one example is given and no other.

```typescript
import {
  createRootResolver,
  defineClass,
  defineFactory,
  defineInterceptor,
  defineToken,
  Scope,
} from "@stackra/container";

const TRACER = defineToken<Tracer>("Tracer");

// Matches on what the Structural Half says, not on what the instance turns out to be:
// every Request-lifetime binding in reach, whatever produces it.
const traceRequestScoped = defineInterceptor<object>({
  name: "trace-request-scoped",
  match: (structure) => structure.scope === Scope.REQUEST,
  wrap: (instance, { token }) =>
    new Proxy(instance, {
      get: (target, key, receiver) => {
        const member = Reflect.get(target, key, receiver);
        return typeof member === "function"
          ? (...args: unknown[]) =>
              tracer.span(`${token}.${String(key)}`, () => member.apply(target, args))
          : member;
      },
    }),
});

const http = {
  name: "http",
  providers: [
    defineClass(Session, { inject: [REQUEST], scope: Scope.REQUEST }),
    defineFactory(DB, { inject: [CONFIG], useFactory: connect, dispose: (d) => d.end() }),
  ],
  exports: [Session],
  interceptors: [traceRequestScoped], // ← attached to the module, matched against this module's providers
};

const root = createRootResolver({
  boundaries: [http],
  onDiagnostic: (record) => logger.info(record), // identities only, by construction
});

root.interception.unmatched; // [] — the interceptor matched Session; DB is Default lifetime

const scope = root.createScope([[REQUEST, incoming]]);
const session = scope.view("http").get(Session); // the Proxy, not the Session
await scope.dispose(); // Session's disposer, if it had one, would receive the Session
```

Two things the example is chosen to show. The predicate reads `structure.scope`, which a token
list could not express — the expressiveness Open Question 1 weighs against readability. And
`dispose` targets the Underlying Instance while `get` returns the Intercepted one: the
Underlying-Facing Callback Rule, visible in four lines.

## Correctness Properties

Property 1: Interception writes nothing into a Provider Definition

For every Composition Declaration D, every Provider Definition P registered by D, and every set
of Interceptor Definitions attached to D or to an application composing D, the `structure`
object reachable from P after Bootstrap is the identical object P carried before Bootstrap —
same reference, same field set, and `structure.inject` equal element for element — and no
Provider Definition anywhere declares a field, flag or marker that a Match Predicate requires in
order to match it or that a Wrap Function requires in order to be applied to what it produces.

**Validates: Requirements 1.2, 2.3, 2.4**

Property 2: The Interception Surface accepts exactly the complete declarations

For every declaration supplying a Match Predicate and a Wrap Function, `defineInterceptor`
returns a frozen Interceptor Definition whose Implementation Half holds those two functions and
whose Structural Half holds neither of them and no other function-valued field; and for every
declaration omitting either — absent, `undefined`, or a value that is not a function —
`defineInterceptor` throws `InterceptorFieldMissingError` whose named field is exactly the
omitted one, returning nothing.

**Validates: Requirements 1.1, 1.3, 1.6, 1.7**

Property 3: A Match Predicate sees exactly its attachment's reach, and sees only structure

For every boundary set and every registered Interceptor Definition i, the multiset of values i's
Match Predicate is invoked with is exactly the Structural Halves of: the surviving Provider
Definitions of the module Composition Declaration that attached i, when i is module-attached; the
surviving Provider Definitions of every module Composition Declaration the application composes,
when i is application-attached. No other value is passed, no implementation half is reachable
from any value passed, and no Provider Definition outside that reach is evaluated against i.

**Validates: Requirements 1.4, 1.5, 6.1**

Property 4: Matching happens once per pair, at registration, over every production form

For every Container Instance built from P surviving Provider Definitions and I registered
Interceptor Definitions: every (Provider Definition, Interceptor Definition) pair within reach is
evaluated exactly once and at the registration of that Provider Definition, before any instance
of it exists; a Provider Definition of each production form the dependency-injection vocabulary
declares is evaluated identically to any other; and the total number of Match Predicate
invocations is at most P multiplied by I.

**Validates: Requirements 6.2, 6.3, 6.6, 9.4**

Property 5: A replacing Provider Definition is the one matched

For every Composition Declaration in which two or more Provider Definitions declare one Token
Identity, every registered Match Predicate in reach is invoked with the Structural Half of the
last such Provider Definition supplied and with no earlier one, and the Wrap Chain recorded for
that Registration Key is the one derived from those invocations.

**Validates: Requirements 6.4**

Property 6: Every route to an instance yields the same value, and only a matched one is wrapped

For every Token Identity t whose Visible Source declares a Provider Definition matched by at
least one registered Match Predicate, and for every route by which the Container hands a value
for t to a consumer — `get`, `resolve`, `find`, any of the three issued from any Child Scope at
any depth, a position in another Provider Definition's Injection List, and a Deferred Reference
read on first use — the value handed over is the Intercepted Instance, and the Underlying
Instance is reachable through none of those routes. For every Token Identity whose Visible
Source declares a Provider Definition that no registered Match Predicate matched, every one of
those routes yields the identical object reference the Provider Definition produced.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 9.1**

Property 7: An asynchronous producer is wrapped after it settles, once

For every matched Provider Definition whose implementation returns a thenable, each Wrap
Function in its Wrap Chain is invoked exactly once per instance produced, is invoked with the
value the thenable settled to rather than with the thenable, and the asynchronous Resolution
Operation settles to the last Wrap Function's return value.

**Validates: Requirements 3.6**

Property 8: Wrap composition is Attachment Order, and Attachment Order is a function of the declarations

For every Provider Definition matched by k ≥ 2 registered Interceptor Definitions: the
first-attached Wrap Function is invoked with the Underlying Instance; each subsequent Wrap
Function in Attachment Order is invoked with the value the previous one returned; every Wrap
Function attached by a module Composition Declaration precedes every Wrap Function attached by
an application Composition Declaration composing that module; the value handed to consumers is
the last Wrap Function's return value; and for every two Bootstraps of one Composition
Declaration within one process the sequence of invocations is identical, function for function
and position for position.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

Property 9: A Wrap Function is invoked once per instance its definition's lifetime produces

For every matched Provider Definition and every sequence of Resolution Operations against one
Container Instance: when the definition declares the default lifetime, each Wrap Function in its
Wrap Chain is invoked exactly once for that Container Instance and every Resolution Operation in
the sequence returns that one Intercepted Instance; when it declares the transient lifetime,
each is invoked exactly once per Resolution Operation that produces an Underlying Instance; when
it declares the request lifetime, each is invoked exactly once per Request Scope that produces
an Underlying Instance.

**Validates: Requirements 7.1, 7.2, 7.3, 9.2, 9.3**

Property 10: Two Request Scopes never share an Intercepted Instance

For every matched Provider Definition declaring the request lifetime and every two distinct
Request Scopes derived from one Container Instance that each resolve it, the two Intercepted
Instances are distinct objects, the two Underlying Instances are distinct objects, and neither
scope's Wrap Function invocation received the other scope's Underlying Instance.

**Validates: Requirements 7.4**

Property 11: Concurrent first resolutions share one construction and one wrapping

For every matched Provider Definition declaring the default lifetime and every set of Resolution
Operations for it issued before the first Underlying Instance has settled, in any interleaving:
each Wrap Function in its Wrap Chain is invoked exactly once, and every Resolution Operation in
the set settles to the identical Intercepted Instance.

**Validates: Requirements 9.5**

Property 12: Every Container-invoked callback targets the Underlying Instance

For every matched Provider Definition that declares a disposal function, the Container invokes
that disposal with the Underlying Instance and with no wrapped value; and for every matched
Provider Definition that declares a lifecycle hook, the position of that hook's invocation
within the startup sequence and within the shutdown sequence is the position it occupies for an
otherwise identical Provider Definition that no Match Predicate matched.

**Validates: Requirements 7.5, 7.6**

Property 13: A failing disposal of a matched definition is named and stops nothing

For every resolver whose cached instances include a non-empty subset of matched Provider
Definitions whose disposal raises, the failure reported names the Token Identity of each member
of that subset, and every remaining Provider Definition cached by that Container Instance or
Request Scope still has its disposal invoked exactly once.

**Validates: Requirements 7.7, 7.8**

Property 14: A Wrap Function's failure fails one resolution and leaves no cached instance

For every matched Provider Definition and every Wrap Function in its Wrap Chain that raises or
returns `undefined`, the Resolution Operation that triggered the construction fails with an
error naming that Wrap Function's Interceptor Identity and the Token Identity — carrying the
raised value as the error's cause where one was raised — no instance is cached for that
Registration Key, no Construction Ledger entry is appended for it, every Wrap Function later in
Attachment Order is left uninvoked, and a subsequent identical Resolution Operation fails with
an error equal in class, named identities and cause.

**Validates: Requirements 3.7, 5.5**

Property 15: A Match Predicate's failure fails Bootstrap and constructs nothing

For every registered Match Predicate that raises while being evaluated, Bootstrap fails with an
error naming that Interceptor Identity, naming the Token Identity under evaluation and carrying
the raised value as its cause; no Container Instance is returned; no Provider Definition
implementation is invoked; and no Wrap Plan is retained.

**Validates: Requirements 6.7**

Property 16: Interception is established before the first instance, and a later attachment is refused

For every Composition Declaration D and every Interceptor Definition attached to D before
Bootstrap, the Interceptor Definition is registered — its Match Predicate evaluated against D's
Provider Definitions and its Wrap Function recorded in every matching Wrap Chain — before the
first instance of any Provider Definition D registers is produced. For every attempt to attach a
further Interceptor Definition to D after Bootstrap has completed for D, the attempt fails with
an error naming that Interceptor Identity and D's name, the set of Wrap Chains is unchanged, and
every subsequent Resolution Operation behaves as it did before the attempt.

**Validates: Requirements 4.1, 4.2**

Property 17: A module admitted after Bootstrap is matched before it produces anything

For every module Composition Declaration M registered into a Container Instance after Bootstrap
has completed: every Match Predicate already registered in that Container Instance is evaluated
against each Provider Definition M registers before any instance of any of them is produced;
each Wrap Function whose Match Predicate matched is applied to the instances that Provider
Definition produces, under the ordering Property 8 fixes; and for every Registration Key that
reaches production with no recorded evaluation, the Resolution Operation fails with an error
naming that Token Identity and the Interceptor Identity of a Match Predicate not evaluated
against it, constructing nothing.

**Validates: Requirements 4.3, 4.4, 4.5**

Property 18: The Bootstrap report counts what matched, and names what matched nothing

For every Bootstrap of every Composition Declaration set, the Interception Report carries, for
each registered Interceptor Definition, a count equal to the number of surviving Provider
Definitions in that Interceptor Definition's reach whose Structural Half its Match Predicate
returned a truthy value for; and for each registered Interceptor Definition whose count is zero,
a Diagnostic Record naming that Interceptor Identity is emitted to the diagnostic sink.

**Validates: Requirements 4.6, 6.5**

Property 19: An Interceptor Definition carries no resolvable token

For every Composition Declaration listing an Interceptor Definition among its Provider
Definitions, Bootstrap fails with an error naming that Interceptor Identity and stating that an
Interceptor Definition carries no resolvable token, raised before any other Creation Defect of
that same Composition Declaration is reported and before any instance exists. For every
Resolution Operation requesting a Token Identity that no Provider Definition visible to the
requester declares — including every Token Identity an author may believe an attached
Interceptor Definition declares — the operation fails with an error naming the requested Token
Identity.

**Validates: Requirements 2.5, 2.6**

Property 20: The Container's own records carry identities and cannot carry values

For every Diagnostic Record the Container emits about interception and every error message the
Container composes about a Match Predicate or a Wrap Function failure, the record or message is
composed only from the Interceptor Identity, the Token Identity, the Composition Declaration
name and a count; the declared field set of each such record and error admits no value of an
instance type, so neither an Underlying Instance nor an Intercepted Instance nor any value
derived from either can be placed in one; and for every raised error that itself carries a value
a Provider Definition produced, that value is reachable only through the Container's error's
`cause` and appears in no message the Container composed.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                    |
| ----------- | --------- | -------------- | --------------------------------------------- |
| 1           | 1.1       | Universal      | Property 2                                    |
| 1           | 1.2       | Universal      | Property 1                                    |
| 1           | 1.3       | Universal      | Property 2                                    |
| 1           | 1.4       | Universal      | Property 3                                    |
| 1           | 1.5       | Universal      | Property 3                                    |
| 1           | 1.6       | Universal      | Property 2                                    |
| 1           | 1.7       | Universal      | Property 2                                    |
| 2           | 2.1       | Example        | Testing Strategy, case `entry-point-surface`  |
| 2           | 2.2       | Example        | Testing Strategy, case `port-free-attachment` |
| 2           | 2.3       | Universal      | Property 1                                    |
| 2           | 2.4       | Universal      | Property 1                                    |
| 2           | 2.5       | Universal      | Property 19                                   |
| 2           | 2.6       | Universal      | Property 19                                   |
| 3           | 3.1       | Universal      | Property 6                                    |
| 3           | 3.2       | Universal      | Property 6                                    |
| 3           | 3.3       | Universal      | Property 6                                    |
| 3           | 3.4       | Universal      | Property 6                                    |
| 3           | 3.5       | Universal      | Property 6                                    |
| 3           | 3.6       | Universal      | Property 7                                    |
| 3           | 3.7       | Universal      | Property 14                                   |
| 4           | 4.1       | Universal      | Property 16                                   |
| 4           | 4.2       | Universal      | Property 16                                   |
| 4           | 4.3       | Universal      | Property 17                                   |
| 4           | 4.4       | Universal      | Property 17                                   |
| 4           | 4.5       | Universal      | Property 17                                   |
| 4           | 4.6       | Universal      | Property 18                                   |
| 5           | 5.1       | Universal      | Property 8                                    |
| 5           | 5.2       | Universal      | Property 8                                    |
| 5           | 5.3       | Universal      | Property 8                                    |
| 5           | 5.4       | Universal      | Property 8                                    |
| 5           | 5.5       | Universal      | Property 14                                   |
| 6           | 6.1       | Universal      | Property 3                                    |
| 6           | 6.2       | Universal      | Property 4                                    |
| 6           | 6.3       | Universal      | Property 4                                    |
| 6           | 6.4       | Universal      | Property 5                                    |
| 6           | 6.5       | Universal      | Property 18                                   |
| 6           | 6.6       | Universal      | Property 4                                    |
| 6           | 6.7       | Universal      | Property 15                                   |
| 7           | 7.1       | Universal      | Property 9                                    |
| 7           | 7.2       | Universal      | Property 9                                    |
| 7           | 7.3       | Universal      | Property 9                                    |
| 7           | 7.4       | Universal      | Property 10                                   |
| 7           | 7.5       | Universal      | Property 12                                   |
| 7           | 7.6       | Universal      | Property 12                                   |
| 7           | 7.7       | Universal      | Property 13                                   |
| 7           | 7.8       | Universal      | Property 13                                   |
| 8           | 8.1       | Universal      | Property 20                                   |
| 8           | 8.2       | Universal      | Property 20                                   |
| 8           | 8.3       | Universal      | Property 20                                   |
| 8           | 8.4       | Universal      | Property 20                                   |
| 9           | 9.1       | Universal      | Property 6                                    |
| 9           | 9.2       | Universal      | Property 9                                    |
| 9           | 9.3       | Universal      | Property 9                                    |
| 9           | 9.4       | Universal      | Property 4                                    |
| 9           | 9.5       | Universal      | Property 11                                   |

55 criteria, 55 rows, each appearing once. 53 universal criteria bound to 20 Properties; 2
example criteria bound to 2 named cases.

## Error Handling

Every failure is a rejected operation. This spec adds seven error classes across the two trees
spec 002 and spec 003 established, and the split between them is by cause rather than by
subject: a malformed `defineInterceptor` call is a `DefinitionError`, exactly as a malformed
`defineFactory` call is; everything else is a `ResolutionError`, raised either while building a
plan or while answering a request.

### Error hierarchy

```mermaid
graph TD
    E["Error"] --> DE["DefinitionError<br/>spec 002 — code: STACKRA_CONTAINER_*"]
    E --> RE["ResolutionError<br/>spec 003 — code: STACKRA_CONTAINER_*"]
    DE --> D1["InterceptorFieldMissingError<br/>1.6, 1.7"]
    RE --> C1["InterceptorNotAProviderError<br/>2.5 — Creation Defect"]
    RE --> C2["MatchPredicateFailedError<br/>6.7 — Creation Defect"]
    RE --> C3["InterceptorAttachmentSealedError<br/>4.2 — attachment"]
    RE --> R1["WrapFailedError<br/>3.7 — Resolution Defect"]
    RE --> R2["WrapReturnedNothingError<br/>5.5 — Resolution Defect"]
    RE --> R3["InterceptionNotEvaluatedError<br/>4.5 — Resolution Defect"]
```

```typescript
/** Raised by `defineInterceptor`; joins spec 002's tree because the defect is in the call. */
export class InterceptorFieldMissingError extends DefinitionError {
  readonly code = "STACKRA_CONTAINER_INTERCEPTOR_FIELD_MISSING";
  /** `"match"` or `"wrap"` — the omitted field, named (criteria 1.6, 1.7). */
  readonly field: "match" | "wrap";
}

/** Raised when a Wrap Function throws. Carries the raised value as `cause` and never copies it. */
export class WrapFailedError extends ResolutionError {
  readonly code = "STACKRA_CONTAINER_WRAP_FAILED";
  readonly interceptor: string;
  readonly token: string;
}
```

The other five follow the same shape, each declaring exactly the string fields its criterion
requires it to name and no field able to hold a produced value — which is the type-level form
of Requirement 8 and what Property 20 asserts.

### The Defect Catalogue

Creation Defects — raised while building a Resolution Plan, before any instance exists:

| Defect                                                         | Detection                                               | Error                          | `code` suffix                | Names                                 | Criterion |
| -------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------ | ---------------------------- | ------------------------------------- | --------- |
| An Interceptor Definition appears in a declaration's providers | `isInterceptorDefinition` during `buildBoundaryRecords` | `InterceptorNotAProviderError` | `INTERCEPTOR_NOT_A_PROVIDER` | `interceptor`, `boundary`, `position` | 2.5       |
| A Match Predicate raised while being evaluated                 | `try` around each invocation in `buildWrapPlan`         | `MatchPredicateFailedError`    | `MATCH_PREDICATE_FAILED`     | `interceptor`, `token`, `cause`       | 6.7       |

Attachment Defects — raised by `attachInterceptor`:

| Defect                                       | Detection                      | Error                              | `code` suffix                   | Names                        | Criterion |
| -------------------------------------------- | ------------------------------ | ---------------------------------- | ------------------------------- | ---------------------------- | --------- |
| A further attachment to a Sealed Declaration | the Sealed Declaration WeakSet | `InterceptorAttachmentSealedError` | `INTERCEPTOR_ATTACHMENT_SEALED` | `interceptor`, `declaration` | 4.2       |

Definition Defects — raised by `defineInterceptor`:

| Defect                                   | Detection                        | Error                          | `code` suffix               | Names   | Criterion |
| ---------------------------------------- | -------------------------------- | ------------------------------ | --------------------------- | ------- | --------- |
| `match` or `wrap` absent or not callable | field check, in that field order | `InterceptorFieldMissingError` | `INTERCEPTOR_FIELD_MISSING` | `field` | 1.6, 1.7  |

Resolution Defects — raised by the request that hit them:

| Defect                                           | Detection                                   | Error                           | `code` suffix                | Names                           | Criterion |
| ------------------------------------------------ | ------------------------------------------- | ------------------------------- | ---------------------------- | ------------------------------- | --------- |
| A Wrap Function raised                           | `try` around each entry in `applyWrapChain` | `WrapFailedError`               | `WRAP_FAILED`                | `interceptor`, `token`, `cause` | 3.7       |
| A Wrap Function returned `undefined`             | return-value check after each entry         | `WrapReturnedNothingError`      | `WRAP_RETURNED_NOTHING`      | `interceptor`, `token`          | 5.5       |
| Production reached a key with no Wrap Plan entry | `chainFor(key)` returns `undefined`         | `InterceptionNotEvaluatedError` | `INTERCEPTION_NOT_EVALUATED` | `token`, `interceptor`          | 4.5       |

**Two ordering constraints this catalogue places on spec 003's pipeline**, both of which change
the order in which an existing error is reported and are therefore named rather than assumed:

1. `InterceptorNotAProviderError` must be raised **before** `UntokenedDefinitionError`. An
   Interceptor Definition placed among providers has no `structure.token`, so spec 003's
   existing `assertTokensPresent` would reach it first and report "a Provider Definition carries
   no Token Identity" — true, useless, and not what criterion 2.5 requires the message to say.
   The check therefore runs inside `buildBoundaryRecords`, at normalisation, which is upstream
   of every assertion.
2. `buildWrapPlan` runs **after** `detectCycles` and **before** the plan is frozen and the
   engine is created. Running it earlier would evaluate predicates against a boundary set that a
   later assertion rejects, which would make criterion 6.6's "at most once per Provider
   Definition per Container Instance" true only for the Container Instances that got built.

### Decisions

| Failure                                           | Detection                             | Response                                                 | Caller sees                            | Retryable                                      |
| ------------------------------------------------- | ------------------------------------- | -------------------------------------------------------- | -------------------------------------- | ---------------------------------------------- |
| `match` or `wrap` omitted                         | `defineInterceptor`'s field check     | throw at the definition call; no value returned          | `InterceptorFieldMissingError`         | No — the call is wrong, not the moment         |
| An Interceptor Definition among providers         | normalisation, before every assertion | throw; register nothing; create no engine                | `InterceptorNotAProviderError`         | No                                             |
| A Match Predicate throws                          | `buildWrapPlan`                       | throw; retain no Wrap Plan; create no engine             | `MatchPredicateFailedError` + cause    | No                                             |
| An attachment after Bootstrap                     | Sealed Declaration WeakSet            | throw; leave the Wrap Plan and the declaration unchanged | `InterceptorAttachmentSealedError`     | No — the window has closed for that Container  |
| A direct `push` onto a sealed declaration's array | the array is frozen at seal time      | `TypeError` from the engine's own strict mode            | a `TypeError`, not this member's       | No — see Open Question 7                       |
| A Wrap Function throws or returns `undefined`     | `applyWrapChain`                      | evict the Registration Key; append no ledger entry       | `WrapFailedError` / `…ReturnedNothing` | Yes — a later request re-traverses identically |
| A key reaches production unevaluated              | `chainFor` returns `undefined`        | throw before `registration.construct` is called          | `InterceptionNotEvaluatedError`        | No — the plan is wrong, not the request        |
| A diagnostic sink throws                          | `try` around the sink call            | discard; continue                                        | nothing                                | n/a — a log must not fail a Bootstrap          |
| Disposal of a matched definition throws           | spec 003's per-entry `try`            | record and continue; report at the end                   | spec 003's `DisposalFailedError`       | No                                             |

**Partial-failure ordering.** There is no external side effect to order; the three internal
orderings are spec 003's, each gaining one step.

_Creation_ becomes normalise (now rejecting an Interceptor Definition among providers) → tokens
present → exports satisfiable → dependencies visible → cycles → **collect interceptors, seal the
declarations, build the Wrap Plan** → freeze → create engine → register. Sealing is the only
step before "create engine" that is not a pure read: it adds to a `WeakSet` and freezes an
array. A failure after sealing therefore leaves declarations sealed with no Container Instance
built — the reconcilable consequence being that a subsequent, corrected Bootstrap of the same
declaration value succeeds but a further `attachInterceptor` on it does not. That is the
conservative direction: a refusal, not a silent acceptance, which is Requirement 4's whole point.

_Resolution_ gains one step inside the construction: resolve dependencies → stage arguments →
construct the Underlying Instance → record it → apply the Wrap Chain → return → take the
register entry → append to the ledger. A failure anywhere up to and including the Wrap Chain
leaves the engine cache evicted and the ledger untouched, so the next attempt behaves
identically; the register entry for that key is dropped with the eviction. A failure after the
ledger append cannot occur — the append is still the last statement before `return`.

_Disposal_ is unchanged, because what changed is the value in the ledger entry, not the walk.

## Testing Strategy

Four levels, all inside the member, all runnable by `vitest run`. **Unit** tests cover one
function each — `buildWrapPlan` and `applyWrapChain` are pure over records and closures and
carry most of Requirements 5 and 6 with no resolver in existence. **Property-based** tests use
`fast-check` generators over the domains below (spec 002's Open Question 4 owns the catalog
entry; without it each degrades to a table-driven case over the same fixed domain).
**Behavioural** tests run through a real Root Resolver and, because every one of them lives
above the Engine Port, are added to spec 003's `behaviour-suite.ts` factory so criterion 9.6's
Bare Engine run covers interception too — the instrument that proves wrapping is ours and not
the engine's. **Type-level** tests (`interception.test-d.ts`) carry Requirement 8's containment,
which is a statement about what a field _can_ hold and is therefore not assertable at runtime.

### Property-based tests

| Property    | Generator / domain                                                                                                                   | Assertion                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Property 1  | random boundary sets of 1–6 definitions × random interceptor sets of 0–4, structures captured by reference before Bootstrap          | every `structure` is reference-equal and deep-equal after Bootstrap; no definition gained a field                    |
| Property 2  | the four complete declarations × the declaration space with `match`/`wrap` each absent, `undefined`, or a non-function               | complete ⇒ frozen pair, functions only in `implementation`; incomplete ⇒ the named field is the omitted one          |
| Property 3  | random module/application attachment mixes over 2–5 boundaries, with recording predicates                                            | the recorded argument multiset equals the independently computed reach; every argument is a Structural Half          |
| Property 4  | random P ∈ [1,12], I ∈ [0,5], across every production form                                                                           | total invocations ≤ P × I; no (definition, interceptor) pair invoked twice; every form evaluated                     |
| Property 5  | random boundaries with 2–4 definitions deliberately sharing one Token Identity                                                       | the predicate saw the last one's structure only; the chain applies to the survivor's instance                        |
| Property 6  | random matched/unmatched token sets × the six routes × 0–3 scope depths                                                              | matched ⇒ every route returns the same wrapped value; unmatched ⇒ every route returns the producer's own reference   |
| Property 7  | random definitions returning a thenable settling after a random delay                                                                | each wrap invoked once, with a non-thenable argument; the operation settles to the last wrap's return                |
| Property 8  | random k ∈ [2,5] interceptors across one module and one application, all matching, each tagging its output; two Bootstraps per case  | the tag sequence equals Attachment Order; the two Bootstraps produce identical sequences                             |
| Property 9  | random definitions × the three lifetimes × random request sequences over 0–4 scopes, with invocation-counting wraps                  | the counter equals 1 per Container Instance, n per Transient resolution, 1 per Request Scope                         |
| Property 10 | random Request-lifetime matched definition × 2–5 scopes                                                                              | the Intercepted Instances are pairwise distinct; each wrap saw only its own scope's Underlying Instance              |
| Property 11 | random interleavings of 2–20 concurrent first resolutions for one matched Default definition                                         | the wrap counter reads 1; every settled value is the identical reference                                             |
| Property 12 | random matched definitions with instrumented disposers and lifecycle hooks, paired with an unmatched copy                            | the disposer received the Underlying Instance; the hook position index equals the unmatched copy's                   |
| Property 13 | the same, with a random non-empty subset of disposers throwing                                                                       | the reported identities equal the failing subset; every other disposer still invoked once                            |
| Property 14 | random chains with one entry that throws or returns `undefined`, at a random position                                                | the named identity is that entry's; later entries uninvoked; `isCached` false; ledger unchanged; repeat is equal     |
| Property 15 | random predicates that throw on a randomly chosen Token Identity                                                                     | Bootstrap throws naming that interceptor and token; `cause` is the thrown value; every factory counter reads 0       |
| Property 16 | random declarations bootstrapped, then a further `attachInterceptor` at a random point                                               | pre-Bootstrap attachments are all registered before the first construction; the later one throws and changes nothing |
| Property 17 | random late-admitted modules × random already-registered interceptor sets, plus a plan with one key deliberately withheld            | matched before produced; the withheld key fails naming the token and an unevaluated interceptor                      |
| Property 18 | random interceptor sets including 0–3 that match nothing                                                                             | each count equals an independently computed match count; exactly the zero-count identities are reported unmatched    |
| Property 19 | random boundaries with an Interceptor Definition injected into `providers` at a random position, alongside another creation defect   | `InterceptorNotAProviderError` naming the identity, raised in preference to the other defect                         |
| Property 20 | every field of every Interception Diagnostic and interception error type; plus wraps and predicates that throw value-carrying errors | no declared field admits a non-string, non-number value; no composed message contains the value; `cause` does        |

### Example-level test cases

| Case                   | Derived from    | Setup                                                                                                              | Expected                                                                                                |
| ---------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `entry-point-surface`  | Requirement 2.1 | import the member's root entry point and read its exported symbol set                                              | `defineInterceptor` and `attachInterceptor` are present on the same entry point as `createRootResolver` |
| `port-free-attachment` | Requirement 2.2 | a fixture package declaring no `application/ports/` directory and no interface of its own attaches one interceptor | Bootstrap succeeds, the Wrap Chain is recorded, and the fixture declares no abstraction to make it work |

### Out of scope for automated testing

- **That a Wrap Function does not log a secret.** Requirement 8 constrains the Container's own
  records, and Property 20 covers those completely. What an author's wrap does with the instance
  it is handed is that author's responsibility under `.agents/rules/secrets.md`, and no test in
  this member can see it. This boundary is worth stating because the risk class in
  `requirements.md` Intake names the interception path as one credentials travel by
  construction — the capability makes a leak _possible_ and the Container's job is to not be its
  source.
- **Criterion 7.6's lifecycle-hook positions, until spec 004 exists.** The startup and shutdown
  sequences are the Host's, and the Host is spec 004's. Property 12's first clause (disposal
  targets the Underlying Instance) is testable in this member today; its second clause is
  testable only against a Host. Open Question 8.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                 | Blocking?                                                                                 | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                           | Resolved by                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1   | **Should `match` be a declarative descriptor rather than a predicate?** A predicate is unreadable without executing it, so no Rung-2 IR built from Structural Halves can record which providers an interceptor wraps. A descriptor — a token list, a Binding Kind list, a Scope list, a tag — would be readable and cannot express `durable`, arity, or a token pattern. | No for the design; **yes before the surface is published** — the change is breaking after | The predicate, as every criterion states. The Interceptor Definition carries a Structural Half from day one so a descriptor is an additive field later rather than a reshaping, and the Interception Report plus the zero-match Diagnostic Record stand in for static readability at Bootstrap. If the owner wants both, the design that fits is a descriptor that _narrows_ the domain and a predicate that refines it — not two spellings of one field. | The repository owner, with `architecture-guardian`       |
| 2   | **How is an Interceptor Identity derived when the author omits `name`?** No criterion requires a name, and every error and Diagnostic Record is required to carry an identity.                                                                                                                                                                                           | No                                                                                        | `name` when supplied; otherwise `"<wrap.name or \"anonymous\">#<creation ordinal>"` from a module-scoped counter. Stable across the two Bootstraps criterion 5.4 names; not stable across a change in import order. The recommendation is to make `name` required in a follow-up — which would need a rejection criterion `requirements.md` does not have today, and so is a requirements change rather than a design one.                                | `architecture-guardian`, then `spec-new` if required     |
| 3   | **A Seeded Value shadows a matched Provider Definition and is not wrapped.** Spec 003 answers a seeded identity before `visibleSource` is consulted, so a Token seeded into a Child Scope never reaches a registration. A literal reading of criterion 3.3 says the Intercepted Instance is returned "from each Resolution Operation".                                   | No                                                                                        | A seed is not produced by a Provider Definition, so in that scope the definition produces no Underlying Instance and there is nothing to wrap. A `defineValue` binding is a Provider Definition and _is_ wrapped — the distinction is between a seeded value and a value binding. If a tracing author expects the seeded request context traced too, that is a new criterion, not a reinterpretation of this one.                                         | `architecture-guardian`                                  |
| 4   | **An Underlying Instance orphaned by a throwing Wrap Function is never disposed.** It was constructed, the key was evicted, no ledger entry exists, and the consumer never received it. Its disposer will not run.                                                                                                                                                       | No                                                                                        | Leave it, following spec 003's "a failed construction leaves nothing". Disposing eagerly would put an `await` in the synchronous `get` path and invent behaviour no criterion asks for. The leak is bounded — one instance per failed resolution of a definition whose wrap throws — and a wrap that throws is a defect being fixed, not a steady state. Recorded so it is a known cost rather than a discovery.                                          | `architecture-guardian` with `test-engineer`             |
| 5   | **ADR-0009 D4 was amended mid-spec and both prior designs are now stale on `inject`.** The ADR fixes one entry per dependency as `{ token: string \| null; optional: boolean }`, explicitly rejecting the `string[]` + `optional: number[]` form spec 003's Open Question 1 proposed. Spec 002's design still declares `inject: readonly string[]`.                      | No for this design; **yes for specs 002 and 003**                                         | The ADR's shape. A Match Predicate reads whatever the Structural Half declares, and this design depends on no particular field beyond the six D4 enumerates; a predicate matching on `inject` must treat a `null` token as a deferred position. Specs 002 and 003 need their designs reconciled to the ADR before either implements.                                                                                                                      | `architecture-guardian`; specs 002 and 003               |
| 6   | **Five deltas on spec 003's design, which this spec cannot edit.** `ResolutionBoundary` gains `interceptors?`; `RootResolverOptions` gains `onDiagnostic?`; `IRootResolver` gains `interception`; `buildBoundaryRecords` gains the Interceptor-among-providers rejection ahead of `assertTokensPresent`; the ledger append takes the Underlying Instance.                | No — all five are additive, and 003 is not implemented                                    | That spec 003's design absorbs all five, exactly as it absorbed its own Open Question 1's delta on spec 002. If 003 is implemented first without them, this spec's work includes those five edits and they are the first tasks, not a surprise.                                                                                                                                                                                                           | `architecture-guardian`, before spec 003 implements      |
| 7   | **Criterion 4.2's enforcement has a second, weaker route.** `attachInterceptor` refuses a Sealed Declaration and names both identities. An author who pushes directly onto `declaration.interceptors` after Bootstrap gets a `TypeError` from the frozen array — loud, but naming neither identity.                                                                      | No                                                                                        | The supported route is `attachInterceptor` and the freeze is a backstop; ESM is always strict mode so the push cannot fail silently. The alternative — a Proxy over the array that throws a named error — costs an allocation per declaration for a case that is already an error.                                                                                                                                                                        | `architecture-guardian`                                  |
| 8   | **Criterion 7.6's lifecycle-hook positions cannot be verified in this member.** Hook sequencing is the Host's and the Host is spec 004's. This design's contribution is the Underlying-Facing Callback Rule, which makes the position independent of matching — but only if spec 004 discovers hooks from the Construction Ledger rather than from resolved values.      | **Yes for criterion 7.6's verification only**                                             | That spec 004's Host discovers and invokes lifecycle hooks against ledger entries, which hold Underlying Instances. If it instead discovers them from resolved values, a Wrap Function that does not forward a hook removes that instance from the sequence, and criterion 7.6 becomes false without any code in this spec changing.                                                                                                                      | Spec 004's design                                        |
| 9   | **ADR-0037 records `defineInterceptor` as "proposed, not decided".** Its own table says so, and says an earlier draft wrongly recorded the opposite. Accepting this spec is the decision the ADR is waiting for.                                                                                                                                                         | No                                                                                        | The verb is a DI verb owned by `@stackra/container`, as ADR-0037's family table already places it. The ADR's "proposed" row becomes "yes — spec 006" in the same change that accepts this design. It is an amendment, not a supersession.                                                                                                                                                                                                                 | `docs-governance` when the design is accepted            |
| 10  | **Criterion 5.5's "returns no value" — is `null` a value?** A Wrap Function returning `undefined` is indistinguishable from one with no `return` statement. A Wrap Function returning `null` returned something.                                                                                                                                                         | No                                                                                        | `undefined` fails; `null` is accepted as a deliberately returned value. The narrow reading is chosen because the broad one would reject a legitimate null-object wrap for an accident's sake, and because a wrap that means "do not wrap" should decline in its Match Predicate.                                                                                                                                                                          | `test-engineer`, when the wrap-failure cases are written |
| 11  | **An Alias Binding's wrap order.** A `useExisting` definition produces the target's instance. Spec 003 does not state whether an alias resolution re-enters `resolveNode` for the target. If it does, a matched alias wraps a value that is already the target's Intercepted Instance.                                                                                   | No                                                                                        | The target's Wrap Chain applies first and the alias's second, which follows from alias production going through the target's construction. Criterion 6.3 requires the alias's structure to be matchable and this design matches it; what is under-specified is upstream, in spec 003's alias production.                                                                                                                                                  | Spec 003's design or its implementation                  |

## Self-check

- [x] `requirements.md` was read in full; all 9 requirements are accounted for
- [x] every criterion appears exactly once in the coverage table — 55 rows, 55 criteria
- [x] every UNIVERSAL criterion is bound to a Property; every EXAMPLE to a named test case
- [x] every Property is universally quantified over a named concrete domain and is falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous from 1 to 20
- [x] no Glossary term is used before it is defined; spec 002's and spec 003's vocabularies are inherited verbatim and contradicted nowhere
- [x] every diagram is Mermaid — one `graph TD`, one `sequenceDiagram`, one `stateDiagram-v2`, one `erDiagram`, one error `graph TD`
- [x] interfaces are TypeScript with TSDoc; pseudocode is reserved for the four algorithm bodies where the ordering matters and the syntax does not
- [x] every file this design adds carries a path in the folder tree, each checked against ADR-0010's kind suffixes
- [x] research findings are inline in Overview and Components; no separate research file was created
- [x] `requirements.md` was not modified
