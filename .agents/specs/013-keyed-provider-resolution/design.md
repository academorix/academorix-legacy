# Design Document

## Overview

A port with several interchangeable implementations, one of which configuration names, is one
question asked fourteen times: _given the string `"redis"`, hand me the implementation that
string names, built the way that configuration says, and say clearly if there isn't one._ The
previous generation answered it with a base class that turned the string into a method name,
constructed the result with `new`, and kept the answer in a private `Map` no tool could read.
This design answers it with **data**.

A **Keyed Provider Definition** is a Provider Definition whose Structural Half carries one
extra field — a **Key Table** — and whose **Implementation Half is empty**. That second half of
the sentence is the whole design. The Key Table does not hold the drivers; it holds each Key's
**driver Token Identity** and that Key's **Driver Configuration**, both of which are strings,
numbers, booleans, `null`, arrays and plain objects. The drivers themselves are ordinary
Provider Definitions, declared in the module's provider list exactly like every other binding,
carrying their own Injection List, Scope, Disposer and interception eligibility. A Key Entry
_references_ a driver; it never _contains_ one. Because nothing in a keyed definition is a
function, the whole binding round-trips through JSON, and every question the base class could
only answer by running — is this key registered? does this driver exist? which module supplied
it? — becomes a question a reader can answer from the file.

Per-Key configuration is the thing ADR-0038's revival trigger points at, and it is the reason
one verb replaces two base classes. A Key Entry's `config` is a closed JSON value, so
`{ url, ttlSeconds }` lives in the Key Table as data, and the Container Runtime supplies it to
the driver by binding one reserved Token — `DRIVER_CONFIG` — for the construction of that Key's
instance and for that construction only. A driver reads its configuration the same way it reads
any other dependency: as a declared, positional, type-checked injection. The two classes the
reference could not tell apart collapse because "the Key names the implementation" is the case
where `config` is `{}`.

The Key Table being data has a second consequence that is larger than the first. Host
construction and spec 011's registry run **the same function over the same input** — a
`CompositionView` composed only of module names, import edges and Structural Halves. The Host
throws on the first diagnostic that function returns; the registry reports all of them. Criterion
4.9 is therefore not a promise that two implementations agree; it is an identity, because there
is one implementation.

The two hard cases get explicit mechanisms. **Contribution conflict**: a Key contributed by two
modules is resolved by taking the unique maximum of the contributor set under import
reachability, and rejected when no unique maximum exists — which is precisely the "two unrelated
modules" case neither spec 003 R1.2 nor spec 004 R5.3 can order. **Per-Key discard**: there is
none, by design; a Keyed Instance is an instance a resolver constructed, so the resolver that
made it is the only thing that releases it, and "give me a fresh one" is a Child Scope.

**Approach:** a fourth Binding Kind whose Structural Half carries a canonically-ordered Key
Table of `{ driver: TokenIdentity, config: JsonObject }` entries and whose Implementation Half
is empty; drivers are ordinary providers referenced by identity; the Container Runtime caches a
Keyed Instance under the composite key `(keyed token, key)` and binds one reserved configuration
Token at depth 0 of that Key's construction.

**Key trade-off:** what is gained is that every failure the base class discovered at
`driver("redis")` becomes a compile error, a registry diagnostic or a construction failure —
because nothing in a keyed binding is a function. What is given up is **computed configuration**:
a Key Table whose values must be derived at run time does not fit this binding kind, and a
package needing that must either lift the computation into the driver's own dependencies or take
it to ADR-0038's revival trigger. A second, smaller cost: a driver is declared twice in the
author's source — once as a provider, once by reference in a Key Entry — and forgetting the first
is criterion 4.1. That duplication is deliberate; it is what keeps the reference checkable.

**Research summary:**

_What `requirements.md`'s Discovery established, verified rather than restated._ Two claims were
re-checked against this working tree because the design rests on them directly. `ls packages/os/`
returns `contracts`, `metadata`, `testing` and a `README.md` — `container` and `support` are both
absent, so this design creates no file in a member that exists. `node tools/spec/spec-status.mjs
013 --json` reports stage `requirements`, next `spec-design`, confirming this document is the one
to write. Both hold.

_What this is built out of._ Everything structural in this design is an extension of spec 002's
landed design at `.agents/specs/002-definition-primitives/design.md`, which is at stage `tasks`.
That design fixes `ProviderDefinition<T>` as `{ structure, implementation }`, deep-frozen on
return; `DefinitionStructure` as `token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`;
`BindingKind` as `"value" | "class" | "factory" | "alias"`; an `assertSerializable` guard run
before the freeze; and a `DefinitionError` base carrying a `STACKRA_CONTAINER_*` code. Three
findings from reading it that shape this document:

1. **`BindingKind` already has four members, not three.** Spec 002's design publishes `"alias"`
   (its Open Question 7), reached through `defineProvider({ useExisting })`. ADR-0038 and this
   spec's `requirements.md` both call the keyed binding "a fourth". Against the union as
   materialised it is the **fifth string**. Both statements are correct about different sets —
   the fourth _verb-backed_ kind, the fifth union member. Open Question 1.
2. **`ProviderDefinition<T>` erases the Injection List's types.** Criterion 3.7 needs
   `defineKeyed` to know a driver's declared configuration type at the Key Entry. Nothing in
   spec 002's return type carries it, so this design adds a carrier — `defineDriver`, returning
   `Driver<T, TConfig>` with `TConfig` as a phantom type parameter. That is a second verb this
   spec introduces beyond the one ADR-0038 decided, and Open Question 2 raises it rather than
   slipping it in.
3. **`assertSerializable` is described as walking the six fields.** A Key Table is a nested plain
   object, so this design needs that guard to be a **recursive walk of the assembled structure**
   rather than an enumeration of field names, reporting a dotted path. Open Question 3 states the
   dependency.

_The `inject` shape this design assumes._ Spec 002's `DefinitionStructure.inject` is decided to
become `readonly { token: string | null; optional: boolean }[]` — one entry object carrying its
own metadata, replacing `readonly string[]`, with `null` marking a deferred reference whose
identity is unknowable at definition time. `DefinitionStructure` keeps six fields; the rejected
alternative was a seventh parallel `optional: readonly number[]`. That decision is inherited here
in two ways. It is a **constraint**: a driver behind a Key is a provider with its own `inject`, so
a `null` token can appear inside a Key Table and Properties 1 and 3 are stated to survive it. And
it is a **standard**: this design carries the Key Table in **one** added structural field,
`keyed`, which holds its own `role`, `defaultKey` and `entries` — one structure carrying its own
metadata rather than three sibling fields that must be read together. Spec 002's design file will
read `readonly string[]` for a while yet while its owner amends it; this design targets the
decided shape.

_Prior art, and what is deliberately not taken from it._ ADR-0038 records keyed services in .NET,
`MapBinder` in Guice and qualifier maps in Spring as the same capability in mature containers,
which is the argument that this is a binding kind rather than a userland pattern. The reference's
`Manager<TDriver>` / `MultipleInstanceManager<TInstance>` pair is **behavioural** prior art: what
must still be possible is `driver(name?)`, `instance(name?)`, per-instance configuration, a
resolved-instance cache and an extension point. Each has a replacement here — `resolveKeyed`
with and without a Key, per-Key `config`, the Keyed Instance cache, and `contributeKeys`. Two
of its members have **no** replacement, and that is the design: `create${studly(name)}Driver`
becomes a Token Identity lookup, and `forgetDriver`/`purge` become a Child Scope. On the second
of those, note what `requirements.md` records about the original: it "discards one entry from a
private Map and lets the next call rebuild it". Nothing in that description disposes the
discarded instance. If that is accurate, replacing it with Child Scope disposal is a **bug fix**
rather than a capability removal — the reference's own eviction leaked whatever the evicted
driver held. This design cannot verify the reference source, which is not in this repository, so
the claim is attributed to `requirements.md`'s description and no further.

_What Discovery did not reach, and this design needed._ Discovery establishes that six words name
the implementation set and eleven name the port, but it does not reach the **consumer call
site** — how a Consumer Author names a Key in a way a type checker can refuse (criterion 4.6).
That required deciding what value a consumer holds: the keyed definition itself, which is safe to
import precisely because its Implementation Half is empty and it therefore pulls no driver code
into a consumer's bundle. Discovery also does not reach `contracts`' `GetOptions`, which is
`{ optional?: boolean }` and has no room for a Key — hence `resolveKeyed` as a free function
rather than a widened `get`.

## Applicable Standards

Referenced, not restated. Each row names what the standard governs _here_ and what fails when it
is broken.

