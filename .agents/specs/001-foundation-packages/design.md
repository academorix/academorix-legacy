# Design Document

## Overview

Three `packages/os/*` members are created: `@stackra/contracts`, `@stackra/metadata` and
`@stackra/testing`. Each is scaffolded from the existing `ts-lib` template so its manifest,
tsconfig, turbo tag, vitest config and required files match every other member without being
hand-assembled. Contracts is written from nothing to a deliberately small surface; metadata
and testing are adopted from outside the repository and stripped of the machinery a
standalone package carries.

The requirements repeatedly name a **Workspace Quality Gate** that must _report a failure_
for a structural violation — one exported symbol per file, a literal version range, a
CommonJS entry point, a stray formatter config. Most of those checks do not exist today. The
design therefore treats the gate as a first-class component: a Structure Linter added to
`tools/scripts/validate-repository.mjs`, already wired into `pnpm verify`. Without it, eleven
criteria would be satisfied only by reviewer vigilance, which is not a satisfiable condition.

The surface of `@stackra/contracts` is the one irreversible decision here. Once a second
package compiles against it, a renamed symbol or a changed numeric value is a breaking change
for every consumer. The design pins the surface in a single machine-readable Surface Manifest
that the barrel, the type tests and the linter all read, so drift is caught by tooling rather
than by review.

**Approach:** three scaffolded `tier:lib` members plus a Structure Linter in the existing
validation pipeline; the contracts surface pinned by a checked-in manifest with three
consumers.

**Key trade-off:** the Structure Linter buys mechanical enforcement of export discipline and
adoption hygiene, at the cost of new repo tooling that must itself be maintained and that
will reject some legitimate-looking files. The alternative — relying on review — was rejected
because the requirements are phrased as gate behaviours, and a gate that is a human is not
testable.

**Research summary:**

- **Scaffolding.** `tools/scaffold/templates/packages/ts-lib` produces `package.json`, `tsconfig.json`,
  `turbo.jsonc`, `vitest.config.ts`, `src/index.ts`, `src/index.test.ts`, `AGENTS.md`,
  `README.md`, `CHANGELOG.md`, `LICENSE`, `manifest.json`. `pnpm scaffold packages/ts-lib <name> --root=packages/os`
  selects scope `@stackra` from the root per `.agents/rules/workspace-layout.md`;
  `pnpm scaffold:check` verifies conformance afterwards.
- **Tier boundaries.** `turbo.jsonc` enforces direction via `boundaries` + per-member `tags`.
  `tier:lib` denies dependency on `tier:service`; `tier:config` denies `tier:lib` and
  `tier:service`. Exemplar: `packages/tooling/typescript/turbo.jsonc` carries
  `{"tags": ["tier:config"]}`. These three carry `tier:lib`.
- **Presets available.** `@stackra/typescript-config` exposes `base`, `library`, `decorators`,
  `stackra-base`, `native`, `next`, `node`, `encore`, `react`, `vite`, `vite-node`, `worker`.
  `@stackra/vitest-config` exposes `.`, `./preset`, `./preset-decorators`, `./setup`.
  `@stackra/tsdown-config` and `@stackra/oxlint-config` exist. **No member here needs
  `decorators`** — ADR-0009 makes the authoring surface decorator-free, so all three extend
  `@stackra/typescript-config/library`.
- **Catalogs.** Six groups — `build`, `docs`, `frontend`, `mobile`, `quality`, `release` —
  plus single-package pins. `reflect-metadata` is already in the default catalog.
- **Verification pipeline.** `pnpm verify` runs
  `turbo run format:check lint typecheck test build && pnpm validate && pnpm ci:lint && pnpm ci:check && pnpm scaffold:check && pnpm agents:check && pnpm spec:lint && pnpm spec:status --check`.
  `pnpm validate` is `node tools/scripts/validate-repository.mjs` — the natural home for the
  new structure checks.
- **No existing one-export check.** `.oxlintrc.jsonc` carries `no-restricted-imports` for layer
  direction (ADR-0004) but nothing counting exports per file. Requirement 3 needs new tooling,
  not configuration.
- **Sources for adoption — paths.** Both live OUTSIDE this repository, at
  `/Users/akouta/Projects/new/metadata/` and `/Users/akouta/Projects/new/testing/`.
  Verified present 2026-09-24. They are not git submodules and nothing in this repository
  references them, so if either directory disappears the adoption tasks cannot run and the
  package must be written from the interfaces in Components instead — which is a different,
  larger job. Confirm both exist before starting tasks 6.1 and 7.1.
- **Sources for adoption.** `@vivtel/metadata` 1.0.5 — 710 LOC across 8 source files, already
  one export per file, zero dependencies, one peer (`reflect-metadata`), 9 test files of which
  one uses Jest APIs directly. `@stackra/testing` 1.0.0 — 3,633 LOC with `core/`, `preset/`,
  `react/`, `native/`, `nestjs/`; the `nestjs/` subtree and its three `@nestjs/*` peers are
  excluded by ADR-0009, and the MikroORM peers move behind a separate entry point.

## Applicable Standards

Referenced, not restated — these govern the work and are read at implementation time.

