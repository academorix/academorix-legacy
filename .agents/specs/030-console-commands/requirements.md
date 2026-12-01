# Requirements Document

## Intake

**Problem:** A package in this workspace has no way to offer an operator a command-line entry
point — seed a tenant, rebuild a projection, print what the container registered — that
resolves its collaborators the same way the package's own code does. ADR-0039 already expects
"a hand-written `main.ts` … a CLI, a worker, a test" as a non-Encore entry point, but nothing
turns argv into a call on a resolved object, so each such entry point would hand-roll argument
parsing, exit codes, prompts and shutdown, and would construct its dependencies with `new`
outside the container. The reference `@stackra/console` answers this, but on NestJS
(`NestFactory.createApplicationContext`, `@Injectable`), which this repository's container
(Awilix behind an adapter, ADR-0007/ADR-0009) and application member (ADR-0039) replaced.

**Risk class:** standard — a new `@stackra/*` member with a published surface every
product's operational tooling will inherit, and a new `define*` verb that ADR-0037 explicitly
leaves unauthorised. It is not critical: it touches no money, credentials, personal data or
permissions itself, and a defect is visible at the terminal rather than silently corrupting
state. The commands operators later write with it may be critical; that risk belongs to
those commands' own specs.

**Lifecycle path:** full spec, both review gates. The design gate carries the one decision the
user explicitly asked about — build versus adopt an npm argument-parsing/CLI library — and
that decision is inherited by every product CLI, so it is made once at review rather than
per consumer.

**Numbering:** the stage detector's next number is 015, but
`apps/academorix/docs/src/plans/os-package-roadmap.mdx` reserves 014–029 for planned specs (015 is
`cache`, `storage`), and spec 013's Assumption 10 records the cost of a collision with that
table. This spec takes 030, the first number the roadmap does not reserve.

## Discovery

**Current behaviour:** Nothing in the workspace dispatches a command-line invocation to a
container-resolved object. `packages/os/` holds `application`, `cache`, `container`,
`contracts`, `ir`, `metadata`, `schema` and `testing`; none exposes a command, argv parsing
or prompt surface. Repository tooling that takes arguments (`tools/scaffold/scaffold.mjs`) is
a dependency-free `.mjs` script that reads `process.argv` directly and deliberately avoids a
template engine. The reference package (`/Users/akouta/Projects/old/!New Folder With Items/New Folder With Items/console`,
~3.7k lines) provides: a `@Command({ name, description, arguments, options })` class decorator
that also applies Nest's `@Injectable`; a hand-written argv parser (123 lines); a
`ConsoleKernel` that boots a Nest application context, resolves the command class from it,
runs it and calls `process.exit`; a `BaseCommand` with `argument()`/`option()` accessors; a
663-line `ConsoleOutput` over `@clack/prompts`, `boxen`, `cli-table3`, `picocolors` and
`terminal-link`; a `CommandLoader` that discovers decorated providers on module init; a
fuzzy "did you mean" matcher; a `list` command and an ejs-backed `make:command` generator; a
`bin/stackra` that probes four filesystem paths for an app module; and a testing module with
captured output. The reference hard-codes the product string `stackra` in its binary, banner
and version fallback.

**Repository topology:** A new member would sit at `packages/os/console` (`@stackra/console`,
`tier:lib`) beside `packages/os/application` and `packages/os/container`, whose public entry
points it would consume. Consumers are future product entry points under `services/<product>/*`
or `apps/<product>/*`; none exists today.

**Dependencies:** `@stackra/container` (Awilix `^12.0.4` via the default catalog) and
`@stackra/application` (`defineApplication`, `start()`, spec 004 lifecycle). Node is pinned to
24 in `mise.toml`, so `node:util`'s `parseArgs` and `styleText` are available without a
dependency. No CLI, prompt or colour library is in any catalog in `pnpm-workspace.yaml` today.

