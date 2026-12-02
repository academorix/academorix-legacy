# Design Document

## Overview

`@stackra/console` is a thin member of our own, built on three things rather than a CLI
framework: the Node 24 standard library for parsing and colour, one npm library
(`@clack/prompts`) for interactive prompts behind a port, and the workspace's own
`@stackra/container` + `@stackra/application` for resolution and lifecycle. A Console Command
is declared with a DI-family verb (`defineConsoleCommand`) that yields a serializable structure
(name, arguments, options) and a handler factory with an `inject` list. A module contributes the
declaration's providers like any others. The Console Kernel is a pure function over ports —
`(rootModule, invocation, ports) → Promise<ExitCode>` — that walks the inert Module Graph to
build its command table, parses, and only then constructs, starts, runs and closes the
application. It never calls `process.exit`; a `./node` entry point binds the ports to the real
process, and a `./testing` entry point binds them to buffers and scripted answers.

**Approach:** Own the part no npm package does for this container (declaration → DI resolution →
lifecycle bracket → exit code); delegate argv tokenisation to `node:util.parseArgs`, colour to
`node:util.styleText`, and interactive prompts to `@clack/prompts`.

**Key trade-off:** We give up the help formatting, subcommand trees and plugin ecosystem that
`commander`/`citty`/`oclif` offer, and we write ~300 lines ourselves (type inference, value
conversion, help/list rendering, suggestions). In return the member has exactly one runtime
dependency outside the workspace, its command metadata is inert data the registry and compiler
tiers can read (ADR-0037), and nothing competes with the container for owning construction.

**Research summary:**

- **Options considered for argument parsing** (versions from `npm view`, 2026-09-25):
  - `node:util.parseArgs` (Node v24.21.0, the version `mise.toml` pins): `strict` mode
    rejects unknown options (`ERR_PARSE_ARGS_UNKNOWN_OPTION`), supports `short`, `--name=value`,
    `--` termination, `allowPositionals`, `allowNegative` for `--no-<name>`, and `default`. It
    does not convert numbers or count positionals against a schema — those two things are ours.
    **Chosen.** No dependency, no catalog entry.
  - `citty` 0.2.2 (unjs): a `defineCommand` API with typed args. It is the closest fit to the
    `define*` style, but it owns the run loop (`runMain` calls `process.exit`), resolves
    subcommands lazily through its own mechanism, and puts a function-valued `run` inside the
    definition. That is a second construction mechanism beside the container. Rejected; the
    revival trigger is in Open Question 6.
  - `commander` 15.0.0, `cac` 7.0.0: mature and dependency-free, but builder/fluent APIs. A
    chain is invisible to the structural reading that ADR-0039 Decision 5 and ADR-0037 require
    of DI descriptors, and both default to exiting the process. Rejected.
  - `clipanion` 4.0.0-rc.4: class-based and typed, but still a release candidate and it owns
    construction (`new Command()`). Rejected.
  - `oclif`, `nest-commander`: `oclif` brings its own plugin loader and filesystem discovery
    (explicitly out of scope). `nest-commander` needs NestJS (see requirements Discovery).
    Rejected.
- **Colour:** `node:util.styleText(format, text, { stream, validateStream })` is available on
  Node 24. It honours `NO_COLOR`/`FORCE_COLOR` and TTY-ness when `validateStream` is true. We
  compute a single `color: boolean` once per Invocation (Styler) instead of letting each call
  decide, so the harness can force it off (8.6) and so output is deterministic (10.5).
  `picocolors` is not needed.
- **Prompts:** `@clack/prompts` 1.8.1 has four small transitive deps (`@clack/core`,
  `sisteransi`, `fast-wrap-ansi`, `fast-string-width`). It provides `text`, `confirm`, `select`,
  `multiselect`, `password`, `spinner`, `progress`, `isCancel`, and accepts `input`/`output`
  streams. It is the only external runtime dependency, and it is imported only by
  `src/node/`. It needs a new default-catalog entry (`dependency-steward`, criterion 9.3).
- **Dropped from the reference:** `boxen`, `cli-table3`, `terminal-link`, `ejs` (their features
  are out of scope) and the hand-rolled argv parser (replaced by `parseArgs`). The reference's
  `fuzzy-match.util.ts` idea is kept but reimplemented as a bounded Levenshtein (≈30 lines).
- **Discovery corrections (requirements.md is not edited; see Open Questions):**
  - `@stackra/application` implements **no** `defineApplication`, host, `start` or `close`
    today. `packages/os/application/src/index.ts` is 19 lines of header, and spec 004's
    `tasks.md` has 2 of 52 tasks checked. This spec is blocked on spec 004 (OQ 1).
  - ADR-0039 Decision 1 removed the separate _Application Definition_ value:
    `defineApplication(rootModule, options)` returns a validated, not-started application. So
    the requirements' "Application Definition" is realised here as a **root Module Definition**
    (OQ 2).
  - ADR-0039 Decision 4 makes the application's own signal handling opt-in
    (`enableShutdownHooks`). The kernel must leave it **off** and own signals itself, or two
    handlers race to shut down (see Kernel Lifecycle).
  - ADR-0037's table makes `defineConsoleCommand` a **DI verb**, not a Definition verb: the
    declaration carries a handler reference in its implementation half. That fixes the family
    criterion 9.1 asks the ADR to name.

## Applicable Standards

| Standard                                                                                                           | Governs                                                                                 | Enforced by                                                                           |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `apps/academorix/docs/src/adr/0007-os-package-family.md`                                                                      | `console` joining the `os` member list                                                  | review, by `architecture-guardian` (precondition of 9.1)                              |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md`                                                          | `defineConsoleCommand` as a DI verb; structure/implementation split; override by import | review, plus the `serializable-structure` test (Property 2)                           |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md`                                                   | construct → `start()` → `close()`; signals opt-in; no fluent extension                  | review                                                                                |
| `apps/academorix/docs/src/adr/0009-container-definition-api.md`                                                               | structure is serializable; implementation is runtime-only                               | `assertSerializable` from `@stackra/container`                                        |
| `apps/academorix/docs/src/adr/0027-commands-queries-events.md`                                                                | "Console Command" never shortened to "Command"                                          | review (OQ 5 proposes a check)                                                        |
| `apps/academorix/docs/src/adr/0036-package-shape-follows-archetype.md`, `apps/academorix/docs/src/standards/package-archetypes.mdx`      | platform archetype, structured: `core/` + entry points                                  | `tools/scaffold` template `packages/ts-platform`; member conformance test             |
| `apps/academorix/docs/src/adr/0022-package-public-exports.md`                                                                 | the `.`, `./node`, `./testing` subpaths; no deep imports                                | `package-steward` review; `entry-point.test.ts` pattern                               |
| `apps/academorix/docs/src/adr/0034-test-file-placement.md`                                                                    | `__tests__` beside code                                                                 | `test-placement.test.ts` pattern (copied from `packages/os/container/src/__tests__/`) |
| `apps/academorix/docs/src/adr/0010-file-naming-and-export-discipline.md`, `0011-documentation-and-source-comment-standard.md` | file names; TSDoc on each export                                                        | `doc-contract.test.ts` pattern                                                        |
| `apps/academorix/docs/src/adr/0021-tier-dependency-direction.md`                                                              | `tier:lib` → libs/config only                                                           | Turborepo `boundaries`                                                                |
| `.agents/rules/versions.md`                                                                                        | `@clack/prompts` through a catalog                                                      | `pnpm validate`                                                                       |
| `.agents/rules/task-vocabulary.md`                                                                                 | seven script names                                                                      | scaffold manifest check                                                               |

## Glossary

Inherits every term in `requirements.md`. Adds:

| Term                    | Definition                                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root Module             | The Module Definition passed to the Console Kernel. It stands in for the requirements' _Application Definition_ (ADR-0039 Decision 1) and is what `defineApplication` receives.   |
| Command Structure       | The serializable half of a Command Declaration: name, description, argument and option declarations.                                                                              |
| Command Record Provider | The `defineValue` provider under token `console.command:<name>` whose value is the Command Structure. Its token is what makes a command discoverable by walking the Module Graph. |
| Handler Provider        | The `defineFactory` provider under token `console.handler:<name>` that builds the handle function from its injected dependencies.                                                 |
| Command Table           | The map from Command Name to `{ structure, moduleName }` that the kernel builds from the Module Graph before constructing anything.                                               |
| Bound Input             | The typed object of argument and option values produced by parsing an Invocation against one Command Structure.                                                                   |
| Console Ports           | The set of side-effect interfaces the kernel receives: output and error streams, terminal facts, environment, Prompter, Signal Source.                                            |
| Prompter                | The port that answers Prompts. It has three adapters: Clack (interactive), Defaults (non-interactive) and Scripted (harness).                                                     |
| Signal Source           | The port that reports SIGINT and SIGTERM. It is `process` in `./node` and a manual trigger in `./testing`.                                                                        |
| Styler                  | The function that applies colour, or returns text unchanged. Its `color` flag is decided once per Invocation.                                                                     |
| Bracket                 | The start → handle → close sequence the kernel guarantees around a Command Handler.                                                                                               |

## Architecture

The member has three layers of entry. `core` is runtime-neutral and holds every decision. `node`
binds Console Ports to the real process and is the only place that imports `@clack/prompts` or
touches `process`. `testing` binds them to memory. The kernel reaches the container only through
`@stackra/container`'s public verbs, and reaches the application only through
`defineApplication` / `start` / `close` / module-scoped resolution. It never touches Awilix.

```mermaid
graph TD
    subgraph "@stackra/console"
      subgraph "core (.)"
        D[defineConsoleCommand] --> S[Command Structure]
        K[runConsole kernel] --> CT[collectCommands]
        K --> P[parseInvocation]
        K --> R[render list / help / suggestions]
        K --> IO[ConsoleIO: Output + Prompts]
        IO --> ST[Styler]
      end
      N["node (./node)<br/>runNodeConsole"] --> K
      N --> CP[ClackPrompter]
      N --> SS[ProcessSignalSource]
      T["testing (./testing)<br/>runCommandForTest"] --> K
      T --> SP[ScriptedPrompter]
    end
    D --> C["@stackra/container<br/>defineValue / defineFactory"]
    K --> A["@stackra/application<br/>defineApplication / start / close"]
    A --> C
    CP --> CL["@clack/prompts"]
    P --> U["node:util.parseArgs"]
```

The whole Invocation, with its failure timing:

```mermaid
sequenceDiagram
    participant Main as main.ts (Entry-Point Author)
    participant K as Console Kernel
    participant G as Module Graph (inert)
    participant App as Application
    participant H as Command Handler
    Main->>K: runNodeConsole(rootModule, {name, version})
    K->>G: collectCommands(rootModule)
    alt duplicate Command Name
        K-->>Main: DuplicateConsoleCommandError (thrown: author error, not an Exit Code)
    end
    K->>K: global options (--version, no command, --help)
    alt list / help / version
        K-->>Main: 0 (App never constructed)
    end
    K->>K: parseInvocation(structure, tokens)
    alt Usage Error
        K-->>Main: 2 (App never constructed)
    end
    K->>App: defineApplication(rootModule) (validates, no side effects)
    K->>App: start()
    alt start fails
        K-->>Main: 1 (start() already disposed what it initialised)
    end
    K->>K: install signal listeners
    K->>App: resolve console.handler:<name> in contributing module
    K->>H: handle(input, io) raced against signal and prompt-cancel
    H-->>K: void | int | throw | (signal) | (cancel)
    K->>K: remove signal listeners
    K->>App: close()
    K-->>Main: Exit Code (per table)
    Main->>Main: process.exitCode = code
```

### Dependency direction

`@stackra/console` (`tier:lib`) → `@stackra/application` → `@stackra/container` →
`@stackra/contracts`. Nothing in the workspace depends on the console member except product entry
points (`services/*`, `apps/*`). Inside the member, `core` imports neither `node` nor `testing`.
`testing` and `node` import `core`. Only `node` imports `@clack/prompts` or `node:process`.
Enforcement: Turborepo `boundaries` for tiers, and an `.oxlintrc.jsonc` `no-restricted-imports`
override for `packages/os/console/src/core/**` forbidding `@clack/*` and `node:process` (added by
this member; see OQ 5). `core` may import `node:util` for `parseArgs`/`styleText`, which is why
the member's `Runtime:` header says `node`, not `isomorphic`.

## Components

### Package layout (whole member)

**Location:** `packages/os/console/`, scaffolded with `pnpm scaffold packages/ts-platform console --root=packages/os`, then reshaped as below.

```
packages/os/console/
├── package.json              ← exports ".", "./node", "./testing"; deps via catalog
├── tsconfig.json
├── tsdown.config.ts          ← three entries: src/index.ts, src/node/index.ts, src/testing/index.ts
├── vitest.config.ts
├── turbo.jsonc               ← tags: ["tier:lib"]
├── manifest.json             ← archetype: platform
├── README.md  AGENTS.md (PII: none)  CHANGELOG.md  LICENSE
└── src/
    ├── index.ts              ← "." barrel: re-exports core/
    ├── __tests__/
    │   ├── member-conformance.test.ts   ← adapted from container; + no-literal check (9.6)
    │   ├── entry-point.test.ts
    │   ├── doc-contract.test.ts
    │   └── test-placement.test.ts
    ├── core/
    │   ├── index.ts
    │   ├── declaration/
    │   │   ├── define-console-command.ts
    │   │   ├── console-command-definition.interface.ts
    │   │   ├── command-structure.interface.ts
    │   │   ├── argument-declaration.interface.ts
    │   │   ├── option-declaration.interface.ts
    │   │   ├── value-type.type.ts
    │   │   ├── input-of.type.ts              ← type-level inference (1.7, 1.8)
    │   │   ├── command-name.ts               ← pattern, namespaceOf()
    │   │   ├── global-options.ts             ← the four reserved options
    │   │   ├── validate-command-structure.ts
    │   │   ├── command-tokens.ts             ← console.command:/console.handler: token builders
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   ├── kernel/
    │   │   ├── run-console.ts                ← the kernel
    │   │   ├── run-console-options.interface.ts
    │   │   ├── console-ports.interface.ts
    │   │   ├── exit-code.ts
    │   │   ├── collect-commands.ts           ← Module Graph walk → Command Table
    │   │   ├── parse-invocation.ts           ← parseArgs + conversion + arity
    │   │   ├── suggest-command-names.ts      ← bounded Levenshtein
    │   │   ├── render-command-list.ts
    │   │   ├── render-command-help.ts
    │   │   ├── run-bracket.ts                ← start/handle/close + signal race
    │   │   ├── format-failure.ts             ← message / stack+cause chain
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   ├── io/
    │   │   ├── console-io.interface.ts       ← what a handler receives
    │   │   ├── console-output.interface.ts
    │   │   ├── create-console-output.ts
    │   │   ├── styler.ts
    │   │   ├── decide-color.ts
    │   │   ├── render-table.ts
    │   │   ├── prompter.interface.ts
    │   │   ├── prompt-spec.type.ts
    │   │   ├── defaults-prompter.ts
    │   │   ├── index.ts
    │   │   └── __tests__/
    │   └── errors/
    │       ├── console.error.ts
    │       ├── console-declaration.error.ts   (+ 4 subclasses below)
    │       ├── console-composition.error.ts   (+ 2 subclasses)
    │       ├── usage.error.ts                 (+ 5 subclasses)
    │       ├── prompt.error.ts                (+ 3 subclasses)
    │       ├── index.ts
    │       └── __tests__/
    ├── node/
    │   ├── index.ts                  ← "./node": runNodeConsole
    │   ├── run-node-console.ts
    │   ├── clack-prompter.ts
    │   ├── process-signal-source.ts
    │   ├── node-terminal.ts          ← isTTY, env snapshot
    │   └── __tests__/
    └── testing/
        ├── index.ts                  ← "./testing": runCommandForTest
        ├── run-command-for-test.ts
        ├── scripted-prompter.ts
        ├── memory-stream.ts
        ├── manual-signal-source.ts
        └── __tests__/
```