| Standard                                                     | Governs here                                                  | Enforced by                            |
| ------------------------------------------------------------ | ------------------------------------------------------------- | -------------------------------------- |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`         | decorator-free surface; stable string token identity          | review — this spec's Properties 3, 4   |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                | that `contracts` is an approved `packages/os/*` member        | review                                 |
| `apps/academorix/docs/src/adr/0008-per-member-changelog-and-licence.md` | each member carries its own CHANGELOG and LICENCE             | `pnpm scaffold:check`                  |
| `apps/academorix/docs/src/standards/required-files.mdx`                 | which files every member must carry                           | `pnpm scaffold:check`                  |
| `.agents/rules/task-vocabulary.md`                           | the seven task names each member exposes                      | `turbo run <task>` · Property 15       |
| `.agents/rules/versions.md`                                  | catalog references, never literal version ranges              | Structure Linter · Property 13         |
| `.agents/rules/workspace-layout.md`                          | placement under `packages/os/*`, scope `@stackra`, `tier:lib` | `turbo.jsonc` boundaries · Property 18 |

| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md` | kebab-case, one export per file, Kind Suffix, barrels, co-located tests | Structure Linter · Properties 5, 6 |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | file contract block; TSDoc on every exported symbol | review — no check exists yet |

ADR-0010 and ADR-0011 were written alongside this spec because neither existed. Requirement 3
therefore now _restates_ ADR-0010 rather than inventing it: the ADR is the rule, and the
Structure Linter this design specifies is the enforcement point both ADRs name as missing.
ADR-0011 is unenforced — flagged in Open Questions, per the Applicable Standards convention.

## Glossary

Inherits every term from `requirements.md`. Terms this document adds:

| Term              | Definition                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface Manifest  | The checked-in, machine-readable file enumerating the Approved Surface List. The contracts barrel, the type tests and the Structure Linter all read it.   |
| Structure Linter  | Structural checks added to `tools/scripts/validate-repository.mjs` implementing the Workspace Quality Gate behaviours the requirements name.              |
| Subject Folder    | A directory under `src/` grouping one subject of the vocabulary — `di/`, `lifecycle/`, `container/`, `discovery/`, `token/` — each with its own barrel.   |
| Kind Suffix       | The trailing filename segment declaring what a file exports: `.type.ts`, `.interface.ts`, `.enum.ts`, `.class.ts`, `.token.ts`.                           |
| Adopted Member    | A member whose source originates outside this repository — here, metadata and testing.                                                                    |
| Foreign Machinery | Repository-level configuration an Adopted Member carries from its origin: a lockfile, git hooks, formatter, linter, commit-message or test-runner config. |
| Phantom Type      | A type parameter carried by a value solely to constrain compile-time use, with no runtime representation — how `Token<T>` remembers what it resolves to.  |

## Architecture

Three members land under `packages/os/`, all tagged `tier:lib`. Contracts depends on nothing.
Metadata depends on nothing workspace-local. Testing depends on the tooling presets only. **No
member depends on another of the three** — the closure is a set, not a chain, which is what
allows all three to be built in parallel.

The Structure Linter is not a member; it is repository tooling under `tools/scripts/`, invoked
by `pnpm validate` inside `pnpm verify`.

```mermaid
graph TD
    subgraph os["packages/os — tier:lib"]
        C["@stackra/contracts<br/>DI vocabulary"]
        M["@stackra/metadata<br/>class metadata ops"]
        T["@stackra/testing<br/>test support"]
    end
    subgraph tooling["packages/tooling — tier:config"]
        TS["typescript-config"]
        TD["tsdown-config"]
        VT["vitest-config"]
        OX["oxlint-config"]
    end
    subgraph gate["Workspace Quality Gate"]
        V["validate-repository.mjs<br/>+ Structure Linter"]
        TR["turbo run format:check lint typecheck test build"]
    end
    C --> TS & TD & VT & OX
    M --> TS & TD & VT & OX
    T --> TS & TD & VT & OX
    V -.checks.-> C & M & T
    TR -.checks.-> C & M & T
    FUT["@stackra/container — spec 002+"] --> C & M
    FUT -.tests with.-> T
```

The Surface Manifest has three consumers, which is what makes drift detectable rather than
merely discouraged — any two disagreeing is a failing check, not a review miss.

```mermaid
graph LR
    SM["contracts/surface.json"]
    SM -->|"generates nothing; is compared against"| B["src/index.ts"]
    SM -->|"one assertion per entry"| TT["src/surface.test-d.ts"]
    SM -->|"set comparison"| SL["Structure Linter"]
    SL -.->|"diagnostic on mismatch"| FAIL["pnpm validate exits non-zero"]
```

### Dependency direction

- `tier:lib` may depend on `tier:config`; never on `tier:service`. Enforced by `turbo.jsonc`
  `boundaries`, not by convention.
- None of the three imports another of the three. Nothing existing enforces this, so the
  Structure Linter checks it.
- The Structure Linter reads member sources; no member imports the linter.
- Contracts declares no runtime dependency at all. Metadata declares one peer.

## Components

### Contracts Package

**Responsibility:** declare the dependency-injection vocabulary, and nothing else.

**Location:** `packages/os/contracts` — platform-primitive, product-agnostic: a second product
with no container of its own would still need this vocabulary verbatim.

#### Folder structure

```
packages/os/contracts/
├── src/
│   ├── di/                                     what a provider or module author writes
│   │   ├── type.type.ts                        Type<T>
│   │   ├── abstract.type.ts                    Abstract<T>
│   │   ├── injection-token.type.ts             InjectionToken<T>
│   │   ├── class-provider.interface.ts         ClassProvider<T>
│   │   ├── value-provider.interface.ts         ValueProvider<T>
│   │   ├── factory-provider.interface.ts       FactoryProvider<T>
│   │   ├── existing-provider.interface.ts      ExistingProvider<T>
│   │   ├── optional-factory-dependency.interface.ts
│   │   ├── provider.type.ts                    Provider<T> — the union
│   │   ├── module-metadata.interface.ts        ModuleMetadata
│   │   ├── dynamic-module.interface.ts         DynamicModule
│   │   ├── forward-reference.interface.ts      ForwardReference<T>
│   │   ├── scope.enum.ts                       Scope — the only runtime enum
│   │   ├── scope-options.interface.ts          ScopeOptions
│   │   └── index.ts
│   ├── lifecycle/                              one hook per file
│   │   ├── on-module-init.interface.ts
│   │   ├── on-module-destroy.interface.ts
│   │   ├── on-application-bootstrap.interface.ts
│   │   ├── before-application-shutdown.interface.ts
│   │   ├── on-application-shutdown.interface.ts
│   │   └── index.ts
│   ├── container/                              what an implementation or host provides
│   │   ├── container-resolver.interface.ts     IContainerResolver
│   │   ├── application-context.interface.ts    IApplicationContext
│   │   ├── request-context.interface.ts        IRequestContext
│   │   ├── module-ref.interface.ts             IModuleRef
│   │   ├── get-options.interface.ts            GetOptions
│   │   ├── application-context.token.ts        APPLICATION_CONTEXT
│   │   ├── request-context.token.ts            REQUEST_CONTEXT
│   │   ├── request-id.token.ts                 REQUEST_ID
│   │   └── index.ts
│   ├── discovery/                              contract only; implementations live elsewhere
│   │   ├── discovery-service.interface.ts      IDiscoveryService
│   │   ├── discovery-provider.interface.ts     IDiscoveryProvider
│   │   ├── discoverable-decorator.type.ts      DiscoverableDecorator<T>
│   │   ├── discovery-service.token.ts          DISCOVERY_SERVICE
│   │   └── index.ts
│   ├── token/
│   │   ├── token.class.ts                      Token<T>
│   │   ├── define-token.ts                     defineToken<T>()
│   │   ├── empty-token-description.error.ts    EmptyTokenDescriptionError
│   │   └── index.ts
│   └── index.ts                                explicit re-exports, grouped by subject
│   ├── di/…/scope.test.ts                      runtime: pins 0 / 1 / 2
│   ├── token/define-token.test.ts              identity, equality, rejection
│   └── surface.test-d.ts                       one type assertion per manifest entry
├── surface.json                                ← the Surface Manifest
├── package.json · tsconfig.json · turbo.jsonc · vitest.config.ts
└── AGENTS.md · README.md · CHANGELOG.md · LICENSE · manifest.json
```

#### Interface

TypeScript is fixed by the surrounding workspace, so these are the declarations to write.

```typescript
/** A concrete class constructor. `never[]` keeps the parameter list bivariance-safe. */
export type Type<T = unknown> = new (...args: never[]) => T;