**Ownership:** `architecture-guardian` — a member absent from ADR-0007's list and a verb
ADR-0037 leaves unauthorised; `package-steward` — the new member's shape and exports;
`dependency-steward` — any catalog entry the design adds; `test-engineer` — the test harness
criteria.

**Constraints:** ADR-0007 (the `os` member list — `console` is not on it); ADR-0037 (a new
`define*` verb names its family and owning member in the same change; `defineCommand` is
named as unauthorised); ADR-0039 (one application verb, validated-but-not-started state,
hand-written `main.ts` for non-Encore entry points); ADR-0027 (the word _command_ already
means an application-layer request to perform work); ADR-0029 (presentation delivery
surfaces); ADR-0036 (archetype); ADR-0021 (tier direction); ADR-0034 (test placement);
`.agents/rules/versions.md`, `task-vocabulary.md`, `workspace-layout.md`.

**Sources:**

| Source                                                                                        | What it established                                                                                                                   |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `node tools/spec/spec-status.mjs --json`                                                      | Specs 001–006, 010–014 exist; 014 is `empty`→being authored; no `console` spec exists                                                 |
| `apps/academorix/docs/src/plans/os-package-roadmap.mdx` §table, §graph                                   | Numbers 014–029 are reserved; no console member is planned                                                                            |
| `apps/academorix/docs/src/adr/0007-os-package-family.md` tables                                          | `console` is not an `os` member                                                                                                       |
| `apps/academorix/docs/src/adr/0037-define-family-and-di-boundary.md` Decision 1, "What this does not do" | `defineCommand` is unauthorised and needs its own decision and owner                                                                  |
| `apps/academorix/docs/src/adr/0039-one-application-verb-and-its-options.md` Decision 2, Consequences     | Construction validates and `start()` acts; a CLI entry point is a hand-written `main.ts`                                              |
| `apps/academorix/docs/src/adr/0027-commands-queries-events.md`                                           | "Command" is an application-layer term in `src/application/commands/`                                                                 |
| `packages/os/container/package.json`, `src/index.ts`                                          | Container is Awilix-backed; exports `defineValue`/`defineClass`/`defineFactory`/`defineProvider`                                      |
| `packages/os/application/package.json`, `src/index.ts`                                        | Application member owns composition, host construction and lifecycle                                                                  |
| `mise.toml`                                                                                   | Node 24                                                                                                                               |
| `pnpm-workspace.yaml`                                                                         | No CLI/prompt/colour library in any catalog                                                                                           |
| `tools/scaffold/scaffold.mjs` header                                                          | Repository tooling reads argv directly and rejects dependencies a replace loop covers                                                 |
| reference `src/kernel/console-kernel.ts`, `bin/stackra`                                       | Nest-bound boot, `process.exit` inside the kernel, filesystem probing for the app module, literal `stackra`                           |
| reference `src/decorators/command.decorator.ts`, `src/interfaces/*`                           | Declaration shape: name, description, arguments (name, required, default), options (name, short, type string/boolean/number, default) |
| reference `src/services/console-output.service.ts`, `package.json`                            | Output/prompt surface and its six runtime dependencies                                                                                |

## Introduction

This spec defines `@stackra/console`: the member that lets a package declare a console command
— a name, its arguments and options, and a handler — contribute it through a module like any
other provider, and have an operator run it from a shell with the handler's collaborators
resolved by the container. It is the command-line delivery surface ADR-0029 would call
presentation: a Console Command's handler may dispatch an ADR-0027 Command, but is not one.

The reference package is the behavioural source, not the code source. Its Nest dependency is
incompatible with this repository's container; its filesystem probing for an app module and its
literal `stackra` strings break the shared-package rule; its code generator, config publisher and
banner are product conveniences. What carries over is the declaration shape, the dispatch
contract (exit codes, unknown-command suggestions, help, list), the prompt and output surface,
and the in-process test harness.

**Users:** Command Author (a package developer declaring a Console Command); Operator (a person
or CI job running an Invocation); Entry-Point Author (the developer writing a product's
`main.ts` that hands the Console Kernel an Application Definition); Reviewer.

