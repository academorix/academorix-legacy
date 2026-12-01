# Design Document

## Overview

This spec adds one optional export subpath, `@stackra/container/decorators`, a per-runtime
family of toolchain presets, and — before either of those — an executable **Toolchain Proof**
whose recorded output is the only thing that authorises a preset to exist. The order is the
design: nothing is published for a Runtime Target until a machine has constructed a decorated
class for that target and compared the result, field by field, against the `define*` call it
claims to be sugar for.

The decision that makes the rest small is to **enable legacy decorator _parsing_ and nothing
else**. `emitDecoratorMetadata` is not set by any preset this design publishes. ADR-0009
decision 1 already forbids reading `design:paramtypes` — dependencies are stated explicitly —
so metadata emission buys nothing and costs a great deal: it conflicts with
`verbatimModuleSyntax: true` (which `base.json` and `stackra-base.json` both set, so a
constructor parameter typed through `import type` would emit a reference to an erased import),
it forces a Babel metadata plugin under Metro, and it makes every descriptor depend on a
compiler feature Hermes cannot see. Dropping it collapses the baseline divergence set to
exactly one option, `useDefineForClassFields: false`, makes criterion 6.3 true by construction
rather than by test, and removes the only reason the existing
`packages/tooling/oxlint/src/decorators.json` relaxes `consistent-type-imports`.

The subpath itself is three authoring forms and a bridge: `@Injectable` on a class, `@Inject`
on a constructor parameter, and `defineDecorated(Target)`, which reads the metadata those two
wrote and returns a `ProviderDefinition<T>` — the same frozen `{ structure, implementation }`
pair spec 002 specifies, produced by calling spec 002's own `defineClass`. That last point is
the whole architecture: the decorators layer is a **metadata collector and a caller of
`defineClass`**. It constructs no definition of its own, so the central equivalence property
is not a coincidence to be tested for but a consequence of there being one implementation.

One requirement cannot be delivered against the surface spec 002 froze. `ProviderDefinition`'s
six structural fields (`token`, `kind`, `inject`, `scope`, `durable`, `aliasOf`) have no channel
for a field injection site: `inject` is a positional list of identity strings, and a property
name is not a position. So `@Inject` on a field — Requirement 2.1's subject — has no equivalent
`define*` call, and criterion 5.6 requires the gate to _fail_ on exactly that. The design names
the extension that would close it (Open Question 1) and, until it is accepted, publishes no
field-injection form while still delivering every other part of Requirement 2: the
`useDefineForClassFields` defect is fixed, and the executable test that catches its return is
carried by the preset set (2.3) and by the proof (2.4).

**Approach:** prove first, publish per target, and implement the decorators as a thin metadata
collector that ends in a `defineClass` call — legacy decorator parsing only, no metadata emission.

**Key trade-off:** withholding a preset until a machine has proven its Runtime Target means the
spec can ship with fewer than seven presets and a documented refusal — deliberately, because a
recorded "React Native: unsupported at step `hermes-compile`" is worth more than a preset that
exists and fails on a device. What is given up is the ability to promise decorator authoring
everywhere on the day this merges.

**Research summary:**

- **Discovery is correct on every material fact, re-verified file by file.**
  `packages/tooling/typescript/src/decorators.json` is four lines extending `library.json` and
  setting `experimentalDecorators` and `emitDecoratorMetadata` only; `grep` across the
  repository excluding `node_modules` finds zero `tsconfig.json`, lint config or test config
  referencing `@stackra/typescript-config/decorators`, `@stackra/oxlint-config/decorators` or
  `@stackra/vitest-config/preset-decorators`; no `babel.config.*` and no `metro.config.*` exists
  anywhere; `packages/os/` holds `contracts`, `metadata`, `testing` and nothing else.
- **`useDefineForClassFields` appears in no configuration file in this repository.** A
  repository-wide grep finds it only in prose — ADR-0009's follow-up, the consolidation plan,
  `tasklist.md` and two spec documents. Both baselines (`base.json` and `stackra-base.json`)
  set `target: ES2022`, where the option defaults to `true`. The defect Discovery describes is
  therefore live in every preset, not only in `decorators.json`. **The spike itself remains
  unrun**, and this design does not run it: what a `tsc` probe shows about emitted class fields
  is not what oxc's transform in Vitest 5 or Babel's transform under Metro will show, and those
  are the two that matter.
- **`decorators.json` extends `library.json`, which extends `stackra-base.json` — not
  `base.json`.** The two baselines are not the same file and differ in what they set:
  `stackra-base.json` adds `exactOptionalPropertyTypes: true` and omits `noEmit`, the shared
  `exclude` list and the `noUnused*`/`noImplicit*` family that `base.json` carries (and
  `library.json` re-adds by hand). Every other role preset extends `base.json`. A per-role
  decorator variant that extends its own role preset inherits whichever baseline that role
  already uses, which is what makes criterion 3.2 mechanically checkable; a variant that
  extended a _shared_ decorators file would not.
- **`allowImportingTsExtensions` has been removed from `base.json`** (ADR-0032). Verified
  present nowhere. The presets this design adds change no resolution option, so ADR-0032's rule
  keeps applying to every member that adopts one — which it would not if any variant switched to
  `nodenext`. None does; see Applicable Standards.
- **`emitDecoratorMetadata` is already wired into two other tools, both with zero consumers.**
  `packages/tooling/tsdown/src/index.ts` sets `transform.decorator = { legacy: true,
emitDecoratorMetadata: true }` through rolldown's oxc transform, and
  `packages/tooling/vitest/src/vitest-decorators.ts` sets the identical pair as `oxc.decorator`
  plus a `reflect-metadata` setup file. Both are changed to `legacy: true` alone by this design.
  Because the grep above found no consumer, this is not a breaking change to anything.
- **`@stackra/metadata` already carries its own polyfill.** Every implementation module
  side-effect-imports `reflect-metadata`, and the package declares it as a real dependency
  (`reflect-metadata: catalog:`). Discovery's observation that neither Expo app imports a
  metadata polyfill at its entry point is true and turns out not to matter: the polyfill arrives
  through the import graph the moment `@stackra/metadata` is imported, so no entry-point import
  and no new dependency is needed in `apps/academorix/coach` or `family`.
- **`InvalidMetadataTargetError` is exported and never thrown.** Verified: the only
  constructions in the repository are inside its own test. None of the ten operations validates
  its target, so a bad target reaches `Reflect.*` and raises a raw `TypeError`. This design
  therefore validates targets in the decorators layer before calling metadata, and does not
  rely on a guarantee that does not exist.
- **`updateMetadata` reads inherited metadata and writes own** (`Reflect.getMetadata`, then
  `Reflect.defineMetadata`). For an accumulating list keyed on a class, that silently seeds a
  subclass's list from its parent's. The decorators layer therefore accumulates with
  `getOwnMetadata` + `defineMetadata` and never with `updateMetadata`.
- **Babel already enables legacy decorators for Expo, by default.**
  `babel-preset-expo@57.0.12` (resolved in this workspace as a transitive dependency of
  `expo@57.0.24`) builds `lazyDecoratorsPlugins` from
  `options.presetOptions ?? { legacy: true }` and applies `@babel/plugin-proposal-decorators`
  lazily to any file whose source contains a decorator; under the `hermes-stable` transform
  profile it additionally pushes `@babel/plugin-transform-class-properties` with
  `{ loose: true }`, which is Babel's analogue of `useDefineForClassFields: false`. So the
  default Metro pipeline may already satisfy both of this design's requirements of it. It is
  _may_, not _does_: whether an uninitialised TypeScript field declaration survives
  `@babel/preset-typescript` the same way is an empirical question about these exact versions,
  and answering it requires running a build, which this document may not do.
- **What a Metro proof cannot do here, verified rather than assumed.**
  `babel-plugin-transform-typescript-metadata` is in no catalog and not in the store — and with
  metadata emission dropped, it is not needed. `hermes-compiler@250829098.0.17` _is_ in the
  store and ships `hermesc`, a **compiler** CLI: it can prove Hermes accepts the bundle, not
  that Hermes executes it. No Hermes VM binary, emulator or device exists in this workspace or
  in the GitLab `verify` job. Open Question 3.
- **`fast-check ^4.10.2` is in the `quality` catalog**, added while this document was being
  written. Spec 002's design raised its absence as a blocking Open Question for the
  property-based level; that question is now closed, so the properties below may be generated
  rather than only tabulated. The Decorated Corpus stays specified as a finite grid regardless,
  because the Proof Runner needs a deterministic corpus it can ship to seven toolchains, and a
  randomised one would make two targets disagree for a reason that is not about the target.
- **Pinned versions read from `pnpm-workspace.yaml`:** `typescript ^7.0.2` (default and
  `build`), `reflect-metadata ^0.2.2` (default), `tsdown ^0.23.0` (`build`), `vitest ^5.0.1`,
  `oxlint ^1.85.0`, `oxfmt ^0.70.0` (`quality`), `expo ^57.0.24`, `react-native ~0.86.3`
  (`mobile`), `vite ^8.3.0`, `next ^16.3.6` (`frontend`). Resolved in the store alongside them:
  `metro 0.84.5`, `@babel/core 7.29.7`, `@babel/plugin-proposal-decorators 7.29.7`. A comment
  in the `mobile` catalog claims `react-native ^0.87.1` while the entry two lines above it pins
  `~0.86.3`; the comment is stale and its correction belongs to `dependency-steward`, not to
  this spec.