/** An abstract class, usable as an injection token but never instantiated directly. */
export type Abstract<T = unknown> = abstract new (...args: never[]) => T;

/** Anything that may identify a dependency. */
export type InjectionToken<T = unknown> = string | symbol | Type<T> | Abstract<T> | Token<T>;

/**
 * Lifetime of a resolved dependency.
 *
 * The numeric values are load-bearing: a container's instance cache branches on
 * them, and `scope.test.ts` pins them. Changing one is a breaking change.
 */
export enum Scope {
  /** One instance per container. */
  DEFAULT = 0,
  /** A new instance per resolution. */
  TRANSIENT = 1,
  /** One instance per request scope. */
  REQUEST = 2,
}

export interface ScopeOptions {
  /** Defaults to {@link Scope.DEFAULT} when omitted. */
  scope?: Scope;
  /** Only meaningful with {@link Scope.REQUEST}; reserved for lazy sub-trees. */
  durable?: boolean;
}
```

```typescript
/** Produce a dependency by instantiating a class. */
export interface ClassProvider<T = unknown> extends ScopeOptions {
  provide: InjectionToken<T>;
  useClass: Type<T>;
}

/** Produce a dependency from a value already in hand. */
export interface ValueProvider<T = unknown> {
  provide: InjectionToken<T>;
  useValue: T;
}

/** Produce a dependency by calling a factory, sync or async. */
export interface FactoryProvider<T = unknown> extends ScopeOptions {
  provide: InjectionToken<T>;
  useFactory: (...args: never[]) => T | Promise<T>;
  /** Explicit dependency list — nothing reads `design:paramtypes` (ADR-0009). */
  inject?: ReadonlyArray<InjectionToken | OptionalFactoryDependency>;
}

/** Alias one token to another already-registered token. */
export interface ExistingProvider<T = unknown> {
  provide: InjectionToken<T>;
  useExisting: InjectionToken<T>;
}

export interface OptionalFactoryDependency {
  token: InjectionToken;
  optional: true;
}

/** The four descriptor forms, plus the bare-class shorthand. */
export type Provider<T = unknown> =
  Type<T> | ClassProvider<T> | ValueProvider<T> | FactoryProvider<T> | ExistingProvider<T>;
```

```typescript
/**
 * A typed identifier whose identity is the description given at creation.
 *
 * The identity is a string rather than a `symbol` so a static reader can recover
 * a dependency list from source text without executing the program (ADR-0009).
 */
export class Token<T = unknown> {
  /** The identity. Two tokens with equal `id` are the same token. */
  readonly id: string;

  /** Phantom Type — carries `T` for the compiler; never present at runtime. */
  declare readonly __resolves?: T;

  constructor(description: string);

  /** Returns {@link id}, so a token interpolates into a message legibly. */
  toString(): string;
}

/**
 * Create a typed token.
 *
 * @param description - The identity. Must contain a non-whitespace character.
 * @throws {EmptyTokenDescriptionError} When `description` is empty or whitespace.
 */
export function defineToken<T>(description: string): Token<T>;
```

```typescript
/** The minimum a consumer needs to resolve dependencies. */
export interface IContainerResolver {
  /** @throws When the token is not registered. */
  get<T>(token: InjectionToken<T>): T;
  getOptional<T>(token: InjectionToken<T>): T | undefined;
  has(token: InjectionToken): boolean;
  /** Resolves a provider whose factory is asynchronous. */
  resolve<T>(token: InjectionToken<T>): Promise<T>;
}

/** A bootstrapped application's resolver. */
export interface IApplicationContext extends IContainerResolver {
  createScope(values?: ReadonlyArray<readonly [InjectionToken, unknown]>): IRequestContext;
  close(): Promise<void>;
}

/** A child resolver whose request-scoped instances are disposed together. */
export interface IRequestContext extends IContainerResolver {
  readonly id: string;
  dispose(): Promise<void>;
}
```

#### Behaviour

`defineToken` sets the identity to the description verbatim. Equality by description is what
lets a static reader resolve a dependency list, and it makes accidental name collision a real
failure mode — recorded in Open Questions.

```
function defineToken(description):
    if description has no non-whitespace character:
        raise EmptyTokenDescriptionError naming the received value
    return new Token whose id is description
```

#### Usage

```typescript
import { defineToken, Scope, type FactoryProvider } from "@stackra/contracts";

export const CLOCK = defineToken<Clock>("Clock");
export const DATABASE = defineToken<Database>("Database");

const databaseProvider: FactoryProvider<Database> = {
  provide: DATABASE,
  scope: Scope.DEFAULT,
  inject: [CONFIG],
  useFactory: async (config: AppConfig) => connect(config.url),
};
```

**Failure modes:** none at runtime beyond `defineToken`'s rejection. The package performs no
I/O, has no external dependency and has no asynchronous behaviour of its own.

---

### Metadata Package

**Responsibility:** define, read, update, test for and remove metadata attached to a class or
class member.

**Location:** `packages/os/metadata` — adopted from `@vivtel/metadata` 1.0.5.

**Source to copy from:** `/Users/akouta/Projects/new/metadata/src/` — eight files, already
one export per file: `define-metadata.ts`, `get-metadata.ts`, `get-all-metadata.ts`,
`update-metadata.ts`, `has-metadata.ts`, `has-own-metadata.ts`, `clear-metadata.ts`,
`index.ts`. Tests are in that package's `__tests__/`, to be converted and co-located.

#### Folder structure

```
packages/os/metadata/
├── src/
│   ├── define-metadata.ts
│   ├── get-metadata.ts
│   ├── get-all-metadata.ts
│   ├── update-metadata.ts
│   ├── has-metadata.ts
│   ├── has-own-metadata.ts
│   ├── clear-metadata.ts
│   ├── invalid-metadata-target.error.ts
│   ├── define-metadata.test.ts                 ← co-located; moved out of __tests__/
│   ├── get-metadata.test.ts
│   ├── inheritance.test.ts                     prototype-chain property tests
│   └── index.ts
├── package.json · tsconfig.json · turbo.jsonc · vitest.config.ts
└── AGENTS.md · README.md · CHANGELOG.md · LICENSE · manifest.json
```

**Tests are co-located** — `src/<thing>.test.ts` beside the file under test, matching the
`ts-lib` template's `src/index.test.ts`. The adopted `__tests__/` directory is dissolved.

Deleted on adoption: `pnpm-lock.yaml`, `.husky/`, `commitlint.config.ts`, `eslint.config.ts`,
`prettier.config.ts`, `lint-staged.config.ts`, `jest.config.ts`, `tsup.config.ts`,
`knip.json`, `.npmignore`, `.gitignore`, `dist/`.

#### Interface

```typescript
/** A metadata key. Symbols avoid collision between unrelated annotators. */
export type MetadataKey = string | symbol;