| Standard                                                                  | Governs here                                                                                                     | Enforced by                                                                                  |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0038-keyed-bindings-replace-the-manager-base-class.md` | that this is a Binding Kind and not a base class; `defineKeyed` as the verb; one word for the implementation set | review · Properties 2, 20, 21                                                                |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                 | `defineKeyed` as a DI verb owned by `@stackra/container`; import-and-override as the contribution idiom          | review · Properties 15, 16                                                                   |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                      | explicit `inject`; the structure/implementation split; stable string Token Identity; `application → container`   | Properties 1, 9 · review                                                                     |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md`          | `defineApplication` constructs and performs no side effect, so keyed validation runs before any hook             | Property 12                                                                                  |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`               | subject folders under `src/`, never the four layers, no `presentation/`                                          | `validate-repository.mjs` `checkSourceLayout`                                                |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`             | kebab-case filenames, one export per file, Kind Suffix, explicit barrels                                         | **not enforced for this member** — `STRUCT_SCOPE` is `contracts`, `metadata`, `testing` only |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md`     | the file contract block; TSDoc on every top-level export                                                         | `pnpm validate` → `doc-standard.mjs` · criterion 9.8                                         |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                        | relative specifiers carry no extension and no trailing `/index`                                                  | `pnpm imports:check`                                                                         |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                           | every test in a `__tests__/` directory inside the folder it exercises                                            | no repository check exists — in-member test, Property 23                                     |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                        | one root entry point; a curated barrel, never a blanket re-export                                                | review · criterion 9.1                                                                       |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                     | `tier:lib` may depend on `tier:lib` and `tier:config`, never on `tier:service`                                   | `turbo.jsonc` `boundaries`                                                                   |
| `apps/academorix/docs/src/adr/0008-per-member-changelog-and-licence.md`              | the member carries its own `CHANGELOG.md` and `LICENSE`                                                          | `pnpm validate` `MISSING_CHANGELOG` / `MISSING_LICENSE`                                      |
| `.agents/rules/versions.md`                                               | catalog references, never a literal range                                                                        | `pnpm validate` `LITERAL_VERSION` · criterion 9.7                                            |
| `.agents/rules/task-vocabulary.md`                                        | the seven script names                                                                                           | `pnpm validate` `TASK_VOCABULARY` — **extras only; absences unchecked**                      |
| `.agents/rules/workspace-layout.md`                                       | `packages/os/<name>` ⇒ `@stackra/*`, `tier:lib`                                                                  | `pnpm validate` tier-tag check · `pnpm scaffold`                                             |

**Unenforced standards are a finding, not a footnote.** Four rows above name a gap rather than a
check, and each is an Open Question below.

- **ADR-0010's export discipline does not apply to this member.** `validate-repository.mjs:521`
  scopes its `STRUCT_*` checks to `["packages/os/contracts", "packages/os/metadata",
"packages/os/testing"]`. `packages/os/container` is not in that list, so nothing mechanically
  checks this spec's file naming, one-export-per-file or barrel discipline. Do not read "`pnpm
validate` enforces ADR-0010" into the row above; it enforces it for three packages. Open
  Question 4.
- **ADR-0034 has no enforcement anywhere in `tools/`.** Criterion 9.6 is met by an in-member test
  that walks `src/`, which proves it for this member and nothing else. Open Question 5.
- **`TASK_VOCABULARY` is one-sided** — it rejects an eighth script name and never checks the seven
  are present, so criterion 9.2 is half-enforced. Open Question 5.
- **Criteria 7.4 and 7.5 have no check at all today**, and 7.5's subject does not exist yet
  (`requirements.md` Assumption 7 says so). Both need new code; the design names it in the
  Driver Vocabulary Check component and Open Question 6 names the wiring conflict.

## Glossary

Inherits every term from `requirements.md` and contradicts none. `requirements.md` uses spec
002's spelling **Provider Definition** throughout, including where it cites specs 004 and 011,
which spell the same value `Provider Descriptor`; this document does the same and resolves
nothing (Assumption 1). Terms this design adds:

| Term                       | Definition                                                                                                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key Table Structure        | The single structural field a keyed Provider Definition adds: `keyed`, holding its own `role`, `defaultKey` and `entries`. One structure carrying its own metadata, never three sibling fields read together.                                  |
| Keyed Role                 | Which of two things a keyed structure is: `"table"` — a Keyed Provider Definition declaring a Keyed Token — or `"contribution"` — a Key Contribution adding to one declared elsewhere.                                                         |
| Canonical Key Order        | Ascending lexicographic order by Key, and recursively ascending order by property name inside each Driver Configuration object. The Keyed Definition Surface stores every Key Table in this order at creation.                                 |
| Driver Configuration Token | The single reserved Token, identity `"DriverConfig"`, whose value is the Driver Configuration of the Key currently being constructed. A driver names it in its own Injection List.                                                             |
| Driver Configuration Frame | The one-entry binding of the Driver Configuration Token, pushed for the construction of one Keyed Instance and visible only to that driver's own Injection List — never to a dependency of that driver.                                        |
| Keyed Instance Key         | The composite cache identity of a Keyed Instance: the Keyed Token's Token Identity and the Key, in that order. Two Keys of one Key Table have distinct Keyed Instance Keys even when they name one driver.                                     |
| Composition View           | A value composed only of module names, module import edges, module export sets and Structural Halves. The sole input to keyed validation, and the reason the Host and the registry compute the same defect set.                                |
| Keyed Diagnostic           | One defect keyed validation reports: a stable code, a message, the Keyed Token's Token Identity, the Key or `null`, the module names involved, and the Key List.                                                                               |
| Contribution Chain         | For one Key of one Keyed Token, the contributors ordered by import reachability, most-importing first, with the declaring module's own Key Entry last. Materialised once per composition.                                                      |
| Import Reachability        | The relation `reaches(a, b)`: module `b` is `a` itself, or is reachable from `a` by following one or more declared import edges. The relation that orders two Key Contributions.                                                               |
| Unique Maximum             | The single element of a Contribution Chain that reaches every other element and that no other element reaches. Its absence is the rejection criterion 5.6 names.                                                                               |
| Resolved Key Table         | The Key Table one module sees: each Key bound to the Key Entry of the first element of that Key's Contribution Chain that the module reaches.                                                                                                  |
| Override Record            | The entry the Host's composition report carries for each Key whose Resolved Key Table entry replaces one from a module the winner reaches: the overridden driver's Token Identity and the overriding module's name.                            |
| Driver                     | `requirements.md`'s term, and the word Requirement 7 fixes. Used for the Provider Definition a Key selects and, in the plural, for the set a Key Table selects among. Never "stores", "connectors", "reporters", "backends" or "destinations". |
| Empty Implementation       | The Implementation Half of a keyed Provider Definition: a frozen object with no property. The invariant that makes a keyed binding wholly structural.                                                                                          |

## Architecture

Three new subject folders inside the one member `packages/os/container`, published as
`@stackra/container` — the member specs 002 and 003 create and this spec extends. `keyed/` holds
the definition surface and the types it returns, beside spec 002's `definition/`. `keyed-runtime/`
holds the resolution path, beside spec 003's resolver. `keyed-validation/` holds the one function
that turns a Composition View into Keyed Diagnostics. That placement is correct because
ADR-0009 Decision 7 fixes the direction `application → container → contracts`: the validator's
input is data the application owns, so the application must call the container and not the
reverse, and the container must therefore take the module graph as a plain argument rather than
importing a module type. Nothing here belongs in `packages/os/support` — that member is absent
from the tree and stays absent, which is ADR-0038's third context argument.

The same placement decision produces the payoff. Because `validateKeyedComposition` reads only a
Composition View, spec 011's registry — which holds Structural Halves and import edges and no
running program — calls the identical function. There is one implementation of criteria 4.1, 4.2,
5.5, 5.6 and 5.7, and two callers of it.

```mermaid
graph TD
    subgraph tierlib["packages/os — tier:lib"]
        CT["@stackra/contracts<br/>Token · Scope · IContainerResolver"]
        subgraph CN["@stackra/container"]
            DEF["definition/ — spec 002<br/>defineValue · defineClass · defineFactory · defineProvider"]
            KEY["keyed/ — this spec<br/>defineKeyed · defineDriver · contributeKeys · driversOf"]
            RES["resolution/ — spec 003<br/>root resolver · child scopes · disposal"]
            KRT["keyed-runtime/ — this spec<br/>resolveKeyed · Driver Configuration Frame · Keyed Instance cache"]
            KVA["keyed-validation/ — this spec<br/>validateKeyedComposition · resolveKeyTables"]
            ITC["interception/ — spec 006<br/>defineInterceptor · match · wrap"]
        end
        APP["@stackra/application — spec 004<br/>defineModule · defineApplication"]
        REG["@stackra/registry — spec 011<br/>IR · diagnostics"]
    end
    CN --> CT
    KEY --> DEF
    KRT --> RES
    KRT --> KEY
    KRT --> ITC
    KVA --> KEY
    APP -->|"builds a Composition View, calls the validator"| KVA
    APP -->|"resolves through"| KRT
    REG -->|"same function, same input, no Host"| KVA
```

The resolution path is where keying, configuration, interception and disposal meet, and the
order of those four steps is the whole of the runtime behaviour.

```mermaid
sequenceDiagram
    participant C as Consumer Author
    participant K as resolveKeyed
    participant T as Resolved Key Table
    participant R as Resolver — spec 003
    participant I as Interception Surface — spec 006
    participant D as Keyed Instance cache
    C->>K: resolveKeyed(resolver, cacheKeyed, "cold")
    K->>R: is this resolver disposed?
    R-->>K: no
    K->>T: entry for "cold", or the Default Key when none was supplied
    T-->>K: driver RedisCacheStore, config url and ttlSeconds 86400
    K->>D: lookup the Keyed Instance Key for Cache and cold, in the cache the driver Lifetime selects
    D-->>K: miss
    K->>R: push Driver Configuration Frame, depth 0 only
    R->>R: resolve the driver's Injection List — DriverConfig from the frame, the rest from the boundary
    R-->>K: Underlying Instance
    K->>R: pop the frame
    K->>I: apply every Interceptor Definition matching the driver's Structural Half
    I-->>K: Intercepted Instance
    K->>D: store under that Keyed Instance Key
    K->>R: register the Underlying Instance for disposal by this resolver
    K-->>C: Intercepted Instance
```

Four gates now stand between a mistyped configured name and a production call, where the base
class had none. This is the static/dynamic split, and it is the point of the whole design.

```mermaid
graph LR
    A["Type Checker<br/>3.7 config shape · 4.6 unknown Key literal<br/>4.5 missing Key where no Default Key exists"]
    B["Registry — spec 011<br/>no Host exists<br/>4.1 driver names nothing · 4.2 Default Key absent<br/>5.5 · 5.6 · 5.7 contribution conflicts"]
    C["defineApplication<br/>before any lifecycle hook, no side effect performed<br/>same function as B, throws on the first diagnostic"]
    D["Resolution<br/>4.4 computed Key not in the table<br/>4.5 no Key and no Default Key · 6.4 disposed resolver"]
    A --> B --> C --> D
```

### Dependency direction

- `@stackra/container` → `@stackra/contracts`, one way, unchanged by this spec. Enforced by
  `turbo.jsonc` `boundaries` on the `tier:lib` tag.
- `@stackra/application` → `@stackra/container`, one way. `keyed-validation/` exports a function
  over plain data so the container never imports a module type, a `ModuleDefinition` or anything
  from `@stackra/application`. There is no reverse import to write, which is the enforcement.
- `@stackra/registry` → `@stackra/container` for `validateKeyedComposition` and the keyed
  structural types. The registry may not import `keyed-runtime/`, and has no reason to: the
  validator takes no resolver.
- Within the member: `keyed/` imports `definition/`, `identity/`, `structure/` and `errors/`;
  `keyed-runtime/` imports `keyed/`, `resolution/`, `interception/` and `errors/`;
  `keyed-validation/` imports `keyed/` and `errors/` and imports **no** runtime folder. No cycle.
- Everything this spec adds is published from the existing Public Entry Point, `"."` →
  `src/index.ts`. No subpath is added (criterion 9.1).

## Components

### Keyed Definition Surface

**Responsibility:** create a Keyed Provider Definition, a Driver and a Key Contribution, and
reject every malformed one at creation.

**Location:** `packages/os/container/src/keyed/`

**Folder structure:**

```
packages/os/container/src/keyed/
├── json-value.type.ts                    JsonValue — the closure a config is built from
├── driver-config.type.ts                 DriverConfig, NoDriverConfig
├── driver-config.token.ts                DRIVER_CONFIG — the one reserved Token
├── driver-config-declaration.type.ts     DriverConfigDeclaration<TConfig>  — phantom carrier
├── driver-config.ts                      driverConfig<TConfig>() — returns the phantom
├── driver.type.ts                        Driver<T, TConfig>, AnyDriver
├── driver-options.interface.ts           DriverOptions<TConfig, T, TInject>
├── key-entry-structure.interface.ts      KeyEntryStructure
├── key-table-structure.interface.ts      KeyTableStructure, KeyedRole
├── keyed-structure.interface.ts          KeyedStructure
├── keyed-provider-definition.interface.ts KeyedProviderDefinition<T, TKeys, TDefault>
├── key-contribution.interface.ts         KeyContribution<T, TKeys>
├── keyed-options.interface.ts            KeyedOptions, KeyEntryOptions, KeyTableOptions
├── config-of.type.ts                     ConfigOf<D>
├── key-of.type.ts                        KeyOf<D>
├── define-driver.ts                      defineDriver
├── define-keyed.ts                       defineKeyed
├── contribute-keys.ts                    contributeKeys
├── drivers-of.ts                         driversOf — the distinct driver identities, ascending
├── key-list.ts                           internal: keyList(table) in Canonical Key Order
├── canonicalise.ts                       internal: Canonical Key Order, applied recursively
├── assert-key-table.ts                   internal: creation-time validation
├── __tests__/
│   ├── define-keyed.test.ts
│   ├── define-driver.test.ts
│   ├── contribute-keys.test.ts
│   ├── key-table-rejections.test.ts      Property 4, criteria 1.8–1.11, 3.6
│   ├── key-table-round-trip.test.ts      Property 1
│   ├── keyed-inertness.test.ts           Property 3
│   ├── driver-vocabulary.test.ts         Property 21, criteria 7.1, 7.2, 7.4
│   └── keyed.test-d.ts                   ← type-level; Properties 10, 14
└── index.ts
```

**Interface:**

```typescript
/** A JSON value. The closure every Driver Configuration is built from, closed at the type level. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [property: string]: JsonValue };

/**
 * The values one Key Entry supplies to that Key's driver.
 *
 * **Invariant:** every reachable value has a Serializable Representation. A function, a class,
 * a symbol or a host object is not assignable, and `assertKeyTable` rejects one that arrives
 * through an `any`.
 */
export type DriverConfig = { readonly [property: string]: JsonValue };

/** The Driver Configuration a Key Entry recording none is read as. */
export type NoDriverConfig = Record<string, never>;

/**
 * The one reserved Token whose value is the Driver Configuration of the Key being constructed.
 *
 * A driver names this Token in its own Injection List, so a Definition Reader sees
 * `"DriverConfig"` in the driver's Structural Half and can tell that the driver is reachable
 * only through a Key.
 */
export const DRIVER_CONFIG: Token<DriverConfig>;

/** Declares a driver's Driver Configuration type. Carries no value; frozen and empty at run time. */
export function driverConfig<TConfig extends DriverConfig>(): DriverConfigDeclaration<TConfig>;

/**
 * A Provider Definition carrying, at the type level only, the Driver Configuration type its
 * driver reads. A definition produced by `defineClass`, `defineValue`, `defineFactory` or
 * `defineProvider` is assignable with `TConfig` at its default, which is how criterion 1.6
 * admits a driver of any Binding Kind other than the keyed one.
 */
export type Driver<
  T = unknown,
  TConfig extends DriverConfig = DriverConfig,
> = ProviderDefinition<T> & { readonly [DRIVER_CONFIG_BRAND]?: TConfig };

/**
 * Describe a driver that reads a Driver Configuration.
 *
 * Prepends the Driver Configuration Token to the Injection List, so `structure.inject[0]` is
 * `{ token: "DriverConfig", optional: false }` and the dependency is visible rather than
 * ambient. The factory is not called here.
 *
 * @param token - the Token the driver is registered under
 * @param options - the configuration type, the rest of the Injection List, the factory, the Scope, the Disposer
 * @returns a Provider Definition with `kind: "factory"`, branded with the configuration type
 * @throws {InvalidInjectionEntryError} When an Injection List entry is not an Injection Ref.
 * @throws {InvalidScopeError} When `options.scope` is outside the declared Scope set.
 */
export function defineDriver<
  TConfig extends DriverConfig,
  T,
  const TInject extends readonly InjectionRef[] = readonly [],
>(token: Token<T>, options: DriverOptions<TConfig, T, TInject>): Driver<T, TConfig>;

export interface DriverOptions<
  TConfig extends DriverConfig,
  T,
  TInject extends readonly InjectionRef[],
> {
  /** Declares the Driver Configuration type. `driverConfig<RedisStoreConfig>()`. */
  readonly config: DriverConfigDeclaration<TConfig>;
  /** Dependencies other than the Driver Configuration, in the order the factory reads them. */
  readonly inject?: TInject;
  /** Defaults to `Scope.DEFAULT`. */
  readonly scope?: Scope;
  /** Defaults to `false`. Meaningful only with `Scope.REQUEST`; semantics belong to spec 003. */
  readonly durable?: boolean;
  /** Called by the Container Runtime with this Key's Driver Configuration first, then `inject`. */
  readonly useFactory: (
    config: TConfig,
    ...rest: Resolved<TInject>
  ) => NoInfer<T> | Promise<NoInfer<T>>;
  /** Called by the resolver that constructed the instance, at that resolver's Disposal. */
  readonly dispose?: (instance: NoInfer<T>) => void | Promise<void>;
}

/** What one Key records in the Structural Half. */
export interface KeyEntryStructure {
  /** Token Identity of this Key's driver. */
  readonly driver: string;
  /** This Key's Driver Configuration, in Canonical Key Order. `{}` when the Key Entry recorded none. */
  readonly config: DriverConfig;
}

/** Which of two things a keyed structure is. */
export type KeyedRole = "table" | "contribution";

/**
 * The one structural field a keyed Provider Definition adds, carrying its own metadata.
 *
 * **Invariant:** `entries` is stored in Canonical Key Order, so `Object.keys(entries)` is the
 * Key List and needs no sort at the point a diagnostic is produced.
 */
export interface KeyTableStructure {
  readonly role: KeyedRole;
  /** The Key a request supplying none selects. `null` on a contribution, and where none was recorded. */
  readonly defaultKey: string | null;
  readonly entries: { readonly [key: string]: KeyEntryStructure };
}

/** A Structural Half whose Binding Kind is the keyed binding. */
export interface KeyedStructure extends DefinitionStructure {
  readonly kind: "keyed";
  readonly keyed: KeyTableStructure;
}