- **The gate's own shape constrains where the proof can live.**
  `tools/scripts/validate-repository.mjs` is dependency-free by contract ("runs before
  `pnpm install` in CI, so it is dependency-free (node: builtins only) and must not assume
  node_modules exists"), so it can read a committed report but cannot execute a proof.
  `pnpm verify` is a turbo half plus a tail of root scripts, mirrored by the `verify:` and
  `structure:` jobs in `.gitlab-ci.yml`. The tail is where a proof invocation belongs.
- **`STRUCT_SCOPE` is a hard-coded three-member list** — `packages/os/contracts`,
  `packages/os/metadata`, `packages/os/testing`. ADR-0010's enforcement does not reach
  `packages/os/container` today. `doc-standard.mjs`'s `ENFORCED_SCOPES = ["packages/os"]` does,
  so the file-contract and TSDoc rules apply to every file this design adds to the container the
  day it exists.
- **`surface.json` is existing, working prior art for criterion 5.2.** `checkSurfaceManifest`
  compares an Approved Surface List against the root barrel's named re-exports in both
  directions and is currently scoped to `packages/os/contracts` by a single equality test. The
  Equivalence Register this design introduces is the same mechanism pointed at a second question.
- **Prior art for the authoring layer.** NestJS's `@Injectable` + `@Inject` is the surface
  users expect, and it is deliberately copied at the call site and not at the mechanism:
  Nest resolves an undecorated parameter from `design:paramtypes`, which is exactly the
  inference ADR-0009 decision 1 forbids, so here a parameter with no `@Inject` is an error
  (criterion 6.2) rather than a type lookup. `tsyringe`'s `@injectable()` has the same
  metadata dependency. Angular's `@Injectable` + `@Inject` pair is the closest fit, because its
  `StaticProvider` is the direct ancestor of spec 002's `ProviderDefinition` and its decorators
  are explicitly documented as sugar over it — the same relationship this design asserts.

## Applicable Standards

| Standard                                                              | Governs here                                                                                                 | Enforced by                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                  | decision 6 — decorators are sugar, the core requires none; decision 1 — nothing reads `design:paramtypes`    | Properties 13, 14, 15 · `DECOR_FORM_UNREGISTERED`                              |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                    | `./decorators` is its own subpath; the root barrel re-exports only the Definition Surface                    | `STRUCT_SURFACE_DRIFT` once `surface.json` covers the container · Property 12  |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`         | kebab file names, one export per file, Kind Suffix, explicit barrels in `src/decorators/`                    | `STRUCT_*` — **only after `packages/os/container` joins `STRUCT_SCOPE`**, OQ 5 |
| `apps/academorix/docs/src/adr/0011-documentation-and-source-comment-standard.md` | the five-field file contract on every new container file; TSDoc on every export                              | `pnpm validate` → `doc-standard.mjs` (`ENFORCED_SCOPES = ["packages/os"]`)     |
| `apps/academorix/docs/src/adr/0032-import-specifier-style.md`                    | no extension, no `/index` in the subpath's relative imports; every preset stays `moduleResolution: bundler`  | `pnpm imports:check`                                                           |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                       | `src/decorators/__tests__/`, inside the folder tested                                                        | no repository check exists — Property 16's register row, OQ 5                  |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`           | `decorators/` is a subject folder under `src/`, not a layer                                                  | `validate-repository.mjs` `checkSourceLayout`                                  |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                 | the container stays `tier:lib`; the proof harness may not be a `tier:config` member that imports it          | `pnpm turbo boundaries` (CI `verify:` job)                                     |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                         | that the subpath belongs to `container` and not to a new member                                              | review                                                                         |
| `.agents/rules/versions.md`                                           | every transform package the decorator path needs is a catalog reference (criterion 4.5)                      | `pnpm validate` `LITERAL_VERSION` / `CATALOG_*` · Property 11                  |
| `.agents/rules/task-vocabulary.md`                                    | the proof is reached through the seven task names plus a root script, never a bespoke per-member script name | `pnpm validate` `TASK_VOCABULARY` (extras only)                                |
| `packages/tooling/typescript/src/base.json` change policy             | "a compiler-option change is a toolchain change and needs an ADR" — this is criterion 8.3's enforcement hook | `DECOR_BASELINE_DIVERGENCE_UNDECIDED` · Property 19                            |
| `CLAUDE.md`                                                           | `tools/` is not renamed; specs are authored under `.agents/specs/`                                           | review                                                                         |

**Unenforced standards are a finding, not a footnote.** Three rows above name a gap. ADR-0010's
`STRUCT_*` checks stop at a three-member list that excludes the container, so every naming and
barrel rule this design relies on is review-only until that list grows — Open Question 5 names
the one-line change. ADR-0034 has no enforcement anywhere in `tools/`; the Equivalence Register
check partially compensates by requiring each authoring form to name an existing test file at a
path under `__tests__/`, which is a placement check for exactly the files this spec adds and
nothing else. ADR-0007's member list is review-only, which is why Open Question 6 asks for a
placement decision on the proof harness rather than inventing a member.

## Glossary

Inherits every term from `requirements.md` and contradicts none. Where `requirements.md` says
Container Package this document says `@stackra/container`; where it says Definition Surface this
document means the five functions spec 002 specifies, whose vocabulary
(`ProviderDefinition<T> = { structure, implementation }`, the six structural fields,
`InjectionRef<T>`, `assertSerializable`) is used here verbatim.

| Term                   | Definition                                                                                                                                                                                                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decorator Preset Tuple | The realisation of one Decorator Preset: the compilation variant for a Runtime Target, plus the lint variant where that role has one, plus the test-transform or bundler option where that role uses one. Criterion 3.2 is checked per tool, pairing each variant with its role's non-decorator file. |
| Divergence Set         | The closed, named list of compiler options a Decorator Preset Tuple is permitted to set to a value the corresponding role preset does not set. It holds exactly two entries: `experimentalDecorators: true` and `useDefineForClassFields: false`. Anything else is a gate failure.                    |
| Proof Runner           | The executable at `tools/decorator-proof/run.mjs` that performs the Toolchain Proof, writes a result set, and compares it against the committed Proof Report.                                                                                                                                         |
| Proof Step             | One named stage of the Toolchain Proof for one Runtime Target, drawn from a closed set: `typecheck`, `transform`, `bundle`, `engine-accept`, `construct`, `compare`. Criterion 1.4's "step that failed" is one of these names.                                                                        |
| Proof Report           | `tools/decorator-proof/report.json` — the committed record, one entry per Runtime Target. The published human rendering is `apps/academorix/docs/src/standards/decorator-support.mdx`.                                                                                                                           |
| Decorated Corpus       | The fixture set every Runtime Target's proof compiles and runs: a fixed grid of decorated classes paired, one to one, with the `define*` call each is sugar for.                                                                                                                                      |
| Authoring Form         | One exported symbol of `@stackra/container/decorators` that a Package Author writes in source: today `Injectable`, `Inject`, `defineDecorated`.                                                                                                                                                       |
| Equivalence Register   | `packages/os/container/decorators.equivalence.json` — one row per Authoring Form naming its equivalent Definition Surface call, its documentation anchor and its equivalence test file. The authority criteria 5.6, 7.4 and 8.2 are checked against.                                                  |
| Injection Site Record  | The metadata one `@Inject` writes: the stated Token's `InjectionRef`, stored at the decorated parameter's index on the class's own metadata.                                                                                                                                                          |
| Decorator-Free Core    | The invariant that the module graph reachable from `@stackra/container`'s root entry point contains no file under `src/decorators/` and no decorator syntax, so the root compiles with no decorator option enabled.                                                                                   |

## Architecture

Four things change, in three trees. In `tools/`, a **Proof Runner** and its fixture targets are
added and reached by a new root script. In `packages/tooling/`, the single `decorators.json` is
replaced by a per-Runtime-Target family under `src/decorators/`, and the existing oxc-driven
decorator options in the Vitest and tsdown presets drop `emitDecoratorMetadata`. In
`packages/os/container/`, a `src/decorators/` subject folder and a second export subpath are
added. In `tools/scripts/validate-repository.mjs`, a family of `DECOR_*` checks reads the
committed Proof Report and the Equivalence Register and fails the gate on any disagreement.

The placements are forced rather than chosen. The decorators subpath belongs to the container
because ADR-0009 decision 6 names it there and because it calls `defineClass`, which is in that
member — a separate member would invert the dependency and would have to re-export the whole
Definition Surface to be usable. The presets belong to `packages/tooling/typescript` because
that is where every other role preset already is and because their subpaths are declared in one
`exports` map. The Proof Runner belongs to `tools/` rather than to a workspace member because
every member placement available fails a rule it must not fail: `packages/tooling/*` is
`tier:config`, which `turbo.jsonc`'s `boundaries` forbids from depending on `tier:lib`, and the
proof must import the container; `apps/*` means a deployable with a build, a host and a URL;
and `packages/os/*`'s member list is ADR-0007's, not this spec's to extend. Open Question 6
records that this is an architecture-guardian call, not a settled one.

```mermaid
graph TD
    subgraph tools["tools/ — not a workspace member"]
        RUN["Proof Runner<br/>run.mjs"]
        FIX["Decorated Corpus<br/>targets/*"]
        REP[("Proof Report<br/>report.json")]
    end
    subgraph tooling["packages/tooling — tier:config"]
        TSP["typescript-config<br/>src/decorators/&lt;target&gt;.json"]
        OXP["oxlint-config<br/>src/decorators/&lt;role&gt;.json"]
        VIP["vitest-config<br/>preset-decorators"]
        TSD["tsdown-config<br/>library({ decorators })"]
    end
    subgraph container["packages/os/container — tier:lib"]
        ROOT["src/index.ts<br/>Definition Surface"]
        DEC["src/decorators/<br/>Injectable · Inject · defineDecorated"]
        REG[("Equivalence Register<br/>decorators.equivalence.json")]
    end
    MET["@stackra/metadata"]
    GATE["Workspace Quality Gate<br/>pnpm verify"]
    VAL["validate-repository.mjs<br/>DECOR_* checks"]

    DEC -->|"calls defineClass"| ROOT
    DEC -->|"reads and writes"| MET
    ROOT -.->|"never imports"| DEC
    RUN --> FIX
    FIX -->|"imports both surfaces"| DEC
    FIX -->|"compiles under"| TSP
    RUN -->|"writes, then compares"| REP
    GATE --> RUN
    GATE --> VAL
    VAL -->|"reads"| REP
    VAL -->|"reads"| REG
    VAL -->|"reads"| TSP
```

The proof's per-target sequence is where the ordering matters, because criterion 1.4 requires
the failing step to be named and a step only means something if the steps before it passed.

```mermaid
sequenceDiagram
    participant R as Proof Runner
    participant T as Target toolchain
    participant E as Engine
    participant C as Comparator
    R->>T: typecheck the Decorated Corpus under the target's Decorator Preset Tuple
    T-->>R: ok, or fail at step "typecheck"
    R->>T: transform / bundle with the target's own transformer (oxc · rolldown · Babel+Metro)
    T-->>R: artifact, or fail at step "transform" or "bundle"
    R->>E: hand the artifact to the target's engine (node · hermesc · jsdom · worker pool)
    E-->>R: accepted, or fail at step "engine-accept"
    R->>E: construct every class in the Corpus, and read every field injection site
    E-->>R: instances, or fail at step "construct"
    R->>C: for each pair, defineDecorated(Class) vs the twin define* call
    C-->>R: structural deep-equality verdict, plus paramtype readability probe
    R->>R: write the entry; diff against the committed Proof Report; fail the gate on any difference
```

### Dependency direction

- `src/decorators/` imports the container's own `definition/`, `identity/` and `errors/`
  subjects, and `@stackra/metadata`. Nothing in `definition/`, `identity/`, `structure/` or
  `errors/` may import `src/decorators/`, and `src/index.ts` must not re-export it — that
  one-way rule _is_ the Decorator-Free Core, and Property 13 is how it is falsified.
- `@stackra/container` gains a runtime dependency on `@stackra/metadata`, which is `tier:lib`
  and therefore permitted by `turbo.jsonc`'s `boundaries`. `@stackra/metadata` depends on
  `reflect-metadata` already, so the container's dependency closure grows by one published
  package and stays workspace-resolvable.
- The Proof Runner imports the container and the presets. It is not a workspace member, so
  `turbo boundaries` does not see it; the tier rule it would have violated is the reason it is
  not one.
- No preset in `packages/tooling/typescript/src/decorators/` extends another decorators preset.
  Each extends exactly its own role preset, one level, so criterion 3.2's comparison is between
  two files that differ by the Divergence Set and nothing else.

## Components

### Decorator Authoring Layer

**Responsibility:** collect what `@Injectable` and `@Inject` state onto a class, and turn it
into the `ProviderDefinition` that `defineClass` would have produced — constructing no
definition of its own.

**Location:** `packages/os/container/src/decorators/`, published as the `./decorators` subpath.
A subject folder under `src/` is the platform archetype ADR-0036 requires; it is not a layer,
and it is not a second member, because it calls `defineClass` and a member boundary between a
function and its sugar would put a package edge where a single call site belongs.

**Folder structure:**

```
packages/os/container/
├── src/
│   ├── decorators/
│   │   ├── injectable.ts                        Injectable — class decorator factory
│   │   ├── inject.ts                            Inject — parameter decorator factory
│   │   ├── define-decorated.ts                  defineDecorated — the bridge to defineClass
│   │   ├── injectable-options.interface.ts      InjectableOptions
│   │   ├── injectable-metadata-key.ts           INJECTABLE_METADATA_KEY
│   │   ├── injection-sites-metadata-key.ts      INJECTION_SITES_METADATA_KEY
│   │   ├── read-injection-sites.ts              internal: own-metadata read, position-ordered
│   │   ├── assert-metadata-target.ts            internal: the guard metadata does not perform
│   │   ├── errors/
│   │   │   ├── decorator-authoring.error.ts     abstract DecoratorAuthoringError
│   │   │   ├── undecorated-class.error.ts       UndecoratedClassError
│   │   │   ├── unstated-injection-site.error.ts UnstatedInjectionSiteError
│   │   │   ├── duplicate-injection-site.error.ts DuplicateInjectionSiteError
│   │   │   ├── __tests__/
│   │   │   │   └── decorator-authoring.error.test.ts   code prefix and uniqueness
│   │   │   └── index.ts
│   │   ├── __tests__/
│   │   │   ├── injectable.test.ts
│   │   │   ├── inject.test.ts
│   │   │   ├── define-decorated.test.ts
│   │   │   ├── equivalence.test.ts              ← Property 14, the Decorated Corpus
│   │   │   ├── metadata-independence.test.ts    ← Property 15
│   │   │   └── fixtures/
│   │   │       └── corpus.ts                    the paired grid, imported by the proof too
│   │   └── index.ts                             ← the ./decorators barrel
│   └── index.ts                                 ← root barrel; must not name decorators/
├── decorators.equivalence.json                  ← the Equivalence Register
├── tsconfig.decorators.json                     typecheck for src/decorators/__tests__ only
├── vitest.config.ts                             two projects: core (no decorators) + decorators
└── package.json                                 exports "." and "./decorators"
```

`src/decorators/__tests__/fixtures/corpus.ts` is deliberately inside the member and imported by
the Proof Runner rather than duplicated in `tools/`: one Decorated Corpus means the equivalence
the unit tests assert and the equivalence the proof asserts per Runtime Target are the same
claim about the same classes.

**Interface:**

```typescript
/** What `@Injectable` may state. Every field has the same meaning it has in `ClassOptions`. */
export interface InjectableOptions<T = unknown> {
  /** Bind under this Token instead of the class's own name. */
  readonly token?: Token<T>;
  /** Defaults to `Scope.DEFAULT`, exactly as `defineClass` defaults it. */
  readonly scope?: Scope;
  /** Defaults to `false`. Carried through to `structure.durable` unchanged. */
  readonly durable?: boolean;
}

/**
 * Mark a class as describable by `defineDecorated`.
 *
 * Writes `options` to the class's own metadata and returns the class untouched — it wraps
 * nothing, replaces nothing and constructs nothing, so a decorated class behaves identically
 * to an undecorated one everywhere except inside `defineDecorated`.
 *
 * @throws {InvalidMetadataTargetError} When applied to something that is not a class.
 */
export function Injectable<T = unknown>(
  options?: InjectableOptions<T>,
): <C extends Type<T>>(target: C) => void;

/**
 * State the Token a constructor parameter is resolved from.
 *
 * The Token is read from this call and from nowhere else: no compiler-emitted parameter type
 * is consulted, so the descriptor is identical on an engine that carries no run-time type
 * information (ADR-0009 decision 1).
 *
 * @param ref - the Token, class or abstract class this parameter resolves from
 * @throws {DuplicateInjectionSiteError} When a second `@Inject` targets the same parameter index.
 */
export function Inject<T>(ref: InjectionRef<T>): ParameterDecorator;

/**
 * Read a decorated class's metadata and produce the Provider Definition for it.
 *
 * Equivalent, by construction rather than by coincidence, to the `defineClass` call the class's
 * decorators state: this function assembles `ClassOptions` and calls `defineClass`, so every
 * rejection `defineClass` performs and every default it applies happen here unchanged.
 *
 * @param target - a class carrying own `@Injectable` metadata
 * @returns the same frozen `ProviderDefinition<T>` the equivalent `defineClass` call returns
 * @throws {UndecoratedClassError} When `target` carries no own `@Injectable` metadata.
 * @throws {UnstatedInjectionSiteError} When a constructor parameter index below the highest
 * decorated index carries no `@Inject`, naming the class and the position.
 */
export function defineDecorated<T>(target: Type<T>): ProviderDefinition<T>;
```

**Behaviour:**

`@Injectable` and `@Inject` write; `defineDecorated` reads and delegates. Nothing in the layer
constructs a `DefinitionStructure`, which is why Property 14 cannot drift: there is one
assembly site, in `defineClass`, and the decorators reach it through the public call.

Legacy parameter decorators evaluate right-to-left within one constructor, so accumulation is
positional and never a `push`; and it is `getOwnMetadata` + `defineMetadata`, never
`updateMetadata`, because `updateMetadata` reads inherited metadata and would seed a subclass's
site list from its parent's.

```
function Inject(ref):
    return (target, propertyKey, parameterIndex):
        assertMetadataTarget(target)                       # the guard metadata itself does not do
        if propertyKey is not undefined:
            reject — a field injection site has no equivalent define* call (Open Question 1)
        sites = getOwnMetadata(INJECTION_SITES_METADATA_KEY, target) or new sparse list
        if sites[parameterIndex] is present:
            throw DuplicateInjectionSiteError(class = target.name, position = parameterIndex)
        sites[parameterIndex] = ref
        defineMetadata(INJECTION_SITES_METADATA_KEY, sites, target)

function defineDecorated(target):
    assertMetadataTarget(target)
    options = getOwnMetadata(INJECTABLE_METADATA_KEY, target)
    if options is absent:
        throw UndecoratedClassError(class = target.name)
    sites = getOwnMetadata(INJECTION_SITES_METADATA_KEY, target) or empty list
    inject = []
    for i in 0 .. sites.highestIndex:                      # ascending, so the error names the first hole
        if sites[i] is absent:
            throw UnstatedInjectionSiteError(class = target.name, position = i)
        inject.append(sites[i])
    return defineClass(target, { token: options.token, scope: options.scope,
                                 durable: options.durable, inject })
```

Two details are load-bearing. The loop bounds are the recorded sites, not
`target.length`: a constructor with a defaulted or rest parameter reports a `length` that does
not describe its arity, and bounding on it would reject a correct class. And the sites list is
read from **own** metadata only, so a subclass that declares its own constructor must decorate
it; `defineDecorated` on a subclass with no own `@Injectable` raises `UndecoratedClassError`
rather than silently describing the parent's constructor under the subclass's name.

**Usage:**

```typescript
import { Injectable, Inject, defineDecorated } from "@stackra/container/decorators";
import { defineToken, defineClass, Scope } from "@stackra/container";

const DB = defineToken<Database>("Database");
const CLOCK = defineToken<Clock>("Clock");

@Injectable({ scope: Scope.DEFAULT })
export class UserRepo {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}
}

export const userRepoProvider = defineDecorated(UserRepo);

// The Equivalence Register's row for `Injectable` names this call, and
// equivalence.test.ts asserts the two structures are deep-equal:
export const twin = defineClass(UserRepo, { inject: [DB, CLOCK], scope: Scope.DEFAULT });
// twin.structure  ==  userRepoProvider.structure
//   { token: "UserRepo", kind: "class", inject: ["Database", "Clock"],
//     scope: 0, durable: false, aliasOf: null }
```

**Failure modes:** the layer has no I/O and no dependency that can be unavailable. Its one
environmental assumption is that `@stackra/metadata` resolves to a single copy, because metadata
written by one copy's `Reflect` side table is invisible to another's; the member is
`workspace:*`, so pnpm resolves one, and `equivalence.test.ts` would fail loudly rather than
quietly if that stopped being true, because every `inject` list would come back empty.

### Toolchain Proof

**Responsibility:** construct the Decorated Corpus on each Runtime Target, compare every
descriptor against its `define*` twin, and record one auditable entry per target.

**Location:** `tools/decorator-proof/`, invoked by a new root script `decorators:proof` that is
appended to `verify` and to the `structure:` job in `.gitlab-ci.yml` — the same tail that
already runs `validate`, `imports:check` and `spec:lint`. It is not a workspace member; see
Architecture for why, and Open Question 6 for who owns that call.

**Folder structure:**

```
tools/decorator-proof/
├── run.mjs                        the Proof Runner; `node tools/decorator-proof/run.mjs`
├── report.json                    ← the committed Proof Report; `--write` regenerates it
├── report.schema.json             the entry shape every check reads
├── compare.mjs                    pure: two ProviderDefinitions → a structural verdict
├── steps/
│   ├── typecheck.mjs              tsc --noEmit against the target's Decorator Preset Tuple
│   ├── transform.mjs              oxc (vitest/rolldown) or Babel (babel-preset-expo)
│   ├── bundle.mjs                 tsdown · vite build · next build · expo export
│   ├── engine-accept.mjs          node --check · hermesc · worker syntax load
│   └── construct.mjs              run the artifact, build every Corpus class, read every site
├── targets/
│   ├── node/ encore/ worker/ vite/ next/ native/ test-runner/
│   │   └── tsconfig.json          extends the target's decorators preset; includes the Corpus
└── __tests__/
    └── compare.test.mjs           ← `pnpm test:tools` picks this up
```

**Interface:**

```typescript
/** One Proof Step, in the order the runner performs them. */
export type ProofStep =
  "typecheck" | "transform" | "bundle" | "engine-accept" | "construct" | "compare";

/** One Runtime Target's recorded result. Every field is required; a blank fails the gate. */
export interface ProofEntry {
  /** The Runtime Target, spelled as the Glossary spells it. */
  readonly target: "node" | "encore" | "worker" | "vite" | "next" | "native" | "test-runner";
  /** Whether the Decorated Corpus constructed and compared equal on this target (1.2). */
  readonly supported: boolean;
  /** The step that failed, or `null` when `supported` is true (1.4). */
  readonly failedStep: ProofStep | null;
  /** Whether every decorated class produced a structurally equal ProviderDefinition (1.2). */
  readonly descriptorsEqual: boolean;
  /** Whether compiler-emitted parameter types were readable at run time (1.3). Recorded, never relied on. */
  readonly paramTypesReadable: boolean;
  /** Whether every Property Injection site read back its dependency rather than `undefined` (2.4). */
  readonly propertyInjectionReadable: boolean | "not-published";
  /** The engine the construct step actually ran on, so a verdict cannot overclaim (OQ 3). */
  readonly engine: "node" | "hermesc-accept-only" | "jsdom" | "workerd";
  /** Wall-clock milliseconds for this target, against criterion 8.4's 10-minute bound. */
  readonly durationMs: number;
  /** The toolchain versions the entry was produced against, read from the lockfile. */
  readonly versions: Readonly<Record<string, string>>;
}

/**
 * Compare a decorated class's definition with its Definition Surface twin.
 *
 * @returns `{ equal: true }`, or the first differing structural field and both values — the
 * field name is what a reader acts on, so the verdict names it rather than dumping both objects.
 */
export function compare(
  fromDecorator: ProviderDefinition,
  fromDefine: ProviderDefinition,
):
  { equal: true } | { equal: false; field: keyof DefinitionStructure; got: unknown; want: unknown };
```

**Behaviour:** the runner walks targets in the order of `report.json`, runs the steps in the
sequence the Architecture diagram fixes, stops that target at the first failing step and records
its name, then continues to the next target — a failure is a recorded fact, not an abort, which
is what makes the report complete even on a bad day. After every target it diffs the produced
set against the committed report and exits non-zero naming each target that differs.

Per-target step mapping, with what is genuinely known and what is not:

| Runtime Target | transform             | engine-accept     | construct                | Known today                                                                        |
| -------------- | --------------------- | ----------------- | ------------------------ | ---------------------------------------------------------------------------------- |
| `node`         | tsdown / rolldown oxc | `node --check`    | `node`                   | oxc's `transform.decorator.legacy` is already wired in `tsdown-config`; unproven   |
| `test-runner`  | Vitest 5 oxc          | n/a               | `vitest run`             | `oxc.decorator.legacy` already wired in `preset-decorators`; unproven              |
| `encore`       | tsdown / rolldown oxc | `node --check`    | `node`                   | same transform as `node`; differs only in compiler options                         |
| `worker`       | tsdown / rolldown oxc | syntax load       | `node` (no workerd here) | no `workerd` in this workspace — engine recorded as `node`, OQ 3                   |
| `vite`         | Vite 8 oxc            | n/a               | `jsdom`                  | `jsdom ^30.1.1` is in the `frontend` catalog                                       |
| `next`         | Next 16 SWC           | n/a               | `node`                   | Next does **not** use oxc; its own transform is a third implementation             |
| `native`       | `babel-preset-expo`   | `hermesc` compile | `node`                   | preset already enables legacy decorators by default; no Hermes VM to execute, OQ 3 |

`next` is called out because it is the one target whose transform is neither tsc nor oxc nor
Babel: Next 16 compiles with SWC, whose legacy-decorator and class-field behaviour is a fourth
independent implementation of the same two options. It gets its own entry for that reason, not
because the browser differs from Vite's.

**Failure modes:** a target whose toolchain cannot be resolved at all records
`failedStep: "transform"` with the resolution error, rather than being omitted — an absent entry
means "not yet proven" (criterion 1.5 withholds the preset) and must never be producible by a
tooling accident.

### Decorator Preset Family

**Responsibility:** give each proven Runtime Target a compilation preset that differs from that
target's non-decorator preset by the Divergence Set and by nothing else.

**Location:** `packages/tooling/typescript/src/decorators/`, with the lint half at
`packages/tooling/oxlint/src/decorators/`.

**Folder structure:**

```
packages/tooling/typescript/
├── src/
│   ├── decorators/
│   │   ├── library.json        extends ../library.json      → Runtime Target: test runner
│   │   ├── node.json           extends ../node.json
│   │   ├── encore.json         extends ../encore.json
│   │   ├── worker.json         extends ../worker.json
│   │   ├── react.json          extends ../react.json
│   │   ├── vite.json           extends ../vite.json
│   │   ├── next.json           extends ../next.json
│   │   └── native.json         extends ../native.json
│   └── decorators.json         ← DELETED: a preset for a target with no Proof Report entry
└── package.json                exports "./decorators/<role>"; "./decorators" removed
```

Each file is its role preset plus the Divergence Set, and a file-contract header that states the
Runtime Target and the Proof Report entry behind it — criteria 7.1 and 7.2 are a property of the
file, so that a reader checking an adoption never has to correlate two documents:

```jsonc
// Figentra file contract:
// Purpose: Node 24 libraries that author dependency injection with decorator syntax.
// Runtime Target: node
// Proof Report entry: tools/decorator-proof/report.json#node
// Owner: release-operations · Secrets: forbidden
// Change policy: the two options below are the Divergence Set. Adding a third is a
//                toolchain change and needs an ADR (base.json's change policy, criterion 8.3).
{
  "display": "@stackra/typescript-config — node + decorators",
  "extends": "../node.json",
  "compilerOptions": {
    "experimentalDecorators": true,
    "useDefineForClassFields": false,
  },
}
```

`emitDecoratorMetadata` is absent from every one of them, and that absence is the design. Its
presence would force `verbatimModuleSyntax: false` on seven presets whose roles set it `true`,
which is precisely the override criterion 3.2 forbids; it would put a Babel plugin in the Metro
path; and it would make criterion 6.3 a test rather than a tautology.

The corresponding lint variants drop the `consistent-type-imports` relaxation the current
`packages/tooling/oxlint/src/decorators.json` carries, because that relaxation exists only to
stop a type-only import being erased out from under `emitDecoratorMetadata`. What remains is
`new-cap` with `capIsNew: false`, which a capitalised decorator call genuinely needs.

**Behaviour:** none — these are data. Their correctness is Property 7's and is checked by
resolving both files' `extends` chains and comparing the resulting option maps.

**Failure modes:** a role preset that changes without its decorator variant changing is the one
failure that matters, and it is exactly what `DECOR_PRESET_DIVERGES` detects.

### Decorator Gate Checks

**Responsibility:** make every "THE Workspace Quality Gate SHALL fail" criterion a diagnostic
code rather than a review obligation.

**Location:** `tools/scripts/validate-repository.mjs`, alongside the existing `STRUCT_*` family,
with pure helpers unit-tested from `tools/scripts/validate-repository.test.mjs` (`pnpm test:tools`).
The file is dependency-free by contract and must not assume `node_modules` exists, so every
check here reads committed JSON and source text and executes nothing.

**Interface:**

```typescript
/** Members whose tsconfig `extends` names a `@stackra/typescript-config/decorators/*` subpath. */
export function decoratorAdopters(memberPaths: readonly string[]): ReadonlySet<string>;

/** True when a source text contains a decorator applied to a class or a constructor parameter. */
export function containsLegacyDecoratorSyntax(src: string): boolean;

/** The resolved compilerOptions of a preset, following `extends` within this package. */
export function resolvePreset(presetPath: string): Readonly<Record<string, unknown>>;

/** The options a decorator variant sets that its role preset does not, or sets differently. */
export function divergence(
  variant: Readonly<Record<string, unknown>>,
  role: Readonly<Record<string, unknown>>,
): readonly string[];
```

| Code                                  | Criterion     | Fails when                                                                                                                   |
| ------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `DECOR_PRESET_UNPROVEN`               | 1.5, 3.1, 7.3 | a published preset's target has no `supported: true` entry, or a supported target has no published preset                    |
| `DECOR_PRESET_DIVERGES`               | 3.2, 3.3      | `divergence(variant, role)` is not exactly the Divergence Set, naming the preset and each offending option                   |
| `DECOR_BASELINE_DIVERGENCE_UNDECIDED` | 8.3           | a Divergence Set entry has no accepted ADR reference in the preset family's `README.md` ADR table                            |
| `DECOR_SYNTAX_WITHOUT_PRESET`         | 3.5           | a member not in `decoratorAdopters` has a source file for which `containsLegacyDecoratorSyntax` is true, naming the file     |
| `DECOR_IMPORT_WITHOUT_PRESET`         | 5.4           | a member not in `decoratorAdopters` imports `@stackra/container/decorators`, naming the member and the preset its role needs |
| `DECOR_FORM_UNREGISTERED`             | 5.6, 7.4, 8.2 | `src/decorators/index.ts`'s named re-exports and the Equivalence Register's rows are not the same set, naming each odd one   |
| `DECOR_REGISTER_UNBACKED`             | 7.4, 8.2      | a register row names a documentation anchor or a test file that does not exist                                               |
| `DECOR_REPORT_INCOMPLETE`             | 1.2, 1.3      | a report entry is missing a required field, or a Glossary Runtime Target has no entry at all                                 |
| `DECOR_NATIVE_DOC_MISSING`            | 4.4           | the report records `native` unsupported and `decorator-support.mdx` does not state the Definition Surface as its path        |

**Behaviour:** `containsLegacyDecoratorSyntax` is a text scan, the same trade-off `scanExports`
and `import-style.mjs` already make in this repository, and it is written to over-report rather
than to miss: an anchored `@Identifier` before `class`, before an `export class`, or inside a
constructor parameter list. A false positive is loud and gets an exemption; a silent miss is a
gate reporting clean on the violation it exists for.

**Failure modes:** the Proof Report being absent is itself a failure (`DECOR_REPORT_INCOMPLETE`),
not a skip — a check that no-ops when its input is missing is a check that disappears the first
time someone deletes the input.

## Data Model

Nothing is persisted to a database; this spec adds no schema and no migration. The two
durable records are committed JSON files, and the third "entity" is the metadata a decorator
writes, which lives in `reflect-metadata`'s side table for the life of the process.

```mermaid
erDiagram
    PROOF_REPORT ||--|{ PROOF_ENTRY : "one per Runtime Target"
    PROOF_ENTRY ||--o| PROOF_STEP : "names the step that failed"
    DECORATOR_PRESET }o--|| PROOF_ENTRY : "cites as its evidence"
    EQUIVALENCE_REGISTER ||--|{ REGISTER_ROW : "one per Authoring Form"
    REGISTER_ROW ||--|| DEFINE_CALL : "is sugar for"
    DECORATED_CLASS ||--|{ INJECTION_SITE_RECORD : "one per constructor parameter"
    PROOF_ENTRY {
        string target PK
        boolean supported
        string failedStep
        boolean descriptorsEqual
        boolean paramTypesReadable
        string engine
        int durationMs
    }
    REGISTER_ROW {
        string form PK
        string equivalent
        string documentation
        string test
    }
    INJECTION_SITE_RECORD {
        int position PK
        string tokenIdentity
    }
```

| Field                                  | Type               | Nullable | Meaning                                                                                                                 | Mutable after write                                        |
| -------------------------------------- | ------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `ProofEntry.target`                    | enum of seven      | no       | The Runtime Target, spelled as `requirements.md`'s Glossary spells it                                                   | no — it is the entry's identity                            |
| `ProofEntry.supported`                 | boolean            | no       | Whether the Corpus constructed and compared equal on this target                                                        | yes — only by re-running the proof, never by hand          |
| `ProofEntry.failedStep`                | ProofStep \| null  | no       | Which stage stopped, for an unsupported target                                                                          | yes, with `supported`                                      |
| `ProofEntry.descriptorsEqual`          | boolean            | no       | Criterion 1.2's verdict, recorded separately from `supported` so a construct that works but compares unequal is visible | yes, with `supported`                                      |
| `ProofEntry.paramTypesReadable`        | boolean            | no       | Criterion 1.3's verdict. Diagnostic only — no published behaviour depends on it                                         | yes, with `supported`                                      |
| `ProofEntry.propertyInjectionReadable` | boolean \| literal | no       | Criterion 2.4's verdict, or `"not-published"` while Open Question 1 is open                                             | yes, with `supported`                                      |
| `ProofEntry.engine`                    | enum               | no       | Which engine the construct step actually ran on, so a verdict cannot overclaim                                          | yes, with `supported`                                      |
| `ProofEntry.versions`                  | map string→string  | no       | The toolchain versions the verdict was produced against                                                                 | yes — a version change is what should invalidate a verdict |
| `RegisterRow.form`                     | string             | no       | An Authoring Form's exported symbol name                                                                                | no — it is the row's identity                              |
| `RegisterRow.equivalent`               | string             | no       | The Definition Surface call the form is sugar for                                                                       | no — changing it is a behaviour change, not an edit        |
| `RegisterRow.documentation`            | string             | no       | Path and anchor where the equivalence is documented (criterion 7.4)                                                     | yes                                                        |
| `RegisterRow.test`                     | string             | no       | Path of the executable equivalence test (criterion 8.2)                                                                 | yes                                                        |
| `InjectionSiteRecord.position`         | int                | no       | Zero-based constructor parameter index, matching `structure.inject`'s ordering                                          | no — it is the site's identity                             |
| `InjectionSiteRecord.tokenIdentity`    | `InjectionRef`     | no       | The ref stated at the site; resolved to a string by spec 002's `resolveTokenIdentity`                                   | no — a second `@Inject` on the same index is rejected      |

### Migrations

No database schema changes. The migration that exists is a configuration one, and its order
matters because one step forbids the state the previous step leaves behind:

1. **Delete `packages/tooling/typescript/src/decorators.json` and its `./decorators` export.**
   It is a published Decorator Preset for a Runtime Target with no Proof Report entry, which
   criterion 1.5 forbids. It has zero consumers (verified by grep), so removal breaks nothing.
2. **Land the Proof Runner with an empty report and the gate checks in warn-free form.** With no
   entries and no presets, `DECOR_PRESET_UNPROVEN` passes vacuously in both directions.
3. **Run the proof, commit `report.json`.** This is the first time anyone learns which targets
   work. Steps 4 and 5 are scoped by its content, not by this document.
4. **Publish one Decorator Preset Tuple per target the report records supported**, each with its
   evidence header. `DECOR_PRESET_UNPROVEN` now has teeth in the other direction.
5. **Land `src/decorators/`, the `./decorators` export and the Equivalence Register**, and flip
   the Vitest and tsdown presets to `legacy: true` with no metadata emission.

Any prefix of that sequence leaves a consistent repository: after 1 there is no decorator
support and nothing claims there is; after 2 the gate is honest about an empty report; after 3
the facts exist and nothing has been published on them; after 4 presets exist and the subpath
does not, which is a member that can compile decorator syntax against its own local decorators
and no published ones. The one ordering that must not be inverted is 5 before 4 — an importable
`./decorators` with no preset to compile it against is the "looks supported, fails at run time"
state this whole spec exists to remove.

## Correctness Properties

Property 1: Proof coverage is total over the Runtime Target set

For every Runtime Target named in the `requirements.md` Glossary — node, encore, worker, vite,
next, native and the test runner — the Proof Report holds exactly one entry, that entry was
produced by an execution that attempted to construct a class authored with Legacy Decorator
Syntax and a constructor-parameter Injection Site, and every field of the entry is present and
non-blank, including the descriptor-equality verdict and the paramtype-readability verdict.

**Validates: Requirements 1.1, 1.2, 1.3**

Property 2: An unsupported target names the step that stopped it

For every Runtime Target on which the Toolchain Proof fails to construct the decorated class,
the entry records `supported: false` and a `failedStep` drawn from the closed Proof Step set,
and that step is the first step in the fixed sequence that did not complete — never a later one
and never `null`.

**Validates: Requirements 1.4**

Property 3: The published preset set is exactly the supported set

For every Runtime Target, a Decorator Preset is published for that target if and only if the
Proof Report records an entry for it with `supported: true`; a target with no entry and a target
recorded unsupported both have no published preset, and a published preset naming a target the
report does not record as supported fails the Workspace Quality Gate naming the preset and the
target.

**Validates: Requirements 1.5, 3.1, 7.3**

Property 4: The recorded report and the executed proof never disagree

For every run of the Workspace Quality Gate, the Toolchain Proof executes for every Runtime
Target the Proof Report holds an entry for, and for every target whose produced result differs
in any recorded field from the committed entry, the gate fails naming that target.

**Validates: Requirements 1.6, 1.7**

Property 5: A field injection site reads back its dependency

For every Runtime Target recorded supported, and for every class in the Decorated Corpus that
declares an Injection Site on a field, reading that field on a constructed instance yields the
injected dependency and never `undefined`; and the same assertion exists as an executable test
inside the Toolchain Preset Set, failing when the value reads as `undefined`.

**Validates: Requirements 2.1, 2.3, 2.4**

Property 6: Every rejection names the class and the exact injection site

For every decorated class carrying a defective Injection Site — one stating no Token, or one
stating a Token no provider registers — the class is rejected with an error whose carried fields
name the class and identify the site by its constructor position or its field name, and the
rejection happens for every such class rather than for some.

**Validates: Requirements 2.2, 6.2**

Property 7: A Decorator Preset differs from its role preset by the Divergence Set alone

For every published Decorator Preset and every tool in its Decorator Preset Tuple, the resolved
option map of the decorator variant contains every key the corresponding non-decorator preset
for the same Runtime Target sets, with an equal value, and contains no additional key outside
the Divergence Set; any omission or extra option fails the Workspace Quality Gate naming the
preset and the option.

**Validates: Requirements 3.2, 3.3**

Property 8: A member that does not opt in is unchanged

For every workspace member that applies no Decorator Preset, its resolved compilation options
enable no legacy decorator option, so Standard Decorator Syntax remains available to it; and the
Repository Baseline Preset states no decorator option at all, so a member that uses dependency
injection and a member that does not inherit the identical decorator parsing flavour from it.

**Validates: Requirements 3.4, 3.6**

Property 9: Adoption is disclosed wherever it is used

For every workspace member, the member contains Legacy Decorator Syntax or imports the Decorator
Authoring Layer if and only if it applies the Decorator Preset for its Runtime Target; where
that equivalence fails the Workspace Quality Gate fails, naming the file that contains the
syntax or the member and the Decorator Preset its Runtime Target requires.

**Validates: Requirements 3.5, 5.4**

Property 10: The React Native path resolves to exactly one of two recorded outcomes

For every Expo App that opts into decorator authoring, exactly one of the following holds and it
is recorded: the Metro Bundler, with the published bundler transform configuration applied,
produces a bundle in which a class authored with the Decorator Authoring Layer constructs; or
the Proof Report records React Native as unsupported together with the failing step, and while
it does, the Toolchain Preset Set's published documentation states the Definition Surface as the
authoring path for an Expo App. Neither-and-neither is a gate failure.

**Validates: Requirements 4.1, 4.3, 4.4**

Property 11: Every transform package version comes from the Catalog

For every third-party package the decorator path requires in any member manifest, the version
specifier is a Catalog reference rather than a literal range.

**Validates: Requirements 4.5**

Property 12: The root entry point is exactly the Definition Surface

For every symbol the Container Package's root barrel re-exports, that symbol is a member of the
Definition Surface, and for every member of the Definition Surface, the root barrel re-exports
it; no symbol of the Decorator Authoring Layer is in either set.

**Validates: Requirements 5.2**

Property 13: The core is decorator-free

For every build and every typecheck of the Container Package performed with only its root entry
point in the import graph, the operation succeeds under the Repository Baseline Preset with no
decorator syntax option enabled, and the resulting module graph contains no file under
`src/decorators/`.

**Validates: Requirements 5.3**

Property 14: A decorated class and its Definition Surface twin produce the same definition

For every class in the Decorated Corpus, the `ProviderDefinition` that `defineDecorated` returns
and the one the equivalent Definition Surface call returns have deep-equal Structural Halves —
`token`, `kind`, `inject` element-for-element and in order, `scope`, `durable` and `aliasOf` —
and identical class references in their Implementation Halves; in particular the Token identity
string recorded for the decorated class equals the one recorded for the equivalent provider.

**Validates: Requirements 5.5, 6.4**

Property 15: Dependencies come from stated Tokens and from nothing else

For every decorated class and every constructor parameter of it, the entry `defineDecorated`
places in the Injection List is derived from the Token stated at that parameter's Injection Site;
and for every class in the Decorated Corpus, the `ProviderDefinition` produced when
compiler-emitted parameter type information is present is deep-equal to the one produced when it
is absent.

**Validates: Requirements 6.1, 6.3**

Property 16: The Equivalence Register covers every published Authoring Form

For every Authoring Form the Decorator Authoring Layer publishes, the Equivalence Register holds
exactly one row naming its equivalent Definition Surface call, an existing documentation anchor
that states that equivalence, and an existing executable equivalence test that compares the two
Provider Descriptors; a published form with no row, and a row for no published form, both fail
the Workspace Quality Gate naming the form.

**Validates: Requirements 5.6, 7.4, 8.2**

Property 17: Every published preset states its target and its evidence

For every published Decorator Preset, the preset file states the Runtime Target it applies to
and the Proof Report entry that established support for that Runtime Target, and that entry
exists.

**Validates: Requirements 7.1, 7.2**

Property 18: A member that adopts a preset passes the gate

For every workspace member that applies a Decorator Preset, every task the Workspace Quality
Gate runs over that member — lint, format-check, type-check, test, build and validation —
reports success.

**Validates: Requirements 8.1**

Property 19: A baseline divergence carries an accepted decision

For every compiler option a Decorator Preset sets to a value that differs from the value the
Repository Baseline Preset sets, the Toolchain Preset Set carries a reference to an accepted
architecture decision record for that option, and the reference exists before the change merges.

**Validates: Requirements 8.3**

Property 20: The proof stays inside its per-target budget

For every Runtime Target the Toolchain Proof is configured for, the wall-clock duration recorded
for that target on a single continuous-integration runner is at most 10 minutes.

**Validates: Requirements 8.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                           |
| ----------- | --------- | -------------- | ---------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                           |
| 1           | 1.2       | Universal      | Property 1                                           |
| 1           | 1.3       | Universal      | Property 1                                           |
| 1           | 1.4       | Universal      | Property 2                                           |
| 1           | 1.5       | Universal      | Property 3                                           |
| 1           | 1.6       | Universal      | Property 4                                           |
| 1           | 1.7       | Universal      | Property 4                                           |
| 2           | 2.1       | Universal      | Property 5                                           |
| 2           | 2.2       | Universal      | Property 6                                           |
| 2           | 2.3       | Universal      | Property 5                                           |
| 2           | 2.4       | Universal      | Property 5                                           |
| 3           | 3.1       | Universal      | Property 3                                           |
| 3           | 3.2       | Universal      | Property 7                                           |
| 3           | 3.3       | Universal      | Property 7                                           |
| 3           | 3.4       | Universal      | Property 8                                           |
| 3           | 3.5       | Universal      | Property 9                                           |
| 3           | 3.6       | Universal      | Property 8                                           |
| 4           | 4.1       | Universal      | Property 10                                          |
| 4           | 4.2       | Example        | Testing Strategy, case `published-metro-config`      |
| 4           | 4.3       | Universal      | Property 10                                          |
| 4           | 4.4       | Universal      | Property 10                                          |
| 4           | 4.5       | Universal      | Property 11                                          |
| 5           | 5.1       | Example        | Testing Strategy, case `decorators-subpath-distinct` |
| 5           | 5.2       | Universal      | Property 12                                          |
| 5           | 5.3       | Universal      | Property 13                                          |
| 5           | 5.4       | Universal      | Property 9                                           |
| 5           | 5.5       | Universal      | Property 14                                          |
| 5           | 5.6       | Universal      | Property 16                                          |
| 6           | 6.1       | Universal      | Property 15                                          |
| 6           | 6.2       | Universal      | Property 6                                           |
| 6           | 6.3       | Universal      | Property 15                                          |
| 6           | 6.4       | Universal      | Property 14                                          |
| 7           | 7.1       | Universal      | Property 17                                          |
| 7           | 7.2       | Universal      | Property 17                                          |
| 7           | 7.3       | Universal      | Property 3                                           |
| 7           | 7.4       | Universal      | Property 16                                          |
| 8           | 8.1       | Universal      | Property 18                                          |
| 8           | 8.2       | Universal      | Property 16                                          |
| 8           | 8.3       | Universal      | Property 19                                          |
| 8           | 8.4       | Universal      | Property 20                                          |

## Error Handling

Two distinct audiences fail here and they are kept apart. A **Package Author** writing a
decorated class gets a thrown error carrying a stable code and the offending element; a
**Reviewer** or CI gets a diagnostic code from the Workspace Quality Gate. Nothing in the
decorators layer logs, retries or degrades — every failure is immediate, total and identifying,
matching spec 002's Property 13 for the Definition Surface.

### Error hierarchy

```mermaid
graph TD
    E["Error"] --> DE["DefinitionError<br/>code: STACKRA_CONTAINER_*<br/>(spec 002)"]
    DE --> DAE["DecoratorAuthoringError<br/>code: STACKRA_CONTAINER_DECORATOR_*"]
    DAE --> A["UndecoratedClassError<br/>carries: className"]
    DAE --> B["UnstatedInjectionSiteError<br/>carries: className, position"]
    DAE --> C["DuplicateInjectionSiteError<br/>carries: className, position"]
    E --> IMT["InvalidMetadataTargetError<br/>@stackra/metadata — declared, never thrown by it"]
```

```typescript
/**
 * Base for every rejection the Decorator Authoring Layer raises.
 *
 * Extends spec 002's `DefinitionError` rather than `Error` so a caller that already branches on
 * `STACKRA_CONTAINER_*` catches decorator defects with the same handler; the narrower prefix
 * lets it distinguish them when it wants to.
 */
export abstract class DecoratorAuthoringError extends DefinitionError {
  abstract override readonly code: `STACKRA_CONTAINER_DECORATOR_${string}`;
  /** The decorated class's `name`, so the message and the carried field cannot disagree. */
  readonly className: string;
}
```

| Failure                                                         | Detection                                                            | Response                                                     | Caller sees                                                       | Retryable          |
| --------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------- | ------------------ |
| A constructor parameter states no Token                         | ascending scan of recorded sites in `defineDecorated`                | reject before `defineClass` is called                        | `UnstatedInjectionSiteError` — class name, lowest defective index | No                 |
| Two `@Inject` on one parameter                                  | the index is already occupied when the second decorator runs         | reject at decoration time, before the class is usable        | `DuplicateInjectionSiteError` — class name, index                 | No                 |
| `defineDecorated` on a class with no own `@Injectable`          | own-metadata read returns `undefined`                                | reject; never fall back to inherited metadata                | `UndecoratedClassError` — class name                              | No                 |
| A decorator applied to something that is not a class            | `assertMetadataTarget` in the layer, because metadata does not check | reject before any `Reflect.*` call                           | `InvalidMetadataTargetError` — the received value's `typeof`      | No                 |
| An Injection Site's Token no provider registers                 | resolution time, spec 003's resolver — not this layer                | reject construction, naming class and site                   | spec 003's resolution error, carrying class and site (see OQ 2)   | No                 |
| A defect the Definition Surface already rejects (scope, ref, …) | inside `defineClass`, unchanged                                      | spec 002's Defect Catalogue applies verbatim                 | the spec 002 error, from the same call site as the `define*` path | No                 |
| A published preset with no supporting Proof Report entry        | `validate-repository.mjs`                                            | fail the gate                                                | `DECOR_PRESET_UNPROVEN`, naming preset and target                 | No                 |
| A decorator variant that drifted from its role preset           | `divergence()` over both resolved option maps                        | fail the gate                                                | `DECOR_PRESET_DIVERGES`, naming preset and each option            | No                 |
| Decorator syntax or a decorators import with no preset applied  | text scan cross-checked against tsconfig `extends`                   | fail the gate                                                | `DECOR_SYNTAX_WITHOUT_PRESET` / `DECOR_IMPORT_WITHOUT_PRESET`     | No                 |
| An Authoring Form with no Equivalence Register row              | set comparison of barrel re-exports against register rows            | fail the gate                                                | `DECOR_FORM_UNREGISTERED`, naming the form                        | No                 |
| A proof result differing from the committed entry               | the Proof Runner's own diff, after every target has run              | fail the gate; never rewrite the report implicitly           | non-zero exit naming each differing target and field              | No                 |
| A target's toolchain cannot be resolved                         | the step throws                                                      | record `failedStep: "transform"` and continue to next target | a recorded unsupported entry, not a missing one                   | Yes, by re-running |

**Partial-failure ordering:** the Proof Runner's only side effect is a file write, and it writes
once, at the end, and only under `--write`. A run interrupted at any point leaves the committed
report untouched, which is the reconcilable state: the gate then compares the next run against
the same baseline it compared the last one against. The runner never rewrites the report as a
side effect of a normal gate run — a check that silently updates its own expectation is not a
check. The configuration migration's ordering is in **Migrations** above, and its invariant is
that no prefix leaves an importable `./decorators` without a preset published for the importing
member's Runtime Target.

## Testing Strategy

Four levels, each answering a different question. **Unit** tests cover one function against one
case. **Property-based** tests cover the invariants above over the Decorated Corpus. **Gate**
tests (`pnpm test:tools`, `node --test`) cover the pure helpers behind each `DECOR_*` code, in
the same file as the existing `validate-repository.test.mjs` cases — the repository already
learned, in `listedSymbols`, that an unreviewed extraction helper can report a correct artifact
as thirty-five violations. **Proof** runs are the Toolchain Proof itself, one per Runtime Target,
and their assertions are the report's fields.

The Decorated Corpus is the generator domain for most properties, so it is specified rather than
left to a test author. `fast-check ^4.10.2` (`catalog:quality`) generates the in-member property
runs; the Proof Runner ships the fixed grid instead, because seven toolchains must be handed the
same classes or a disagreement between two targets stops being evidence about the targets. The
grid is the cross product of {0, 1, 2, 4} constructor parameters × {`Token`,
named class, abstract class} as the stated ref at each position × {`Scope.DEFAULT`,
`Scope.TRANSIENT`, `Scope.REQUEST`} × {own-name token, explicit `token` override} × {`durable`
omitted, `durable: true`}, each paired with the literal `define*` call it is sugar for. It lives
at `src/decorators/__tests__/fixtures/corpus.ts` and is imported by both the member's tests and
the Proof Runner, so the two cannot drift.

### Property-based tests

| Property    | Generator / domain                                                                                 | Assertion                                                                                              |
| ----------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Property 1  | the seven Glossary Runtime Targets                                                                 | `report.json` has one entry per target, every field present and non-blank                              |
| Property 2  | each target × an injected failure at each Proof Step                                               | `failedStep` equals the injected step; no later step's artifacts exist                                 |
| Property 3  | the cross product of {entry absent, unsupported, supported} × {preset absent, present}             | the gate passes on exactly the two agreeing combinations and fails naming preset and target otherwise  |
| Property 4  | each target × a mutation of one report field                                                       | the runner exits non-zero naming that target and that field                                            |
| Property 5  | the Corpus's field-injection classes × each supported target (once OQ 1 resolves)                  | every declared site reads back its dependency; a preset without `useDefineForClassFields: false` fails |
| Property 6  | the Corpus × one injected site defect per case (no Token; unregistered Token)                      | the catalogued error class and `code`; `className` and position identify the defect                    |
| Property 7  | each published variant × its role preset, both `extends` chains resolved                           | `divergence()` equals the Divergence Set exactly                                                       |
| Property 8  | every workspace member not in `decoratorAdopters`                                                  | its resolved options enable no legacy decorator option; `base.json` and `stackra-base.json` name none  |
| Property 9  | every member × {contains syntax, imports the subpath, neither} × {applies preset, does not}        | the gate passes iff the two sides agree, and names the file or the preset otherwise                    |
| Property 10 | the `native` entry × the published Metro configuration                                             | exactly one of the two recorded outcomes holds, and the documentation matches the one that does        |
| Property 11 | every member manifest × every transform package the decorator path names                           | the specifier is `catalog:*` — the existing `LITERAL_VERSION` check, over the new dependencies         |
| Property 12 | the container's root barrel × `surface.json`                                                       | set equality both directions; no `decorators/` symbol in either                                        |
| Property 13 | a build and a typecheck of the container under the baseline, with only the root entry in the graph | both succeed with no decorator option; the emitted graph names no file under `src/decorators/`         |
| Property 14 | the whole Decorated Corpus                                                                         | structural deep equality field by field, `inject` position by position; identical class reference      |
| Property 15 | the Corpus × {`emitDecoratorMetadata` on, off} at transform time                                   | the two `ProviderDefinition`s are deep-equal; no code path reads `design:paramtypes`                   |
| Property 16 | the `./decorators` barrel's named re-exports × the Equivalence Register's rows                     | set equality; each row's documentation anchor and test file exist and name the form                    |
| Property 17 | every published preset file                                                                        | its header states a Runtime Target and a report entry that exists                                      |
| Property 18 | every member in `decoratorAdopters` × the six gate tasks                                           | each task exits zero                                                                                   |
| Property 19 | the Divergence Set × the baseline's option map                                                     | each divergent option has an accepted ADR reference recorded in the preset family's README table       |
| Property 20 | each configured target's recorded `durationMs`                                                     | at most 600000                                                                                         |

### Example-level test cases

| Case                          | Derived from    | Setup                                                                                            | Expected                                                                                                                                                                              |
| ----------------------------- | --------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `published-metro-config`      | Requirement 4.2 | Read the bundler transform configuration the Toolchain Preset Set publishes for an Expo App      | It exists, it is reachable by an Expo App as published, and it states the transform order — decorator parsing before class-field lowering — rather than leaving it to preset defaults |
| `decorators-subpath-distinct` | Requirement 5.1 | Resolve `@stackra/container` and `@stackra/container/decorators` from the member's `exports` map | Two distinct subpaths resolving to two distinct files; the root's target does not transitively reach `src/decorators/`                                                                |

### Out of scope for automated testing

- **Execution under the real Hermes VM.** Verified: the workspace resolves
  `hermes-compiler@250829098.0.17`, which ships `hermesc` — a compiler, not an interpreter — and
  no emulator or device is available to the GitLab `verify` stage. The `native` entry therefore
  records `engine: "hermesc-accept-only"`, and Property 10's construct step runs the
  Babel-produced artifact under Node. Open Question 3.
- **Execution under `workerd`.** No Cloudflare runtime is installed; the `worker` target's
  construct step runs under Node against the worker preset's compilation output, which proves
  the transform and not the engine.
- **The proof's own 10-minute budget on a specific runner.** Property 20 is asserted against the
  recorded duration, which is a measurement of the runner that produced it, not a guarantee
  about another one.

## Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Blocking?                                                            | Assumed for now                                                                                                                                                                                                                                                                         | Resolved by                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | **`ProviderDefinition` has no channel for a field Injection Site.** Spec 002's six structural fields carry `inject` as a positional list of identity strings; a property name is not a position. So `@Inject` on a field has no equivalent Definition Surface call, and criterion 5.6 requires the gate to fail on exactly that. Closing it means adding `ClassOptions.properties?: Readonly<Record<string, InjectionRef>>` and a seventh structural field `properties: readonly (readonly [string, string])[]` — still serializable, so `assertSerializable` and the round-trip property survive. | **Yes, for criteria 2.1 and 2.2 only**                               | The field-injection Authoring Form is not published, and the Equivalence Register holds no row for it, so the gate is satisfied. The rest of Requirement 2 ships: `useDefineForClassFields: false` is in the Divergence Set, and criteria 2.3 and 2.4's executable tests exist and run. | `architecture-guardian` plus an amendment to spec 002 (and ADR-0009 if it widens) |
| 2   | **Criteria 2.1 and 2.2 name the Decorator Authoring Layer as the subject of "construction", which it does not perform.** Construction and resolution belong to spec 003. The layer's reachable obligation is to carry the class name and the site identity into the descriptor so spec 003's error can name them.                                                                                                                                                                                                                                                                                  | No                                                                   | Read as: the layer records enough to identify class and site, and spec 003 raises the rejection. Property 6 is written over "the class is rejected", not over "the layer rejects", so it stays falsifiable under either reading.                                                        | Spec 003's design, or a `requirements.md` correction by `spec-new`                |
| 3   | **No Hermes VM and no `workerd` exist in this workspace** — verified, `hermes-compiler` ships `hermesc` only. Can "the decorated class constructs on React Native" be claimed from a Babel transform plus a `hermesc` compile plus a Node execution, or does a `supported: true` verdict for `native` require a device or simulator run?                                                                                                                                                                                                                                                           | No for the design; **yes for the honesty of the `native` verdict**   | `engine` is recorded on every entry, `native` records `hermesc-accept-only`, and the published documentation states what the verdict does and does not cover.                                                                                                                           | `release-operations` — whether CI gains a Hermes binary or a simulator job        |
| 4   | **The `useDefineForClassFields` spike is still unrun**, and this document may not run a build. What `tsc` does with a declared uninitialised field is known; what Vitest 5's oxc transform, rolldown's oxc transform, Next 16's SWC and `babel-preset-expo`'s `class-properties { loose: true }` each do with the same source is not.                                                                                                                                                                                                                                                              | No — this is precisely what criterion 1.5 withholds presets for      | Every target starts with no entry and therefore no preset. The design's shape does not depend on the answer; the published preset set does.                                                                                                                                             | The Proof Runner's first execution                                                |
| 5   | **`packages/os/container` is not in `STRUCT_SCOPE`**, so ADR-0010's naming, one-export-per-file and barrel rules are review-only for every file this design adds. ADR-0034's placement rule has no check anywhere.                                                                                                                                                                                                                                                                                                                                                                                 | No                                                                   | The folder structure above complies, and the Equivalence Register's `test` column enforces placement for the equivalence tests specifically. `STRUCT_SCOPE` gains the member as a one-line change.                                                                                      | Spec 001's owner, or whoever generalises the Structure Linter                     |
| 6   | **Where does the Proof Runner live?** `packages/tooling/*` is `tier:config`, which `turbo.jsonc` forbids from depending on the `tier:lib` container; `apps/*` means a deployable with a host and a URL; `packages/os/*`'s member list is ADR-0007's. `tools/` satisfies every rule but is outside the pnpm workspace, so `turbo` never schedules it and its fixtures resolve dependencies from other members' trees.                                                                                                                                                                               | No                                                                   | `tools/decorator-proof/`, reached by a root script in `verify`'s tail beside `validate` and `imports:check` — the placement the existing gate scripts already use.                                                                                                                      | `architecture-guardian`                                                           |
| 7   | **Can the `native` target's toolchain be driven from a non-member directory under pnpm?** `babel-preset-expo` and `@babel/core` resolve inside `apps/academorix/coach`'s tree, not at the root. Whether a Babel or Metro run rooted in `tools/` resolves them is an empirical question about pnpm's linking that needs a build to answer.                                                                                                                                                                                                                                                          | **Yes, for the `native` target's method** — not for any other target | The `native` step resolves its transformer from `apps/academorix/coach`'s resolution root and transforms the Corpus in place; if that fails, the fallback is an opt-in proof entry module inside `coach` guarded by an environment flag.                                                | The Proof Runner's first execution                                                |
| 8   | **Dropping `emitDecoratorMetadata` changes two shipped presets** — `@stackra/vitest-config/preset-decorators` and `@stackra/tsdown-config`'s `decorators` option both set it today. Both have zero consumers (verified by grep), so nothing breaks, but the presets are `release-operations`'s.                                                                                                                                                                                                                                                                                                    | No                                                                   | Both become `legacy: true` with no metadata emission, and `packages/tooling/oxlint/src/decorators.json` drops the `consistent-type-imports` relaxation that only metadata emission needed.                                                                                              | `release-operations`                                                              |
| 9   | **`InvalidMetadataTargetError` is declared and never thrown** — verified: no operation in `@stackra/metadata` validates its target. A design relying on it would be relying on a guarantee that does not exist.                                                                                                                                                                                                                                                                                                                                                                                    | No                                                                   | `assert-metadata-target.ts` in the decorators layer performs the check and throws the metadata package's own error class, so the code a caller branches on is the same either way.                                                                                                      | The `@stackra/metadata` owner, if the check moves where it belongs                |