/** A class, a prototype, or any object carrying metadata. */
export type MetadataTarget = object;

/**
 * Attach metadata to a target, or to one of its members.
 * @throws {InvalidMetadataTargetError} When `target` is not an object.
 */
export function defineMetadata(
  key: MetadataKey,
  value: unknown,
  target: MetadataTarget,
  propertyKey?: string | symbol,
): void;

/**
 * Read metadata, walking the prototype chain.
 * @returns The value, or `undefined` when neither the target nor any ancestor carries the key.
 */
export function getMetadata<T = unknown>(
  key: MetadataKey,
  target: MetadataTarget,
  propertyKey?: string | symbol,
): T | undefined;

/** Every key/value pair visible on the target, own and inherited. */
export function getAllMetadata(
  target: MetadataTarget,
  propertyKey?: string | symbol,
): ReadonlyMap<MetadataKey, unknown>;

/** Read, transform, write back. The updater receives `undefined` on first write. */
export function updateMetadata<T = unknown>(
  key: MetadataKey,
  updater: (current: T | undefined) => T,
  target: MetadataTarget,
  propertyKey?: string | symbol,
): void;

/** True when the target or any ancestor carries the key. */
export function hasMetadata(
  key: MetadataKey,
  target: MetadataTarget,
  propertyKey?: string | symbol,
): boolean;

/** True only when the target itself declares the key. Ancestors are ignored. */
export function hasOwnMetadata(
  key: MetadataKey,
  target: MetadataTarget,
  propertyKey?: string | symbol,
): boolean;

/** Remove the target's own entry. An inherited value remains visible to `getMetadata`. */
export function clearMetadata(
  key: MetadataKey,
  target: MetadataTarget,
  propertyKey?: string | symbol,
): void;
```

#### Behaviour

The `has` / `hasOwn` distinction is the one place a caller can get this wrong, so it is stated
as an algorithm rather than prose:

```
function getMetadata(key, target, propertyKey):
    current = target
    while current is not null:
        if current has an own entry for (key, propertyKey):
            return that entry
        current = prototype of current
    return undefined

function hasOwnMetadata(key, target, propertyKey):
    return target has an own entry for (key, propertyKey)
    # deliberately does not walk the chain
```

A read with no stored value returns `undefined` rather than raising, so a caller probing for
optional metadata needs no `try`/`catch`.

**Failure modes:** a non-object target is the only rejectable input; every other path returns
`undefined` or `false`.

---

### Testing Package

**Responsibility:** supply shared test support, partitioned so a package with no user
interface installs no rendering library.

**Location:** `packages/os/testing` — adopted from `@stackra/testing` 1.0.0.

**Source to copy from:** `/Users/akouta/Projects/new/testing/src/` — contains `core/`,
`preset/`, `react/`, `native/`, `nestjs/` and `index.ts`. **`nestjs/` is deleted on
adoption**, not copied (ADR-0009 D5). `orm/` does not exist there; the ORM bridge currently
sits in `core/orm-factory-bridge.ts` and moves into its own subpath.

#### Folder structure

```
packages/os/testing/
├── src/
│   ├── core/                                   runtime-neutral, zero peers
│   │   ├── assertable-proxy.ts
│   │   ├── test-clock.ts
│   │   ├── entity-factory.ts
│   │   └── index.ts
│   ├── preset/                                 the shared vitest configuration
│   │   ├── setup.ts
│   │   └── index.ts
│   ├── react/                                  ← ./react subpath
│   │   ├── render-with-providers.tsx
│   │   ├── render-hook-with-providers.tsx
│   │   └── index.ts
│   ├── native/                                 ← ./native subpath
│   │   ├── render-with-providers.tsx
│   │   ├── mock-async-storage.ts
│   │   ├── mock-secure-store.ts
│   │   └── index.ts
│   ├── orm/                                    ← ./orm subpath, MikroORM peers isolated here
│   │   ├── orm-factory-bridge.ts
│   │   └── index.ts
│   ├── missing-peer-dependency.error.ts
│   └── index.ts                                ← "." subpath: core only
├── package.json · tsconfig.json · turbo.jsonc · vitest.config.ts
└── AGENTS.md · README.md · CHANGELOG.md · LICENSE · manifest.json
```

Deleted on adoption: `src/nestjs/` and the `@nestjs/common`, `@nestjs/core`, `@nestjs/testing`
peers — forbidden by ADR-0009 and `not-built-yet`.

#### Entry points

| Entry Point | Contains                                | Peer dependencies                              |
| ----------- | --------------------------------------- | ---------------------------------------------- |
| `.`         | assertable proxy, test clock, factories | none                                           |
| `./preset`  | the shared vitest preset                | none                                           |
| `./react`   | browser rendering helpers               | `react`, `react-dom`, `@testing-library/react` |
| `./native`  | native rendering helpers                | `react-native`, native testing library         |
| `./orm`     | entity-factory bridge                   | `@mikro-orm/core`, `@mikro-orm/postgresql`     |

#### Interface

```typescript
/** A clock whose passage of time the test controls. */
export interface TestClock {
  now(): Date;
  /** Move forward by `milliseconds`, firing anything scheduled in between. */
  advance(milliseconds: number): void;
  set(instant: Date): void;
}

export function createTestClock(start?: Date): TestClock;

/**
 * Wrap `target` so that any property read not explicitly stubbed throws, naming
 * the property. Turns "undefined is not a function" into a legible assertion.
 */
export function createAssertableProxy<T extends object>(target: Partial<T>, label: string): T;