**Business outcome:** A product can ship an operational command whose dependencies come from the
same container as its services, and a test can run that command in-process, so operational
tooling stops being untested scripts that construct their own database clients.

**In scope:** declaring Console Commands with typed arguments and options; contributing them
through modules; parsing an Invocation; dispatching to the handler with injected collaborators;
exit codes; help, list and version output; unknown-command suggestions; the application lifecycle
around a handler; signal handling; an output and prompt surface with a non-interactive mode; an
in-process test harness.

**Out of scope:**

- A code generator (`make:command`) and stub templates — a scaffolding concern `tools/scaffold` already owns.
- Configuration publishing (`config:publish`) — belongs to the unwritten `config` member.
- An ASCII banner, boxes, hyperlinks and rich tables — cosmetic; the output surface can grow once a consumer asks.
- Filesystem discovery of commands or of an app module — replaced by explicit module contribution; probing paths is how the reference ended up hard-coding four locations.
- A shared, globally installed binary — each product's `main.ts` names its own binary; a shared one would need a product literal.
- Shell completion, subcommand nesting deeper than a `namespace:name` prefix, and plugins — no consumer needs them yet.
- Running a Console Command inside Encore — Encore's entry point is generated (ADR-0039).

**Measurable success:** a Console Command declared in a test module is run by the Command Test
Harness with an injected collaborator and scripted prompt answers, and returns its exit code and
captured output with no child process (criteria 8.1, 8.3); the member passes `pnpm verify`
(criterion 10.1).

## Glossary

| Term                   | Definition                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Console Package        | The workspace member `packages/os/console`, published as `@stackra/console`.                                                                                                                |
| Console Command        | A named operation an Operator runs from a shell. Distinct from an ADR-0027 Command, which is an application-layer request; a Console Command's handler may dispatch one.                    |
| Command Declaration    | The inert value a Command Author produces to declare one Console Command: its Command Name, description, Argument Declarations, Option Declarations and a reference to its Command Handler. |
| Command Name           | A Console Command's identifier: one or more lowercase segments of `a-z`, `0-9` and `-`, joined by `:` (e.g. `tenant:seed`). The part before the last `:` is its Namespace.                  |
| Namespace              | The Command Name prefix before its last `:`; the grouping the Command List uses.                                                                                                            |
| Argument Declaration   | A positional input of a Console Command: name, description, required flag, optional default, and Value Type.                                                                                |
| Option Declaration     | A named input of a Console Command: long name, optional single-letter short name, description, Value Type and optional default.                                                             |
| Value Type             | One of `string`, `number` or `boolean`, fixing how a raw token is converted.                                                                                                                |
| Command Handler        | The provider that performs a Console Command, resolved from the Host with its declared dependencies injected.                                                                               |
| Invocation             | One run: the token list after the binary name, plus the environment and terminal the Operator runs it in.                                                                                   |
| Console Kernel         | The part of the Console Package that takes an Application Definition and an Invocation, selects a Console Command, runs its Command Handler and returns an Exit Code.                       |
| Exit Code              | The integer the Console Kernel returns for an Invocation.                                                                                                                                   |
| Usage Error            | A failure attributable to the Invocation's tokens: unknown Command Name, missing required argument, unknown option, unconvertible value.                                                    |
| Command List           | The output listing every registered Console Command's name and description, grouped by Namespace.                                                                                           |
| Command Help           | The output describing one Console Command's arguments and options, generated from its Command Declaration.                                                                                  |
| Console Output         | The surface a Command Handler writes messages, key-value pairs, lists, tables, JSON and progress through.                                                                                   |
| Prompt                 | A question a Command Handler asks the Operator: text, confirm, select, multiselect or secret.                                                                                               |
| Interactive Session    | An Invocation whose standard input and standard output are both terminals and which does not carry the Non-Interactive Flag.                                                                |
| Non-Interactive Flag   | The global option `--no-interaction`.                                                                                                                                                       |
| Global Option          | An option every Invocation accepts regardless of Console Command: `--help`/`-h`, `--version`/`-V`, `--verbose`/`-v`, and the Non-Interactive Flag.                                          |
| Command Test Harness   | The Console Package's testing surface that runs an Invocation in the current process against a supplied Application Definition.                                                             |
| Host                   | As spec 004: the running runtime constructed from an Application Definition.                                                                                                                |
| Application Definition | As spec 004 and ADR-0039.                                                                                                                                                                   |
| Module Definition      | As spec 004.                                                                                                                                                                                |
| Module Graph           | As spec 004: the graph of Module Definitions reachable from an Application Definition.                                                                                                      |
| Command Author         | A developer declaring a Console Command in a package.                                                                                                                                       |
| Operator               | The person or CI job running an Invocation.                                                                                                                                                 |
| Entry-Point Author     | The developer writing the product entry point that passes an Application Definition to the Console Kernel.                                                                                  |
| Workspace Quality Gate | As spec 004.                                                                                                                                                                                |
| Type Checker           | The TypeScript compiler run by the member's `typecheck` task.                                                                                                                               |