The error files are one per class (ADR-0010). The subclasses are listed under Error Handling and
each gets its own file in `errors/`.

### Declaration — `defineConsoleCommand`

**Responsibility:** Turn an author's literal into a frozen Console Command Definition. The definition
has a serializable Command Structure and two providers.
**Location:** `packages/os/console/src/core/declaration/`

**Interface:**

```typescript
/** One of the three conversions a raw token undergoes. */
export type ValueType = "string" | "number" | "boolean";

/** A positional input. Declaration order is binding order. */
export interface ArgumentDeclaration<
  TName extends string = string,
  TType extends ValueType = ValueType,
> {
  readonly name: TName;
  readonly description?: string;
  readonly type: TType;
  /** Defaults to true. */
  readonly required?: boolean;
  /** Only meaningful when required is false. Must be serializable. */
  readonly default?: ValueOf<TType>;
}

/** A named input. `short` is one ASCII letter. */
export interface OptionDeclaration<
  TName extends string = string,
  TType extends ValueType = ValueType,
> {
  readonly name: TName;
  readonly short?: string;
  readonly description: string;
  readonly type: TType;
  readonly default?: ValueOf<TType>;
}

/** The serializable half. Passes `assertSerializable`. */
export interface CommandStructure {
  readonly name: string;
  readonly description: string;
  readonly arguments: readonly ArgumentDeclaration[];
  readonly options: readonly OptionDeclaration[];
}

/** What a handler receives besides its injected dependencies. */
export interface ConsoleIO {
  readonly output: ConsoleOutput;
  readonly prompt: Prompter;
  /** Aborted when SIGINT/SIGTERM arrives; handlers doing long I/O should pass it on. */
  readonly signal: AbortSignal;
  readonly verbose: boolean;
}

export type HandleFunction<TInput> = (
  input: TInput,
  io: ConsoleIO,
) => Promise<number | void> | number | void;

export interface ConsoleCommandDefinition<TInput = unknown> {
  readonly structure: CommandStructure;
  /** [Command Record Provider, Handler Provider]. Spread into a module's `providers`. */
  readonly providers: readonly [
    ProviderDefinition<CommandStructure>,
    ProviderDefinition<HandleFunction<TInput>>,
  ];
  /** Phantom, for type tests only. */
  readonly __input?: TInput;
}

/**
 * Declare a Console Command. A DI verb (ADR-0037): the structure is inert and serializable,
 * the handler factory is resolved from the application only when the command runs.
 *
 * @throws {InvalidCommandNameError} name does not match `^[a-z0-9-]+(:[a-z0-9-]+)*$` (1.3)
 * @throws {ArgumentOrderError} a required argument follows an optional one (1.4)
 * @throws {DuplicateInputNameError} two arguments, or two options, share a name (1.5)
 * @throws {ReservedOptionError} an option's name or short collides with a Global Option (1.6)
 */
export function defineConsoleCommand<
  const TArgs extends readonly ArgumentDeclaration[] = readonly [],
  const TOpts extends readonly OptionDeclaration[] = readonly [],
  const TInject extends readonly InjectionRef[] = readonly [],
>(spec: {
  readonly name: string;
  readonly description: string;
  readonly arguments?: TArgs;
  readonly options?: TOpts;
  readonly inject?: TInject;
  readonly handle: (...deps: Resolved<TInject>) => HandleFunction<InputOf<TArgs, TOpts>>;
}): ConsoleCommandDefinition<InputOf<TArgs, TOpts>>;
```

`InputOf<TArgs, TOpts>` maps each argument to `ValueOf<type>`. It adds `| undefined` when the
argument is `required: false` and has no `default`. Each option maps to `ValueOf<type>`. A
`boolean` option is never `undefined` (absent means `false`). Other options add `| undefined`
unless they have a `default`. Keys are the declared names, so reading an undeclared key is a
Type Checker error (1.8).

**Worked example** (the non-obvious surface):

```typescript
export const seedTenant = defineConsoleCommand({
  name: "tenant:seed",
  description: "Seed a tenant with fixture data",
  arguments: [{ name: "tenant", type: "string" }],
  options: [
    { name: "count", short: "c", type: "number", description: "Rows per table", default: 10 },
    { name: "dry-run", type: "boolean", description: "Print, do not write" },
  ],
  inject: [TenantRepository],
  handle: (tenants) => async (input, io) => {
    //        input: { tenant: string; count: number; "dry-run": boolean }
    const n = await tenants.seed(input.tenant, input.count, { dryRun: input["dry-run"] });
    io.output.success(`Seeded ${n} rows`);
  },
});

export const tenantModule = defineModule({
  name: "tenant",
  providers: [TenantRepositoryProvider, ...seedTenant.providers],
  exports: [TenantRepository],
});
```

**Behaviour:**

```
function defineConsoleCommand(spec):
    assert spec.name matches COMMAND_NAME            else InvalidCommandNameError(name)
    args = normalise(spec.arguments)                 // required defaults to true
    for i in 1..len(args)-1:
        if args[i].required and not args[i-1..0].all(required):
            throw ArgumentOrderError(firstOptionalBefore(i).name, args[i].name)
    assert unique(args.name) and unique(opts.name)   else DuplicateInputNameError(dup)
    for o in opts:
        if o.name in GLOBAL_LONG or o.short in GLOBAL_SHORT or "no-"+o.name clashes:
            throw ReservedOptionError(o, globalOption)
    structure = deepFreeze({name, description, arguments: args, options: opts})
    assertSerializable(structure)                    // from @stackra/container
    record  = defineValue(structure, { token: commandRecordToken(name) })
    handler = defineFactory(spec.handle, { token: commandHandlerToken(name), inject: spec.inject })
    return deepFreeze({ structure, providers: [record, handler] })
```

**Failure modes:** declaration errors throw at module-evaluation time (import of the package).
That is intended: a malformed command is an author error and should fail the first test that
imports it.

### Command collection — `collectCommands`

**Responsibility:** Build the Command Table by walking the inert Module Graph from the Root Module.
Nothing is constructed.
**Location:** `src/core/kernel/collect-commands.ts`

```typescript
export interface CommandTableEntry {
  readonly structure: CommandStructure;
  /** Name of the Module Definition that contributed the Command Record Provider. */
  readonly moduleName: string;
}
export type CommandTable = ReadonlyMap<string, CommandTableEntry>;

/** @throws {DuplicateConsoleCommandError} two modules contribute one Command Name (2.3) */
export function collectCommands(root: ModuleDefinition): CommandTable;
```

**Behaviour:** Visit each module reachable through `imports` once, depth-first in declaration order,
tracking visited names. `defineApplication` rejects cycles later, and this walk only needs
termination. For each provider whose `structure.token` starts with `console.command:`, read the
value from the provider's implementation half (a `defineValue` value needs no Host). If the name
is already present under a different `moduleName`, throw with both module names, in visit order.
The same module listing a command twice is spec 003's in-boundary last-wins and is not a
duplicate.

**Failure modes:** A lazy module import (spec 004 Lazy Module Load) is not walked. Its commands are
invisible to the kernel. That is recorded as OQ 4.

### Invocation parsing — `parseInvocation`

**Responsibility:** Turn the tokens after the Command Name into a Bound Input, or a Usage Error.
**Location:** `src/core/kernel/parse-invocation.ts`

```typescript
export type ParseResult =
  | {
      readonly ok: true;
      readonly input: Record<string, string | number | boolean | undefined>;
      readonly globals: GlobalFlags;
    }
  | { readonly ok: false; readonly error: UsageError };

export function parseInvocation(
  structure: CommandStructure,
  tokens: readonly string[],
): ParseResult;
```

**Behaviour:**