/**
 * A Keyed Provider Definition.
 *
 * **Invariant:** `implementation` is the Empty Implementation — a frozen object with no
 * property. Everything this binding does is expressed in `structure`, which is why the whole
 * value round-trips through JSON and why importing one pulls no driver code into a bundle.
 *
 * @typeParam TKeys - the Key literals the Key Table records, so a Key literal at a call site is checked
 * @typeParam TDefault - the Default Key literal, or `null` where none was recorded
 */
export interface KeyedProviderDefinition<
  T,
  TKeys extends string,
  TDefault extends TKeys | null,
> extends ProviderDefinition<T> {
  readonly structure: KeyedStructure;
  readonly implementation: Record<string, never>;
  /** Type-level only; absent at run time. */
  readonly [KEYS_BRAND]?: TKeys;
  /** Type-level only; absent at run time. */
  readonly [DEFAULT_BRAND]?: TDefault;
}

/**
 * Describe a binding that selects one of several drivers by Key.
 *
 * The drivers are **referenced**, not contained: each Key Entry records its driver's Token
 * Identity, and the driver's own Provider Definition is registered by the module exactly like
 * any other provider. A Key Entry naming a driver no visible Provider Definition declares is
 * criterion 4.1, reported at Host construction and, before that, by the registry.
 *
 * @param token - the Keyed Token the definition is registered under
 * @param options - the Key Table and the Default Key
 * @returns a Keyed Provider Definition with an Empty Implementation, deep-frozen
 * @throws {EmptyKeyError} When a Key is the empty string.
 * @throws {EmptyKeyTableError} When the Key Table records no Key Entry.
 * @throws {InvalidDriverError} When a Key Entry's driver is not a Provider Definition.
 * @throws {NestedKeyedDriverError} When a Key Entry's driver records the keyed Binding Kind.
 * @throws {UnserializableDriverConfigError} When a Driver Configuration holds a value with no Serializable Representation.
 */
export function defineKeyed<
  T,
  const TEntries extends KeyTableOptions,
  const TDefault extends Extract<keyof TEntries, string> | null = null,
>(
  token: Token<T>,
  options: KeyedOptions<TEntries, TDefault>,
): KeyedProviderDefinition<T, Extract<keyof TEntries, string>, TDefault>;

export interface KeyEntryOptions<TDriver extends AnyDriver = AnyDriver> {
  /** This Key's driver, as a Provider Definition. Its Token Identity is what the Key Table records. */
  readonly driver: TDriver;
  /** This Key's Driver Configuration, typed from the driver's declared configuration type. */
  readonly config?: ConfigOf<TDriver>;
}

export type KeyTableOptions = { readonly [key: string]: KeyEntryOptions };

export interface KeyedOptions<TEntries extends KeyTableOptions, TDefault> {
  readonly keys: TEntries;
  /** Omitted where every Keyed Resolution Request names a Key; then `resolveKeyed` requires one. */
  readonly defaultKey?: TDefault;
}

/** The Driver Configuration type a driver declared, or the open `DriverConfig` where it declared none. */
export type ConfigOf<D> = D extends Driver<unknown, infer TConfig> ? TConfig : DriverConfig;

/** The Key literals a Keyed Provider Definition records. */
export type KeyOf<D> =
  D extends KeyedProviderDefinition<unknown, infer TKeys, TKeys | null> ? TKeys : never;

/**
 * Contribute Key Entries to a Keyed Token a module declares, or that a module this module
 * imports declares. The operation that replaces the reference's `extend(name, creator)`.
 *
 * Takes the target definition rather than a Token Identity string, so the Keyed Token comes
 * from data and a mistyped target is a compile error rather than a contribution to nothing.
 *
 * @param target - the Keyed Provider Definition being contributed to
 * @param entries - the Key Entries this module adds or overrides
 * @returns a Provider Definition with `kind: "keyed"` and `keyed.role: "contribution"`
 * @throws {EmptyKeyError} When a Key is the empty string.
 * @throws {EmptyKeyTableError} When `entries` records no Key Entry.
 * @throws {InvalidDriverError} When a Key Entry's driver is not a Provider Definition.
 * @throws {NestedKeyedDriverError} When a Key Entry's driver records the keyed Binding Kind.
 * @throws {UnserializableDriverConfigError} When a Driver Configuration holds an unserializable value.
 */
export function contributeKeys<
  T,
  TKeys extends string,
  TDefault extends TKeys | null,
  const TEntries extends KeyTableOptions,
>(
  target: KeyedProviderDefinition<T, TKeys, TDefault>,
  entries: TEntries,
): KeyContribution<T, Extract<keyof TEntries, string>>;

/**
 * The distinct Token Identities of the drivers a Key Table selects among, in ascending order.
 *
 * The published operation that names the set, per criterion 7.1. A Definition Reader uses it to
 * answer "which implementations can this port take" without executing anything.
 */
export function driversOf(
  definition: KeyedProviderDefinition<never, string, never>,
): readonly string[];
```

**Behaviour:**

`defineKeyed` is spec 002's five-step shape with one step inserted, in a fixed order, so that a
call carrying two defects raises deterministically for the earlier one.

```
function defineKeyed(token, options):
    identity = resolveTokenIdentity(token)                      # spec 002's Identity Resolver
    if options.keys has no own property:
        throw EmptyKeyTableError(identity)                                          # 1.9
    entries = {}
    for key in sort(own keys of options.keys, ascending):                           # Canonical Key Order
        if key is the empty string:
            throw EmptyKeyError(identity)                                           # 1.8
        entry = options.keys[key]
        if entry.driver is not a Provider Definition:
            throw InvalidDriverError(key, identity)                                 # 1.10
        if entry.driver.structure.kind is "keyed":
            throw NestedKeyedDriverError(key, identity)                             # 1.11
        config = canonicalise(entry.config ?? {})                                   # 3.4, Canonical Key Order
        assertJsonValue(config, path = `keyed.entries.${key}.config`)               # 3.6
        entries[key] = { driver: entry.driver.structure.token, config }             # 1.5
    structure = { token: identity, kind: "keyed", inject: [], scope: Scope.DEFAULT,
                  durable: false, aliasOf: null,
                  keyed: { role: "table", defaultKey: options.defaultKey ?? null, entries } }
    assertSerializable(structure)                                                   # 1.3, 1.4
    return deepFreeze({ structure, implementation: freeze({}) })                    # 1.7, 5.4
```

Three things that step does **not** do, each load-bearing:

- It does not read `entry.driver.implementation`. It reads `entry.driver.structure.token` and
  `entry.driver.structure.kind`, and retains neither the driver object nor a reference to it.
  Criterion 1.7 holds by construction rather than by a check, and Property 3 is falsifiable by
  passing a driver whose implementation fields are accessors that record being read.
- It does not register anything. A driver is declared in the module's provider list like any
  other binding; forgetting to is criterion 4.1, which is exactly the check the reference could
  not have.
- It does not default `scope`, `inject` or `durable` to anything meaningful. A keyed definition
  has no instance of its own, so those four inherited fields are carried inert — `[]`,
  `Scope.DEFAULT`, `false`, `null` — so that every Structural Half a Definition Reader walks has
  one shape regardless of kind.

`assertJsonValue` is a recursive walk with a visited set. It reports the **dotted path** of the
offending value, which is what criterion 3.6's "that Key and the field holding that value"
requires: `keyed.entries.hot.config.client.connect`. The visited set is not decoration — a
configuration object with a cycle would otherwise round-trip into a stack overflow rather than a
named rejection.

`canonicalise` rebuilds each object with its own property names in ascending order, recursively,
leaving array order alone. It is why Property 1 can assert byte-identical round-tripping rather
than deep equality, and why criteria 4.7, 4.8 and 10.4 need no sort at the point an error is
produced: the stored order **is** ascending, so `Object.keys(entries)` is the Key List.

`defineDriver` delegates to spec 002's `defineFactory` after prepending the Driver Configuration
Token, so its rejection behaviour, its freezing and its Structural Half are spec 002's unchanged:

```
function defineDriver(token, options):
    return defineFactory(token, {
        inject:     [DRIVER_CONFIG, ...(options.inject ?? [])],
        scope:      options.scope,
        durable:    options.durable,
        useFactory: options.useFactory,
        dispose:    options.dispose,
    })
```

**Failure modes:** the surface has no dependency that can be unavailable — no I/O, no process, no
concurrency. Its one external assumption is spec 002's, unchanged: a single copy of
`@stackra/contracts`, because `resolveTokenIdentity` uses `instanceof Token`.

**Usage — `cache`, the worked example Requirement 3 exists for.** Two Keys share one driver with
different configuration; a third names a different driver; one Key Entry records no
configuration at all, which is the case the reference needed a second base class for.

```typescript
import {
  defineToken,
  defineClass,
  defineDriver,
  defineKeyed,
  driverConfig,
  Scope,
  type KeyOf,
} from "@stackra/container";

// The Port Type is named for the capability (criterion 7.6) — not `ICacheStore`, not
// `CacheDriver`. The concrete classes below keep their domain-natural names.
const CACHE = defineToken<Cache>("Cache");
const REDIS_STORE = defineToken<Cache>("RedisCacheStore");
const MEMORY_STORE = defineToken<Cache>("MemoryCacheStore");
const NULL_STORE = defineToken<Cache>("NullCacheStore");
const CLOCK = defineToken<Clock>("Clock");

interface RedisStoreConfig {
  readonly url: string;
  readonly ttlSeconds: number;
  readonly keyPrefix: string;
}
interface MemoryStoreConfig {
  readonly maxEntries: number;
}

// Two drivers that read configuration, and one that does not. All three are ordinary providers.
const redisStore = defineDriver(REDIS_STORE, {
  config: driverConfig<RedisStoreConfig>(),
  inject: [CLOCK], // the injected dependency `new` could not give the reference's drivers
  useFactory: (config, clock) =>
    new RedisCacheStore(config.url, config.ttlSeconds, config.keyPrefix, clock),
  dispose: (store) => store.quit(),
});

const memoryStore = defineDriver(MEMORY_STORE, {
  config: driverConfig<MemoryStoreConfig>(),
  useFactory: (config) => new MemoryCacheStore(config.maxEntries),
});

const nullStore = defineClass(NullCacheStore, { token: NULL_STORE, scope: Scope.DEFAULT });

export const cacheKeyed = defineKeyed(CACHE, {
  keys: {
    hot: {
      driver: redisStore,
      config: { url: "redis://hot:6379", ttlSeconds: 60, keyPrefix: "h:" },
    },
    cold: {
      driver: redisStore,
      config: { url: "redis://cold:6379", ttlSeconds: 86_400, keyPrefix: "c:" },
    },
    near: { driver: memoryStore, config: { maxEntries: 1_000 } },
    off: { driver: nullStore }, // no configuration — the degenerate case, same verb
  },
  defaultKey: "hot",
});

export type CacheKey = KeyOf<typeof cacheKeyed>; // "cold" | "hot" | "near" | "off"

export const cacheModule = defineModule({
  name: "cache",
  providers: [redisStore, memoryStore, nullStore, cacheKeyed], // drivers declared, like anything else
  exports: [CACHE], // the Keyed Token is the export; the drivers stay private — Assumption 6
});
```

What that definition is, as data — the whole of it, with nothing uncalled because there is
nothing to call:

```json
{
  "token": "Cache",
  "kind": "keyed",
  "inject": [],
  "scope": 0,
  "durable": false,
  "aliasOf": null,
  "keyed": {
    "role": "table",
    "defaultKey": "hot",
    "entries": {
      "cold": {
        "driver": "RedisCacheStore",
        "config": { "keyPrefix": "c:", "ttlSeconds": 86400, "url": "redis://cold:6379" }
      },
      "hot": {
        "driver": "RedisCacheStore",
        "config": { "keyPrefix": "h:", "ttlSeconds": 60, "url": "redis://hot:6379" }
      },
      "near": { "driver": "MemoryCacheStore", "config": { "maxEntries": 1000 } },
      "off": { "driver": "NullCacheStore", "config": {} }
    }
  }
}
```

Two Keys, one driver, different configuration — and no function anywhere in it. `"cold"` and
`"hot"` name `"RedisCacheStore"` and differ only in `config`, which is what produces two
instances (criterion 3.3) and what the reference needed `MultipleInstanceManager` for. `"off"`
records `{}`, which is what the reference needed `Manager` for. Keys and configuration property
names are in Canonical Key Order, so this text is byte-stable across two runs.

And `redisStore`'s own Structural Half, showing that the configuration dependency is declared
rather than ambient — and, under the decided `inject` shape, that a deferred entry would sit
beside it as `{ "token": null, "optional": false }` without changing anything above:

```json
{
  "token": "RedisCacheStore",
  "kind": "factory",
  "inject": [
    { "token": "DriverConfig", "optional": false },
    { "token": "Clock", "optional": false }
  ],
  "scope": 0,
  "durable": false,
  "aliasOf": null
}
```

### Keyed Runtime

**Responsibility:** answer one Keyed Resolution Request — select the Key Entry, supply its Driver
Configuration, produce or reuse the Keyed Instance, and hand it to the resolver's disposal record.

**Location:** `packages/os/container/src/keyed-runtime/`

**Folder structure:**

```
packages/os/container/src/keyed-runtime/
├── keyed-instance-key.ts                 keyedInstanceKey(tokenIdentity, key) → "Cache#cold"
├── driver-config-frame.ts                push / read / pop, depth-0 visibility
├── keyed-instance-cache.ts               the per-resolver map from Keyed Instance Key to instance
├── resolve-keyed.ts                      resolveKeyed — the published operation
├── resolve-keyed-default.ts              internal: the path spec 003's `get` takes for a keyed registration
├── __tests__/
│   ├── resolve-keyed.test.ts             Properties 5, 9
│   ├── keyed-lifetimes.test.ts           Property 7
│   ├── keyed-laziness.test.ts            Property 6
│   ├── keyed-disposal.test.ts            Properties 18, 19
│   ├── keyed-interception.test.ts        Property 22
│   ├── driver-privacy.test.ts            Property 8
│   └── resolve-keyed.test-d.ts           ← type-level; Property 14
└── index.ts
```

**Interface:**

```typescript
/**
 * Resolve the instance one Key of a Keyed Provider Definition selects.
 *
 * With no Key, the Default Key's instance is returned. Where the definition recorded no Default
 * Key, the `key` argument is **required by the type**, so criterion 4.5's runtime rejection is
 * unreachable from correctly-typed code and remains for a Key computed at run time.
 *
 * @param resolver - the Root Resolver or Child Scope the request originates from
 * @param definition - the Keyed Provider Definition; safe to import, since it holds no driver code
 * @param key - a Key literal the Key Table records
 * @returns the Intercepted Instance for that Key, or the Underlying Instance where no interceptor matched
 * @throws {UnknownKeyError} When the Key Table does not record the requested Key.
 * @throws {NoDefaultKeyError} When no Key is supplied and the definition records no Default Key.
 * @throws {DisposedResolverKeyedRequestError} When the resolver has been disposed.
 * @throws {DriverNotDeclaredError} When the Key Entry's driver is not resolvable from this boundary.
 */