## Requirements

### Requirement 1: Declaring a Console Command

**User Story:** As a Command Author, I want to declare a command's name, arguments and options as plain data next to its handler, so that help, parsing and validation all come from one statement of what the command accepts.

#### Acceptance Criteria

1. THE Console Package SHALL produce a Command Declaration from a Command Name, a description, zero or more Argument Declarations, zero or more Option Declarations and a Command Handler reference.
2. THE Console Package SHALL expose the Command Name, description, Argument Declarations and Option Declarations of a Command Declaration without constructing the Command Handler.
3. IF a Command Name does not match the Command Name form in the Glossary, THEN THE Console Package SHALL reject the Command Declaration with an error naming the Command Name.
4. IF a Command Declaration declares a required Argument Declaration after an optional Argument Declaration, THEN THE Console Package SHALL reject the Command Declaration with an error naming both arguments.
5. IF a Command Declaration declares two Argument Declarations or two Option Declarations with one name, THEN THE Console Package SHALL reject the Command Declaration with an error naming the duplicated name.
6. IF a Command Declaration declares an Option Declaration whose long name or short name equals a Global Option's, THEN THE Console Package SHALL reject the Command Declaration with an error naming the Global Option.
7. WHEN a Command Handler reads a declared argument or option, THE Type Checker SHALL infer the value's type from that declaration's Value Type and required flag.
8. IF a Command Handler reads an argument or option name absent from its Command Declaration, THEN THE Type Checker SHALL report an error.

### Requirement 2: Contributing commands through modules

**User Story:** As a Command Author, I want a package's commands registered by its module like any other provider, so that an application gets a package's commands by importing the package's module and nothing scans the filesystem.

#### Acceptance Criteria

1. WHEN a Module Definition reachable from an Application Definition contributes a Command Declaration, THE Console Kernel SHALL register that Console Command under its Command Name.
2. THE Console Kernel SHALL resolve a Command Handler from the Host, so that the Command Handler receives the dependencies its provider definition declares.
3. IF two Module Definitions contribute Command Declarations with one Command Name, THEN THE Console Kernel SHALL reject the Application Definition with an error naming the Command Name and both Module Definitions.
4. IF a Command Handler's provider is not resolvable from the Module Definition that contributed its Command Declaration, THEN THE Console Kernel SHALL reject the Application Definition with an error naming the Command Name and the missing provider.
5. THE Console Kernel SHALL build the Command List from the Module Graph of a validated, not-yet-started Host.

### Requirement 3: Parsing an Invocation

**User Story:** As an Operator, I want mistakes in what I typed reported before anything runs, naming what was wrong, so that a typo never half-executes a command.

#### Acceptance Criteria