```
function parseInvocation(structure, tokens):
    config = { strict: true, allowPositionals: true, allowNegative: true, tokens: false,
               options: GLOBAL_OPTIONS ∪ { o.name: {type: o.type == "boolean" ? "boolean" : "string",
                                                    short: o.short} for o in structure.options } }
    try  r = util.parseArgs({ args: tokens, ...config })
    catch e with code ERR_PARSE_ARGS_UNKNOWN_OPTION: return UnknownOptionError(optionFrom(e))
    catch e with code ERR_PARSE_ARGS_INVALID_OPTION_VALUE: return InvalidOptionValueError(...)
    // positional arity
    if len(r.positionals) > len(structure.arguments):
        return SurplusArgumentError(r.positionals[len(structure.arguments)])
    for (decl, i) in structure.arguments:
        raw = r.positionals[i]
        if raw is undefined:
            if decl.required: return MissingArgumentError(decl.name)
            input[decl.name] = decl.default            // may be undefined
        else input[decl.name] = convert(decl, raw)?    // NaN/Infinity → InvalidNumberError(decl, raw)
    for o in structure.options:
        raw = r.values[o.name]
        input[o.name] = raw === undefined ? (o.default ?? (o.type == "boolean" ? false : undefined))
                                          : convert(o, raw)?
    return ok(input, globalsFrom(r.values))
```

The order of these checks is fixed: unknown option, then surplus positional, then arguments in
order, then options in declaration order. That makes the reported error deterministic (10.5).
`--` handling and `--no-<name>` come from `parseArgs` (Node ≥ 22.4 for `allowNegative`; pinned 24).

### Suggestions — `suggestCommandNames`

`suggestCommandNames(input, names) → string[]`: Levenshtein distance with an early exit above 2.
Keep names at distance ≤ 2. Sort by (distance, name). Take the first 3. It is pure and
deterministic.

### Rendering — list and help

`renderCommandList(table, styler, meta)` groups by `namespaceOf(name)`: the empty namespace comes
first, then the others in lexical order. Commands within a group are in lexical order.
`renderCommandHelp(structure, styler, binaryName)` prints a usage line, then an Arguments section
(name, `required`/`optional`, `default: <json>`), then an Options section (`-s, --name <type>`,
description, `default: <json>`), then the Global Options. Both return a string. The kernel writes
it. Plain column padding is used, with no table library.

### Kernel — `runConsole`

**Responsibility:** One Invocation in, one Exit Code out. It owns the ordering guarantees.
**Location:** `src/core/kernel/run-console.ts`

```typescript
export const ExitCode = {
  Success: 0,
  Failure: 1,
  Usage: 2,
  Interrupted: 130,
  Terminated: 143,
} as const;

export interface ConsolePorts {
  readonly stdout: WritableText; // { write(s: string): void }
  readonly stderr: WritableText;
  readonly stdoutIsTTY: boolean;
  readonly stdinIsTTY: boolean;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly interactivePrompter: Prompter; // used only in an Interactive Session
  readonly signals: SignalSource;
}

export interface RunConsoleOptions {
  /** Binary name and version shown by --version and help. Supplied by the Entry-Point Author (5.5). */
  readonly name: string;
  readonly version: string;
  /** Tokens after the binary name. */
  readonly argv: readonly string[];
  /** Passed through to defineApplication; enableShutdownHooks is forced false. */
  readonly onDiagnostic?: (event: unknown) => void;
}

/**
 * Run one Invocation. Returns an Exit Code; never terminates the process (4.7).
 * @throws {ConsoleCompositionError} the Root Module's commands conflict (2.3) or a handler is
 *   unresolvable (2.4) — author errors, thrown rather than mapped to an Exit Code.
 */
export function runConsole(
  root: ModuleDefinition,
  options: RunConsoleOptions,
  ports: ConsolePorts,
): Promise<number>;
```

**Behaviour:**

```
function runConsole(root, options, ports):
    table   = collectCommands(root)                           // may throw composition error
    color   = decideColor(ports.env, ports.stdoutIsTTY)       // NO_COLOR non-empty or !TTY → false
    [cmdName, rest] = splitFirstPositional(options.argv)      // first token not starting with "-"
    g = scanGlobals(options.argv)                             // --version, --help, --verbose, --no-interaction
    if g.version:               write "name version\n";           return 0
    if cmdName is none:         write renderCommandList(table);   return 0
    entry = table.get(cmdName)
    if entry is none:           writeErr UnknownCommandError(cmdName, suggest(cmdName, table.keys)); return 2
    if g.help:                  write renderCommandHelp(entry.structure); return 0
    parsed = parseInvocation(entry.structure, rest)
    if not parsed.ok:           writeErr formatUsage(parsed.error, cmdName); return 2
    interactive = ports.stdinIsTTY and ports.stdoutIsTTY and not g.noInteraction
    prompter = interactive ? ports.interactivePrompter : DefaultsPrompter
    return runBracket(root, entry, parsed.input, prompter, color, g.verbose, ports, options)
```

### Kernel Lifecycle — `runBracket`

**Responsibility:** The start → handle → close bracket, with signal and prompt-cancel racing.
**Location:** `src/core/kernel/run-bracket.ts`

```
function runBracket(root, entry, input, prompter, color, verbose, ports, options):
    try app = defineApplication(root, { onDiagnostic, enableShutdownHooks: false })
    catch e: throw HandlerUnresolvableError(entry.structure.name, e) if e names console.handler:<name>
             else rethrow                                  // composition error, not an Exit Code
    try await app.start()
    catch e: writeErr formatFailure("start", e, verbose); return 1     // start() cleaned up (ADR-0039 D2)
    abort = new AbortController()
    outcome = deferred()
    off = ports.signals.on(sig => { abort.abort(sig); outcome.settle({kind: "signal", sig}) })
    try
        handle = app.resolve(commandHandlerToken(entry.structure.name), { module: entry.moduleName })
        io = { output: createConsoleOutput(ports, color), prompt: guard(prompter), signal: abort.signal, verbose }
        race outcome against: handle(input, io)
            .then(v  => {kind: "returned", v})
            .catch(e => e is PromptCancelledError ? {kind: "cancelled"} : {kind: "threw", e})
    finally off()
    code = match outcome:
        returned v: isInt(v) and 0<=v<=255 ? v : (v undefined ? 0 : 1 with "invalid exit code" on stderr)
        threw e:    writeErr formatFailure("handle", e, verbose); 1
        cancelled:  130
        signal SIGINT: 130;  signal SIGTERM: 143
    try await app.close()
    catch e: writeErr formatFailure("close", e, verbose); if code == 0: code = 1
    return code
```

When a signal arrives, a still-pending handler promise is abandoned, not awaited. `abort.signal`
is the handler's cue to stop, and `close()` then disposes what the handler held. A second signal
during `close()` is ignored by the kernel. Under `./node`, a third SIGINT is left to Node's default
behaviour after listeners are removed. A handler returning a non-integer or an out-of-range integer
is treated as a failure (Exit Code 1). Criterion 4.2 bounds only 0–255, so this is the reading
recorded in OQ 7.

### Console IO — Output, Styler, Prompter

**Location:** `src/core/io/`

```typescript
export interface ConsoleOutput {
  info(message: string): void;
  success(message: string): void;
  warning(message: string): void; // → stderr (7.2)
  error(message: string): void; // → stderr (7.2)
  pairs(entries: Readonly<Record<string, string>> | readonly (readonly [string, string])[]): void;
  list(items: readonly string[], style?: "bullet" | "numbered"): void;
  table(headers: readonly string[], rows: readonly (readonly string[])[]): void;
  json(value: unknown): void; // JSON.stringify(value, null, 2), uncoloured
  spinner(label: string): { update(label: string): void; stop(final?: string): void };
  progress(
    total: number,
    label?: string,
  ): { advance(by?: number): void; stop(final?: string): void };
  newLine(count?: number): void;
}

export type PromptSpec =
  | { kind: "text"; message: string; default?: string; placeholder?: string }
  | { kind: "confirm"; message: string; default?: boolean }
  | {
      kind: "select";
      message: string;
      choices: readonly { value: string; label?: string }[];
      default?: string;
    }
  | {
      kind: "multiselect";
      message: string;
      choices: readonly { value: string; label?: string }[];
      default?: readonly string[];
    }
  | { kind: "secret"; message: string }; // no default by construction

export interface Prompter {
  /** @throws {PromptCancelledError} operator cancelled (7.8)
   *  @throws {PromptUnansweredError} non-interactive and no default (7.7) */
  ask<S extends PromptSpec>(spec: S): Promise<AnswerOf<S>>;
}
```