export function resolveKeyed<T, TKeys extends string, TDefault extends TKeys | null>(
  resolver: IContainerResolver,
  definition: KeyedProviderDefinition<T, TKeys, TDefault>,
  ...key: [TDefault] extends [null] ? [key: TKeys] : [key?: NoInfer<TKeys>]
): T;

/** The same, awaiting a driver that produces its instance asynchronously. */
export function resolveKeyedAsync<T, TKeys extends string, TDefault extends TKeys | null>(
  resolver: IContainerResolver,
  definition: KeyedProviderDefinition<T, TKeys, TDefault>,
  ...key: [TDefault] extends [null] ? [key: TKeys] : [key?: NoInfer<TKeys>]
): Promise<T>;

/** The composite cache identity of a Keyed Instance. Internal to the member; shown because Property 7 quantifies over it. */
export function keyedInstanceKey(keyedTokenIdentity: string, key: string): string;
```

**Behaviour:**

```
function resolveKeyed(resolver, definition, key?):
    if resolver is disposed:
        throw DisposedResolverKeyedRequestError(definition.structure.token, key ?? null, "disposed")   # 6.4
    table = the Resolved Key Table for (definition.structure.token, resolver's boundary)
    k = key ?? table.defaultKey
    if k is null:
        throw NoDefaultKeyError(definition.structure.token, keyList(table))                            # 4.5
    entry = table.entries[k]
    if entry is absent:
        throw UnknownKeyError(k, definition.structure.token, keyList(table))                           # 4.4
    driver = the registration for entry.driver, resolved in the boundary that declares the Key Entry  # 2.8
    site  = cacheSiteFor(driver.structure.scope, resolver)
        Scope.DEFAULT   -> the Root Resolver's Keyed Instance cache                                    # 2.5
        Scope.TRANSIENT -> none                                                                        # 2.6
        Scope.REQUEST   -> this Child Scope's Keyed Instance cache; from a Root Resolver, spec 003 R3.5 rejects
    ik = keyedInstanceKey(definition.structure.token, k)                                               # 2.4, 3.3
    if site is not none and site holds ik:
        return site.get(ik)                                                                            # 2.9 — driver implementation uncalled
    push a Driver Configuration Frame binding DRIVER_CONFIG to entry.config                            # 3.2, 3.4
    try:
        underlying = spec 003's ordinary construction of `driver` from this resolver
    finally:
        pop the Driver Configuration Frame
    instance = spec 006's interception pipeline applied to underlying, matching on driver.structure     # 8.1, 8.3, 8.4
    if site is not none:
        site.set(ik, instance)
        record underlying on the constructing resolver's disposal list, under ik                        # 6.1, 6.2
    return instance
```

Five decisions inside that body, each one a place the design could have gone wrong:

**The cache identity is `(keyed token, key)`, not the driver's Token.** Spec 003 caches by Token
Identity, which would collapse `"hot"` and `"cold"` into one instance because they name one
driver. Keying the Keyed Instance cache on the composite identity is what makes criteria 2.4 and
3.3 hold, and it means the Keyed Instance cache is a second map beside spec 003's, not a
replacement for it.

**The Driver Configuration Frame is visible at depth 0 only.** When the driver's Injection List
is resolved, an entry whose `token` is `"DriverConfig"` is supplied from the frame; every other
entry resolves against the boundary as normal, and a dependency **of** the driver that itself
names `"DriverConfig"` does not see the frame. Without that rule the frame is ambient state that
leaks down an arbitrarily deep construction graph, and two drivers constructed inside one another
would silently share configuration. A driver that must pass configuration further down does it
the ordinary way: it receives the configuration and hands it to whatever it builds.

**A driver that names `"DriverConfig"` and is resolved directly, outside any Key, is rejected.**
There is no frame, so there is no configuration, and supplying `{}` silently would produce a
driver configured with nothing. `DriverConfigOutsideKeyError` names the driver's Token Identity
and states that the driver is reachable through a Key. A driver that names no configuration Token
— `nullStore` above — resolves directly with no special case, which is what keeps Assumption 6's
"if a package needs a Driver resolvable on its own Token, it exports that Token" true.

**Interception runs before the cache write.** The Keyed Instance cache holds the Intercepted
Instance, so spec 006 R9.2 and R9.3 hold for a keyed entry exactly as for any other binding: the
Wrap Function runs once per Keyed Instance Key at Default Lifetime, and every later request for
that Key returns the same Intercepted Instance. Because the cache identity is per Key, an
interceptor matching a driver two Keys select runs once for `"hot"` and once for `"cold"` —
criterion 8.4 — rather than once in total.

**Disposal records the Underlying Instance.** Criterion 6.2 requires the disposer the Key's
driver declares to be invoked, and that disposer was written against the value the driver
produced. Registering the Intercepted Instance instead would hand a wrapper to a disposer
expecting the wrapped thing. Spec 006's Underlying Instance is the term; this is where it is
load-bearing.

**Failure modes:** a driver whose factory rejects propagates unchanged and writes nothing to the
Keyed Instance cache, so a retried request re-attempts construction rather than returning a
half-built instance. A disposer that throws is spec 003 R5.5's behaviour, unmodified. The Driver
Configuration Frame is popped in a `finally`, so a throwing driver cannot leave a frame standing
for the next resolution.

**Usage:**

```typescript
import { resolveKeyed } from "@stackra/container";
import { cacheKeyed } from "@figentra/cache";

const hot = resolveKeyed(resolver, cacheKeyed); // the Default Key
const cold = resolveKeyed(resolver, cacheKeyed, "cold"); // a named Key
resolveKeyed(resolver, cacheKeyed, "warm");
//                                 ~~~~~~ Argument of type '"warm"' is not assignable to
//                                        parameter of type '"cold" | "hot" | "near" | "off"'.
```

That last line is criterion 4.6 and the whole difference from `manager.driver("warm")`, which
compiled, shipped, and threw on the first call that needed a cache.

### Keyed Validation

**Responsibility:** turn a Composition View into the ordered list of Keyed Diagnostics, and
materialise the Resolved Key Table each module sees. Called by the Host and by the registry, with
no resolver in sight.

**Location:** `packages/os/container/src/keyed-validation/`

**Folder structure:**

```
packages/os/container/src/keyed-validation/
├── composition-view.interface.ts         CompositionView, ModuleView
├── keyed-diagnostic.interface.ts         KeyedDiagnostic
├── import-reachability.ts                reaches(a, b) over the Module Graph, memoised
├── contribution-chain.ts                 the ordered contributors of one Key
├── resolved-key-table.interface.ts       ResolvedKeyTable, ResolvedKeyEntry, OverrideRecord
├── resolve-key-tables.ts                 resolveKeyTables — per module, from the chains
├── validate-keyed-composition.ts         validateKeyedComposition — the one entry point
├── __tests__/
│   ├── import-reachability.test.ts
│   ├── contribution-chain.test.ts        Property 15
│   ├── contribution-conflicts.test.ts    Property 16 — 5.5, 5.6, 5.7
│   ├── driver-reference.test.ts          Property 11 — 4.1, 4.2
│   ├── override-records.test.ts          Property 17
│   └── determinability.test.ts           Property 13 — the Host and the registry agree by identity
└── index.ts
```

**Interface:**

```typescript
/** One module, as structure. Nothing here is a function, a class or a resolver. */
export interface ModuleView {
  readonly name: string;
  /** Names of the modules this module declares as imports. */
  readonly imports: readonly string[];
  /** The Structural Half of every Provider Definition this module registers, in declaration order. */
  readonly structures: readonly DefinitionStructure[];
  /** The Token Identities this module lists in its Export Set. */
  readonly exports: readonly string[];
  /** Whether this module's Export Set is reachable without an import. */
  readonly global?: boolean;
}

/** The sole input to keyed validation, and the reason criterion 4.9 is an identity rather than a claim. */
export interface CompositionView {
  readonly modules: readonly ModuleView[];
}

/** One defect. The Host throws for the first; the registry reports every one. */
export interface KeyedDiagnostic {
  readonly code: `STACKRA_CONTAINER_${string}`;
  readonly message: string;
  readonly keyedToken: string;
  /** The Key the defect concerns, or `null` where the defect concerns the whole Key Table. */
  readonly key: string | null;
  /** Every module name the defect names, in the order the message names them. */
  readonly modules: readonly string[];
  /** The Key List, in Canonical Key Order. Empty where the Key Table could not be resolved. */
  readonly keyList: readonly string[];
}

/**
 * Report every keyed defect in a composition, in a deterministic order.
 *
 * Deterministic means: sorted by Keyed Token Identity, then by Key with `null` first, then by
 * code. Two runs over one Composition View produce one sequence, which is what makes criterion
 * 10.4 checkable by comparing two runs rather than by reading one.
 */
export function validateKeyedComposition(view: CompositionView): readonly KeyedDiagnostic[];

/** What one module sees for one Keyed Token. */
export interface ResolvedKeyEntry extends KeyEntryStructure {
  /** The name of the module whose Key Contribution won this Key. */
  readonly contributedBy: string;
}

export interface ResolvedKeyTable {
  readonly keyedToken: string;
  readonly defaultKey: string | null;
  readonly entries: { readonly [key: string]: ResolvedKeyEntry };
  /** In Canonical Key Order. The Key List every diagnostic names. */
  readonly keyList: readonly string[];
  readonly overrides: readonly OverrideRecord[];
}

/** Criterion 5.3's record, carried into the composition the Host reports. */
export interface OverrideRecord {
  readonly key: string;
  /** The Token Identity of the driver the overridden Key Entry named. */
  readonly overriddenDriver: string;
  readonly overriddenModule: string;
  readonly overridingModule: string;
  readonly overridingDriver: string;
}

/**
 * Materialise, for every module and every Keyed Token that module can reach, the Resolved Key
 * Table that module sees.
 *
 * @throws nothing — call `validateKeyedComposition` first; this assumes a conflict-free view
 */
export function resolveKeyTables(
  view: CompositionView,
): ReadonlyMap<string, ReadonlyMap<string, ResolvedKeyTable>>;
```

**Behaviour — contribution, and how the unrelated case is told apart.**

Requirement 5's hard part is that neither spec 003 R1.2 (later registration wins within one
boundary) nor spec 004 R5.3 (the imported module's registration wins for a requesting module)
orders two modules with no import relationship. The mechanism is an explicit partial order.

Define **Import Reachability**: `reaches(a, b)` holds when `a = b`, or when `b` is reachable from
`a` by following one or more declared import edges. It is computed once per composition by
depth-first search from each module, memoised into a bitset per module, so the pairwise test
below is O(1) and the whole pass is O(modules × edges).

For each `(Keyed Token, Key)` the composition contributes to, collect the **contributors**: every
`(module, Key Entry)` pair, plus the declaring module's own Key Entry from its `keyed.entries`.
Then:

```
function resolveOneKey(keyedToken, key, contributors):
    for each unordered pair (a, b) in contributors:
        if not reaches(a.module, b.module) and not reaches(b.module, a.module):
            report UnrelatedKeyContribution(key, a.module, b.module, keyedToken)       # 5.6
            return
        if reaches(a.module, b.module) and reaches(b.module, a.module) and a.module != b.module:
            report CyclicKeyContribution(key, a.module, b.module, keyedToken)          # see Open Question 8
            return
    chain = contributors sorted so that earlier reaches later          # a total order, by the loop above
    winner = chain[0]                                                  # the Unique Maximum
    for each later element e in chain where e.module != winner.module:
        record Override(key, e.entry.driver, e.module, winner.module, winner.entry.driver)   # 5.3
    return winner
```

The loop that rejects is also the loop that proves the sort is well-defined: once every pair is
comparable and no pair is mutually reachable, `reaches` is a total order on the contributors, and
a total order on a finite non-empty set has exactly one maximum. There is no tie to break and no
declaration order to consult — which is the point, because declaration order is the thing ADR-0037
Decision 5 says no reader can see at the call site.

**Why checking the root's view is enough, and why per-module views need no second check.** Every
module in a composition is reachable from the root module, so the root's contributor set for a
Key is the whole of it, and the pairwise loop above runs over all of it. A module `m`'s view is
the **restriction** of that chain to `{ c : reaches(m, c.module) }`. A subset of a totally ordered
set is totally ordered and, when non-empty, has exactly one maximum — so `m`'s winner is the
first element of the chain that `m` reaches, found by a scan, with no possibility of an ambiguity
the root's check did not already see. That is Property 15's second clause, and it is why
`resolveKeyTables` documents that it throws nothing.

Two contributions from **one** module for one Key are caught before any of this, while collecting:
a module's contributions are accumulated into a per-module set and a repeat is
`DuplicateKeyContributionError` (criterion 5.5). It has to be caught there rather than in the
pairwise loop, because `reaches(m, m)` holds and a module would otherwise be found comparable with
itself and silently win over itself.

A contribution whose Keyed Token no module in `{ m } ∪ { r : reaches(m, r) }` declares with
`keyed.role === "table"` is `KeyedTokenNotVisibleError` (criterion 5.7), reported before the Key
is considered at all.

Worked: three modules, one Key, and the two outcomes.

```mermaid
graph TD
    APP["app<br/>contributes 's3' → S3FileDriver"]
    AWS["filesystem-aws<br/>contributes 's3' → AwsS3Driver"]
    MINIO["filesystem-minio<br/>contributes 's3' → MinioDriver"]
    CORE["filesystem-core<br/>declares FileStore, keys: local"]
    APP --> AWS
    APP --> MINIO
    AWS --> CORE
    MINIO --> CORE
```

`filesystem-aws` and `filesystem-minio` each contribute `"s3"`, and neither reaches the other —
so criterion 5.6 rejects the composition naming `"s3"`, both module names and `"FileStore"`, even
though `app` reaches both and a reader might expect `app` to settle it. That is the literal
reading of 5.6 and this design implements it; Open Question 7 records the strictly weaker rule
that would accept it, because the difference is a real cost and should be decided rather than
discovered.

Remove either adapter's contribution and the remaining pair is `app` over that adapter,
`app` reaches it, `app` wins, and an Override Record naming the adapter's driver and `app` lands
in the composition the Host reports.

**Behaviour — the driver reference check, and the static/dynamic split.**

```
function validateKeyedComposition(view):
    diagnostics = []
    declarations = { keyedToken -> (module, KeyTableStructure) } over every structure with
                   kind == "keyed" and keyed.role == "table"
    ... contribution collection and resolveOneKey, above ...
    for each module m, for each Keyed Token t that m declares or reaches:
        table = the Resolved Key Table for (m, t)
        for (key, entry) in table.entries:
            if entry.driver is not declared by a structure visible to the module that
               contributed that Key Entry, under spec 003 R8's visibility rules:
                diagnostics.push(DriverNotDeclared(key, entry.driver, t, table.keyList))     # 4.1
        if table.defaultKey is not null and table.defaultKey not in table.entries:
            diagnostics.push(DefaultKeyNotInTable(table.defaultKey, t, table.keyList))       # 4.2
    return sort(diagnostics)
```

"Visible to the module that contributed that Key Entry" is deliberate and is criterion 2.8: a
driver is looked for in the **contributing** module's own declarations first, and it is found
there whether or not that module lists the driver's Token in its Export Set, because the Keyed
Token is the export and the drivers behind it are internals. A driver declared by a module the
contributor imports is found through that module's Export Set, by spec 003 R8's ordinary rules —
this function does not reimplement them, it applies them.

Everything in that function reads `ModuleView.name`, `ModuleView.imports`, `ModuleView.exports`
and `DefinitionStructure`. Nothing reads an Implementation Half, a resolver or a running program,
which is criterion 4.9 — and it is why the registry calls the same function. The two callers
differ only in what they do with the result:

| Caller                         | Input                                                          | On a non-empty result                             |
| ------------------------------ | -------------------------------------------------------------- | ------------------------------------------------- |
| `defineApplication` — spec 004 | a Composition View built from the Module Graph                 | throw the first diagnostic as its error class     |
| `@stackra/registry` — spec 011 | a Composition View built from the IR, with no Host constructed | report every diagnostic, positioned at its source |

**What each gate can and cannot see.** This is the payoff over the base class, whose entire
failure set was runtime-only:

| Condition                                                              | Criterion | Type Checker                       | Registry, no Host | Host construction | Resolution                                          |
| ---------------------------------------------------------------------- | --------- | ---------------------------------- | ----------------- | ----------------- | --------------------------------------------------- |
| Empty Key, empty Key Table, non-definition driver, nested keyed driver | 1.8–1.11  | partly                             | —                 | —                 | — (raised at module evaluation, by `defineKeyed`)   |
| Driver Configuration holds an unserializable value                     | 3.6       | yes                                | —                 | —                 | — (the type rejects it; the guard catches an `any`) |
| Driver Configuration's shape differs from the driver's                 | 3.7       | **yes**                            | —                 | —                 | —                                                   |
| Key Entry names a driver nothing visible declares                      | 4.1       | —                                  | **yes**           | yes               | —                                                   |
| Default Key absent from the Key Table                                  | 4.2       | —                                  | **yes**           | yes               | —                                                   |
| One module contributes one Key twice                                   | 5.5       | —                                  | **yes**           | yes               | —                                                   |
| Two import-unrelated modules contribute one Key                        | 5.6       | —                                  | **yes**           | yes               | —                                                   |
| Contribution to a Keyed Token nothing visible declares                 | 5.7       | —                                  | **yes**           | yes               | —                                                   |
| A Key **literal** the Key Table does not record                        | 4.6       | **yes**                            | —                 | —                 | —                                                   |
| No Key supplied where no Default Key was recorded                      | 4.5       | **yes** — the argument is required | —                 | —                 | for a Key computed at run time                      |
| A Key **computed** at run time and not in the table                    | 4.4       | —                                  | —                 | —                 | yes                                                 |
| Request against a disposed resolver                                    | 6.4       | —                                  | —                 | —                 | yes                                                 |

The reference answered every row of that table with one runtime string, `Driver [x] is not
supported by [Y]`, at the moment of the first call. Eight of the thirteen rows now land before a
Host exists.

**Failure modes:** a Composition View containing a module name twice, or an import edge naming a
module the view does not contain, is spec 004's to report — this function treats an unknown
import name as reaching nothing, so a broken graph degrades into "contributors are unrelated"
rather than into a crash, and spec 004 reports the real defect first.

### Keyed Errors

**Responsibility:** one error class per defect, each carrying a stable code and the identifiers
the criterion requires, so a caller branches on a code and never on a message.

**Location:** `packages/os/container/src/errors/` — spec 002's flat collection, extended.

**Folder structure:**

```
packages/os/container/src/errors/
├── keyed-definition.error.ts             abstract KeyedDefinitionError extends DefinitionError
├── empty-key.error.ts
├── empty-key-table.error.ts
├── invalid-driver.error.ts
├── nested-keyed-driver.error.ts
├── unserializable-driver-config.error.ts
├── keyed-composition.error.ts            abstract KeyedCompositionError extends DefinitionError
├── driver-not-declared.error.ts
├── default-key-not-in-table.error.ts
├── duplicate-key-contribution.error.ts
├── unrelated-key-contribution.error.ts
├── cyclic-key-contribution.error.ts
├── keyed-token-not-visible.error.ts
├── keyed-resolution.error.ts             abstract KeyedResolutionError extends DefinitionError
├── unknown-key.error.ts
├── no-default-key.error.ts
├── driver-config-outside-key.error.ts
├── disposed-resolver-keyed-request.error.ts
├── __tests__/
│   └── keyed-errors.test.ts              code uniqueness, prefix, and the named-identifier obligation
└── index.ts                              extended
```

**Interface:** every class below extends spec 002's `DefinitionError`, whose `code` is
`` `STACKRA_CONTAINER_${string}` ``. Three intermediate abstractions group them by the gate that
raises them, so a caller can catch "anything wrong with this definition" without enumerating.

```typescript
/** Raised by the Keyed Definition Surface, at module evaluation. */
export abstract class KeyedDefinitionError extends DefinitionError {}
/** Raised by keyed validation, at Host construction. Carries the Key List. */
export abstract class KeyedCompositionError extends DefinitionError {
  abstract readonly keyedToken: string;
  abstract readonly keyList: readonly string[];
}
/** Raised by the Keyed Runtime, at resolution. Carries the Key List. */
export abstract class KeyedResolutionError extends DefinitionError {
  abstract readonly keyedToken: string;
  abstract readonly keyList: readonly string[];
}
```

**Behaviour:** every `KeyedCompositionError` and `KeyedResolutionError` renders its Key List from
the Resolved Key Table's `keyList`, which is already in Canonical Key Order because the Keyed
Definition Surface stored it that way. No error-construction site sorts, so no two sites can sort
differently — criteria 4.7, 4.8 and 10.4 hold by there being one order, established once.

### Driver Vocabulary Check

**Responsibility:** report a published symbol or a diagnostic that names the set of drivers with
any word but "drivers", and report a workspace member that does the same.

**Location:** two places, because the two criteria have different subjects.

**Folder structure:**

```
packages/os/container/src/keyed/__tests__/driver-vocabulary.test.ts   criteria 7.1, 7.2, 7.4
packages/academorix/cli/src/core/check/driver-vocabulary.mjs                           criterion 7.5 — new file
packages/os/container/AGENTS.md                                      criterion 7.3 — a Vocabulary section
```

**Interface:**

```typescript
/**
 * Report every workspace member that declares a Keyed Provider Definition and names its set of
 * drivers with a word other than "drivers".
 *
 * A member declares one when a source file calls `defineKeyed`. Two scopes, checked separately
 * because they reject different word sets and a single regular expression over "exported symbols"
 * would flag a concrete implementation's name — which criterion 7.6 deliberately permits.
 *
 * - `set` — the directory holding the member's drivers. Rejects the six set words.
 * - `port` — the Port Type, resolved from each `defineKeyed(TOKEN, …)` call site back to that
 *   token's `defineToken<PortType>` declaration. Rejects the six set words **and** `driver`,
 *   per criterion 7.7. `class` declarations are never in this scope.
 *
 * @returns one finding per offending name; an empty array is a pass
 */
export function checkDriverVocabulary(
  root: string,
): readonly { member: string; scope: "set" | "port"; symbol: string; word: string }[];
```

**Behaviour:** the in-member test reads `src/index.ts`'s export list and every keyed error class's
message template, and asserts that no name matches `/\b(stores?|connectors?|reporters?|backends?|destinations?)\b/i`
and that every keyed diagnostic naming a Key Entry's implementation uses the word `driver`.

The repository check walks workspace members for a `defineKeyed` call and then splits, because the
two scopes reject different sets:

| Scope  | What is read                                                                     | Rejected                                                              |
| ------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `set`  | the directory holding that member's drivers                                      | `/\b(stores?\|connectors?\|reporters?\|backends?\|destinations?)\b/i` |
| `port` | the Port Type, from each `defineKeyed(TOKEN, …)` back to `defineToken<PortType>` | the same six, **plus** `/\bdrivers?\b/i` — criterion 7.7              |

**Why the port scope resolves through the call site rather than matching every exported symbol.**
A member declaring a keyed definition also exports its concrete implementations, and criterion 7.6
permits `RedisCacheStore` — it is a name, not a category. A regular expression over every exported
symbol cannot tell that name from `ICacheStore`, so it would report a violation for a conforming
member and the check would be measuring its own pattern rather than the member. Resolving the Port
Type from the `defineKeyed` call site is what makes the check answer a different question for two
members that should differ.

`AGENTS.md` records the word and the reason, per criterion 7.3: `drivers`, because six of the
thirteen reference packages with an implementation directory already name it `drivers/` and no
alternative is used by more than two; because the base class being replaced says it in every
identifier it has; because ADR-0012 already uses "database driver" in this sense; and because the
three alternatives collide — `adapter` with ADR-0009's Engine Adapter and ADR-0037 Decision 5's
adapter module, `provider` fatally with `Provider Definition`, `implementation` with spec 002's
Implementation Half. The one residual cost, ADR-0028's ordinary-English use of "driver" for a
workflow's trigger, is recorded there too.

**Failure modes:** `packages/academorix/cli/src/core/check/driver-vocabulary.mjs` is a **new** file, and invoking it
requires one line in `tools/scripts/validate-repository.mjs` — a file another session holds. Open
Question 6.

## Data Model

Nothing here is persisted; "data model" means the shapes that cross a boundary and the ones held
in memory for the life of a Host. The single source of truth for every Key Entry is the Structural
Half that recorded it, and no field of a Structural Half is mutated after creation — spec 002
deep-freezes the returned value and this design adds nothing that could write to one.

```mermaid
erDiagram
    KEYED_STRUCTURE ||--|| KEY_TABLE_STRUCTURE : "one added field"
    KEY_TABLE_STRUCTURE ||--|{ KEY_ENTRY_STRUCTURE : "entries, Canonical Key Order"
    KEY_ENTRY_STRUCTURE }o--|| DEFINITION_STRUCTURE : "driver, by Token Identity"
    MODULE_VIEW ||--o{ KEYED_STRUCTURE : "registers"
    MODULE_VIEW ||--o{ MODULE_VIEW : "imports"
    CONTRIBUTION_CHAIN ||--|{ KEY_ENTRY_STRUCTURE : "ordered contributors"
    RESOLVED_KEY_TABLE ||--|{ RESOLVED_KEY_ENTRY : "one per Key"
    RESOLVED_KEY_TABLE ||--o{ OVERRIDE_RECORD : "one per overridden Key"
    RESOLVED_KEY_ENTRY ||--o| KEYED_INSTANCE : "produces, per resolver"
    KEYED_STRUCTURE {
        string token
        string kind
        int scope
        boolean durable
    }
    KEY_TABLE_STRUCTURE {
        string role
        string defaultKey
    }
    KEY_ENTRY_STRUCTURE {
        string key PK
        string driver FK
        json config
    }
    RESOLVED_KEY_ENTRY {
        string key PK
        string driver FK
        json config
        string contributedBy
    }
    OVERRIDE_RECORD {
        string key
        string overriddenDriver
        string overriddenModule
        string overridingModule
    }
    KEYED_INSTANCE {
        string keyedInstanceKey PK
        string resolverId FK
    }
```

| Field                             | Type                                | Nullable | Meaning                                                                                        | Mutable after write                                    |
| --------------------------------- | ----------------------------------- | -------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `KeyedStructure.kind`             | `"keyed"`                           | no       | Which Binding Kind this is; the discriminant a Definition Reader narrows on                    | no — deep-frozen at creation                           |
| `KeyedStructure.keyed`            | `KeyTableStructure`                 | no       | The one added structural field, carrying its own metadata                                      | no                                                     |
| `KeyTableStructure.role`          | `"table" \| "contribution"`         | no       | Whether this declares a Keyed Token or adds to one declared elsewhere                          | no                                                     |
| `KeyTableStructure.defaultKey`    | `string`                            | **yes**  | The Key a request supplying none selects; `null` on a contribution and where none was recorded | no                                                     |
| `KeyTableStructure.entries`       | `Record<string, KeyEntryStructure>` | no       | The Key Table, stored in Canonical Key Order so its own key order is the Key List              | no                                                     |
| `KeyEntryStructure.driver`        | `string`                            | no       | Token Identity of this Key's driver — a reference, never the driver itself                     | no                                                     |
| `KeyEntryStructure.config`        | `DriverConfig`                      | no       | This Key's Driver Configuration; `{}` where the Key Entry recorded none                        | no                                                     |
| `ResolvedKeyEntry.contributedBy`  | `string`                            | no       | The module whose Key Contribution won this Key, for the composition the Host reports           | no — recomputed per composition, never edited in place |
| `OverrideRecord.overriddenDriver` | `string`                            | no       | The driver Token Identity the losing Key Entry named — criterion 5.3                           | no                                                     |
| `KeyedInstance.keyedInstanceKey`  | `string`                            | no       | `"<keyed token>#<key>"` — the cache identity that keeps two Keys on one driver apart           | no                                                     |
| `KeyedInstance.resolverId`        | `string`                            | no       | The resolver that constructed the instance and is the one thing that releases it               | no                                                     |

### Migrations

No schema, no store, no migration. The one compatibility question is the shape of a Structural
Half a Definition Reader already holds: this spec **adds** one field, `keyed`, present only where
`kind === "keyed"`, and changes no existing field. A reader written against spec 002's four kinds
that encounters `kind: "keyed"` and does not recognise it is spec 011 R6.2's diagnostic — a
Binding Kind outside the published set — which is the correct behaviour for a reader that has not
been updated, and is why this spec amends spec 002's set rather than leaving the kind unpublished.

## Correctness Properties

Property 1: Key-table serializability and round-trip equality

For every Keyed Provider Definition the Keyed Definition Surface returns — over every non-empty
set of Keys, every driver Token Identity, and every Driver Configuration composed of strings,
numbers, booleans, `null`, arrays and plain objects, including one nested to arbitrary depth —
converting that definition's Structural Half to a Serializable Representation and reading that
representation back yields a value deep-equal to the Structural Half it was produced from, the
representation contains no function, class, symbol or host object at any depth, every Key Entry
records its driver's Token Identity rather than the driver, and the serialized text is byte-
identical across two runs because the Key Table and every Driver Configuration object are stored
in Canonical Key Order.

**Validates: Requirements 1.3, 1.4, 1.5, 3.1**

Property 2: The keyed binding is recorded, and a driver of any other published kind is admitted

For every call to the Keyed Definition Surface that the surface accepts, the returned Provider
Definition's Structural Half records the keyed Binding Kind; and for every Binding Kind in the
Published Binding-Kind Set other than the keyed binding, a Key Entry whose driver is a Provider
Definition of that Binding Kind is accepted.

**Validates: Requirements 1.1, 1.6**

Property 3: Creation-time inertness and Key Table immutability

For every Keyed Provider Definition creation, and for every driver supplied to it whose
Implementation Half fields are observable accessors: no field of any driver's Implementation Half
is read or invoked during creation; the returned definition's own Implementation Half has no
property; and for every subsequent write attempt against the returned definition, its Structural
Half, its Key Table and each Key Entry hold exactly the values recorded at creation. This holds
over Key Tables whose drivers carry an Injection List entry with a `null` token — a deferred
reference is a value like any other here, and neither creation nor comparison reads it.

**Validates: Requirements 1.7, 5.4**

Property 4: A refused Key Table names what a Definition Author can act on

For every Key Table containing a Key that is the empty string, for every Key Table recording no
Key Entry, for every Key Entry whose driver is not a Provider Definition, for every Key Entry
whose driver records the keyed Binding Kind, and for every Key Entry whose Driver Configuration
holds a value with no Serializable Representation at any depth — including one reachable only
through a cycle — the Keyed Definition Surface rejects the definition, and the raised error names
the Keyed Token's Token Identity in the first two cases, the offending Key in the next two, and
both the offending Key and the dotted path of the offending field in the last.

**Validates: Requirements 1.8, 1.9, 1.10, 1.11, 3.6**

Property 5: Selection is key-faithful

For every Keyed Resolution Request against a non-disposed resolver naming a Key the Resolved Key
Table records, the returned instance is the instance that Key Entry's driver produces under that
Key Entry's Driver Configuration; and for every Keyed Resolution Request supplying no Key against
a definition recording a Default Key, the returned instance is the instance the Default Key's Key
Entry selects.

**Validates: Requirements 2.1, 2.2**

Property 6: Nothing is built that no Key named

For every composition declaring a Keyed Provider Definition and every finite sequence of Keyed
Resolution Requests issued against a Host constructed from it, the set of driver Implementation
Halves invoked equals exactly the set of drivers selected by the Keys those requests named,
together with the Default Key's driver where a request supplied no Key. In particular, for the
empty sequence that set is empty: constructing the Host invokes no driver's Implementation Half.

**Validates: Requirements 2.3**

Property 7: A Keyed Instance is identified by its Key, and shared by its driver's Lifetime

For every pair of Keyed Resolution Requests naming Keys of one Keyed Provider Definition: where
the two requests name distinct Keys, the two returned instances are distinct, including where the
two Key Entries record one driver's Token Identity and differ only in Driver Configuration; where
the two requests name one Key within one resolver and that Key's driver declares the default
lifetime, the two returned instances are the same instance and the driver's Implementation Half
was invoked once; where that driver declares the transient lifetime, the two returned instances
are distinct; and where that driver declares the request lifetime and the two requests originate
from two Child Scopes derived from one resolver, the two returned instances are distinct.

**Validates: Requirements 2.4, 2.5, 2.6, 2.7, 2.9, 3.3**

Property 8: A driver stays private to the module that declares it

For every Keyed Provider Definition and every Key Entry whose driver's Provider Definition the
declaring module also registers, the Key resolves to that driver's instance whether or not that
module lists the driver's Token in its Export Set; and a request for that driver's Token issued
from a module that does not declare it and is not exported it is refused by spec 003's boundary
rules unchanged.

**Validates: Requirements 2.8**

Property 9: Per-Key Driver Configuration arrives, and reaches no further

For every Key Entry and every construction of that Key's instance, the value bound to the Driver
Configuration Token during that construction deep-equals the Key Entry's recorded Driver
Configuration, or the empty object where the Key Entry recorded none; and for every dependency
resolved beneath that driver in the same construction, the Driver Configuration Token resolves as
it would outside any Keyed Resolution Request.

**Validates: Requirements 3.2, 3.4**

Property 10: A Driver Configuration that does not match its driver is a compile error

For every driver declaring a Driver Configuration type `C` and every Key Entry naming that driver
whose `config` value is not assignable to `C`, the Type Checker reports an error positioned at
that Key Entry.

**Validates: Requirements 3.7**

Property 11: A refused Key names itself and the Keys that were available

For every refusal arising from a Key Entry whose driver no visible Provider Definition declares,
a Default Key the Key Table does not record, a Keyed Resolution Request naming a Key the Resolved
Key Table does not record, and a Keyed Resolution Request supplying no Key against a definition
recording no Default Key: the raised error names the Keyed Token's Token Identity, names the
offending Key or Default Key where the refusal concerns one, names the driver's Token Identity
where the refusal concerns one, and carries the Key List in ascending order by Key. For every two
productions of the error for one condition from one Keyed Provider Definition, the two Key Lists
are equal sequences.

**Validates: Requirements 4.1, 4.2, 4.4, 4.5, 4.7, 4.8, 10.4**

Property 12: Composition defects are reported before anything starts

For every composition carrying a Key Entry whose driver nothing visible declares, or a Default
Key its Key Table does not record, constructing the application rejects, no lifecycle hook
declared by any module in that composition is invoked, and no side effect attributable to
construction is observable.

**Validates: Requirements 4.3**

Property 13: The Host and a Definition Reader compute one defect set

For every Composition View, the set of defects `validateKeyedComposition` reports equals the set
of defects the Host reports at construction of an application built from the composition that
view describes, and computing it reads only module names, module import edges, module export sets
and Structural Halves — no Implementation Half, no resolver and no running program.

**Validates: Requirements 4.9**

Property 14: A Key literal outside the Key Table is a compile error

For every Keyed Provider Definition whose Key Table records the Key set `K`, and every Keyed
Resolution Request against that definition supplying a string literal not in `K`, the Type Checker
reports an error positioned at that request; and for every such definition recording no Default
Key, a Keyed Resolution Request supplying no Key is a Type Checker error.

**Validates: Requirements 4.6**

Property 15: The winning Key Contribution is the unique maximum under import reachability

For every Keyed Token, every Key, and every set of Key Contributions for that Key that the Host
accepts, the contributor set is totally ordered by Import Reachability and the Key resolves to the
Key Entry of its unique maximum. For every module in the composition, that module's Resolved Key
Table binds the Key to the Key Entry of the first contributor in that order the module reaches,
which exists and is unique because a non-empty subset of a totally ordered set has exactly one
maximum. In particular, a Key a Contributing Module adds and no reached module records resolves to
that Contributing Module's Key Entry, and a Key a Contributing Module and a module it imports both
record resolves to the Contributing Module's Key Entry.

**Validates: Requirements 5.1, 5.2**

Property 16: Contribution conflict detection is complete and self-describing

For every composition, the Host rejects construction exactly when one of three conditions holds:
one module declares two Key Contributions for one Key of one Keyed Token; two modules for which
Import Reachability holds in neither direction each declare a Key Contribution for one Key of one
Keyed Token; or a module declares a Key Contribution for a Keyed Token that neither that module
nor any module that module reaches declares. In the first case the error names the Key, that
module's name and the Keyed Token's Token Identity; in the second, the Key, both module names and
the Keyed Token's Token Identity; in the third, the module's name and the Keyed Token's Token
Identity.

**Validates: Requirements 5.5, 5.6, 5.7**

Property 17: An override is recorded, not merely performed

For every Key whose Resolved Key Table entry comes from a contributor that reaches another
contributor for the same Key, the composition the Host reports contains an Override Record naming
the overridden Key Entry's driver Token Identity and the overriding module's name, one record per
overridden contributor.

**Validates: Requirements 5.3**

Property 18: One record of a Keyed Instance's liveness

For every Keyed Instance: it appears among the instances the resolver that produced it lists as
constructed; disposing that resolver invokes the disposer that Keyed Instance's driver declares
exactly once, with the Underlying Instance rather than any Intercepted Instance; disposing a Child
Scope leaves every Keyed Instance the Child Scope's parent resolver produced undisposed; and every
Keyed Resolution Request issued against a disposed resolver is rejected with an error naming the
Keyed Token's Token Identity, the requested Key and the disposed state of the resolver.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

Property 19: A fresh instance for a Key comes from a Child Scope created after the release

For every Key whose instance a Child Scope produced and whose Child Scope was then disposed, a
Keyed Resolution Request naming that Key from a Child Scope created after that disposal returns an
instance distinct from the released one, and the released instance's disposer was invoked before
the new instance was constructed.

**Validates: Requirements 6.5**

Property 20: The published surface neither releases one Keyed Instance nor wraps one

For every symbol the Container Package publishes from its Public Entry Point, that symbol neither
releases a single Keyed Instance from a resolver that remains undisposed nor wraps the instance a
Key selects; and where such a symbol is added, the Workspace Quality Gate reports a failure naming
it.

**Validates: Requirements 6.6, 8.5**

Property 21: One word names the set of drivers

For every published type name, published operation name and diagnostic message the Container
Package produces for a Keyed Provider Definition, the set of implementations a Key Table selects
among is named "drivers" and one member of it is named a driver; no such name contains "stores",
"connectors", "reporters", "backends" or "destinations" on a word boundary; and for every
workspace member declaring a Keyed Provider Definition whose set of drivers is named with any
other word, the Workspace Quality Gate reports a failure naming that member.

**Validates: Requirements 7.1, 7.2, 7.4, 7.5**

Property 22: A keyed entry is interceptable exactly like any other provider

For every Interceptor Definition attached to a composition and every Key of every Keyed Provider
Definition in it: where the Interceptor Definition's Match Predicate matches the Structural Half of
that Key's driver, a Keyed Resolution Request naming that Key returns the Intercepted Instance, and
where two Keys select that one driver the Wrap Function is applied once per Key to that Key's own
instance; where no attached Match Predicate matches, the request returns the same object reference
the driver produced; and the Structural Half every Match Predicate receives for a driver is of the
same shape as the Structural Half it receives for a Provider Definition of any other Binding Kind.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4**

Property 23: The publishing member conforms to this repository's own terms

For every one of the seven task names the repository's task vocabulary fixes, the Container
Package's manifest defines a script of that name; for every external dependency the Container
Package declares, the manifest references a catalog entry declared in `pnpm-workspace.yaml` and
carries no literal version range; the Container Package's Turborepo member configuration declares
the library tier tag; every directory this spec adds under `src/` is a subject folder of the
accepted platform archetype and none is a layer directory; every test file this spec adds sits in a
`__tests__` directory inside the folder holding the code it exercises; and for every top-level
export this spec adds that carries no documentation block, the Workspace Quality Gate reports a
failure naming that export.

**Validates: Requirements 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8**

Property 24: Every stated rejection and every stated Type Checker outcome is proved

For every rejection criterion in Requirements 1 through 6, the Container Package carries at least
one test asserting that rejection; and for every criterion naming the Type Checker, the Container
Package carries at least one type-level test asserting the stated Type Checker outcome.

**Validates: Requirements 10.2, 10.3**

Property 25: A test of this binding kind needs no process but the test runner

For every test this spec adds, executing that test requires no running process other than the test
runner; a test that would require one is reported as a design finding rather than as a passing
test.

**Validates: Requirements 10.6**

Property 26: A Port Type is named for its capability, not for either side's role

For every member declaring a Keyed Provider Definition, and for every `interface` and `type`
declaration in that member naming the type a Keyed Token resolves to: that name contains none of
"store", "connector", "reporter", "backend", "destination" or "driver" on a word boundary, in the
singular or the plural; and where one does, the Workspace Quality Gate reports a failure naming
that Port Type. `class` declarations are outside this property's domain — a concrete
implementation's name is a name, not a category, and both sides of a Key Table reference the Port
Type while only one of them is a driver.

**Validates: Requirements 7.6, 7.7**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                           |
| ----------- | --------- | -------------- | ---------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 2                                           |
| 1           | 1.2       | Example        | Testing Strategy, case `published-binding-kind-set`  |
| 1           | 1.3       | Universal      | Property 1                                           |
| 1           | 1.4       | Universal      | Property 1                                           |
| 1           | 1.5       | Universal      | Property 1                                           |
| 1           | 1.6       | Universal      | Property 2                                           |
| 1           | 1.7       | Universal      | Property 3                                           |
| 1           | 1.8       | Universal      | Property 4                                           |
| 1           | 1.9       | Universal      | Property 4                                           |
| 1           | 1.10      | Universal      | Property 4                                           |
| 1           | 1.11      | Universal      | Property 4                                           |
| 2           | 2.1       | Universal      | Property 5                                           |
| 2           | 2.2       | Universal      | Property 5                                           |
| 2           | 2.3       | Universal      | Property 6                                           |
| 2           | 2.4       | Universal      | Property 7                                           |
| 2           | 2.5       | Universal      | Property 7                                           |
| 2           | 2.6       | Universal      | Property 7                                           |
| 2           | 2.7       | Universal      | Property 7                                           |
| 2           | 2.8       | Universal      | Property 8                                           |
| 2           | 2.9       | Universal      | Property 7                                           |
| 3           | 3.1       | Universal      | Property 1                                           |
| 3           | 3.2       | Universal      | Property 9                                           |
| 3           | 3.3       | Universal      | Property 7                                           |
| 3           | 3.4       | Universal      | Property 9                                           |
| 3           | 3.5       | Example        | Testing Strategy, case `one-verb-both-shapes`        |
| 3           | 3.6       | Universal      | Property 4                                           |
| 3           | 3.7       | Universal      | Property 10                                          |
| 4           | 4.1       | Universal      | Property 11                                          |
| 4           | 4.2       | Universal      | Property 11                                          |
| 4           | 4.3       | Universal      | Property 12                                          |
| 4           | 4.4       | Universal      | Property 11                                          |
| 4           | 4.5       | Universal      | Property 11                                          |
| 4           | 4.6       | Universal      | Property 14                                          |
| 4           | 4.7       | Universal      | Property 11                                          |
| 4           | 4.8       | Universal      | Property 11                                          |
| 4           | 4.9       | Universal      | Property 13                                          |
| 5           | 5.1       | Universal      | Property 15                                          |
| 5           | 5.2       | Universal      | Property 15                                          |
| 5           | 5.3       | Universal      | Property 17                                          |
| 5           | 5.4       | Universal      | Property 3                                           |
| 5           | 5.5       | Universal      | Property 16                                          |
| 5           | 5.6       | Universal      | Property 16                                          |
| 5           | 5.7       | Universal      | Property 16                                          |
| 6           | 6.1       | Universal      | Property 18                                          |
| 6           | 6.2       | Universal      | Property 18                                          |
| 6           | 6.3       | Universal      | Property 18                                          |
| 6           | 6.4       | Universal      | Property 18                                          |
| 6           | 6.5       | Universal      | Property 19                                          |
| 6           | 6.6       | Universal      | Property 20                                          |
| 7           | 7.1       | Universal      | Property 21                                          |
| 7           | 7.2       | Universal      | Property 21                                          |
| 7           | 7.3       | Example        | Testing Strategy, case `agents-md-records-the-word`  |
| 7           | 7.4       | Universal      | Property 21                                          |
| 7           | 7.5       | Universal      | Property 21                                          |
| 7           | 7.6       | Universal      | Property 26                                          |
| 7           | 7.7       | Universal      | Property 26                                          |
| 8           | 8.1       | Universal      | Property 22                                          |
| 8           | 8.2       | Universal      | Property 22                                          |
| 8           | 8.3       | Universal      | Property 22                                          |
| 8           | 8.4       | Universal      | Property 22                                          |
| 8           | 8.5       | Universal      | Property 20                                          |
| 9           | 9.1       | Example        | Testing Strategy, case `entry-point-publishes-keyed` |
| 9           | 9.2       | Universal      | Property 23                                          |
| 9           | 9.3       | Universal      | Property 23                                          |
| 9           | 9.4       | Universal      | Property 23                                          |
| 9           | 9.5       | Universal      | Property 23                                          |
| 9           | 9.6       | Universal      | Property 23                                          |
| 9           | 9.7       | Universal      | Property 23                                          |
| 9           | 9.8       | Universal      | Property 23                                          |
| 10          | 10.1      | Example        | Testing Strategy, case `verify-green`                |
| 10          | 10.2      | Universal      | Property 24                                          |
| 10          | 10.3      | Universal      | Property 24                                          |
| 10          | 10.4      | Universal      | Property 11                                          |
| 10          | 10.5      | Example        | Testing Strategy, case `no-new-dependency`           |
| 10          | 10.6      | Universal      | Property 25                                          |

Seventy-three criteria, seventy-three rows, sixty-seven bound to a Property and six to a named
example-level case.

## Error Handling

Every failure this design has is a rejection. There is no I/O, no timeout, no partial write and no
distributed step. What varies is **which gate** raises it, and that is the taxonomy: three abstract
classes, one per gate, so a caller can catch by gate without enumerating fifteen codes.

### Error hierarchy

```mermaid
graph TD
    E["Error"] --> DE["DefinitionError — spec 002<br/>code: STACKRA_CONTAINER_*"]
    DE --> KDE["KeyedDefinitionError<br/>raised at module evaluation"]
    DE --> KCE["KeyedCompositionError<br/>raised at application construction"]
    DE --> KRE["KeyedResolutionError<br/>raised at resolution"]
    KDE --> EK["EmptyKeyError"]
    KDE --> EKT["EmptyKeyTableError"]
    KDE --> ID["InvalidDriverError"]
    KDE --> NKD["NestedKeyedDriverError"]
    KDE --> UDC["UnserializableDriverConfigError"]
    KCE --> DND["DriverNotDeclaredError"]
    KCE --> DKT["DefaultKeyNotInTableError"]
    KCE --> DKC["DuplicateKeyContributionError"]
    KCE --> UKC["UnrelatedKeyContributionError"]
    KCE --> CKC["CyclicKeyContributionError"]
    KCE --> KTV["KeyedTokenNotVisibleError"]
    KRE --> UK["UnknownKeyError"]
    KRE --> NDK["NoDefaultKeyError"]
    KRE --> DCO["DriverConfigOutsideKeyError"]
    KRE --> DRK["DisposedResolverKeyedRequestError"]
```

| Failure                                                        | Detection                                                          | Response                                        | Caller sees                                                                                               | Retryable                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Empty Key string                                               | Key walk in `defineKeyed`, before anything is assembled            | throw; nothing returned                         | `EmptyKeyError` · `KEYED_EMPTY_KEY` · the Keyed Token's identity                                          | No                                             |
| Key Table with no entry                                        | own-property count, first step                                     | throw                                           | `EmptyKeyTableError` · `KEYED_EMPTY_TABLE` · the Keyed Token's identity                                   | No                                             |
| Key Entry driver is not a Provider Definition                  | shape test on `entry.driver` in ascending Key order                | throw for the first offending Key               | `InvalidDriverError` · `KEYED_INVALID_DRIVER` · the Key                                                   | No                                             |
| Key Entry driver records the keyed Binding Kind                | `driver.structure.kind === "keyed"`                                | throw                                           | `NestedKeyedDriverError` · `KEYED_NESTED_DRIVER` · the Key, and that a driver carries one implementation  | No                                             |
| Driver Configuration holds an unserializable value             | recursive `assertJsonValue` walk with a visited set                | throw naming the dotted path                    | `UnserializableDriverConfigError` · `KEYED_UNSERIALIZABLE_CONFIG` · the Key and the field path            | No                                             |
| Driver Configuration object contains a cycle                   | the visited set in the same walk                                   | throw as above, path at the re-entered property | `UnserializableDriverConfigError`                                                                         | No                                             |
| Key Entry names a driver nothing visible declares              | `validateKeyedComposition`, before any hook                        | reject construction; nothing was constructed    | `DriverNotDeclaredError` · `KEYED_DRIVER_NOT_DECLARED` · the Key, the driver identity, the Key List       | No                                             |
| Default Key absent from the Key Table                          | same pass                                                          | reject construction                             | `DefaultKeyNotInTableError` · `KEYED_DEFAULT_KEY_ABSENT` · the Default Key, the Keyed Token, the Key List | No                                             |
| One module contributes one Key twice                           | per-module contribution set, during collection                     | reject construction                             | `DuplicateKeyContributionError` · `KEYED_DUPLICATE_CONTRIBUTION` · the Key, the module, the Keyed Token   | No                                             |
| Two import-unrelated modules contribute one Key                | pairwise Import Reachability test over the contributor set         | reject construction                             | `UnrelatedKeyContributionError` · `KEYED_UNRELATED_CONTRIBUTION` · the Key, both modules, the Keyed Token | No                                             |
| Two mutually-reachable modules contribute one Key              | the same test, both directions holding                             | reject construction                             | `CyclicKeyContributionError` · `KEYED_CYCLIC_CONTRIBUTION` · Open Question 8                              | No                                             |
| Contribution to a Keyed Token nothing visible declares         | declaration lookup over the contributor's reachable set            | reject construction                             | `KeyedTokenNotVisibleError` · `KEYED_TOKEN_NOT_VISIBLE` · the module, the Keyed Token                     | No                                             |
| Requested Key not in the Resolved Key Table                    | table lookup at resolution                                         | reject the request; no instance produced        | `UnknownKeyError` · `KEYED_UNKNOWN_KEY` · the Key, the Keyed Token, the Key List                          | No — the Key is wrong, not the moment          |
| No Key supplied, no Default Key recorded                       | table lookup at resolution                                         | reject the request                              | `NoDefaultKeyError` · `KEYED_NO_DEFAULT_KEY` · the Keyed Token, the Key List                              | No                                             |
| A driver naming the configuration Token resolved outside a Key | absent Driver Configuration Frame during injection-list resolution | reject the request                              | `DriverConfigOutsideKeyError` · `KEYED_CONFIG_OUTSIDE_KEY` · the driver's identity                        | No                                             |
| Request against a disposed resolver                            | resolver state test, first step of `resolveKeyed`                  | reject the request                              | `DisposedResolverKeyedRequestError` · `KEYED_DISPOSED_RESOLVER` · the Keyed Token, the Key, the state     | No                                             |
| A driver's factory throws or rejects                           | propagated from spec 003's construction path                       | the frame is popped; nothing is cached          | the driver's own error, unwrapped                                                                         | Yes — a later request re-attempts construction |
| A Wrap Function throws                                         | spec 006 R3.7, unmodified                                          | nothing is cached                               | spec 006's error, naming the Interceptor Identity                                                         | Yes                                            |
| A disposer throws at Disposal                                  | spec 003 R5.5, unmodified                                          | remaining disposers still run                   | spec 003's aggregate error                                                                                | No                                             |

**Partial-failure ordering.** Three orderings matter, each chosen so that any prefix leaves a
reconcilable state.

_Inside `defineKeyed`_: Key Table emptiness, then Keys in ascending order, and within one Key —
empty string, then driver shape, then nested-keyed, then configuration serializability. Nothing is
published until the final freeze, so any prefix leaves nothing behind. A module whose top-level
`defineKeyed` throws is a module that did not finish evaluating, which is the same reconcilable
state as a syntax error.

_Inside `validateKeyedComposition`_: contribution collection, then per-module duplicates (5.5),
then target visibility (5.7), then pairwise conflicts (5.6), then the Contribution Chains, then
driver references (4.1) and the Default Key (4.2). The order is why 5.5 is reported for a module
that also has a 5.6 conflict — the duplicate is the defect its author can fix without knowing about
another module. ADR-0039 makes construction perform no side effect, so a rejection at any point in
that sequence has nothing to dispose; that is Property 12 and it is the reason the ordering is
cheap to get right.

_Inside `resolveKeyed`_: disposed-resolver test, then Key selection, then cache lookup, then frame
push, then construction, then frame pop in a `finally`, then interception, then cache write, then
disposal registration. The cache write and the disposal registration are the only two side effects
and they are adjacent and unconditional together — an instance in the cache is always an instance
the resolver will dispose, and there is no window in which one exists without the other. The frame
pop preceding interception means a throwing Wrap Function cannot leave a frame standing.

## Testing Strategy

Every test is a unit or a property test inside `packages/os/container`, run by the `test` task.
None starts a process (Property 25) — there is no database, no broker, no network and no container
runtime other than the one under test.

### Property-based tests

| Property    | Generator / domain                                                                                                                                                                                    | Assertion                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Property 1  | random Key Tables: 1–20 Keys of random non-empty strings, random driver identities, configs drawn from a recursive `JsonValue` generator to depth 5, including `null`, empty objects and empty arrays | `fromSerializable(toSerializable(s))` deep-equals `s`; `JSON.stringify` twice is byte-identical; no value at any depth is a function, class or symbol |
| Property 2  | one Key Entry per Binding Kind in the published set other than keyed                                                                                                                                  | the definition is returned and `structure.kind === "keyed"`                                                                                           |
| Property 3  | drivers whose `implementation` fields are `Proxy` objects recording every `get`                                                                                                                       | no `get` was recorded during `defineKeyed`; every write against the returned value leaves it equal to the value captured at creation                  |
| Property 4  | Key Tables mutated to carry each defect in turn, including configs holding a function, a `Date`, a symbol, and a cycle                                                                                | the catalogued error is raised, and its message contains the required identifiers                                                                     |
| Property 5  | random Key Tables and random request sequences over their Keys, with and without a Key supplied                                                                                                       | the returned instance's recorded Key equals the requested Key, or the Default Key                                                                     |
| Property 6  | random Key Tables of instrumented drivers; random request sequences including the empty one                                                                                                           | the set of invoked factories equals the set the requests named                                                                                        |
| Property 7  | random Key Tables where a chosen driver identity is shared by 2–5 Keys, crossed with the three lifetimes                                                                                              | distinct Keys ⇒ distinct instances; one Key ⇒ shared, distinct or per-Child-Scope by lifetime                                                         |
| Property 9  | random configs, and drivers whose dependencies themselves name the configuration Token                                                                                                                | the depth-0 driver receives the Key's config; the nested dependency does not see the frame                                                            |
| Property 11 | random Key Tables and random unknown Key strings; each error produced twice                                                                                                                           | the message names the Key, the Keyed Token and the ascending Key List; the two Key Lists are equal sequences                                          |
| Property 13 | random Composition Views with injected defects                                                                                                                                                        | `validateKeyedComposition(view)` equals the defect set the Host reports for an application built from the same composition                            |
| Property 15 | random module DAGs of 3–12 nodes with random contributions for one Key, filtered to the conflict-free ones                                                                                            | the winner is the unique maximum; every module's view is the first reached element of the chain                                                       |
| Property 16 | the same DAG generator, unfiltered, plus generated duplicate and dangling contributions                                                                                                               | rejection occurs exactly when one of the three conditions holds, with the named identifiers                                                           |
| Property 18 | random Key Tables of disposer-instrumented drivers; random dispose orders over a resolver tree                                                                                                        | each disposer runs once with the Underlying Instance; a parent's Keyed Instances survive a child's Disposal                                           |
| Property 22 | random interceptor sets crossed with random Key Tables where drivers are shared by several Keys                                                                                                       | matched ⇒ Intercepted Instance per Key; unmatched ⇒ the same object reference the driver produced                                                     |

The generator for Property 1 is the one that has to be right, because it is the property ADR-0038's
revival trigger is written against: if a Driver Configuration cannot be expressed serializably, the
case for a binding kind falls. Generating configs from a recursive `JsonValue` grammar rather than
from a fixed fixture is what makes the property a statement about the closure rather than about
four examples.

Properties 10, 14 and the type-level half of 24 are `.test-d.ts` files checked in vitest's
typecheck mode: each asserts an expected error at an expected position with `@ts-expect-error`, so a
change that silently widens a type fails the suite rather than passing it.

Properties 20, 21, 23 and 25 are checked by source-reading tests inside the member — walking
`src/index.ts`'s export list, every keyed error class's message template, the manifest, the
Turborepo member configuration and the `src/` tree. Property 21's second clause and the whole of
criteria 7.5 and 7.7 additionally need the repository check in `packages/academorix/cli/src/core/check/`.

Property 26 is checked only by that repository check, and never by a source-reading test inside the
member: the Container Package declares no Keyed Provider Definition of its own, so it has no Port
Type to read. A test written inside the member would return the same answer — nothing found — for a
conforming member and for a member that had never implemented the rule, which is the shape of check
this spec's Open Questions call out as measuring itself. The fixture cases in task 8.3 are what
separate the two.

### Example-level test cases

| Case                          | Derived from     | Setup                                                                                    | Expected                                                                                     |
| ----------------------------- | ---------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `published-binding-kind-set`  | Requirement 1.2  | read the `BindingKind` union and the set the member publishes                            | `"keyed"` is a member alongside `"value"`, `"class"`, `"factory"` and `"alias"`              |
| `one-verb-both-shapes`        | Requirement 3.5  | one `defineKeyed` call where every Key records a config, one where none does             | both compile and both are accepted; the member publishes exactly one keyed-creation function |
| `agents-md-records-the-word`  | Requirement 7.3  | read `packages/os/container/AGENTS.md`                                                   | it contains the word `drivers` and the recorded reason for choosing it                       |
| `entry-point-publishes-keyed` | Requirement 9.1  | import `defineKeyed` from `@stackra/container` and from the same path as `defineFactory` | both resolve from `"."`; no subpath is required                                              |
| `verify-green`                | Requirement 10.1 | run the repository's `verify` command                                                    | the member's `format:check`, `lint`, `typecheck`, `test` and `build` tasks pass              |
| `no-new-dependency`           | Requirement 10.5 | read the member's manifest before and after this spec                                    | the external dependency set is unchanged; no catalog entry is added                          |

### Out of scope for automated testing

- **Criterion 7.5's subject does not exist.** No workspace member declares a Keyed Provider
  Definition today (`requirements.md` Assumption 7 records this). The check is written and unit-
  tested against fixture directories; it has no real subject until the first consuming package
  lands, and until then it passes vacuously. Recording that is the point of writing it now.
- **Criterion 10.1's `verify` run** is the repository's own command; the case above asserts its
  outcome rather than reimplementing it.
- **Property 12's "no side effect is observable"** is checked against side effects this design can
  name — a lifecycle hook invoked, a driver factory called. A side effect a future module performs
  during construction is ADR-0039's prohibition to enforce, not this suite's.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Blocking?                                       | Assumed for now                                                                                                                                                                                                                                                                                                                                                                                                                                          | Resolved by                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1   | Is the keyed binding the fourth Binding Kind or the fifth? ADR-0038 and `requirements.md` say fourth, counting value, class and factory. Spec 002's design publishes `"alias"` as well (its Open Question 7), so the union gains a fifth member. Both are correct about different sets, and a reader of the union will see five.                                                                                                                                                                                            | No                                              | `BindingKind` becomes `"value" \| "class" \| "factory" \| "alias" \| "keyed"`. The prose says "a fourth verb-backed kind, the fifth union member" wherever the count is stated.                                                                                                                                                                                                                                                                          | `docs-governance`, as an ADR-0038 footnote                            |
| 2   | `defineDriver` is a **second** verb this spec introduces. ADR-0038 Decision 2 decided one. It exists only because `ProviderDefinition<T>` erases the Injection List's types and criterion 3.7 needs `defineKeyed` to see a driver's declared configuration type. ADR-0037 Decision 1 requires a new verb to name its family in the same change.                                                                                                                                                                             | **Yes — for criterion 3.7**                     | `defineDriver` is a **DI verb** owned by `@stackra/container`, a typed thin wrapper over `defineFactory` that adds no Binding Kind. Without it, 3.7 degrades to a runtime check and `config` is typed `DriverConfig`.                                                                                                                                                                                                                                    | `architecture-guardian`, amending ADR-0038                            |
| 3   | Spec 002's `assertSerializable` is described as walking six named fields. A Key Table is a nested plain object at arbitrary depth, so this design needs a **recursive walk of the assembled structure** reporting a dotted path, not an enumeration of field names. Criterion 3.6's "the field holding that value" needs the path.                                                                                                                                                                                          | **Yes — for criteria 1.4 and 3.6**              | Spec 002's guard is generic over the assembled object and reports a dotted path. Where it is not, this spec's `assertJsonValue` runs over `keyed` before handing the structure to it, and the two overlap harmlessly.                                                                                                                                                                                                                                    | Spec 002's implementer                                                |
| 4   | Nothing checks ADR-0010's file naming, one-export-per-file or barrel discipline for `packages/os/container`. `validate-repository.mjs:521` scopes `STRUCT_*` to `contracts`, `metadata` and `testing`. This spec adds roughly forty files to an unchecked member.                                                                                                                                                                                                                                                           | No                                              | Review. The check that should exist is `packages/os/container` added to `STRUCT_SCOPE` once spec 002's file set lands, which is a one-line edit to a file another session holds.                                                                                                                                                                                                                                                                         | `package-steward` · spec 002's owner                                  |
| 5   | Two repository checks are absent or one-sided: ADR-0034's test placement has no check anywhere in `tools/`, and `TASK_VOCABULARY` rejects an eighth script without checking the seven are present. Criteria 9.2 and 9.6 are therefore half-enforced by the gate and half by an in-member test.                                                                                                                                                                                                                              | No                                              | In-member tests, as spec 002's design already assumed for the same two gaps. The checks that should exist are a `TEST_PLACEMENT` diagnostic walking every member's `src/`, and a missing-task diagnostic.                                                                                                                                                                                                                                                | `release-operations` · `docs-governance`                              |
| 6   | Criterion 7.5 needs a repository-level check with no home. This design adds `packages/academorix/cli/src/core/check/driver-vocabulary.mjs` as a **new** file, but invoking it needs one line in `tools/scripts/validate-repository.mjs`, which a concurrent session holds. Landing the new file without the wiring leaves the criterion unenforced.                                                                                                                                                                                           | No — the criterion's subject does not exist yet | The new file lands with its own unit tests; the one-line registration is sequenced after the concurrent session's work, not merged into it.                                                                                                                                                                                                                                                                                                              | `release-operations`, after the concurrent session lands              |
| 7   | Criterion 5.6 is implemented **literally**: any import-unrelated pair among a Key's contributors rejects, even where a third module reaches both and would unambiguously win. The strictly weaker rule — reject only when the contributor set has no unique maximum — accepts "an app module overriding two independent adapters".                                                                                                                                                                                          | No                                              | The literal rule. Rejecting is reversible and permitting-then-constraining is not, which is `requirements.md` Assumption 4's own reasoning applied here. The relaxation is one predicate in `resolveOneKey`.                                                                                                                                                                                                                                             | `architecture-guardian`, against a real composition                   |
| 8   | Two modules in one import cycle each contributing one Key reach each other, so the contributor set is comparable but has no unique maximum. `requirements.md` does not reach this case. Spec 004 Requirement 6 permits cycles through a Deferred Reference, so it is constructible.                                                                                                                                                                                                                                         | No                                              | `CyclicKeyContributionError`, distinct from the 5.6 error so the message names the real cause. It is a rejection either way, so no composition that would have worked stops working.                                                                                                                                                                                                                                                                     | `architecture-guardian`                                               |
| 9   | Should a driver that names the Driver Configuration Token be resolvable directly, on its own Token, outside any Keyed Resolution Request? This design rejects it with `DriverConfigOutsideKeyError` rather than supplying `{}`. `requirements.md` Assumption 6 says a package may export a driver's Token if it needs one resolvable.                                                                                                                                                                                       | No                                              | Rejected. A driver declaring no configuration Token resolves directly with no special case, so Assumption 6 stays true for exactly the drivers it was written about.                                                                                                                                                                                                                                                                                     | `architecture-guardian`                                               |
| 10  | `requirements.md` Assumption 9 records ADR-0038 as not naming `defineKeyed`'s ADR-0037 family. **Against the working tree that gap is already closed**: ADR-0037 Decision 1's DI-verb row lists `defineKeyed`, and ADR-0038 Decision 5 states it in prose. The assumption is stale rather than wrong.                                                                                                                                                                                                                       | No                                              | The family is settled — DI verb, `@stackra/container`. This design proceeds on it and records the correction rather than editing `requirements.md`, which it does not own. `defineDriver` is Open Question 2's version of the same obligation.                                                                                                                                                                                                           | `docs-governance`, closing Assumption 9                               |
| 11  | `requirements.md` Assumption 3 sends per-Key discard to spec 003's Disposal via a Child Scope. **Discharged**, and the discharge is worth recording: a Keyed Instance is an instance a resolver constructed, so a second release path would leave the resolver listing a released instance as live. What `requirements.md` records of the reference's `forgetDriver` — discarding a `Map` entry so the next call rebuilds — names no disposal at all, so the base class's eviction leaked whatever the evicted driver held. | No                                              | No `forget`, no `purge`, criterion 6.6's gate. A package needing to evict one driver without tearing down a scope declares that driver at the request lifetime and holds one Child Scope per generation: replacing it is `await scope.dispose()` then `createScope()`, two lines, with exactly one record of liveness. If a real consumer cannot express its need that way, that is a finding against Assumption 3 and a reason to reopen Requirement 6. | `architecture-guardian`, on evidence from the first consuming package |

## Self-check

- [x] `requirements.md` was read in full; all 10 requirements and 39 Glossary terms accounted for
- [x] every criterion appears exactly once in the coverage table — 73 rows, 73 criteria
- [x] every UNIVERSAL criterion is bound to a Property; every EXAMPLE to a named test case
- [x] every Property is universally quantified over a named concrete domain and is falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric references only
- [x] Property numbering is contiguous from 1 to 25
- [x] no Glossary term is used before it is defined; no term contradicts `requirements.md`, and
      `drivers` is used for the set throughout
- [x] every diagram is Mermaid — three `graph TD`, one `graph LR`, one `sequenceDiagram`, one `erDiagram`
- [x] interfaces are TypeScript, the language this workspace fixes; pseudocode is reserved for the
      four algorithm bodies where the ordering matters and the syntax does not
- [x] every folder this design creates carries a complete file listing
- [x] research findings are inline in Overview and Components; no separate research file was created
- [x] `requirements.md` was not modified