/** Thrown at entry-point load when a declared peer cannot be resolved. */
export class MissingPeerDependencyError extends Error {
  readonly code: "STACKRA_TESTING_MISSING_PEER";
  readonly entryPoint: string;
  readonly peer: string;
}
```

#### Behaviour

```
function entryPointGuard(entryName, requiredPeers):
    for each peer in requiredPeers:
        if peer cannot be resolved:
            raise MissingPeerDependencyError naming entryName and peer
```

#### Usage

```typescript
// a package with no UI — installs nothing extra
import { createTestClock } from "@stackra/testing";

// a React package — pulls the rendering peers, and only here
import { renderWithProviders } from "@stackra/testing/react";
```

```typescript
// vitest.config.ts in any member
import { mergeConfig, defineProject } from "vitest/config";
import preset from "@stackra/testing/preset";

export default mergeConfig(preset, defineProject({ test: { name: "@stackra/contracts" } }));
```

**Failure modes:** a missing peer is the only failure, and it is reported by name.

---

### Structure Linter

**Responsibility:** implement the Workspace Quality Gate behaviours the requirements name, as
checks that fail `pnpm validate`.

**Location:** `tools/scripts/validate-repository.mjs`, extended. Dependency-free — node
builtins only, matching `tools/spec/spec-lint.mjs` and `tools/spec/spec-status.mjs`.

#### Interface

```typescript
interface Diagnostic {
  /** Repository-relative path of the offending file. */
  path: string;
  /** Stable code so a diagnostic can be suppressed or asserted in a test. */
  code: string;
  message: string;
}

type Check = (memberRoot: string) => Diagnostic[];
```

| Check                         | Code                        | Implements    |
| ----------------------------- | --------------------------- | ------------- |
| `checkOneExportPerFile`       | `STRUCT_MULTIPLE_EXPORTS`   | 3.1, 3.4      |
| `checkFilenameMatchesExport`  | `STRUCT_FILENAME_MISMATCH`  | 3.2           |
| `checkBarrelDeclaresNothing`  | `STRUCT_BARREL_DECLARATION` | 3.5           |
| `checkBarrelNamesReexports`   | `STRUCT_WILDCARD_REEXPORT`  | 3.3, 3.6      |
| `checkSurfaceMatchesManifest` | `STRUCT_SURFACE_DRIFT`      | 1.1           |
| `checkCatalogReferences`      | `STRUCT_LITERAL_VERSION`    | 6.3, 6.4      |
| `checkEsmOnlyExports`         | `STRUCT_CJS_ENTRY`          | 6.5, 6.6      |
| `checkNoForeignMachinery`     | `STRUCT_FOREIGN_CONFIG`     | 7.1, 7.2, 7.3 |
| `checkMemberIdentity`         | `STRUCT_FOREIGN_IDENTITY`   | 7.4, 7.5      |
| `checkExcludedFrameworks`     | `STRUCT_EXCLUDED_FRAMEWORK` | 5.5           |
| `checkNoIntraClosureImport`   | `STRUCT_CLOSURE_COUPLING`   | architecture  |

#### Behaviour

A file is a Barrel if and only if its basename is `index.ts`.

```
function checkOneExportPerFile(memberRoot):
    diagnostics = []
    for each .ts file under memberRoot/src, excluding index.ts:
        exported = names exported by file
        if count(exported) != 1:
            emit STRUCT_MULTIPLE_EXPORTS at file, "expected 1 export, found " + count(exported)
    return diagnostics

function checkFilenameMatchesExport(memberRoot):
    for each .ts file under memberRoot/src, excluding index.ts:
        symbol = the single exported name
        expected = kebab-case(symbol) + kindSuffix(declarationKindOf(symbol))
        if basename(file) != expected:
            emit STRUCT_FILENAME_MISMATCH at file, "expected " + expected

function checkSurfaceMatchesManifest(memberRoot):
    declared = symbols listed in memberRoot/surface.json
    actual   = names re-exported by memberRoot/src/index.ts
    for each symbol in declared not in actual:
        emit STRUCT_SURFACE_DRIFT, "in surface.json, absent from the barrel"
    for each symbol in actual not in declared:
        emit STRUCT_SURFACE_DRIFT, "exported by the barrel, absent from surface.json"
```

**Failure modes:** a parse failure on a source file is emitted as a diagnostic against that
file rather than crashing the run, so one malformed file does not hide the rest.

## Data Model

There is no persistent data. The one durable artefact is the Surface Manifest — configuration
rather than data, checked in beside the contracts source.

```typescript
/** packages/os/contracts/surface.json */
interface SurfaceManifest {
  /** Bumped when the shape of this file changes, not when symbols change. */
  version: 1;
  symbols: SurfaceEntry[];
}

interface SurfaceEntry {
  /** The exported name, exactly as it appears at the package root. */
  symbol: string;
  /** Which Subject Folder owns it. */
  subject: "di" | "lifecycle" | "container" | "discovery" | "token";
  /** Fixes the Kind Suffix of the file that declares it. */
  kind: "type" | "interface" | "enum" | "class" | "token";
  /** Whether the symbol survives compilation, or erases as a type. */
  runtime: boolean;
}
```

```json
{
  "version": 1,
  "symbols": [
    { "symbol": "Type", "subject": "di", "kind": "type", "runtime": false },
    { "symbol": "Scope", "subject": "di", "kind": "enum", "runtime": true },
    { "symbol": "Token", "subject": "token", "kind": "class", "runtime": true },
    { "symbol": "defineToken", "subject": "token", "kind": "type", "runtime": true },
    { "symbol": "DISCOVERY_SERVICE", "subject": "discovery", "kind": "token", "runtime": true }
  ]
}
```

| Field     | Type    | Nullable | Meaning                                            | Mutable after write                                            |
| --------- | ------- | -------- | -------------------------------------------------- | -------------------------------------------------------------- |
| `symbol`  | string  | no       | The exported name at the package root              | No — a rename breaks every consumer                            |
| `subject` | enum    | no       | Which Subject Folder owns the symbol               | Yes — regrouping does not change the root export               |
| `kind`    | enum    | no       | Declaration kind; fixes the filename's Kind Suffix | No — the linter checks the filename against it                 |
| `runtime` | boolean | no       | Whether the symbol erases at compile time          | No — a type becoming a value changes how consumers must import |

### Migrations

None. `packages/os/` is empty, so all three members are created rather than altered, and the
Surface Manifest has no prior version.

## Error Handling

### Error hierarchy

Each package owns its base error and a stable `code`, so a caller branches on the code rather
than on a message.

```mermaid
graph TD
    E[Error]
    E --> CE["ContractsError<br/>code: STACKRA_CONTRACTS_*"]
    E --> ME["MetadataError<br/>code: STACKRA_METADATA_*"]
    E --> TE["TestingError<br/>code: STACKRA_TESTING_*"]
    CE --> ETD["EmptyTokenDescriptionError"]
    ME --> IMT["InvalidMetadataTargetError"]
    TE --> MPD["MissingPeerDependencyError"]