`ConsoleIO.prompt` exposes typed helpers (`text`, `confirm`, `select`, `multiselect`, `secret`)
over `ask`. The Styler is `(style, text) => color ? util.styleText(style, text, { validateStream: false }) : text`.
The colour decision is made once in `decideColor`, so `styleText`'s own stream check is disabled
to keep a single source of truth. In a non-TTY context, `spinner` and `progress` degrade to one line
per `stop`/`update` with no carriage-return animation. In a TTY they delegate to the Prompter's
adapter (Clack's `spinner`/`progress`) via an optional `animations` capability on the port.

**Adapters:**

| Adapter            | Location                       | Behaviour                                                                                                             |
| ------------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `DefaultsPrompter` | `core/io/defaults-prompter.ts` | Returns `spec.default`. If there is none, it throws `PromptUnansweredError(spec.message)`. `secret` always throws.    |
| `ClackPrompter`    | `node/clack-prompter.ts`       | Maps each kind to `@clack/prompts`. `secret` → `password` (masked, 7.9). `isCancel(result)` → `PromptCancelledError`. |
| `ScriptedPrompter` | `testing/scripted-prompter.ts` | Shifts the next answer from a queue. If the queue is empty, it throws `PromptScriptExhaustedError(spec.message)`.     |

### Node entry — `runNodeConsole`

**Location:** `src/node/run-node-console.ts`, exported from `./node`.

```typescript
/** Binds Console Ports to the current process. Returns the Exit Code; the caller sets process.exitCode. */
export function runNodeConsole(
  root: ModuleDefinition,
  meta: { name: string; version: string },
): Promise<number>;
```

The Entry-Point Author's `main.ts` is three lines:

```typescript
import { runNodeConsole } from "@stackra/console/node";
import { rootModule } from "./root.module";
process.exitCode = await runNodeConsole(rootModule, { name: "academorix", version: "1.4.0" });
```

The name and version come from the app tree. The member holds no product literal (9.6).

### Testing entry — `runCommandForTest`

**Location:** `src/testing/run-command-for-test.ts`, exported from `./testing`.

```typescript
export interface CommandTestResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Run one Invocation in this process (8.2). Output is captured uncoloured (8.6): stdoutIsTTY=false,
 * env is { NO_COLOR: "1" }. Prompts are answered from `answers` in order (8.3, 8.4). To override
 * a provider (8.5), pass a root module that imports the module under test and redeclares the token
 * (ADR-0037 Decision 5).
 */
export function runCommandForTest(
  root: ModuleDefinition,
  argv: readonly string[],
  options?: { answers?: readonly unknown[]; interactive?: boolean; signal?: ManualSignalSource },
): Promise<CommandTestResult>;
```

When `answers` are supplied, `interactive` defaults to true, so the `ScriptedPrompter` is the one
consulted. With `interactive: false`, the `DefaultsPrompter` path of 7.6/7.7 is exercised.

## Data Model

There is no persistent state. The only data shapes are the declaration and the Command Table.

```mermaid
erDiagram
    MODULE_DEFINITION ||--o{ COMMAND_RECORD_PROVIDER : "providers"
    MODULE_DEFINITION ||--o{ HANDLER_PROVIDER : "providers"
    COMMAND_RECORD_PROVIDER ||--|| COMMAND_STRUCTURE : "value"
    COMMAND_STRUCTURE ||--o{ ARGUMENT_DECLARATION : "arguments"
    COMMAND_STRUCTURE ||--o{ OPTION_DECLARATION : "options"
    COMMAND_TABLE_ENTRY }o--|| COMMAND_STRUCTURE : "structure"
    COMMAND_TABLE_ENTRY }o--|| MODULE_DEFINITION : "moduleName"
```

| Field                          | Type                        | Nullable        | Meaning                                                                                 | Mutable after write                         |
| ------------------------------ | --------------------------- | --------------- | --------------------------------------------------------------------------------------- | ------------------------------------------- |
| `CommandStructure.name`        | string                      | no              | Command Name. It is also the suffix of both provider tokens.                            | no — frozen; tokens derive from it          |
| `CommandStructure.description` | string                      | no              | One-line text shown in the list and help.                                               | no — frozen                                 |
| `ArgumentDeclaration.required` | boolean                     | no (normalised) | Whether the argument must be supplied. It defaults to `true`.                           | no                                          |
| `ArgumentDeclaration.default`  | string \| number \| boolean | yes             | The value bound when an optional argument is absent.                                    | no                                          |
| `OptionDeclaration.short`      | single letter               | yes             | The `-x` alias.                                                                         | no                                          |
| `OptionDeclaration.default`    | per type                    | yes             | The value bound when the option is absent. A boolean option with no default is `false`. | no                                          |
| `CommandTableEntry.moduleName` | string                      | no              | The module whose resolution context the handler is resolved in.                         | no — the table is built once per Invocation |

### Migrations

None. The member stores nothing.

## Correctness Properties

Property 1: Declaration acceptance is exactly the rule set
For every candidate command specification drawn from names (valid and invalid), argument lists
(any mix of required and optional), and option lists (including names and shorts drawn from the
Global Options), `defineConsoleCommand` returns a definition if and only if the name matches the
Command Name form, no required argument follows an optional one, argument names and option names
are each unique, and no option name, `no-`-prefixed option name or short letter equals a Global
Option's. When it throws, the error's class is the one belonging to the first violated rule in
that order, and its message contains the offending name or names.
**Validates: Requirements 1.1, 1.3, 1.4, 1.5, 1.6**

Property 2: The structural half is inert
For every accepted command specification, the returned Command Structure passes
`assertSerializable` and survives a JSON round-trip unchanged. The kernel's handling of the
Command List, of any Command Help, of `--version`, and of any Invocation that yields a Usage Error
calls the handler factory 0 times and constructs the application 0 times.
**Validates: Requirements 1.2, 2.5, 3.10, 5.6**

Property 3: The Command Table is exactly the contributed names
For every Module Graph in which each module contributes a set of Console Commands, `collectCommands`
returns a table whose key set equals the union of the contributed Command Names, with each entry's
`moduleName` equal to the contributing module, provided no name is contributed by two distinct
modules. When some name is contributed by two distinct modules, it throws
`DuplicateConsoleCommandError` naming that Command Name and both module names.
**Validates: Requirements 2.1, 2.3**

Property 4: Parsing inverts rendering
For every accepted Command Structure and every Bound Input consistent with it (finite numbers,
arbitrary strings, booleans, omitted optionals), rendering that input to tokens in any of the
accepted spellings (long, short, `--name=value`, `--no-<name>` for false booleans, positional
values that begin with `-` placed after `--`), with option tokens in any order among the
positionals, then parsing those tokens against the structure yields a Bound Input equal to the
original with declared defaults filled in for omitted entries.
**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5**

Property 5: A usage error is reported before any side effect, and names its cause
For every accepted Command Structure and every token list that is invalid against it (a missing
required argument, an undeclared option, a non-finite `number` value, a surplus positional) or
that names an unregistered Command Name, the kernel returns Exit Code 2. The application is
constructed 0 times, the handler is called 0 times, and standard error contains the offending
argument name, option name, token or Command Name.
**Validates: Requirements 3.6, 3.7, 3.8, 3.9, 3.10, 4.6**

Property 6: The Exit Code is a function of the handler's outcome
For every handler outcome drawn from {returns undefined, returns an integer n in 0..255, throws
any value}, with start and close succeeding, the kernel returns 0, n, and 1 respectively. On a
throw, standard error contains the thrown error's message. In every case the kernel resolves its
promise without calling `process.exit`.
**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.7**

Property 7: The Bracket closes what it started, before returning
For every combination of start outcome (succeeds, throws), handler outcome (returns, throws,
interrupted by SIGINT, interrupted by SIGTERM, prompt cancelled) and close outcome (succeeds,
throws), the following hold. `start` is called before the handler is resolved. `close` is called
exactly once when `start` succeeded and 0 times when it threw. `close` completes before the kernel
returns. The Exit Code equals the Bracket table under Error Handling: 1 on start failure; 130 for
SIGINT or cancel; 143 for SIGTERM; 1 when close fails after an otherwise-0 outcome. Standard error
contains the start or close failure's message when one occurred.
**Validates: Requirements 2.2, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 7.8**

Property 8: Uncoloured output carries no escape sequences
For every sequence of Console Output operations with arbitrary string arguments, emitted while
`NO_COLOR` is non-empty, or while standard output is not a terminal, or under the Command Test
Harness, the bytes written to standard output and standard error contain no ESC (0x1B) character.
**Validates: Requirements 7.3, 7.4, 8.6**

Property 9: Non-interactive and scripted prompting is a deterministic queue
For every sequence of Prompts a handler asks, the following hold. In a non-interactive session,
each Prompt with a default resolves to that default, and the first Prompt without one fails the
handler with an error whose message contains that Prompt's message. Under the harness with k
scripted answers, the i-th Prompt (i ≤ k) resolves to the i-th answer, and Prompt k+1, if asked,
fails with an error whose message contains its Prompt's message.
**Validates: Requirements 7.6, 7.7, 8.3, 8.4**

Property 10: Suggestions are bounded, relevant and stable
For every set of registered Command Names and every unregistered input name, the suggested names
are a subset of the registered names. Each is at Levenshtein distance ≤ 2 from the input. There
are at most 3. They are ordered by (distance, name). Running the same Invocation twice writes
byte-identical standard error.
**Validates: Requirements 4.6, 10.5**

Property 11: The Command List is totally ordered by namespace then name
For every set of Command Names, the Command List presents them sorted by (Namespace, Command Name)
lexicographically, with the empty Namespace first. Each registered name appears exactly once.
**Validates: Requirements 5.1, 5.2**

Property 12: Help states every declared input
For every accepted Command Structure, the Command Help text contains the following: each
argument's name, its `required`/`optional` marker and its default when one is declared; each
option's long name, short name when declared, Value Type, and default when declared.
**Validates: Requirements 5.3, 5.4**

### Requirement coverage

| Requirement | Criterion | Classification | Covered by                                                                                                                                                       |
| ----------- | --------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1           | 1.1       | Universal      | Property 1                                                                                                                                                       |
| 1           | 1.2       | Universal      | Property 2                                                                                                                                                       |
| 1           | 1.3       | Universal      | Property 1                                                                                                                                                       |
| 1           | 1.4       | Universal      | Property 1                                                                                                                                                       |
| 1           | 1.5       | Universal      | Property 1                                                                                                                                                       |
| 1           | 1.6       | Universal      | Property 1                                                                                                                                                       |
| 1           | 1.7       | Example        | case `input-type-inference` (type-level)                                                                                                                         |
| 1           | 1.8       | Example        | case `undeclared-key-is-type-error` (type-level)                                                                                                                 |
| 2           | 2.1       | Universal      | Property 3                                                                                                                                                       |
| 2           | 2.2       | Universal      | Property 7; case `handler-receives-injected-dependency`                                                                                                          |
| 2           | 2.3       | Universal      | Property 3                                                                                                                                                       |
| 2           | 2.4       | Example        | case `unresolvable-handler-named`                                                                                                                                |
| 2           | 2.5       | Universal      | Property 2                                                                                                                                                       |
| 3           | 3.1       | Universal      | Property 4                                                                                                                                                       |
| 3           | 3.2       | Universal      | Property 4                                                                                                                                                       |
| 3           | 3.3       | Universal      | Property 4                                                                                                                                                       |
| 3           | 3.4       | Universal      | Property 4                                                                                                                                                       |
| 3           | 3.5       | Universal      | Property 4                                                                                                                                                       |
| 3           | 3.6       | Universal      | Property 5                                                                                                                                                       |
| 3           | 3.7       | Universal      | Property 5                                                                                                                                                       |
| 3           | 3.8       | Universal      | Property 5                                                                                                                                                       |
| 3           | 3.9       | Universal      | Property 5                                                                                                                                                       |
| 3           | 3.10      | Universal      | Properties 2, 5                                                                                                                                                  |
| 4           | 4.1       | Universal      | Property 6                                                                                                                                                       |
| 4           | 4.2       | Universal      | Property 6                                                                                                                                                       |
| 4           | 4.3       | Universal      | Property 6                                                                                                                                                       |
| 4           | 4.4       | Universal      | Property 6                                                                                                                                                       |
| 4           | 4.5       | Example        | case `verbose-prints-stack-and-cause`                                                                                                                            |
| 4           | 4.6       | Universal      | Properties 5, 10                                                                                                                                                 |
| 4           | 4.7       | Universal      | Property 6                                                                                                                                                       |
| 5           | 5.1       | Universal      | Property 11; case `no-command-prints-list`                                                                                                                       |
| 5           | 5.2       | Universal      | Property 11                                                                                                                                                      |
| 5           | 5.3       | Universal      | Property 12                                                                                                                                                      |
| 5           | 5.4       | Universal      | Property 12                                                                                                                                                      |
| 5           | 5.5       | Example        | case `version-prints-supplied-meta`                                                                                                                              |
| 5           | 5.6       | Universal      | Property 2                                                                                                                                                       |
| 6           | 6.1       | Universal      | Property 7                                                                                                                                                       |
| 6           | 6.2       | Universal      | Property 7                                                                                                                                                       |
| 6           | 6.3       | Universal      | Property 7                                                                                                                                                       |
| 6           | 6.4       | Universal      | Property 7                                                                                                                                                       |
| 6           | 6.5       | Universal      | Property 7; case `sigint-closes-and-returns-130`                                                                                                                 |
| 6           | 6.6       | Universal      | Property 7; case `sigterm-closes-and-returns-143`                                                                                                                |
| 6           | 6.7       | Universal      | Property 7                                                                                                                                                       |
| 7           | 7.1       | Example        | case `output-surface-complete`                                                                                                                                   |
| 7           | 7.2       | Example        | case `warning-and-error-to-stderr`                                                                                                                               |
| 7           | 7.3       | Universal      | Property 8                                                                                                                                                       |
| 7           | 7.4       | Universal      | Property 8                                                                                                                                                       |
| 7           | 7.5       | Example        | case `interactive-uses-interactive-prompter`                                                                                                                     |
| 7           | 7.6       | Universal      | Property 9                                                                                                                                                       |
| 7           | 7.7       | Universal      | Property 9                                                                                                                                                       |
| 7           | 7.8       | Universal      | Property 7                                                                                                                                                       |
| 7           | 7.9       | Example        | case `secret-prompt-masks-input`                                                                                                                                 |
| 8           | 8.1       | Example        | case `harness-returns-code-and-streams`                                                                                                                          |
| 8           | 8.2       | Example        | case `harness-runs-in-process`                                                                                                                                   |
| 8           | 8.3       | Universal      | Property 9                                                                                                                                                       |
| 8           | 8.4       | Universal      | Property 9                                                                                                                                                       |
| 8           | 8.5       | Example        | case `harness-override-injected`                                                                                                                                 |
| 8           | 8.6       | Universal      | Property 8                                                                                                                                                       |
| 9           | 9.1       | Example        | case `adr-precondition` (review gate; see OQ 3)                                                                                                                  |
| 9           | 9.2       | Example        | case `member-conformance: scripts`                                                                                                                               |
| 9           | 9.3       | Example        | case `member-conformance: catalog-only`                                                                                                                          |
| 9           | 9.4       | Example        | case `member-conformance: tier-tag`                                                                                                                              |
| 9           | 9.5       | Example        | case `test-placement`                                                                                                                                            |
| 9           | 9.6       | Example        | case `no-product-literal`                                                                                                                                        |
| 9           | 9.7       | Example        | case `member-conformance: no-foreign-di`                                                                                                                         |
| 10          | 10.1      | Example        | case `pnpm-verify-green`                                                                                                                                         |
| 10          | 10.2      | Example        | Properties 1, 3, 5 plus case `unresolvable-handler-named` supply one rejection test per rejection criterion; case `rejection-coverage-index` asserts the mapping |
| 10          | 10.3      | Example        | cases `input-type-inference`, `undeclared-key-is-type-error`                                                                                                     |
| 10          | 10.4      | Example        | case `list-50-commands-under-150ms`                                                                                                                              |
| 10          | 10.5      | Universal      | Property 10                                                                                                                                                      |

## Error Handling

### Error hierarchy

```mermaid
graph TD
    CE[ConsoleError<br/>code: string] --> DE[ConsoleDeclarationError]
    CE --> CO[ConsoleCompositionError]
    CE --> UE[UsageError<br/>exit 2]
    CE --> PE[PromptError]
    DE --> D1[InvalidCommandNameError<br/>CONSOLE_INVALID_NAME]
    DE --> D2[ArgumentOrderError<br/>CONSOLE_ARGUMENT_ORDER]
    DE --> D3[DuplicateInputNameError<br/>CONSOLE_DUPLICATE_INPUT]
    DE --> D4[ReservedOptionError<br/>CONSOLE_RESERVED_OPTION]
    CO --> C1[DuplicateConsoleCommandError<br/>CONSOLE_DUPLICATE_COMMAND]
    CO --> C2[HandlerUnresolvableError<br/>CONSOLE_HANDLER_UNRESOLVABLE]
    UE --> U1[UnknownCommandError<br/>CONSOLE_UNKNOWN_COMMAND]
    UE --> U2[MissingArgumentError<br/>CONSOLE_MISSING_ARGUMENT]
    UE --> U3[UnknownOptionError<br/>CONSOLE_UNKNOWN_OPTION]
    UE --> U4[InvalidNumberError<br/>CONSOLE_INVALID_NUMBER]
    UE --> U5[SurplusArgumentError<br/>CONSOLE_SURPLUS_ARGUMENT]
    PE --> P1[PromptCancelledError<br/>CONSOLE_PROMPT_CANCELLED]
    PE --> P2[PromptUnansweredError<br/>CONSOLE_PROMPT_UNANSWERED]
    PE --> P3[PromptScriptExhaustedError<br/>CONSOLE_PROMPT_SCRIPT_EXHAUSTED]
```

```typescript
/** Base for every error this member raises. `code` is stable; branch on it, not on message text. */
export abstract class ConsoleError extends Error {
  abstract readonly code: `CONSOLE_${string}`;
}
/** A mistake in what the Operator typed. The kernel maps it to Exit Code 2; it is never thrown out of runConsole. */
export abstract class UsageError extends ConsoleError {}
```

| Failure                            | Detection                                                     | Response                                                                      | Caller sees                                      | Retryable            |
| ---------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------ | -------------------- |
| Malformed declaration              | `defineConsoleCommand` validation                             | throw at import time                                                          | `ConsoleDeclarationError` subclass               | No                   |
| Two modules, one Command Name      | `collectCommands`                                             | throw before constructing                                                     | `DuplicateConsoleCommandError` from `runConsole` | No                   |
| Handler dependency unresolvable    | `defineApplication` validation names `console.handler:<name>` | wrap and throw                                                                | `HandlerUnresolvableError` from `runConsole`     | No                   |
| Operator typing error              | `parseInvocation` / table lookup                              | write message + `Run "<bin> <cmd> --help"`; no construction                   | Exit Code 2                                      | Yes, by the Operator |
| `start()` fails                    | rejected promise                                              | `start()` has already disposed its partial state (ADR-0039 D2); write message | Exit Code 1                                      | No                   |
| Handler throws                     | rejected handle promise                                       | write message (stack + cause chain if `--verbose`); `close()`                 | Exit Code 1                                      | No                   |
| Handler returns an invalid code    | not an integer in 0..255                                      | write `invalid exit code`; `close()`                                          | Exit Code 1                                      | No                   |
| SIGINT / SIGTERM                   | Signal Source                                                 | abort `io.signal`; abandon the handler; `close()`                             | 130 / 143                                        | No                   |
| Prompt cancelled (Ctrl-C in clack) | `isCancel`                                                    | `PromptCancelledError`; `close()`                                             | 130                                              | No                   |
| Prompt unanswerable                | Defaults/Scripted prompter                                    | error propagates as a handler throw                                           | Exit Code 1                                      | No                   |
| `close()` fails                    | rejected promise (it continues through its own errors)        | write message; downgrade 0 → 1; keep a non-zero code                          | Exit Code 1 or the earlier code                  | No                   |

**Partial-failure ordering:** collect → parse → construct → start → resolve → handle → close. Every
step before `start` is free of side effects, so a failure there leaves nothing to reconcile.
`start` cleans up its own prefix (ADR-0039 Decision 2). After a successful `start`, every path
reaches `close` exactly once (Property 7). There is no distributed transaction. What a handler
wrote before failing is the handler's own concern, and the handler's spec owns it.

## Testing Strategy

Unit and property tests run under Vitest with `fast-check` (`catalog:quality`, `^4.10.2`) inside
each folder's `__tests__/`. Type-level tests use Vitest's `expectTypeOf`, run by `typecheck`.
Kernel tests use a **fake application** that implements the `defineApplication`/`start`/`close`/
`resolve` surface with counters and scripted failures. That keeps Properties 2, 5 and 7 independent
of spec 004's progress. One integration test (`harness-override-injected`) uses the real
`@stackra/application` once spec 004 lands.

### Property-based tests

| Property    | Generator / domain                                                                                                                                                                            | Assertion                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Property 1  | names from `fc.stringMatching` on the valid pattern ∪ arbitrary strings; argument lists of random required flags; option lists sampling names/shorts from a pool that includes Global Options | outcome equals an oracle that applies the four rules in order; error class and message contain the offender |
| Property 2  | accepted structures from P1's generator; kernel runs for `[]`, `["--version"]`, `[name, "--help"]` and invalid token lists                                                                    | `JSON.parse(JSON.stringify(s))` deep-equals `s`; factory spy = 0; fake-app construct = 0                    |
| Property 3  | random module trees (depth ≤ 4, fan-out ≤ 3), each contributing random command subsets; a variant that duplicates one name across two distinct modules                                        | table keys = union; `moduleName` correct; the duplicate variant throws naming both                          |
| Property 4  | accepted structure + consistent Bound Input; a renderer that picks spellings at random and shuffles option placement                                                                          | `parseInvocation(render(i))` = `withDefaults(i)`                                                            |
| Property 5  | accepted structure + one injected fault (drop a required positional, add `--zz<rand>`, set a number to `"abc"`/`"Infinity"`, append a positional, misspell the command)                       | exit 2; construct = 0; handler = 0; stderr includes the offender                                            |
| Property 6  | handler outcome ∈ {undefined, `fc.integer({min:0,max:255})`, throw of `fc.anything()`}                                                                                                        | exit code mapping; `process.exit` spy = 0                                                                   |
| Property 7  | the cross-product of start × handler × close outcomes, driven through fake app and `ManualSignalSource`                                                                                       | ordering log equals the expected sequence; close count; exit code per table                                 |
| Property 8  | random sequences of output ops with arbitrary unicode strings, under each of the three uncoloured conditions                                                                                  | no `\u001b` in either stream                                                                                |
| Property 9  | prompt sequences with random default presence; script lengths 0..n                                                                                                                            | resolved values and the failing index match the queue model                                                 |
| Property 10 | random name sets + random input strings                                                                                                                                                       | subset, distance ≤ 2, length ≤ 3, sorted; two runs byte-equal                                               |
| Property 11 | random Command Name sets                                                                                                                                                                      | list order equals the sort by (namespace, name); no duplicates                                              |
| Property 12 | accepted structures                                                                                                                                                                           | help contains every required fragment                                                                       |

### Example-level test cases

| Case                                    | Derived from       | Setup                                                                                                                                                                             | Expected                                                                                                           |
| --------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `input-type-inference`                  | 1.7, 10.3          | the `tenant:seed` example                                                                                                                                                         | `expectTypeOf(input).toEqualTypeOf<{ tenant: string; count: number; "dry-run": boolean }>()`                       |
| `undeclared-key-is-type-error`          | 1.8, 10.3          | `// @ts-expect-error input.nope`                                                                                                                                                  | typecheck passes only if the error exists                                                                          |
| `handler-receives-injected-dependency`  | 2.2                | module with a `defineValue` dependency                                                                                                                                            | handler observes the value                                                                                         |
| `unresolvable-handler-named`            | 2.4                | handler injects an unregistered token                                                                                                                                             | `HandlerUnresolvableError` naming the Command Name and token                                                       |
| `verbose-prints-stack-and-cause`        | 4.5                | throws `new Error("a", { cause: new Error("b") })` with `--verbose`                                                                                                               | stderr contains the stack and `b`                                                                                  |
| `no-command-prints-list`                | 5.1                | argv `[]`                                                                                                                                                                         | stdout = the Command List; exit 0                                                                                  |
| `version-prints-supplied-meta`          | 5.5                | `{name:"x", version:"9.9.9"}` + `--version`                                                                                                                                       | stdout `x 9.9.9\n`                                                                                                 |
| `sigint-closes-and-returns-130`         | 6.5                | handler awaits forever; trigger SIGINT                                                                                                                                            | close called; 130                                                                                                  |
| `sigterm-closes-and-returns-143`        | 6.6                | as above with SIGTERM                                                                                                                                                             | 143                                                                                                                |
| `output-surface-complete`               | 7.1                | call each operation once                                                                                                                                                          | each writes its expected text                                                                                      |
| `warning-and-error-to-stderr`           | 7.2                | warning + error                                                                                                                                                                   | both only on stderr                                                                                                |
| `interactive-uses-interactive-prompter` | 7.5                | TTY ports + spy prompter                                                                                                                                                          | spy receives the spec                                                                                              |
| `secret-prompt-masks-input`             | 7.9                | `ClackPrompter` over a PTY-less fake input stream typing `hunter2`                                                                                                                | output stream contains no `hunter2`                                                                                |
| `harness-returns-code-and-streams`      | 8.1                | command writes to both streams and returns 3                                                                                                                                      | `{exitCode:3, stdout, stderr}`                                                                                     |
| `harness-runs-in-process`               | 8.2                | handler mutates a module-level variable                                                                                                                                           | the test observes the mutation                                                                                     |
| `harness-override-injected`             | 8.5                | root module imports the target and overrides its dependency                                                                                                                       | handler observes the override                                                                                      |
| `adr-precondition`                      | 9.1                | —                                                                                                                                                                                 | review: `architecture-guardian` confirms the ADR is Accepted before the root barrel exports `defineConsoleCommand` |
| `member-conformance: *`                 | 9.2, 9.3, 9.4, 9.7 | adapted from `packages/os/container/src/__tests__/member-conformance.test.ts`                                                                                                     | scripts, `catalog:` refs, `tier:lib`, no `@nestjs/*`/`inversify`/`tsyringe`/`awilix` in `dependencies`             |
| `test-placement`                        | 9.5                | adapted `test-placement.test.ts`                                                                                                                                                  | every `*.test.ts` sits under `__tests__/`                                                                          |
| `no-product-literal`                    | 9.6                | scans `src/**/*.ts` excluding `__tests__` for a denylist read from the workspace's product directories (`apps/*`, `services/*` first-level names) plus `stackra` as a binary name | no match, else fails naming the file                                                                               |
| `pnpm-verify-green`                     | 10.1               | CI                                                                                                                                                                                | green                                                                                                              |
| `rejection-coverage-index`              | 10.2               | a table in the test file mapping 1.3–1.6, 2.3, 2.4, 3.6–3.9, 4.6 to test names                                                                                                    | every rejection criterion has an entry                                                                             |
| `list-50-commands-under-150ms`          | 10.4               | 50 generated commands; 40 timed runs of `runConsole([])` against the fake app                                                                                                     | p95 < 150 ms                                                                                                       |

### Out of scope for automated testing

A real terminal session with Clack rendering (arrow-key selection, visual layout). The adapter
mapping is unit-tested against Clack's stream options. The visual result is checked by hand once
per Clack major-version bump.

## Open Questions

| #   | Question                                                                                                                     | Blocking?                                                                                                       | Assumed for now                                                                                                                                                                                         | Resolved by                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1   | `@stackra/application` implements no `defineApplication`/`start`/`close`/`resolve` yet (spec 004: 2/52 tasks done).          | **Yes** for the kernel's bracket and `harness-override-injected`; no for declaration, parsing, rendering and IO | The kernel codes against the ADR-0039 surface through a narrow `ApplicationLike` interface and is tested with a fake. Tasks sequence after spec 004's host tasks.                                       | spec 004 progress; `spec-tasks` wave ordering              |
| 2   | Requirements say _Application Definition_; ADR-0039 removed that value.                                                      | No                                                                                                              | Realised as the Root Module passed to `defineApplication`. `requirements.md` should adopt "Root Module" via amendment.                                                                                  | `spec-new` revision (terminology only)                     |
| 3   | The ADR that criterion 9.1 needs has not been written.                                                                       | **Yes** for publishing `defineConsoleCommand` from the root barrel                                              | The ADR records `defineConsoleCommand` as a **DI verb** owned by `@stackra/console`, adds `console` to ADR-0007 (Wave 1, beside `application`), and states that Console Command ≠ ADR-0027 Command.     | `architecture-guardian`                                    |
| 4   | Does resolution "in the context of module X" exist, and are lazily loaded modules' commands in scope?                        | Partly — module-scoped resolution is required by 2.2/2.4                                                        | Spec 004 Requirement 5 (per-requesting-module resolution) yields `resolve(token, { module })`. Lazy modules are out of scope for the Command Table.                                                     | spec 004 design; revisit if a consumer needs lazy commands |
| 5   | Unenforced standards: "Console Command" vs "Command" naming (ADR-0027), and `core/` not importing `@clack/*`/`node:process`. | No                                                                                                              | Add an `.oxlintrc.jsonc` `no-restricted-imports` override for `packages/os/console/src/core/**`. The naming stays review-only. A grep check is cheap if review misses it.                                | `package-steward`                                          |
| 6   | Revival trigger for adopting `citty` or `commander`.                                                                         | No                                                                                                              | Reconsider if a consumer needs nested subcommand trees deeper than `namespace:name`, shell completion, or per-command lazy loading. Those are the features that would cost more than ~300 lines to own. | future spec                                                |
| 7   | 4.2 bounds a returned integer to 0..255 but does not say what an out-of-range or non-integer return means.                   | No                                                                                                              | Treated as a handler failure: Exit Code 1 with `invalid exit code <v>` on stderr.                                                                                                                       | Reviewer; amend 4.x if another reading is wanted           |
| 8   | Requirements Assumption 10: no consumer exists yet.                                                                          | No for design; **advisory for tasks**                                                                           | The design was checked against a hypothetical `tenant:seed`. Name a real first command before `spec-run`.                                                                                               | product owner                                              |
| 9   | New catalog entry `@clack/prompts: ^1.8.1` in the default catalog.                                                           | No                                                                                                              | Added by the first task that creates `src/node/`.                                                                                                                                                       | `dependency-steward`                                       |