1. WHEN an Invocation names a registered Console Command, THE Console Kernel SHALL bind positional tokens to that command's Argument Declarations in declaration order.
2. WHEN an Invocation supplies an option by long name, by short name, or as `--name=value`, THE Console Kernel SHALL bind the value to that Option Declaration.
3. WHEN an Invocation supplies `--no-<name>` for a `boolean` Option Declaration, THE Console Kernel SHALL bind `false` to that option.
4. WHEN an Invocation contains the token `--`, THE Console Kernel SHALL treat each later token as positional.
5. WHEN an Invocation omits an option or an optional argument that declares a default, THE Console Kernel SHALL bind the declared default.
6. IF an Invocation omits a required argument, THEN THE Console Kernel SHALL report a Usage Error naming the argument.
7. IF an Invocation supplies an option absent from the Console Command's Option Declarations and from the Global Options, THEN THE Console Kernel SHALL report a Usage Error naming the option.
8. IF an Invocation supplies a token for a `number` declaration that does not convert to a finite number, THEN THE Console Kernel SHALL report a Usage Error naming the declaration and the token.
9. IF an Invocation supplies more positional tokens than the Console Command declares arguments, THEN THE Console Kernel SHALL report a Usage Error naming the first surplus token.
10. WHEN the Console Kernel reports a Usage Error, THE Console Kernel SHALL return Exit Code 2 without starting the Host.

### Requirement 4: Dispatch and Exit Codes

**User Story:** As an Operator running the command from CI, I want the exit code to mean one fixed thing, so that a pipeline can tell a usage mistake from a failed run from success.

#### Acceptance Criteria

1. WHEN a Command Handler completes without a returned integer, THE Console Kernel SHALL return Exit Code 0.
2. WHEN a Command Handler returns an integer from 0 to 255, THE Console Kernel SHALL return that integer as the Exit Code.
3. IF a Command Handler throws, THEN THE Console Kernel SHALL write the error's message to standard error.
4. IF a Command Handler throws, THEN THE Console Kernel SHALL return Exit Code 1.
5. WHERE the Invocation carries `--verbose`, IF a Command Handler throws, THEN THE Console Kernel SHALL write the error's stack and cause chain to standard error.
6. IF an Invocation names an unregistered Command Name, THEN THE Console Kernel SHALL report a Usage Error listing up to 3 registered Command Names within edit distance 2 of the supplied name.
7. THE Console Kernel SHALL return the Exit Code to its caller rather than terminating the process.

### Requirement 5: Help, list and version

**User Story:** As an Operator, I want to discover what commands exist and what each accepts without reading source, so that the command line documents itself.

#### Acceptance Criteria

1. WHEN an Invocation contains no Command Name, THE Console Kernel SHALL write the Command List to standard output.
2. THE Console Kernel SHALL order the Command List by Namespace, then by Command Name.
3. WHEN an Invocation names a Console Command and carries `--help`, THE Console Kernel SHALL write that command's Command Help instead of running its Command Handler.
4. THE Command Help SHALL state each Argument Declaration's name, required flag and default, and each Option Declaration's long name, short name, Value Type and default.
5. WHEN an Invocation carries `--version`, THE Console Kernel SHALL write the name and version the Entry-Point Author supplied.
6. WHEN the Console Kernel writes the Command List, Command Help or version, THE Console Kernel SHALL return Exit Code 0 without starting the Host.

### Requirement 6: The application lifecycle around a command

**User Story:** As an Entry-Point Author, I want the application started before a command runs and stopped after it finishes however it finishes, so that connections are released and a command sees the same started system a service does.

#### Acceptance Criteria

1. WHEN the Console Kernel dispatches a Console Command, THE Console Kernel SHALL start the Host before resolving the Command Handler.
2. WHEN a Command Handler completes, THE Console Kernel SHALL stop the Host before returning the Exit Code.
3. IF a Command Handler throws, THEN THE Console Kernel SHALL stop the Host before returning the Exit Code.
4. IF the Host fails to start, THEN THE Console Kernel SHALL return Exit Code 1 with the start failure's message on standard error.
5. WHEN the process receives SIGINT during a Command Handler's run, THE Console Kernel SHALL stop the Host and return Exit Code 130.
6. WHEN the process receives SIGTERM during a Command Handler's run, THE Console Kernel SHALL stop the Host and return Exit Code 143.
7. IF stopping the Host fails after a Command Handler completed, THEN THE Console Kernel SHALL write the stop failure's message to standard error and return Exit Code 1.