```

```typescript
export abstract class ContractsError extends Error {
  abstract readonly code: `STACKRA_CONTRACTS_${string}`;
}

export class EmptyTokenDescriptionError extends ContractsError {
  readonly code = "STACKRA_CONTRACTS_EMPTY_TOKEN_DESCRIPTION";
  /** The value actually received, so the message names it. */
  readonly received: string;
}
```

### Decisions

| Failure                                    | Detection                            | Response                                     | Caller sees                           | Retryable |
| ------------------------------------------ | ------------------------------------ | -------------------------------------------- | ------------------------------------- | --------- |
| Empty token description                    | validation inside `defineToken`      | reject before a token exists                 | `EmptyTokenDescriptionError`          | No        |
| Metadata read with no stored value         | lookup miss after prototype walk     | return `undefined`                           | `undefined`                           | n/a       |
| Metadata operation on a non-object target  | type guard at the boundary           | reject before touching the store             | `InvalidMetadataTargetError`          | No        |
| Testing entry point imported without peers | resolution probe at entry-point load | reject at import time                        | `MissingPeerDependencyError`          | No        |
| Source file exports two symbols            | Structure Linter AST scan            | diagnostic; `pnpm validate` exits non-zero   | `STRUCT_MULTIPLE_EXPORTS` + path      | No        |
| Barrel declares a symbol                   | Structure Linter AST scan            | diagnostic; `pnpm validate` exits non-zero   | `STRUCT_BARREL_DECLARATION` + path    | No        |
| Barrel uses a wildcard re-export           | Structure Linter AST scan            | diagnostic; `pnpm validate` exits non-zero   | `STRUCT_WILDCARD_REEXPORT` + path     | No        |
| Root barrel drifts from Surface Manifest   | Structure Linter set comparison      | diagnostic naming both difference sets       | `STRUCT_SURFACE_DRIFT` + symbol names | No        |
| Literal version range in a manifest        | Structure Linter manifest scan       | diagnostic; `pnpm validate` exits non-zero   | `STRUCT_LITERAL_VERSION` + dependency | No        |
| CommonJS condition in a manifest           | Structure Linter manifest scan       | diagnostic; `pnpm validate` exits non-zero   | `STRUCT_CJS_ENTRY` + member           | No        |
| Foreign machinery in a member root         | Structure Linter file-presence scan  | diagnostic; `pnpm validate` exits non-zero   | `STRUCT_FOREIGN_CONFIG` + path        | No        |
| Unparseable source file                    | AST parse throws                     | diagnostic against that file; scan continues | parse error + path                    | No        |

**Partial-failure ordering:** nothing here performs distributed or multi-step side effects, so
there is no runtime reconciliation problem. The build-time ordering that matters: the Structure
Linter runs inside `pnpm validate`, which runs _after_ `turbo run … typecheck test` in
`pnpm verify`. A member that does not compile therefore reports a type error before a
structural one — the more useful diagnostic first. The Surface Manifest is the single source
for the barrel and the type tests, so a symbol added to one and not the others is caught by
comparison rather than leaving three sources silently divergent.

## Correctness Properties

Property 1: Root-surface closure

For every identifier `S`, importing `S` from the Contracts Package root entry point succeeds
if and only if `S` appears in the Surface Manifest, and no successful import requires a path
segment below the package root.

**Validates: Requirements 1.1, 1.2, 1.3**

Property 2: Contracts carries no external runtime dependency

For every entry in the Contracts Package manifest's dependency, peer-dependency and
optional-dependency sets, the entry names either a workspace-local tooling preset or the
language runtime's own type declarations.

**Validates: Requirements 1.8**

Property 3: Token identity is the description

For any description string `d` accepted by `defineToken`, the resulting token's identity
equals `d`; any two tokens created from equal descriptions compare as equal identities; and
serializing a token's identity yields `d` unchanged.

**Validates: Requirements 2.1, 2.3, 2.4**

Property 4: Token value type is preserved

For every type `T` and description `d`, the token produced by `defineToken<T>(d)` carries `T`
such that resolving the token in a typed position yields `T` and not a widened type.

**Validates: Requirements 2.2**

Property 5: One exported symbol per non-barrel file

For every source file under a Foundation Closure member's `src/` whose basename is not
`index.ts`, the file exports exactly one symbol, and the file's basename equals the kebab-case
form of that symbol followed by the Kind Suffix for its declaration kind.

**Validates: Requirements 3.1, 3.2, 3.4**

Property 6: Barrels re-export only, and name what they re-export

For every `index.ts` under a Foundation Closure member's `src/`, the file contains no
declaration, and every re-export in the file names each re-exported symbol explicitly rather
than using a wildcard.

**Validates: Requirements 3.3, 3.5, 3.6**

Property 7: Metadata define-read round-trip

For any target `t`, key `k`, optional property key `p` and value `v`, defining `v` at
`(t, k, p)` and then reading `(t, k, p)` returns `v`.

**Validates: Requirements 4.2**

Property 8: Inherited and own metadata are distinguished

For any prototype chain where a key `k` is declared on an ancestor and not on a descendant
`d`, reading `k` from `d` returns the ancestor's value while testing own-metadata for `k` on
`d` reports absence.

**Validates: Requirements 4.3, 4.4**

Property 9: Absent metadata reads as undefined

For any target and key pair carrying no metadata, every read operation returns an undefined
value and completes without raising.

**Validates: Requirements 4.5**

Property 10: Metadata has no workspace-local dependency

For every entry in the Metadata Package manifest's dependency and peer-dependency sets, the
entry names a package outside this repository.

**Validates: Requirements 4.6**

Property 11: Entry-point peer isolation

For every Entry Point of the Testing Package, importing that entry point with its declared
peers present succeeds, importing it with a declared peer absent fails with an error naming
that peer, and importing the runtime-neutral entry point succeeds with no rendering or ORM
peer installed.

**Validates: Requirements 5.3, 5.4, 5.6**

Property 12: Excluded frameworks are absent from the closure

For every member of the Foundation Closure and every entry in that member's dependency,
peer-dependency and optional-dependency sets, the entry names no framework in the
Excluded-Framework List.

**Validates: Requirements 5.5**

Property 13: Versions are expressed as catalog references

For every third-party dependency declared by every member of the Foundation Closure, the
declared version is a Catalog Reference rather than a literal version range.

**Validates: Requirements 6.3, 6.4**

Property 14: Entry points are ECMAScript-module only

For every Entry Point declared by every member of the Foundation Closure, the manifest
declares an ECMAScript module path and a type declaration path, and declares no CommonJS
condition.

**Validates: Requirements 6.5, 6.6**

Property 15: Task-name conformance

For every member of the Foundation Closure and every task the repository task vocabulary
defines, the member either exposes that task under exactly that name or defines no script for
it at all.

**Validates: Requirements 6.1**

Property 16: Install resolves with no unmet dependency

For the workspace as a whole after the Foundation Closure is added, running the install
command reports no unmet dependency for any member.

**Validates: Requirements 6.2**

Property 17: Adopted members carry no foreign machinery

For every member of the Foundation Closure, the member's root contains no dependency
lockfile, no compiled build output tracked in version control, and no git-hook, formatter,
linter, commit-message or test-runner configuration of its own.

**Validates: Requirements 7.1, 7.2, 7.3**

Property 18: Member identity is repository-local

For every member of the Foundation Closure, the manifest's package name lies within the
platform-primitive scope, and no declared source-repository, homepage or issue-tracker
location refers to a repository other than this one.

**Validates: Requirements 7.4, 7.5**

Property 19: Verification completeness

For every member of the Foundation Closure, running the repository verification command
reports zero type errors and zero test failures, and any member reporting either causes the
Workspace Quality Gate to fail naming that member.

**Validates: Requirements 8.1, 8.2, 8.5**

Property 20: Every listed symbol has a type-level test

For every symbol in the Surface Manifest, the Contracts Package test suite contains a
type-level assertion of that symbol's shape.

**Validates: Requirements 8.3**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                       |
| ----------- | --------- | -------------- | ------------------------------------------------ |
| 1           | 1.1       | Universal      | Property 1                                       |
| 1           | 1.2       | Universal      | Property 1                                       |
| 1           | 1.3       | Universal      | Property 1                                       |
| 1           | 1.4       | Example        | Testing Strategy, case TC-SCOPE-VALUES           |
| 1           | 1.5       | Example        | Testing Strategy, case TC-SCOPE-VALUES           |
| 1           | 1.6       | Example        | Testing Strategy, case TC-PROVIDER-FORMS         |
| 1           | 1.7       | Example        | Testing Strategy, case TC-LIFECYCLE-HOOKS        |
| 1           | 1.8       | Universal      | Property 2                                       |
| 2           | 2.1       | Universal      | Property 3                                       |
| 2           | 2.2       | Universal      | Property 4                                       |
| 2           | 2.3       | Universal      | Property 3                                       |
| 2           | 2.4       | Universal      | Property 3                                       |
| 2           | 2.5       | Example        | Testing Strategy, case TC-EMPTY-DESCRIPTION      |
| 3           | 3.1       | Universal      | Property 5                                       |
| 3           | 3.2       | Universal      | Property 5                                       |
| 3           | 3.3       | Universal      | Property 6                                       |
| 3           | 3.4       | Universal      | Property 5                                       |
| 3           | 3.5       | Universal      | Property 6                                       |
| 3           | 3.6       | Universal      | Property 6                                       |
| 4           | 4.1       | Example        | Testing Strategy, case TC-METADATA-OPERATIONS    |
| 4           | 4.2       | Universal      | Property 7                                       |
| 4           | 4.3       | Universal      | Property 8                                       |
| 4           | 4.4       | Universal      | Property 8                                       |
| 4           | 4.5       | Universal      | Property 9                                       |
| 4           | 4.6       | Universal      | Property 10                                      |
| 5           | 5.1       | Example        | Testing Strategy, case TC-ENTRY-POINTS           |
| 5           | 5.2       | Example        | Testing Strategy, case TC-PRESET-EXTENDS         |
| 5           | 5.3       | Universal      | Property 11                                      |
| 5           | 5.4       | Universal      | Property 11                                      |
| 5           | 5.5       | Universal      | Property 12                                      |
| 5           | 5.6       | Universal      | Property 11                                      |
| 6           | 6.1       | Universal      | Property 15                                      |
| 6           | 6.2       | Universal      | Property 16                                      |
| 6           | 6.3       | Universal      | Property 13                                      |
| 6           | 6.4       | Universal      | Property 13                                      |
| 6           | 6.5       | Universal      | Property 14                                      |
| 6           | 6.6       | Universal      | Property 14                                      |
| 6           | 6.7       | Example        | Testing Strategy, case TC-TIER-TAG               |
| 7           | 7.1       | Universal      | Property 17                                      |
| 7           | 7.2       | Universal      | Property 17                                      |
| 7           | 7.3       | Universal      | Property 17                                      |
| 7           | 7.4       | Universal      | Property 18                                      |
| 7           | 7.5       | Universal      | Property 18                                      |
| 7           | 7.6       | Example        | Testing Strategy, case TC-TEST-RUNNER-CONVERSION |
| 8           | 8.1       | Universal      | Property 19                                      |
| 8           | 8.2       | Universal      | Property 19                                      |
| 8           | 8.3       | Universal      | Property 20                                      |
| 8           | 8.4       | Example        | Testing Strategy, case TC-SCOPE-VALUES           |
| 8           | 8.5       | Universal      | Property 19                                      |

49 criteria, all classified and bound.

## Testing Strategy

### Property-based tests

| Property    | Generator / domain                                                              | Assertion                                                                  |
| ----------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Property 1  | every symbol in the Surface Manifest, plus generated identifiers absent from it | listed names import from root; absent names fail type check                |
| Property 2  | the contracts manifest dependency sets                                          | every entry is a tooling preset or a language runtime type package         |
| Property 3  | random non-empty description strings, including duplicates and unicode          | identity equals description; equal descriptions compare equal; round-trips |
| Property 4  | random type / description pairs                                                 | `expectTypeOf` of the resolved value equals the declared type parameter    |
| Property 5  | every non-`index.ts` file under each member's `src/`                            | exactly one export; basename equals kebab-case plus the Kind Suffix        |
| Property 6  | every `index.ts` under each member's `src/`                                     | no declaration present; no wildcard re-export present                      |
| Property 7  | random (target, key, propertyKey, value) tuples                                 | read after define returns the defined value                                |
| Property 8  | generated prototype chains of depth 1–5 with a key at a random ancestor         | inherited read finds it; own-read on descendants reports absence           |
| Property 9  | random (target, key) pairs never written                                        | every read returns undefined and does not throw                            |
| Property 10 | the metadata manifest dependency sets                                           | no entry names a workspace-local package                                   |
| Property 11 | each Testing entry point crossed with present / absent peer sets                | success with peers; named error without; neutral entry needs none          |
| Property 12 | every member's dependency sets crossed with the Excluded-Framework List         | intersection is empty                                                      |
| Property 13 | every third-party dependency declaration across the three members               | each is a catalog reference                                                |
| Property 14 | every Entry Point declaration across the three members                          | ESM path and types path present; no CommonJS condition                     |
| Property 15 | every member crossed with the task vocabulary                                   | each task present under its exact name, or absent entirely                 |
| Property 16 | the workspace after the closure is added                                        | install reports no unmet dependency                                        |
| Property 17 | every member root                                                               | no lockfile, no tracked build output, no own tool configuration            |
| Property 18 | every member manifest                                                           | name in the platform-primitive scope; no foreign repository location       |
| Property 19 | every member under the verification command                                     | zero type errors, zero test failures; a failure names the member           |
| Property 20 | every symbol in the Surface Manifest                                            | a type-level assertion for that symbol exists in the test suite            |

Properties 1, 2, 5, 6, 10, 12–18 are checked by **enumeration over a finite, known domain** —
the repository's own files and manifests — rather than by random generation. Properties 3, 4,
7, 8, 9 and 11 use generated inputs.

### Example-level test cases

| Case                      | Derived from  | Setup                                                   | Expected                                                             |
| ------------------------- | ------------- | ------------------------------------------------------- | -------------------------------------------------------------------- |
| TC-SCOPE-VALUES           | 1.4, 1.5, 8.4 | import `Scope` at runtime                               | `DEFAULT===0`, `TRANSIENT===1`, `REQUEST===2`; a change fails        |
| TC-PROVIDER-FORMS         | 1.6           | type-level enumeration of the `Provider` union          | four descriptor forms plus the bare-class shorthand                  |
| TC-LIFECYCLE-HOOKS        | 1.7           | type-level enumeration of the lifecycle barrel          | exactly five hook interfaces, matching the named lifecycle points    |
| TC-EMPTY-DESCRIPTION      | 2.5           | `defineToken("")` and `defineToken("   ")`              | `EmptyTokenDescriptionError`, message naming the received value      |
| TC-METADATA-OPERATIONS    | 4.1           | enumerate the metadata root exports                     | the seven named operations are present                               |
| TC-ENTRY-POINTS           | 5.1           | read the testing manifest's export map                  | runtime-neutral, browser and native paths are distinct               |
| TC-PRESET-EXTENDS         | 5.2           | a fixture member whose vitest config extends the preset | the fixture's tests run under the shared configuration               |
| TC-TIER-TAG               | 6.7           | read each member's `turbo.jsonc`                        | tag is `tier:lib`; a `tier:service` dependency is denied             |
| TC-TEST-RUNNER-CONVERSION | 7.6           | grep adopted tests for the origin runner's APIs         | no Jest-specific API remains; every suite runs under the repo runner |

### Out of scope for automated testing

- Whether the Approved Surface List is the _right_ set of symbols. Completeness against a
  future container is a review judgement; the tests only enforce that the manifest, the barrel
  and the type tests agree with each other.
- Whether an adopted member's source is well-written. Adoption hygiene is checked structurally
  (Properties 17, 18); code quality is a reviewer's call.

## Open Questions

| Question                                                                                                                                                                                                                             | Resolved by              | Blocks?                          | Design assumes meanwhile                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Token identity equality by description makes two independently-authored tokens with the same name silently the same token. Acceptable, or should identity be scoped by subject or package?                                           | Architecture owner       | No — Property 3 holds either way | Equality by bare description, per ADR-0009's stable-string-identity decision. A scoping scheme would be additive.              |
| The Surface Manifest's exact membership. Requirement 1.1 defers the Approved Surface List to a review artefact; this design fixes its format, location and consumers but not its contents.                                           | Architecture owner       | **Yes** — for the contracts lane | The candidate list in `apps/academorix/docs/src/plans/container-architecture-consolidation.mdx` Part 5 — 30 symbols across five subjects. |
| Requirement 5.6 asks for a named error when an entry point is imported without its peers. Bundlers vary in whether a package can intercept its own resolution failure. Is a runtime guard acceptable, or must this be manifest-only? | Whoever builds `testing` | No — degrades to manifest-only   | A runtime guard at entry-point load, falling back to declaration-only where a target bundler makes the guard unreachable.      |
| `config` is an ADR-0007 Wave-1 member alongside `contracts` and is out of scope here. Does anything need it before spec 002?                                                                                                         | Architecture owner       | No                               | Out of scope, as `requirements.md` states. Adding it later is a new spec, not a change to this one.                            |

| A repository-wide **naming convention standard** does not exist. Kebab-case filenames and the Kind Suffix are pinned by this spec's Property 5 for `packages/os/*` only, which means a second spec could contradict it. | Architecture owner | No — Property 5 governs this spec | The convention as specified in Requirement 3. A repo-wide rule should supersede it, after which Requirement 3 becomes a citation. |
| A **doc-block standard** does not exist. Nothing governs TSDoc coverage on a public API, so the interfaces above carry doc comments by example rather than by rule, and nothing detects an undocumented export. | Architecture owner | No | Doc comments on every exported symbol, as shown in Components. Not enforced by any check. |

## Self-check

- [x] `requirements.md` read in full; all 8 requirements accounted for
- [x] every criterion appears exactly once in the coverage table — 49 rows
- [x] every UNIVERSAL criterion bound to a Property; every EXAMPLE to a named test case
- [x] every Property universally quantified over a named domain and falsifiable
- [x] every Property carries a `**Validates: Requirements …**` line with numeric refs
- [x] Property numbering contiguous from 1 to 20, unchanged from the prior revision
- [x] no Glossary term used before definition; no term contradicts `requirements.md`
- [x] every diagram is Mermaid
- [x] interfaces are TypeScript — the workspace fixes the language; pseudocode reserved for
      algorithm bodies where the logic matters and the syntax does not
- [x] every module the design creates carries a complete folder structure
- [x] research findings inline in Overview and Components; no separate research file created
- [x] `requirements.md` not modified