### Requirement 7: Output and Prompts

**User Story:** As a Command Author, I want one output and prompt surface that behaves correctly in a terminal, a pipe and CI, so that a command written once runs unattended without edits.

#### Acceptance Criteria

1. THE Console Output SHALL provide operations for info, success, warning and error messages, key-value pairs, lists, tables, JSON, a spinner and a progress indicator.
2. THE Console Output SHALL write error and warning messages to standard error.
3. WHILE the `NO_COLOR` environment variable is set to a non-empty value, THE Console Output SHALL write text without colour escape sequences.
4. WHILE standard output is not a terminal, THE Console Output SHALL write text without colour escape sequences.
5. WHILE an Invocation is an Interactive Session, THE Console Package SHALL present each Prompt to the Operator.
6. WHILE an Invocation is not an Interactive Session, WHEN a Command Handler asks a Prompt that declares a default, THE Console Package SHALL answer the Prompt with the default.
7. WHILE an Invocation is not an Interactive Session, IF a Command Handler asks a Prompt that declares no default, THEN THE Console Package SHALL fail the Command Handler with an error naming the Prompt's message.
8. WHEN the Operator cancels a Prompt, THE Console Kernel SHALL stop the Host and return Exit Code 130.
9. THE Console Package SHALL echo no characters of a secret Prompt's answer to the terminal.

### Requirement 8: Testing commands in-process

**User Story:** As a Command Author, I want to run my command in a test with fake collaborators and scripted answers, so that operational tooling is tested like any other code.

#### Acceptance Criteria

1. WHEN a test supplies an Application Definition and an Invocation to the Command Test Harness, THE Command Test Harness SHALL return the Exit Code, the captured standard output and the captured standard error.
2. THE Command Test Harness SHALL run the Invocation in the test runner's process.
3. WHEN a test supplies scripted answers, THE Command Test Harness SHALL answer each Prompt with the next scripted answer in order.
4. IF a Command Handler asks a Prompt after the scripted answers are exhausted, THEN THE Command Test Harness SHALL fail the run with an error naming the Prompt's message.
5. WHEN a test overrides a provider in the supplied Application Definition, THE Command Test Harness SHALL inject the overriding provider into the Command Handler.
6. THE Command Test Harness SHALL capture output without colour escape sequences.

### Requirement 9: The member joins the workspace on this repository's terms

**User Story:** As a Reviewer, I want the console member authorised, shaped and checked like every other `os` member, so that no exception is written for it.

#### Acceptance Criteria

1. THE Console Package SHALL publish the Command Declaration verb only after an accepted ADR in `apps/academorix/docs/src/adr/` names the verb's ADR-0037 family, names the Console Package as its owning member, and adds `console` to ADR-0007's member list.
2. THE Console Package SHALL define scripts named `build`, `typecheck`, `lint`, `test`, `format`, `format:check` and `clean`.
3. THE Console Package SHALL reference each external dependency through a catalog entry declared in `pnpm-workspace.yaml`.
4. THE Console Package SHALL declare the library tier tag in its Turborepo member configuration.
5. THE Console Package SHALL place each test file in a `__tests__` directory inside the folder holding the code that test exercises.
6. IF a source file of the Console Package contains a product name or a binary name literal, THEN THE Workspace Quality Gate SHALL report a failure naming the file.
7. THE Console Package SHALL declare a runtime dependency on no dependency-injection framework other than the workspace's container member.

## Non-Functional Requirements

### Requirement 10: Verification and cost

**User Story:** As a Reviewer, I want "it works" to mean the repository's own gate passes and the member's cost to be stated, so that the build-versus-adopt decision in design is checkable afterwards.

#### Acceptance Criteria

1. WHEN the repository's `verify` command runs, THE Workspace Quality Gate SHALL report the Console Package's `format:check`, `lint`, `typecheck`, `test` and `build` tasks as passing.
2. THE Console Package SHALL carry, for each rejection criterion in Requirements 1 through 4, at least one test asserting the stated rejection.
3. THE Console Package SHALL carry, for each criterion naming the Type Checker, at least one type-level test.
4. WHEN the Console Kernel writes the Command List for an Application Definition of 50 Console Commands, THE Console Kernel SHALL return within 150 ms at the 95th percentile, measured from Console Kernel entry on the CI runner.
5. WHEN the Console Kernel reports one Usage Error for one Invocation twice, THE Console Kernel SHALL write byte-identical standard error both times.

## Assumptions

Recorded in place of questions, for correction in one pass:

1. **Placement is `packages/os/console` (`@stackra/console`).** A second product would need it verbatim, which is ADR-0024's test. ADR-0007 does not list it, so criterion 9.1 makes an ADR (via `architecture-guardian`) a precondition, the way spec 010 criterion 9.5 did for `defineSchema`.
2. **"Console Command", never bare "Command".** ADR-0027 owns _Command_. Whether the verb is `defineCommand`, `defineConsoleCommand` or something else is for that ADR; the collision is why this spec does not presume `defineCommand`.
3. **The declaration is data plus a handler provider, not a decorator on a base class.** The reference's `@Command` + `BaseCommand` with stringly `argument('name')` accessors cannot satisfy criteria 1.7–1.8. Whether a decorator form is also offered is design.
4. **The kernel returns an Exit Code and never calls `process.exit`** (4.7). The Entry-Point Author's `main.ts` does. This is what makes the harness in Requirement 8 possible and what the reference got wrong.
5. **Exit Codes follow the common convention:** 0 success, 1 failure, 2 usage error, 130/143 signals. Change them here if a product already relies on others.
6. **Help, list and version do not start the Host** (3.10, 5.6), relying on ADR-0039's validated-but-not-started state. A command whose _declaration_ needs a started system is not supported.
7. **Global Options are exactly** `--help`/`-h`, `--version`/`-V`, `--verbose`/`-v` and `--no-interaction`. Add `--json` or `--quiet` now if a consumer is known.
8. **The reference's code generator, config publisher, banner, boxes, hyperlinks and filesystem discovery are dropped** (Out of scope). Say so if any is wanted in this spec rather than a later one.
9. **The 150 ms budget in 10.4 excludes Node start-up and module import**; it bounds only the kernel's own work.
10. **No consumer exists yet.** The first real product command should be named before tasks are planned, so the design is checked against one; if none is planned, `architecture-guardian` may reasonably defer the member — ADR-0036 records what happens to members built ahead of a consumer.

## Quality Rules Applied To This Document

Every criterion above was checked against the INCOSE rules:

| Rule                        | Meaning                                                                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Active voice                | The system is the subject and it acts.                                                                                                 |
| No vague terms              | No "quickly", "adequate", "reasonable", "user-friendly", "robust", "efficient".                                                        |
| No pronouns                 | Repeat the noun.                                                                                                                       |
| Consistent terminology      | One name per concept, matching the Glossary.                                                                                           |
| Explicit conditions         | Triggers and states are stated, never implied.                                                                                         |
| Measurable criteria         | A tester can determine pass or fail without asking a question.                                                                         |
| One thought per requirement | No compound behaviour behind a single number.                                                                                          |
| No escape clauses           | No "where possible", "if feasible", "as appropriate".                                                                                  |
| No absolutes                | No "never", "always", "all", "100%".                                                                                                   |
| Solution-free               | What the system does, not the class or library that does it. `NO_COLOR`, SIGINT/SIGTERM and exit codes are externally fixed contracts. |
| Prefer positive statements  | Say what the system does rather than `SHALL NOT`.                                                                                      |
